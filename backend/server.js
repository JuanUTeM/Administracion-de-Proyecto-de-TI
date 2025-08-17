// server.js
const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const path = require("path");

const app = express();

// ============= CONFIG =============
const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const dbConfig = {
  host: "localhost",
  user: "root",
  password: "root",
  database: "infomatrix",
};

// ============= MIDDLEWARES / ESTÁTICOS =============
app.use(cors());
app.use(bodyParser.json());

app.use("/frontend", express.static(path.join(__dirname, "frontend"))); // css
app.use("/js",       express.static(path.join(__dirname, "js")));       // js
app.use("/imagenes", express.static(path.join(__dirname, "imagenes"))); // opcional
app.use("/",         express.static(path.join(__dirname, "html")));     // html

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "html", "dashboard.html"));
});

// ============= HELPERS =============
// Normaliza ISO '2025-07-16T...' a 'YYYY-MM-DD'
function toMySQLDate(value) {
  if (!value) return null;
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  } catch {}
  if (typeof value === "string" && value.length >= 10) return value.slice(0, 10);
  return null;
}

function obtenerColumnaPorDias(dias) {
  if (dias <= 3) return "A";
  if (dias <= 7) return "B";
  if (dias <= 11) return "C";
  if (dias <= 15) return "D";
  if (dias <= 19) return "E";
  if (dias <= 23) return "F";
  if (dias <= 27) return "G";
  if (dias <= 31) return "H";
  return null;
}

// Escoge el primer código disponible dentro de la columna/grupo correcto
async function encontrarCodigoDisponible(tabla, diasEstadia, tamano, grupoSeleccionado) {
  const baseCol = obtenerColumnaPorDias(diasEstadia);
  if (!baseCol) return null;

  const conn = await mysql.createConnection(dbConfig);
  const [rows] = await conn.execute(`SELECT codigo, tamano FROM \`${tabla}\``);
  await conn.end();

  const ocupacion = {};
  for (const row of rows) {
    if (!ocupacion[row.codigo]) ocupacion[row.codigo] = [];
    ocupacion[row.codigo].push(String(row.tamano));
  }

  const colName = grupoSeleccionado === 1 ? baseCol : `${baseCol}${grupoSeleccionado}`;
  const filasMax = 7;

  for (let f = 1; f <= filasMax; f++) {
    const cod = colName + String(f).padStart(2, "0");
    const ocupantes = ocupacion[cod] || [];

    // 40: solo si vacío
    if (String(tamano) === "40" && ocupantes.length === 0) return cod;

    // 20: vacío o ya hay un 20
    if (String(tamano) === "20") {
      if (ocupantes.length === 0) return cod;
      if (ocupantes.length === 1 && ocupantes[0] === "20") return cod;
    }
  }

  return null;
}

// Reordena TODA la zona por columna/grupo, dejando más pronto ARRIBA
async function reordenarZona(tabla) {
  const conn = await mysql.createConnection(dbConfig);
  const letrasBase = "ABCDEFGH";

  for (const base of letrasBase) {
    for (let grupo = 1; grupo <= 50; grupo++) {
      const colName = grupo === 1 ? base : `${base}${grupo}`;

      // Trae todos los contenedores de la columna ordenados por salida ASC
      const [contenedores] = await conn.execute(
        `SELECT id, tamano, fecha_salida
           FROM \`${tabla}\`
          WHERE codigo LIKE ?
          ORDER BY fecha_salida ASC, id ASC`,
        [`${colName}%`]
      );

      if (!contenedores.length) break;

      // Separamos por tamaño, ambos ya vienen ASC por fecha_salida
      const de40 = contenedores.filter(c => String(c.tamano) === "40");
      const de20 = contenedores.filter(c => String(c.tamano) === "20");

      let fila = 1;

      // Primero los de 40, cada uno en su fila, de pronto a tardío
      for (const c40 of de40) {
        const nuevoCodigo = colName + String(fila).padStart(2, "0");
        await conn.execute(`UPDATE \`${tabla}\` SET codigo = ? WHERE id = ?`, [nuevoCodigo, c40.id]);
        fila++;
      }

      // Luego los de 20, emparejados, manteniendo el orden ASC
      for (let i = 0; i < de20.length; i += 2) {
        const nuevoCodigo = colName + String(fila).padStart(2, "0");
        await conn.execute(`UPDATE \`${tabla}\` SET codigo = ? WHERE id = ?`, [nuevoCodigo, de20[i].id]);
        if (i + 1 < de20.length) {
          await conn.execute(`UPDATE \`${tabla}\` SET codigo = ? WHERE id = ?`, [nuevoCodigo, de20[i + 1].id]);
        }
        fila++;
      }
    }
  }

  await conn.end();
}

