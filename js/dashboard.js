// ==================== CONFIG / API ====================

const API = "http://localhost:3000";
const TABLAS = ["contenedores", "peligroso", "refrigeracion", "vacio"];
const CHECKOUT_TABLE = "checkout";
const CHECKOUT_LOCAL_KEY = "infomatrix_checkout_fallback";

// --- ROLES solo visuales (localStorage) ---
const ROLES_KEY = "infomatrix_roles_visual"; // { [usuario]: "capturista" | "supervisor" | "admin" }
const ROLES = [
  { val: "capturista", label: "Capturista" },
  { val: "supervisor", label: "Supervisor" },
  { val: "admin",      label: "Admin" }
];

// ==================== HELPERS ====================

const $ = (s, p=document)=>p.querySelector(s);
const $$ = (s, p=document)=>[...p.querySelectorAll(s)];
const fmt = n => Number(n||0).toLocaleString("es-MX");
const money = n => `$${fmt(Math.round(n))}`;
const toISO = d => (d ? new Date(d) : null);
const fmtDate = d => {
  const dt = toISO(d);
  return dt && !isNaN(dt) ? dt.toLocaleDateString("es-MX",{year:"numeric",month:"2-digit",day:"2-digit"}) : "";
};
const safeNum = (v) => {
  const n = typeof v === "string" ? parseFloat(v.replace(',', '.')) : Number(v);
  return Number.isFinite(n) ? n : null;
};
const ceilDays = (from, to) => {
  const a = toISO(from), b = toISO(to);
  if(!a || !b || isNaN(a) || isNaN(b)) return 0;
  const ms = 1000*60*60*24;
  return Math.max(0, Math.ceil((b - a)/ms));
};
const diffDays = (fin, ini, min1=true)=> {
  const d = ceilDays(ini, fin);
  return min1 ? Math.max(1,d) : Math.max(0,d);
};
function toast(msg, ok=true){
  const t=$("#toast"); if(!t) return;
  t.textContent=msg; t.style.background=ok?"#2b2618":"#8a1c1c";
  t.hidden=false; requestAnimationFrame(()=>t.classList.add("show"));
  setTimeout(()=>t.classList.remove("show"),2200);
}

// --- helpers roles (solo visuales) ---
function loadRolesMap(){
  try { return JSON.parse(localStorage.getItem(ROLES_KEY)||"{}") || {}; }
  catch { return {}; }
}
function saveRolesMap(map){
  localStorage.setItem(ROLES_KEY, JSON.stringify(map||{}));
}
function getRoleOf(usuario){
  const map = loadRolesMap();
  return map[usuario] || "capturista";  // default visual
}
function setRoleOf(usuario, rol){
  const map = loadRolesMap();
  map[usuario] = rol;
  saveRolesMap(map);
}

// ==================== LOGOUT ====================

const LOGIN_URL =
  location.pathname.includes('/INFOMATRIX/')
    ? '/INFOMATRIX/html/login.html'
    : '/login.html';

function clearAllCookies() {
  document.cookie.split(';').forEach(c => {
    const name = c.split('=')[0].trim();
    if (!name) return;
    document.cookie = `${name}=; Max-Age=0; path=/`;
    document.cookie = `${name}=; Max-Age=0; path=/INFOMATRIX`;
  });
}

$("#btn-logout")?.addEventListener("click", async (e) => {
  e.preventDefault();
  try { await fetch(`${API}/api/logout`, { method: "POST", credentials: "include" }); } catch (_) {}
  try { localStorage.clear(); sessionStorage.clear(); } catch (_) {}
  clearAllCookies();
  window.location.replace(LOGIN_URL);
});

// ==================== SPA NAV ====================

$$(".nav-link").forEach(b=>b.addEventListener("click",()=>{
  $$(".nav-link").forEach(x=>x.classList.remove("active"));
  b.classList.add("active");
  const id=b.dataset.section;
  $$(".section").forEach(s=>s.classList.remove("visible"));
  $("#"+id)?.classList.add("visible");
}));

// ==================== CONTENEDORES ====================

let CONTENEDORES=[];

