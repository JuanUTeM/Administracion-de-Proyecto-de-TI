// /js/usuarios.js
(() => {
  const API_BASE = "http://localhost:3000"; // ajusta si tu Node usa otro puerto
  const api = (p) => `${API_BASE}${p}`;

  // Selectores: ajusta a tus IDs/clases reales si difieren
  const $ = (q) => document.querySelector(q);
  const $tbody = $("#tabla-usuarios-body") || document.querySelector("tbody"); // cuerpo de la tabla
  const $btnRecargar = $("#btn-recargar-usuarios") || document.querySelector("[data-recargar-usuarios]");

  // Form "Nuevo usuario"
  const $fNombres = $("#nuevo-nombres") || document.querySelector('input[name="nombres"]');
  const $fApellidos = $("#nuevo-apellidos") || document.querySelector('input[name="apellidos"]');
  const $fUsuario = $("#nuevo-usuario") || document.querySelector('input[name="usuario"]');
  const $fPass = $("#nuevo-password") || document.querySelector('input[name="password"]');
  const $fRol = $("#nuevo-rol") || document.querySelector('select[name="rol"]');
  const $btnAgregar = $("#btn-agregar-usuario") || document.querySelector('[data-agregar-usuario]');

  async function cargarUsuarios() {
    try {
      const r = await fetch(api("/api/usuarios"));
      if (!r.ok) throw new Error(`GET /api/usuarios ${r.status}`);
      const data = await r.json();
      pintarTabla(data);
    } catch (e) {
      console.error(e);
      if ($tbody) $tbody.innerHTML = `
        <tr><td colspan="5">No se pudieron listar usuarios.<br>${e.message}</td></tr>`;
    }
  }

  function pintarTabla(users) {
    if (!$tbody) return;
    if (!users.length) {
      $tbody.innerHTML = `<tr><td colspan="5">Sin datos. Da de alta o recarga.</td></tr>`;
      return;
    }
    const opts = `
      <option value="capturista">Capturista</option>
      <option value="supervisor">Supervisor</option>
      <option value="admin">Admin</option>
    `;
    $tbody.innerHTML = users.map(u => `
      <tr data-id="${u.id}">
        <td>${u.id}</td>
        <td>${u.usuario}</td>
        <td>${u.nombres} ${u.apellidos}</td>
        <td>
          <select class="sel-rol">
            ${opts.replace(`value="${u.rol}"`, `value="${u.rol}" selected`)}
          </select>
        </td>
        <td class="flex gap-2">
          <button class="btn-guardar-rol">Guardar</button>
          <button class="btn-eliminar">Eliminar</button>
        </td>
      </tr>
    `).join("");
  }

  async function crearUsuarioDesdeDashboard() {
    const payload = {
      nombres: ($fNombres?.value || "").trim(),
      apellidos: ($fApellidos?.value || "").trim(),
      usuario: ($fUsuario?.value || "").trim(),
      contraseña: $fPass?.value || "",
      rol: $fRol?.value || "capturista", // aquí tú eliges
    };
    if (!payload.nombres || !payload.apellidos || !payload.usuario || !payload.contraseña) {
      alert("Completa todos los campos.");
      return;
    }
    try {
      const r = await fetch(api("/api/usuarios"), {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload)
      });
      const txt = await r.text();
      if (!r.ok) throw new Error(txt);
      // limpia y recarga
      if ($fNombres) $fNombres.value = "";
      if ($fApellidos) $fApellidos.value = "";
      if ($fUsuario) $fUsuario.value = "";
      if ($fPass) $fPass.value = "";
      if ($fRol) $fRol.value = "capturista";
      await cargarUsuarios();
    } catch (e) {
      console.error(e);
      alert("Error al crear usuario: " + e.message);
    }
  }

  async function guardarRol(id, nuevoRol) {
    try {
      const r = await fetch(api(`/api/usuarios/${id}`), {
        method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ rol: nuevoRol })
      });
      const txt = await r.text();
      if (!r.ok) throw new Error(txt);
      alert("Rol actualizado");
    } catch (e) {
      console.error(e);
      alert("Error al actualizar rol: " + e.message);
    }
  }

  async function eliminarUsuario(id) {
    if (!confirm("¿Eliminar usuario?")) return;
    try {
      const r = await fetch(api(`/api/usuarios/${id}`), { method: "DELETE" });
      const txt = await r.text();
      if (!r.ok) throw new Error(txt);
      await cargarUsuarios();
    } catch (e) {
      console.error(e);
      alert("Error al eliminar usuario: " + e.message);
    }
  }

  // Eventos
  $btnRecargar?.addEventListener("click", cargarUsuarios);
  $btnAgregar?.addEventListener("click", crearUsuarioDesdeDashboard);
  $tbody?.addEventListener("click", (ev) => {
    const tr = ev.target.closest("tr[data-id]");
    if (!tr) return;
    const id = tr.getAttribute("data-id");
    if (ev.target.classList.contains("btn-guardar-rol")) {
      const sel = tr.querySelector(".sel-rol");
      guardarRol(id, sel.value);
    } else if (ev.target.classList.contains("btn-eliminar")) {
      eliminarUsuario(id);
    }
  });

  // Init
  cargarUsuarios();
})();
