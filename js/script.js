// ====== DETECTAR ZONA SEGÚN EL TÍTULO ======
const tituloPagina = document.title.trim().toLowerCase();

let zona = (() => {
  if (tituloPagina.includes("zona normal")) return "contenedores";
  if (tituloPagina.includes("zona peligrosa")) return "peligroso";
  if (tituloPagina.includes("zona refrigeracion")) return "refrigeracion";
  if (tituloPagina.includes("zona vacio")) return "vacio";
  return "contenedores";
})();

// ====== REFERENCIAS UI ======
const modalAgregar = document.getElementById("modal-agregar");
const modalInfo = document.getElementById("modal-info");
const abrirModalBtn = document.getElementById("abrir-formulario");
const layoutGrid = document.getElementById("layoutGrid");
const btnPaginaAnterior = document.getElementById("prev-page");
const btnPaginaSiguiente = document.getElementById("next-page");

// ====== ESTADO ======
const columnasBase = ["A", "B", "C", "D", "E", "F", "G"];
let paginaActual = 0;
let contenedores = [];
let paginas = [];
let contenedorEnEdicion = null;
const contById = new Map();

// ====== UTILES ======
const is20 = (c) => String(c.tamano) === "20";
const is40 = (c) => String(c.tamano) === "40";
const cmpSalidaAsc = (a, b) => new Date(a.fecha_salida) - new Date(b.fecha_salida);

function getColorPorFecha(fechaSalida) {
  const salida = new Date(fechaSalida);
  const hoy = new Date();
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);

  if (salida.toDateString() === hoy.toDateString()) return "#cce5ff";
  if (salida.toDateString() === manana.toDateString()) return "#ffe5b4";

  if (zona === "peligroso") return "#f8d7da";
  if (zona === "refrigeracion") return "#d1f7ff";
  if (zona === "vacio") return "#f0f0f0";
  return "#d4edda";
}

function mostrarModalInfoById(id) {
  const c = contById.get(Number(id));
  if (!c) return;
  mostrarModalInfo(c);
}

// ====== ABRIR/CERRAR MODALES ======
abrirModalBtn.addEventListener("click", () => {
  contenedorEnEdicion = null;
  document.getElementById("modal-titulo").innerText = "Agregar Contenedor";
  document.getElementById("formulario-agregar").reset();
  document.getElementById("fecha-llegada").value = new Date().toISOString().split("T")[0];
  modalAgregar.style.display = "flex";
});

window.addEventListener("click", e => {
  if (e.target === modalAgregar) modalAgregar.style.display = "none";
  if (e.target === modalInfo) modalInfo.style.display = "none";
});

// ====== GUARDAR (AGREGAR / EDITAR) ======
document.getElementById("guardar-contenedor").addEventListener("click", async function () {
  const datos = {
    numero: document.getElementById("numero-contenedor").value,
    tamano: document.getElementById("tamano-contenedor").value,
    peso: document.getElementById("peso").value,
    descripcion: document.getElementById("descripcion-mercancia").value,
    zona: zona.charAt(0).toUpperCase() + zona.slice(1),
    fecha_llegada: document.getElementById("fecha-llegada").value,
    fecha_salida: document.getElementById("fecha-salida").value,
    tipo: zona.charAt(0).toUpperCase() + zona.slice(1),
    grupo: parseInt(document.getElementById("grupo")?.value) || 1,
    tabla: zona
  };

  const url = contenedorEnEdicion
    ? `http://localhost:3000/api/contenedores/${contenedorEnEdicion.id}`
    : "http://localhost:3000/api/contenedores";
  const method = contenedorEnEdicion ? "PUT" : "POST";

  const respuesta = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos)
  });

  const resultado = await respuesta.json();
  if (resultado.message) {
    modalAgregar.style.display = "none";
    modalInfo.style.display = "none";
    await cargarContenedores();
    alert(resultado.message);
  } else {
    alert("Error: " + (resultado.error || "Operación fallida"));
  }
});

// ====== CARGA Y ORGANIZACIÓN ======
async function cargarContenedores() {
  const res = await fetch(`http://localhost:3000/api/contenedores?tabla=${zona}`);
  const todos = await res.json();
  contenedores = todos;

  contById.clear();
  contenedores.forEach(c => contById.set(Number(c.id), c));

  organizarPaginas();
  renderizarPagina();
}

function organizarPaginas() {
  paginas = [
    columnasBase,
    columnasBase.map(l => l + "2"),
    columnasBase.map(l => l + "3"),
    columnasBase.map(l => l + "4")
  ];
}