async function fetchTabla(tabla){
  const r = await fetch(`${API}/api/contenedores?tabla=${encodeURIComponent(tabla)}`);
  if(!r.ok) throw new Error(`GET /api/contenedores?tabla=${tabla}`);
  const data = await r.json();
  return data.map(row => ({ ...row, __tabla: tabla }));
}

async function cargarContenedores(){
  try{
    const results = await Promise.allSettled(TABLAS.map(fetchTabla));
    const merged = [];
    const fallidas = [];
    results.forEach((res, i) => {
      if(res.status === "fulfilled") merged.push(...res.value);
      else fallidas.push(TABLAS[i]);
    });
    CONTENEDORES = merged;

    renderContenedores(CONTENEDORES);
    renderCobros();
    llenarSelectPenal();
    updatePenPlanificada();
    autoDetectPenaltyType();
    renderPenalizaciones();
    drawCharts();
    cargarCheckout();

    if (fallidas.length) toast(`No se cargaron: ${fallidas.join(", ")}`, false);
  }catch(e){
    console.error(e);
    $("#vacio-contenedores").hidden=false;
    toast("Error cargando contenedores", false);
  }
}

function renderContenedores(data){
  const tb=$("#tabla-contenedores tbody"); if(!tb) return;
  tb.innerHTML="";
  if(!data||!data.length){ $("#vacio-contenedores").hidden=false; return; }
  $("#vacio-contenedores").hidden=true;

  for(const c of data){
    const pesoVal = safeNum(c.peso);
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${c.codigo??""}</td>
      <td>${c.numero??""}</td>
      <td>${c.tipo??(c.zona??"")}</td>
      <td class="num">${c.tamano??""}</td>
      <td class="num">${pesoVal===null ? "—" : fmt(pesoVal)}</td>
      <td>${c.descripcion??""}</td>
      <td>${fmtDate(c.fecha_llegada)}</td>
      <td>${fmtDate(c.fecha_salida)}</td>`;
    tb.appendChild(tr);
  }
}

// Buscar
$("#buscar-contenedor")?.addEventListener("input",(e)=>{
  const q=e.target.value.toLowerCase().trim();
  const f=CONTENEDORES.filter(c=>[c.codigo,c.numero,c.tipo,c.tamano,c.descripcion,c.zona,c.__tabla]
    .filter(Boolean).join(" ").toLowerCase().includes(q));
  renderContenedores(f);
});
$("#btn-recargar")?.addEventListener("click",cargarContenedores);

// ==================== COBROS ====================

function minOneDay(){ return $("#min1dia") ? $("#min1dia").checked : true; }

function renderCobros(){
  const tb=$("#tabla-cobros tbody"); if(!tb) return;
  tb.innerHTML="";
  if(!CONTENEDORES.length){ $("#vacio-cobros").hidden=false; $("#total-general").textContent="$0"; return; }
  $("#vacio-cobros").hidden=true;

  const costo=Number($("#costo-dia")?.value||0);
  let totalG=0;

  for(const c of CONTENEDORES){
    const dias=diffDays(c.fecha_salida,c.fecha_llegada,minOneDay());
    const total=dias*costo; totalG+=total;
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td>${c.numero??""}</td>
      <td>${fmtDate(c.fecha_llegada)}</td>
      <td>${fmtDate(c.fecha_salida)}</td>
      <td class="num">${dias}</td>
      <td class="num">${money(total)}</td>
      <td class="num">
        <button class="btn btn-success btn-cobrar"
          data-id="${c.id}" data-tabla="${c.__tabla}" data-num="${c.numero}">
          Cobrar
        </button>
      </td>`;
    tb.appendChild(tr);
  }
  $("#total-general").textContent=money(totalG);
}
$("#aplicar-costo")?.addEventListener("click",renderCobros);
$("#costo-dia")?.addEventListener("keydown",e=>e.key==="Enter"&&renderCobros());
$("#min1dia")?.addEventListener("change",renderCobros);

// Click cobrar
$("#tabla-cobros")?.addEventListener("click",(e)=>{
  const btn=e.target.closest(".btn-cobrar"); if(!btn) return;
  const id=Number(btn.dataset.id);
  const tabla=btn.dataset.tabla;
  const c = CONTENEDORES.find(x=>x.id===id && x.__tabla===tabla);
  if(!c){ toast("No se pudo localizar el contenedor", false); return; }
  abrirModalCobro(c);
});