// ============= API CONTENEDORES =============
app.post("/api/contenedores", async (req, res) => {
  try {
    let {
      numero, tipo, tamano, peso, descripcion,
      fecha_llegada, fecha_salida, zona, grupo, tabla,
      // extras para checkout:
      codigo, total_cobro, fecha_cobro, posicion
    } = req.body;

    grupo = parseInt(grupo) || 1;
    tabla = tabla || "contenedores";

    // --- Checkout ---
    if (tabla === "checkout") {
      if (!numero || !fecha_llegada || !fecha_salida) {
        return res.status(400).json({ error: "Faltan campos (numero, fecha_llegada, fecha_salida)" });
      }
      const conn = await mysql.createConnection(dbConfig);
      const sql = `
        INSERT INTO \`checkout\`
          (codigo, numero, tipo, tamano, peso, descripcion,
           fecha_llegada, fecha_salida, zona, posicion, total_cobro, fecha_cobro)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await conn.execute(sql, [
        codigo || null,
        numero || null,
        tipo || null,
        tamano || null,
        peso || null,
        descripcion || null,
        toMySQLDate(fecha_llegada),
        toMySQLDate(fecha_salida),
        zona || null,
        posicion || "liberado",
        total_cobro ?? null,
        toMySQLDate(fecha_cobro || new Date())
      ]);
      await conn.end();
      return res.status(201).json({ message: "Checkout registrado" });
    }

    // --- Alta en patio ---
    if (!numero || !tipo || !tamano || !peso || !descripcion || !fecha_llegada || !fecha_salida || !zona)
      return res.status(400).json({ error: "Todos los campos son obligatorios" });

    const diasEstadia = Math.ceil((new Date(fecha_salida) - new Date(fecha_llegada)) / (1000 * 60 * 60 * 24));
    if (diasEstadia < 1 || diasEstadia > 31)
      return res.status(400).json({ error: "La estancia debe ser de 1 a 31 días máximo." });

    const conn = await mysql.createConnection(dbConfig);
    const [dup] = await conn.execute(`SELECT 1 FROM \`${tabla}\` WHERE numero = ?`, [numero]);
    if (dup.length) {
      await conn.end();
      return res.status(400).json({ error: "Número de contenedor ya existe" });
    }

    const codigoGen = await encontrarCodigoDisponible(tabla, diasEstadia, tamano, grupo);
    if (!codigoGen) {
      await conn.end();
      return res.status(400).json({ error: "No hay espacio disponible en la columna correspondiente" });
    }

    await conn.execute(
      `INSERT INTO \`${tabla}\`
        (codigo, numero, tipo, tamano, peso, descripcion,
         fecha_llegada, fecha_salida, zona, posicion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente')`,
      [
        codigoGen, numero, tipo, tamano, peso, descripcion,
        toMySQLDate(fecha_llegada),
        toMySQLDate(fecha_salida),
        zona
      ]
    );

    await conn.end();

    // Opcional: si quieres tener la BD siempre “bonita” tras cada alta:
    await reordenarZona(tabla);

    res.status(201).json({ message: "Contenedor agregado correctamente", codigo: codigoGen });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al crear contenedor" });
  }
});

app.get("/api/contenedores", async (req, res) => {
  const tabla = req.query.tabla || "contenedores";
  try {
    const conn = await mysql.createConnection(dbConfig);
    // No imponemos orden aquí; la vista ordena por código/fecha cuando corresponde
    const [rows] = await conn.execute(`SELECT * FROM \`${tabla}\``);
    await conn.end();
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al obtener contenedores" });
  }
});

