// js/zonas-buscador.js
(() => {
  const API = "http://localhost:3000";

  // Detecta la tabla por el atributo data-tabla o por nombre del archivo
  function detectTabla() {
    if (document.body.dataset.tabla) return document.body.dataset.tabla;
    const p = location.pathname.toLowerCase();
    if (p.includes("peligro")) return "peligroso";
    if (p.includes("refrig")) return "refrigeracion";
    if (p.includes("vacio")) return "vacio";
    return "contenedores";
  }
  const TABLA = detectTabla();

  const $ = (s, p=document) => p.querySelector(s);
  const input = $("#zona-q");
  const btnFind = $("#zona-find");
  const btnClear = $("#zona-clear");
  const box = $("#zona-results");
  const tbody = $("#zona-results tbody");
  if (!input || !btnFind || !btnClear || !box || !tbody) return;

  let DATA = [];
  let READY = false;

  const fmtDate = (d) => {
    if (!d) return "";
    const x = new Date(d);
    return isNaN(x) ? "" : x.toLocaleDateString("es-MX",{year:"numeric",month:"2-digit",day:"2-digit"});
  };

  function render(rows){
    tbody.innerHTML = "";
    if (!rows.length) { box.classList.remove("show"); return; }
    box.classList.add("show");
    for (const r of rows){
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="code">${r.codigo || ""}</td>
        <td>${r.numero || ""}</td>
        <td>${r.tipo || r.zona || ""}</td>
        <td>${fmtDate(r.fecha_llegada)}</td>
        <td>${fmtDate(r.fecha_salida)}</td>
        <td>
          <button class="btn-mini" data-goto="${r.codigo || ""}" data-num="${r.numero || ""}">
            Ver
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    }
  }

  // ---------- LOCALIZAR SLOT EN LA PÁGINA ACTUAL ----------
  function findSlotElOnCurrentPage(code, numero){
    if (!code && !numero) return null;

    // 1) Selectores directos comunes
    const trySelectors = [
      `[data-code="${code}"]`,
      `[data-codigo="${code}"]`,
      `[data-cod="${code}"]`,
      `#slot-${code}`
    ];
    for (const sel of trySelectors){
      if (!code) break;
      const el = document.querySelector(sel);
      if (el) return el.closest(".layout-cell") || el;
    }

    // 2) Cualquier dataset con el valor exacto (case-insensitive)
    const all = document.querySelectorAll(".layout-grid *");
    if (code){
      const up = code.toUpperCase();
      for (const el of all){
        const ds = el.dataset || {};
        for (const v of Object.values(ds)){
          if ((v||"").toString().toUpperCase() === up){
            return el.closest(".layout-cell") || el;
          }
        }
      }
    }

    // 3) Fallback por texto visible del NÚMERO
    if (numero){
      const cells = document.querySelectorAll(".layout-cell, .slot, .celda");
      for (const cell of cells){
        const t = (cell.textContent || "").replace(/\s+/g,' ').trim();
        if (t.includes(numero)) return cell;
      }
    }

    // 4) Fallback por texto visible del CÓDIGO
    if (code){
      const cells = document.querySelectorAll(".layout-cell, .slot, .celda");
      for (const cell of cells){
        const t = (cell.textContent || "").replace(/\s+/g,' ').trim();
        if (t === code || t.startsWith(code+" ") || t.includes(" "+code+" ") || t.endsWith(" "+code)) {
          return cell;
        }
      }
    }

    return null;
  }

  // ---------- PAGINACIÓN (recorrer páginas si el slot no está en la actual) ----------
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const gridKey = () => {
    const g = $("#layoutGrid");
    return g ? (g.textContent || "").length : 0;
  };

  async function goNextPage(){
    const btn = $("#next-page");
    if (!btn) return false;
    const prev = gridKey();
    btn.click();
    for (let i=0;i<20;i++){ await sleep(50); if (gridKey() !== prev) return true; }
    return true;
  }

  async function goPrevPage(){
    const btn = $("#prev-page");
    if (!btn) return false;
    const prev = gridKey();
    btn.click();
    for (let i=0;i<20;i++){ await sleep(50); if (gridKey() !== prev) return true; }
    return true;
  }

  async function findSlotAcrossPages(code, numero){
    let el = findSlotElOnCurrentPage(code, numero);
    if (el) return el;

    let stepsForward = 0;
    for (let i=0;i<15;i++){
      stepsForward++;
      await goNextPage();
      el = findSlotElOnCurrentPage(code, numero);
      if (el) return el;
    }

    for (let i=0;i<stepsForward;i++){ await goPrevPage(); }

    for (let i=0;i<15;i++){
      await goPrevPage();
      el = findSlotElOnCurrentPage(code, numero);
      if (el) return el;
    }

    await goNextPage();
    return null;
  }

  async function goToAndOpen(code, numero){
    const el = await findSlotAcrossPages(code, numero);
    if (!el) { alert(`No encontré en la malla el código ${code}.`); return; }
    el.classList.add("zona-hit");
    el.scrollIntoView({ behavior:"smooth", block:"center" });
    setTimeout(()=>el.classList.remove("zona-hit"), 2500);
    el.dispatchEvent(new MouseEvent('click', { bubbles:true })); // abre tu modal
  }

  // ---------- BÚSQUEDA ----------
  function doSearch(){
    if (!READY) { alert("Cargando datos… inténtalo en un momento."); return; }

    const q = input.value.trim().toLowerCase();
    const base = Array.isArray(DATA) ? DATA : [];

    // Si no hay query, mostramos todo (hasta 100)
    if (!q) { render(base.slice(0, 100)); return; }

    const rows = base.filter(x => {
      const code = (x.codigo || "").toLowerCase();
      const num  = (x.numero || "").toLowerCase();
      return code.includes(q) || num.includes(q);
    });

    if (!rows.length) alert("Sin coincidencias.");
    render(rows.slice(0, 100));
  }

  btnFind.addEventListener("click", () => doSearch());
  btnClear.addEventListener("click", () => {
    input.value = "";
    render([]);
    input.focus();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter"){ e.preventDefault(); doSearch(); }
  });

  tbody.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-goto]");
    if (!btn) return;
    const code = btn.dataset.goto || "";
    const num  = btn.dataset.num || "";
    await goToAndOpen(code, num);
  });

  // Cargar datos de la zona
  (async () => {
    try{
      const r = await fetch(`${API}/api/contenedores?tabla=${encodeURIComponent(TABLA)}`);
      if (!r.ok) throw new Error("No se pudo consultar la tabla");
      DATA = await r.json();
      READY = true;
      // Si quieres que muestre algo apenas cargue (sin esperar click):
      // render(DATA.slice(0, 50));
    }catch(err){
      console.error(err);
      READY = false;
      alert("No se pudo cargar la información de la zona.");
    }
  })();
})();