// ==================== GRÁFICAS (Chart.js) ====================

let charts = { tipo:null, peso:null, dias:null };

function toTons(v){
  if (v == null) return null;
  const s = String(v).toLowerCase();
  const n = safeNum(v);
  if (n == null) return null;
  if (s.includes("tonel")) return n;
  if (s.includes("kg")) return n/1000;
  return n > 1000 ? n/1000 : n;
}
function aggPorTipo(data){
  const map = new Map();
  for(const c of data){
    const key = (c.tipo || c.zona || c.__tabla || "Desconocido").toString().trim();
    map.set(key, (map.get(key)||0)+1);
  }
  const labels = [...map.keys()];
  const values = labels.map(l=>map.get(l));
  return { labels, values };
}
function aggPorPeso(data){
  const bins = [
    {label:"0–10 t", min:0,  max:10},
    {label:"10–20 t",min:10, max:20},
    {label:"20–30 t",min:20, max:30},
    {label:"30–40 t",min:30, max:40},
    {label:"40+ t", min:40, max:Infinity},
  ];
  const cnt = Array(bins.length).fill(0);
  for(const c of data){
    const t = toTons(c.peso);
    if(t==null) continue;
    const i = bins.findIndex(b => t>=b.min && t<b.max);
    if(i>=0) cnt[i] += 1;
  }
  return { labels: bins.map(b=>b.label), values: cnt };
}
function aggPorDias(data){
  const bins = [
    {label:"1–3",   min:1,  max:3},
    {label:"4–7",   min:4,  max:7},
    {label:"8–15",  min:8,  max:15},
    {label:"16–23", min:16, max:23},
    {label:"24–31", min:24, max:31},
    {label:"32+",   min:32, max:Infinity},
  ];
  const cnt = Array(bins.length).fill(0);
  for(const c of data){
    const d = ceilDays(c.fecha_llegada, c.fecha_salida);
    const i = bins.findIndex(b => d>=b.min && d<=b.max);
    if(i>=0) cnt[i] += 1;
  }
  return { labels: bins.map(b=>b.label), values: cnt };
}
function makeBarConfig(labels, values, title){
  return {
    type: 'bar',
    data: { labels, datasets: [{ label: title, data: values, borderWidth:1 }] },
    options: {
      responsive: true,
      plugins: { legend: { display: false }, tooltip: { mode:'index', intersect:false } },
      scales: { y: { beginAtZero: true, ticks: { precision:0 } } }
    }
  };
}
function createOrUpdateChart(canvasId, key, cfg){
  const ctx = document.getElementById(canvasId);
  if (!ctx || typeof Chart === "undefined") return;
  if (charts[key]) { charts[key].destroy(); charts[key] = null; }
  charts[key] = new Chart(ctx, cfg);
}
function drawCharts(){
  if (!Array.isArray(CONTENEDORES) || !CONTENEDORES.length) return;
  const t = aggPorTipo(CONTENEDORES);
  createOrUpdateChart("chart-tipo", "tipo", makeBarConfig(t.labels, t.values, "Contenedores por tipo"));
  const p = aggPorPeso(CONTENEDORES);
  createOrUpdateChart("chart-peso", "peso", makeBarConfig(p.labels, p.values, "Contenedores por peso (t)"));
  const d = aggPorDias(CONTENEDORES);
  createOrUpdateChart("chart-dias", "dias", makeBarConfig(d.labels, d.values, "Contenedores por días de estancia"));
}

// ==================== PENALIZACIONES ====================

const PEN_KEY = "infomatrix_penalizaciones";
let PENALIZACIONES = [];

function llenarSelectPenal(){
  const sel = $("#pen-numero");
  if(!sel) return;
  const numeros = [...new Set(CONTENEDORES.map(c=>c.numero).filter(Boolean))].sort();
  sel.innerHTML = '<option value="">Selecciona contenedor…</option>' +
    numeros.map(n=>`<option value="${n}">${n}</option>`).join("");
  if (!sel.value && numeros.length) sel.value = numeros[0];
}

function getContenedorByNumero(num){
  return CONTENEDORES.find(c=>String(c.numero)===String(num)) || null;
}