// ====== RENDER ======
function renderizarPagina() {
  layoutGrid.innerHTML = "";

  const columnas = paginas[paginaActual] || columnasBase;

  // Encabezado
  const header = document.createElement("div");
  header.classList.add("layout-row");
  const emptyHeader = document.createElement("div");
  emptyHeader.classList.add("layout-row-label");
  header.appendChild(emptyHeader);

  for (let col of columnas) {
    const colLabel = document.createElement("div");
    colLabel.classList.add("layout-cell");
    colLabel.textContent = col;
    header.appendChild(colLabel);
  }
  layoutGrid.appendChild(header);

  // Filas 07 -> 01
  for (let fila = 7; fila >= 1; fila--) {
    const row = document.createElement("div");
    row.classList.add("layout-row");

    const label = document.createElement("div");
    label.classList.add("layout-row-label");
    label.textContent = `${String(fila).padStart(2, "0")}-`;
    row.appendChild(label);

    for (let col of columnas) {
      const cell = document.createElement("div");
      cell.classList.add("layout-cell");
      const codigo = col + String(fila).padStart(2, "0");
      let conts = contenedores.filter(c => c.codigo === codigo);

      // Ordenamos SIEMPRE por fecha de salida ASC (más pronto primero)
      if (conts.length > 1) conts = conts.sort(cmpSalidaAsc);

      // Visual base
      cell.style.backgroundColor = "";

      // 1 de 40 ocupa toda la celda
      if (conts.length === 1 && is40(conts[0])) {
        const cont = conts[0];
        const item = document.createElement("div");
        item.className = "cont-item cont-40";
        item.dataset.id = cont.id;
        Object.assign(item.style, {
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center"
        });
        item.textContent = cont.numero;
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          mostrarModalInfoById(cont.id);
        });

        cell.style.backgroundColor = getColorPorFecha(cont.fecha_salida);
        cell.appendChild(item);
      }

      // 1 de 20 ocupa media celda
      if (conts.length === 1 && is20(conts[0])) {
        const cont = conts[0];
        const item = document.createElement("div");
        item.className = "cont-item cont-20";
        item.dataset.id = cont.id;
        Object.assign(item.style, {
          height: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderTop: "1px solid #ccc",
          paddingTop: "5px"
        });
        item.textContent = cont.numero;
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          mostrarModalInfoById(cont.id);
        });

        cell.style.backgroundColor = getColorPorFecha(cont.fecha_salida);
        cell.appendChild(item);
      }

      // 2 de 20 comparten celda — top: más pronto, bottom: más tarde
      if (conts.length === 2 && conts.every(is20)) {
        const topC = conts[0];
        const botC = conts[1];

        const top = document.createElement("div");
        top.className = "cont-item cont-20";
        top.dataset.id = topC.id;
        Object.assign(top.style, {
          height: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          paddingBottom: "5px"
        });
        top.textContent = topC.numero;
        top.addEventListener("click", (e) => {
          e.stopPropagation();
          mostrarModalInfoById(topC.id);
        });

        const bottom = document.createElement("div");
        bottom.className = "cont-item cont-20";
        bottom.dataset.id = botC.id;
        Object.assign(bottom.style, {
          height: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderTop: "1px solid #ccc",
          paddingTop: "5px"
        });
        bottom.textContent = botC.numero;
        bottom.addEventListener("click", (e) => {
          e.stopPropagation();
          mostrarModalInfoById(botC.id);
        });

        cell.style.backgroundColor = getColorPorFecha(topC.fecha_salida);
        cell.appendChild(top);
        cell.appendChild(bottom);
      }

      row.appendChild(cell);
    }

    layoutGrid.appendChild(row);
  }
}

// ====== MODAL INFO ======
function mostrarModalInfo(c) {
  modalInfo.innerHTML = `
    <div class="modal-contenido">
      <span class="modal-cerrar" onclick="modalInfo.style.display='none'">&times;</span>
      <h2>Información del Contenedor</h2>
      <p><strong>Código:</strong> ${c.codigo}</p>
      <p><strong>Número:</strong> ${c.numero}</p>
      <p><strong>Tamaño:</strong> ${c.tamano}</p>
      <p><strong>Peso:</strong> ${c.peso}</p>
      <p><strong>Descripción:</strong> ${c.descripcion}</p>
      <p><strong>Llegada:</strong> ${new Date(c.fecha_llegada).toLocaleDateString()}</p>
      <p><strong>Salida:</strong> ${new Date(c.fecha_salida).toLocaleDateString()}</p>
      <div style="display:flex; justify-content:center; gap: 10px; margin-top: 20px;">
        <button onclick="editarContenedor(${c.id})" style="padding:8px 12px; background-color:#ba9d45; color:white; border:none; border-radius:5px;">✏️ Editar</button>
        <button onclick="eliminarContenedor(${c.id})" style="padding:8px 12px; background-color:#a94442; color:white; border:none; border-radius:5px;">🗑️ Eliminar</button>
      </div>
    </div>
  `;
  modalInfo.style.display = "flex";
}

// ====== EDITAR / ELIMINAR ======
function editarContenedor(id) {
  const c = contById.get(Number(id));
  if (!c) return;

  contenedorEnEdicion = c;

  document.getElementById("modal-titulo").innerText = "Editar Contenedor";
  document.getElementById("numero-contenedor").value = c.numero;
  document.getElementById("tamano-contenedor").value = c.tamano;
  document.getElementById("peso").value = c.peso;
  document.getElementById("descripcion-mercancia").value = c.descripcion;
  document.getElementById("fecha-llegada").value = c.fecha_llegada.split("T")[0];
  document.getElementById("fecha-salida").value = c.fecha_salida.split("T")[0];
  if (document.getElementById("grupo")) {
    document.getElementById("grupo").value = c.grupo || 1;
  }

  modalAgregar.style.display = "flex";
}

async function eliminarContenedor(id) {
  if (!confirm("¿Seguro que deseas eliminar este contenedor?")) return;
  const res = await fetch(`http://localhost:3000/api/contenedores/${id}?tabla=${zona}`, {
    method: "DELETE"
  });
  const data = await res.json();
  if (data.message) {
    modalInfo.style.display = "none";
    await cargarContenedores();
  } else {
    alert("Error: " + (data.error || "No se pudo eliminar"));
  }
}

// ====== PAGINACIÓN ======
btnPaginaAnterior?.addEventListener("click", () => {
  if (paginaActual > 0) {
    paginaActual--;
    renderizarPagina();
  }
});

btnPaginaSiguiente?.addEventListener("click", () => {
  if (paginaActual < paginas.length - 1) {
    paginaActual++;
    renderizarPagina();
  }
});

// ====== INICIO ======
window.addEventListener("DOMContentLoaded", cargarContenedores);

s