app.get("/api/contenedores/resumen", async (_req, res) => {
  try {
    const connection = await mysql.createConnection(dbConfig);
    const [rows] = await connection.execute(`
      SELECT numero, fecha_llegada, fecha_salida
      FROM contenedores
      WHERE fecha_llegada IS NOT NULL AND fecha_salida IS NOT NULL
    `);
    await connection.end();
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al obtener resumen de contenedores" });
  }
});

app.put("/api/contenedores/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { numero, tipo, tamano, peso, descripcion, fecha_llegada, fecha_salida, zona, tabla } = req.body;
    const tablaFinal = tabla || "contenedores";

    if (!numero || !tipo || !tamano || !peso || !descripcion || !fecha_llegada || !fecha_salida || !zona)
      return res.status(400).json({ error: "Todos los campos son obligatorios" });

    const conn = await mysql.createConnection(dbConfig);
    const [existe] = await conn.execute(`SELECT 1 FROM \`${tablaFinal}\` WHERE id = ?`, [id]);
    if (!existe.length) {
      await conn.end();
      return res.status(404).json({ error: "Contenedor no encontrado" });
    }

    await conn.execute(
      `UPDATE \`${tablaFinal}\`
         SET numero = ?, tipo = ?, tamano = ?, peso = ?, descripcion = ?,
             fecha_llegada = ?, fecha_salida = ?, zona = ?
       WHERE id = ?`,
      [
        numero, tipo, tamano, peso, descripcion,
        toMySQLDate(fecha_llegada),
        toMySQLDate(fecha_salida),
        zona, id
      ]
    );
    await conn.end();

    await reordenarZona(tablaFinal);

    res.json({ message: "Contenedor actualizado correctamente" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al actualizar contenedor" });
  }
});

app.delete("/api/contenedores/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const tabla = req.query.tabla || "contenedores";

    const conn = await mysql.createConnection(dbConfig);
    const [row] = await conn.execute(`SELECT zona FROM \`${tabla}\` WHERE id = ?`, [id]);
    if (!row.length) {
      await conn.end();
      return res.status(404).json({ error: "Contenedor no encontrado" });
    }

    await conn.execute(`DELETE FROM \`${tabla}\` WHERE id = ?`, [id]);
    await conn.end();

    await reordenarZona(tabla);
    res.json({ message: "Contenedor eliminado y columna reordenada" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al eliminar contenedor" });
  }
});

app.post("/api/contenedores/reordenar", async (req, res) => {
  const { zona, tabla } = req.body;
  if (!zona || !tabla) return res.status(400).json({ error: "Zona y tabla requeridas" });

  await reordenarZona(tabla);
  res.json({ message: "Zona reordenada correctamente" });
});

// ============= AUTH + USUARIOS =============