function updatePenPlanificada(){
  const num = $("#pen-numero")?.value;
  const c = getContenedorByNumero(num);
  const planInput = $("#pen-fecha-plan");
  if (!planInput) return;
  if (c?.fecha_salida) {
    planInput.value = fmtDate(c.fecha_salida);
    planInput.dataset.iso = c.fecha_salida;
  } else {
    planInput.value = "";
    delete planInput.dataset.iso;
  }
}

function toggleTypeFields(type){
  const sel = $("#pen-tipo");
  const multa = $("#pen-multa");
  const tarifa = $("#pen-tarifa");
  if (!sel || !multa || !tarifa) return;

  sel.disabled = true;
  if(type === "early"){
    sel.value = "early";
    multa.style.display = "";
    tarifa.style.display = "none";
    multa.required = true;
    tarifa.required = false;
  }else if(type === "late"){
    sel.value = "late";
    multa.style.display = "none";
    tarifa.style.display = "";
    multa.required = false;
    tarifa.required = true;
  }else{
    multa.style.display = "none";
    tarifa.style.display = "none";
    multa.required = false;
    tarifa.required = false;
    sel.disabled = true;
  }
}

function autoDetectPenaltyType(){
  const planISO = $("#pen-fecha-plan")?.dataset?.iso;
  const real = $("#pen-fecha-real")?.value;
  if(!planISO || !real){ 
    const sel = $("#pen-tipo"); if (sel) sel.disabled = false;
    return;
  }
  const plan = new Date(planISO);
  const realD = new Date(real);
  if (isNaN(plan) || isNaN(realD)) return;

  if (realD < plan) toggleTypeFields("early");
  else if (realD > plan) toggleTypeFields("late");
  else {
    toggleTypeFields("none");
    $("#pen-dias") && ($("#pen-dias").value = "0");
    $("#pen-total") && ($("#pen-total").value = money(0));
  }
}

function calcularPenalizacion(){
  const tipo = $("#pen-tipo")?.value;
  const num  = $("#pen-numero")?.value;
  const c    = getContenedorByNumero(num);
  if(!c){ toast("Selecciona un contenedor", false); return null; }

  const plan = c.fecha_salida;
  const real = $("#pen-fecha-real")?.value;
  if(!real){ toast("Indica la fecha real de retiro", false); return null; }

  let dias = 0, total = 0, tarifaOMulta = 0;

  if(tipo==="early"){
    const d = ceilDays(real, plan);
    dias = Math.max(0, d);
    tarifaOMulta = Number($("#pen-multa")?.value||0);
    total = dias > 0 ? tarifaOMulta : 0;
  }else if(tipo==="late"){
    const d = ceilDays(plan, real);
    dias = Math.max(0, d);
    tarifaOMulta = Number($("#pen-tarifa")?.value||0);
    total = dias * tarifaOMulta;
  }else{
    dias = 0; total = 0; tarifaOMulta = 0;
  }

  $("#pen-dias") && ($("#pen-dias").value  = dias);
  $("#pen-total") && ($("#pen-total").value = money(total));
  return { tipo, numero: num, plan, real, dias, tarifaOMulta, total };
}

function renderPenalizaciones(){
  try{ PENALIZACIONES = JSON.parse(localStorage.getItem(PEN_KEY) || "[]"); }catch{ PENALIZACIONES = []; }

  const tb = $("#tabla-penalizaciones tbody"); if(!tb) return;
  tb.innerHTML = "";
  let suma = 0;

  $("#vacio-penal") && ($("#vacio-penal").hidden = !!PENALIZACIONES.length);

  for(const p of PENALIZACIONES){
    suma += Number(p.total)||0;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${p.numero}</td>
      <td>${p.tipo==="early"?"Salida anticipada":"Retraso"}</td>
      <td>${fmtDate(p.plan)}</td>
      <td>${fmtDate(p.real)}</td>
      <td class="num">${p.dias}</td>
      <td class="num">${money(p.tarifaOMulta)}</td>
      <td class="num">${money(p.total)}</td>
      <td>${p.descripcion||""}</td>
      <td><button class="btn" data-del="${p.id}">Eliminar</button></td>
    `;
    tb.appendChild(tr);
  }
  $("#pen-total-general") && ($("#pen-total-general").textContent = money(suma));
}

// Eventos UI penalizaciones
$("#pen-numero")?.addEventListener("change", ()=>{
  updatePenPlanificada();
  autoDetectPenaltyType();
});
$("#pen-fecha-real")?.addEventListener("change", ()=>{
  autoDetectPenaltyType();
  calcularPenalizacion();
});
$("#pen-tipo")?.addEventListener("change", ()=>{
  const t = $("#pen-tipo").value;
  toggleTypeFields(t);
  calcularPenalizacion();
});
$("#pen-multa")?.addEventListener("input", calcularPenalizacion);
$("#pen-tarifa")?.addEventListener("input", calcularPenalizacion);
$("#pen-calcular")?.addEventListener("click", calcularPenalizacion);

$("#form-penal")?.addEventListener("submit", (e)=>{
  e.preventDefault();
  const calc = calcularPenalizacion();
  if(!calc) return;

  const num = $("#pen-numero")?.value;
  const c   = getContenedorByNumero(num);
  if(!c){ toast("Selecciona un contenedor válido", false); return; }

  const desc = $("#pen-descripcion")?.value.trim();

  const reg = {
    id: crypto?.randomUUID?.() || String(Date.now())+"-"+Math.random().toString(36).slice(2),
    numero: calc.numero,
    tipo: calc.tipo,
    plan: calc.plan,
    real: calc.real,
    dias: calc.dias,
    tarifaOMulta: calc.tarifaOMulta,
    total: calc.total,
    descripcion: desc
  };

  const list = JSON.parse(localStorage.getItem(PEN_KEY) || "[]");
  list.push(reg);
  localStorage.setItem(PEN_KEY, JSON.stringify(list));

  $("#pen-total") && ($("#pen-total").value = money(0));
  $("#pen-dias") && ($("#pen-dias").value  = "0");
  $("#pen-descripcion") && ($("#pen-descripcion").value = "");

  renderPenalizaciones();
  toast("Penalización registrada");
});

$("#tabla-penalizaciones")?.addEventListener("click",(e)=>{
  const id = e.target.dataset?.del;
  if(!id) return;
  const list = JSON.parse(localStorage.getItem(PEN_KEY) || "[]");
  const next = list.filter(x=>x.id!==id);
  localStorage.setItem(PEN_KEY, JSON.stringify(next));
  renderPenalizaciones();
  toast("Penalización eliminada");
});

// ==================== CHECKOUT ====================

async function cargarCheckout(){
  let serverRows = [];
  try{
    const r = await fetch(`${API}/api/contenedores?tabla=${encodeURIComponent(CHECKOUT_TABLE)}`);
    if(!r.ok) throw new Error("no table");
    serverRows = await r.json();
  }catch{}

  const local = JSON.parse(localStorage.getItem(CHECKOUT_LOCAL_KEY) || "[]");

  const key = (x) => `${x.numero||""}|${x.fecha_salida||""}|${x.codigo||""}`;
  const map = new Map();
  for(const row of [...serverRows, ...local]) map.set(key(row), row);
  renderCheckout([...map.values()]);
}
$("#recargar-checkout")?.addEventListener("click", cargarCheckout);

function renderCheckout(data){
  const tb = $("#tabla-checkout tbody"); if(!tb) return;
  tb.innerHTML="";
  const empty = $("#vacio-checkout");
  if(empty) empty.hidden = !!(data?.length);
  if(!data?.length) return;

  for(const c of data){
    const total = c.total_cobro ?? 0;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${c.codigo??""}</td>
      <td>${c.numero??""}</td>
      <td>${c.tipo??c.zona??""}</td>
      <td>${fmtDate(c.fecha_llegada)}</td>
      <td>${fmtDate(c.fecha_salida)}</td>
      <td class="num">${money(total)}</td>
      <td>${fmtDate(c.fecha_cobro) || ""}</td>`;
    tb.appendChild(tr);
  }
}

// ==================== MODAL COBRO ====================

let COBRO_ACTUAL = null;