// Login (sin devolver rol)
app.post("/api/login", async (req, res) => {
  const { usuario, contraseña } = req.body;
  if (!usuario || !contraseña) return res.status(400).json({ error: "Faltan campos" });

  try {
    const conn = await mysql.createConnection(dbConfig);
    const [rows] = await conn.execute("SELECT * FROM usuarios WHERE usuario = ?", [usuario]);
    await conn.end();

    if (rows.length === 0) return res.status(401).json({ error: "Usuario no encontrado" });

    const user = rows[0];
    const ok = await bcrypt.compare(contraseña, user.contraseña);
    if (!ok) return res.status(401).json({ error: "Contraseña incorrecta" });

    res.json({ message: "Inicio de sesión exitoso", usuario: user.usuario });
  } catch (error) {
    console.error("Error en login:", error);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.post("/api/logout", (_req, res) => {
  res.json({ message: "Logout ok" });
});

// Registro público (sin rol)
app.post("/api/registro", async (req, res) => {
  const { nombres, apellidos, usuario, contraseña } = req.body;
  if (!nombres || !apellidos || !usuario || !contraseña)
    return res.status(400).json({ error: "Todos los campos son obligatorios" });

  try {
    const conn = await mysql.createConnection(dbConfig);
    const [rows] = await conn.execute("SELECT 1 FROM usuarios WHERE usuario = ?", [usuario]);
    if (rows.length) {
      await conn.end();
      return res.status(400).json({ error: "El usuario ya existe" });
    }

    const hash = await bcrypt.hash(contraseña, 10);

    await conn.execute(
      "INSERT INTO usuarios (nombres, apellidos, usuario, contraseña) VALUES (?, ?, ?, ?)",
      [nombres, apellidos, usuario, hash]
    );

    await conn.end();
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Error al registrar el usuario" });
  }
});

// CRUD para el Dashboard (SIN rol)
app.get("/api/usuarios", async (_req, res) => {
  try {
    const conn = await mysql.createConnection(dbConfig);
    const [rows] = await conn.execute(
      "SELECT id, usuario, nombres, apellidos FROM usuarios ORDER BY id DESC"
    );
    await conn.end();
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al listar usuarios" });
  }
});

// Crear usuario desde dashboard
app.post("/api/usuarios", async (req, res) => {
  const { nombres, apellidos, usuario, contraseña } = req.body;
  if (!nombres || !apellidos || !usuario || !contraseña)
    return res.status(400).json({ error: "Todos los campos son obligatorios" });

  try {
    const conn = await mysql.createConnection(dbConfig);
    const [rows] = await conn.execute("SELECT 1 FROM usuarios WHERE usuario = ?", [usuario]);
    if (rows.length) {
      await conn.end();
      return res.status(400).json({ error: "El usuario ya existe" });
    }
    const hash = await bcrypt.hash(contraseña, 10);
    await conn.execute(
      "INSERT INTO usuarios (nombres, apellidos, usuario, contraseña) VALUES (?, ?, ?, ?)",
      [nombres, apellidos, usuario, hash]
    );
    await conn.end();
    res.status(201).json({ message: "Usuario creado" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Error al crear usuario" });
  }
});

// Eliminar usuario
app.delete("/api/usuarios/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const conn = await mysql.createConnection(dbConfig);
    const [ex] = await conn.execute("SELECT id FROM usuarios WHERE id = ?", [id]);
    if (!ex.length) {
      await conn.end();
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    await conn.execute("DELETE FROM usuarios WHERE id = ?", [id]);
    await conn.end();
    res.json({ message: "Usuario eliminado" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Error al eliminar usuario" });
  }
});

// Recuperación de contraseña
app.post("/api/recuperar", async (req, res) => {
  const { usuario, nombres, apellidos, nuevaContraseña } = req.body;
  if (!usuario || !nombres || !apellidos || !nuevaContraseña) {
    return res.status(400).json({ error: "Faltan campos" });
  }

  try {
    const conn = await mysql.createConnection(dbConfig);

    const [rows] = await conn.execute(
      `SELECT * FROM usuarios 
       WHERE LOWER(usuario) = LOWER(?) 
         AND LOWER(nombres) = LOWER(?) 
         AND LOWER(apellidos) = LOWER(?)`,
      [usuario.trim(), nombres.trim(), apellidos.trim()]
    );

    if (rows.length === 0) {
      await conn.end();
      return res.status(404).json({ error: "Datos incorrectos o no coinciden." });
    }

    const user = rows[0];

    const misma = await bcrypt.compare(nuevaContraseña, user.contraseña);
    if (misma) {
      await conn.end();
      return res.status(400).json({ error: "La nueva contraseña no puede ser igual a la anterior" });
    }

    const hashed = await bcrypt.hash(nuevaContraseña, 10);
    await conn.execute(
      "UPDATE usuarios SET contraseña = ? WHERE id = ?",
      [hashed, user.id]
    );

    await conn.end();
    return res.json({ success: true });
  } catch (error) {
    console.error("Error en recuperación:", error);
    return res.status(500).json({ error: "Error interno del servidor." });
  }
});

function startListening(port = DEFAULT_PORT, tries = 6) {
  const server = app.listen(port, () => {
    console.log(`Servidor corriendo en http://localhost:${port}`);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE" && tries > 0) {
      console.warn(`⚠️  Puerto ${port} ocupado. Probando ${port + 1}...`);
      startListening(port + 1, tries - 1);
    } else {
      console.error("No se pudo iniciar el servidor:", err);
      process.exit(1);
    }
  });
}
startListening();