function abrirModalCobro(cont){
  COBRO_ACTUAL = cont;

  const costoDia = Number($("#costo-dia")?.value || 0);
  const dias = diffDays(cont.fecha_salida, cont.fecha_llegada, minOneDay());
  const totalEstancia = dias * costoDia;

  const penAll = JSON.parse(localStorage.getItem(PEN_KEY) || "[]");
  const pens = penAll.filter(p => String(p.numero) === String(cont.numero));
  const totalPen = pens.reduce((s,p)=>s + Number(p.total||0), 0);

  const total = totalEstancia + totalPen;

  const body = $("#mc-body"); if(!body) return;
  body.innerHTML = `
    <div class="mc-row"><span><b>Número</b></span><span>${cont.numero} <span class="badge">${cont.__tabla}</span></span></div>
    <div class="mc-row"><span>Ingreso</span><span>${fmtDate(cont.fecha_llegada)}</span></div>
    <div class="mc-row"><span>Salida planificada</span><span>${fmtDate(cont.fecha_salida)}</span></div>
    <div class="mc-row"><span>Días (x ${fmt(costoDia)})</span><span><b>${dias}</b> → ${money(totalEstancia)}</span></div>
    <div class="mc-row"><span>Penalizaciones</span><span>${money(totalPen)}</span></div>
    ${pens.length ? `
      <div>
        <ul class="mc-list">
          ${pens.map(p=>`<li>${p.tipo==="early"?"Salida anticipada":"Retraso"} — ${p.dias} días — ${money(p.total)}</li>`).join("")}
        </ul>
      </div>
    ` : ""}
    <div class="mc-total"><span>Total a pagar</span><span>${money(total)}</span></div>
  `;
  abrirModal(true);
}

function abrirModal(show){
  const m=$("#modal-cobro"); if(!m) return;
  m.classList.toggle("hidden", !show);
}
$("#mc-close")?.addEventListener("click", ()=>abrirModal(false));
$("#mc-cancel")?.addEventListener("click", ()=>abrirModal(false));
$("#modal-cobro")?.addEventListener("click",(e)=>{ if(e.target.id==="modal-cobro") abrirModal(false); });

$("#mc-confirm")?.addEventListener("click", async ()=>{
  if(!COBRO_ACTUAL) return;

  const c = COBRO_ACTUAL;
  const costoDia = Number($("#costo-dia")?.value || 0);
  const dias = diffDays(c.fecha_salida, c.fecha_llegada, minOneDay());
  const totalEstancia = dias * costoDia;

  const penAll = JSON.parse(localStorage.getItem(PEN_KEY) || "[]");
  const pens = penAll.filter(p => String(p.numero) === String(c.numero));
  const totalPen = pens.reduce((s,p)=>s + Number(p.total||0), 0);
  const total = totalEstancia + totalPen;

  const payloadCheckout = {
    codigo: c.codigo,
    numero: c.numero,
    tipo: c.tipo,
    tamano: c.tamano,
    peso: c.peso,
    descripcion: (c.descripcion || "") + ` | Cobro total: ${total}`,
    fecha_llegada: c.fecha_llegada,
    fecha_salida: c.fecha_salida,
    zona: c.zona,
    posicion: 'liberado',
    total_cobro: total,
    fecha_cobro: new Date().toISOString()
  };

  let guardadoEnDB = false;
  let errorMsg = "";
  try{
    const r = await fetch(`${API}/api/contenedores`, {
      method: "POST",
      headers: { "Content-Type":"application/json" },
      body: JSON.stringify({ ...payloadCheckout, tabla: CHECKOUT_TABLE })
    });
    guardadoEnDB = r.ok;
    if(!r.ok){
      try{
        const err = await r.json();
        errorMsg = err?.error || JSON.stringify(err);
      }catch{
        errorMsg = await r.text();
      }
    }
  }catch(e){ errorMsg = e.message; }

  if(!guardadoEnDB){
    const list = JSON.parse(localStorage.getItem(CHECKOUT_LOCAL_KEY) || "[]");
    list.push(payloadCheckout);
    localStorage.setItem(CHECKOUT_LOCAL_KEY, JSON.stringify(list));
    console.warn("Checkout guardado en fallback local. Motivo:", errorMsg);
  }

  try{
    const rDel = await fetch(`${API}/api/contenedores/${c.id}?tabla=${encodeURIComponent(c.__tabla)}`, { method: "DELETE" });
    if(!rDel.ok) throw new Error("No se pudo liberar el espacio");
  }catch(err){
    toast(err.message || "Error al liberar espacio", false);
    return;
  }

  const remaining = penAll.filter(p => String(p.numero) !== String(c.numero));
  localStorage.setItem(PEN_KEY, JSON.stringify(remaining));

  abrirModal(false);
  toast(guardadoEnDB ? "Cobro registrado y espacio liberado" : "Cobro (fallback local) y espacio liberado", guardadoEnDB);
  renderPenalizaciones();
  cargarContenedores();
});

// ==================== USUARIOS (ROL SOLO VISUAL) ====================

// Pinta el <select> de rol solo visual
function renderRoleSelect(usuario){
  const current = getRoleOf(usuario);
  const opts = ROLES.map(r => `<option value="${r.val}" ${r.val===current?"selected":""}>${r.label}</option>`).join("");
  return `<select class="rol-visual" data-usuario="${usuario}">${opts}</select>`;
}

async function listarUsuarios(){
  const tb=$("#tabla-usuarios tbody"); if(!tb) return;
  tb.innerHTML=""; $("#vacio-usuarios") && ($("#vacio-usuarios").hidden=true);
  try{
    const r=await fetch(`${API}/api/usuarios`);
    if(!r.ok) throw new Error("GET /api/usuarios no disponible");
    const users=await r.json();
    if(!users.length){ $("#vacio-usuarios") && ($("#vacio-usuarios").hidden=false); return; }
    for(const u of users){
      const tr=document.createElement("tr");
      tr.innerHTML=`
        <td>${u.id??""}</td>
        <td>${u.usuario??""}</td>
        <td>${[u.nombres,u.apellidos].filter(Boolean).join(" ")}</td>
        <td>${renderRoleSelect(u.usuario)}</td>
        <td><button class="btn" data-del="${u.id}">Eliminar</button></td>`;
      tb.appendChild(tr);
    }
  }catch(e){
    const v=$("#vacio-usuarios");
    if (v) { v.hidden=false; v.innerHTML=`No se pudieron listar usuarios.<br><small>${e.message}</small>`; }
  }
}
$("#recargar-usuarios")?.addEventListener("click",listarUsuarios);

// Alta desde Dashboard → sigue usando /api/registro (BD SIN rol)
// Pero guardamos SOLO VISUALMENTE el rol elegido en el select del formulario.
$("#form-usuario")?.addEventListener("submit",async e=>{
  e.preventDefault();
  const nombres=$("#u-nombres")?.value.trim();
  const apellidos=$("#u-apellidos")?.value.trim();
  const usuario=$("#u-usuario")?.value.trim();
  const contraseña=$("#u-pass")?.value;
  const rolVisual=$("#u-rol")?.value || "capturista"; // solo visual

  if(!nombres||!apellidos||!usuario||!contraseña){ toast("Completa todos los campos",false); return; }

  try{
    const r=await fetch(`${API}/api/registro`,{
      method:"POST",
      headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({ nombres, apellidos, usuario, contraseña })
    });
    const data = await r.json();
    if(!r.ok || data?.error) throw new Error(data.error || "Error al registrar");

    // Guardamos el rol de forma local (solo visual)
    setRoleOf(usuario, rolVisual);

    toast("Usuario agregado");
    listarUsuarios();
    e.target.reset();
  }catch(err){ toast(err.message,false); }
});

// Cambiar rol visual desde la tabla
$("#tabla-usuarios")?.addEventListener("change",(e)=>{
  const sel = e.target;
  if(!sel.matches("select.rol-visual")) return;
  const usuario = sel.dataset.usuario;
  const rol = sel.value;
  setRoleOf(usuario, rol); // solo localStorage
  toast("Rol actualizado");
});

// Eliminar usuario (BD)
$("#tabla-usuarios")?.addEventListener("click",async e=>{
  const id=e.target.dataset?.del; if(!id) return;
  if(!confirm("¿Eliminar usuario?")) return;
  try{
    const r=await fetch(`${API}/api/usuarios/${id}`,{ method:"DELETE" });
    const txt = await r.text();
    if(!r.ok) throw new Error(txt || "No se pudo eliminar");
    toast("Usuario eliminado"); listarUsuarios();
  }catch(err){ toast(err.message,false); }
});

// ==================== INIT ====================

cargarContenedores();
listarUsuarios();
