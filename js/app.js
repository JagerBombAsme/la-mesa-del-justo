/* Núcleo compartido del sitio La Mesa del Justo:
   conexión a Supabase, carrito persistente, configuración y utilidades. */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

export const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

/* ---------- utilidades ---------- */
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function clp(v) {
  return "$" + Math.round(Number(v) || 0).toLocaleString("es-CL");
}
export function toast(mensaje) {
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = mensaje;
  t.classList.add("mostrar");
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove("mostrar"), 2600);
}
export const ESTADOS = {
  recibido: "Recibido",
  confirmado: "Confirmado",
  preparando: "Preparando",
  listo_para_retirar: "Listo para retirar",
  retirado: "Retirado",
  cancelado: "Cancelado",
};
export function imgSrc(url) {
  return url && /^(https:\/\/|imagenes\/)/.test(url) ? url : "imagenes/productos.jpg";
}

/* ---------- tarjeta de producto (catálogo, inicio y ofertas) ---------- */
export function tarjetaProducto(p, { categoria = "", cantidad = 0, oferta = false } = {}) {
  const url = `producto.html?id=${p.id_producto}`;
  let accion;
  if (!p.disponible) accion = `<button type="button" class="btn btn-sm btn-bloque" disabled>Agotado</button>`;
  else if (cantidad > 0) accion = `
    <div class="stepper">
      <button type="button" data-id="${p.id_producto}" data-acc="menos" aria-label="Quitar una unidad de ${esc(p.nombre)}">–</button>
      <span aria-live="polite">${cantidad}</span>
      <button type="button" data-id="${p.id_producto}" data-acc="mas" aria-label="Agregar una unidad de ${esc(p.nombre)}">+</button>
    </div>
    <button type="button" class="btn btn-sm btn-outline" data-acc="ver-carrito">Ver pedido</button>`;
  else accion = `<button type="button" class="btn btn-sm btn-bloque" data-id="${p.id_producto}" data-acc="agregar">Agregar al pedido</button>`;
  return `
  <article class="producto-card${p.disponible ? "" : " agotado"}">
    <a class="foto" href="${url}" tabindex="-1" aria-hidden="true"><img src="${esc(imgSrc(p.imagen_url))}" alt="" loading="lazy">${p.disponible ? "" : '<span class="agotado-sello">Agotado</span>'}</a>
    ${oferta ? `<span class="oferta-etiqueta">${esc(p.etiqueta_oferta || "Oferta")}</span>` : `<div class="cat-tag">${esc(categoria)}</div>`}
    <h3><a href="${url}">${esc(p.nombre)}</a></h3>
    <p class="desc">${esc(p.descripcion || "")}</p>
    <div class="fila-precio"><span class="precio">${clp(p.precio)}</span>${p.precio_antes ? `<span class="precio-antes">Antes ${clp(p.precio_antes)}</span>` : ""}</div>
    <div class="fila-agregar">${accion}</div>
  </article>`;
}

/* Maneja los botones de las tarjetas dentro de un contenedor */
export function activarTarjetas(contenedor, productos, alCambiar) {
  contenedor.addEventListener("click", e => {
    const b = e.target.closest("button[data-acc]");
    if (!b) return;
    if (b.dataset.acc === "ver-carrito") { window.abrirCarrito?.(); return; }
    const id = b.dataset.id, p = productos().find(x => String(x.id_producto) === id);
    if (b.dataset.acc === "agregar") agregar(id, 1, p?.nombre);
    if (b.dataset.acc === "mas") carrito.sumar(id, 1);
    if (b.dataset.acc === "menos") carrito.sumar(id, -1);
    alCambiar();
  });
}

/* ---------- carrito (localStorage: { idProducto: cantidad }) ---------- */
const CLAVE = "lmj_carrito_v1";
function leer() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE) || "{}");
    return d && typeof d === "object" ? d : {};
  } catch { return {}; }
}
function guardar(c) {
  try { localStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* modo privado */ }
  document.dispatchEvent(new CustomEvent("carrito:cambio"));
}
export const carrito = {
  items() {
    const c = leer(), out = {};
    for (const [id, n] of Object.entries(c)) {
      const cant = parseInt(n, 10);
      if (/^\d+$/.test(id) && cant > 0) out[id] = Math.min(cant, 99);
    }
    return out;
  },
  cantidad(id) { return this.items()[id] || 0; },
  fijar(id, cant) {
    const c = this.items();
    cant = Math.max(0, Math.min(99, parseInt(cant, 10) || 0));
    if (cant === 0) delete c[id]; else c[id] = cant;
    guardar(c);
  },
  sumar(id, delta = 1) { this.fijar(id, this.cantidad(id) + delta); },
  quitar(id) { this.fijar(id, 0); },
  vaciar() { guardar({}); },
  unidades() { return Object.values(this.items()).reduce((s, n) => s + n, 0); },
};

/* Productos del carrito con precio y disponibilidad vigentes desde la BD */
export async function productosDelCarrito() {
  const items = carrito.items();
  const ids = Object.keys(items).map(Number);
  if (!ids.length) return { lineas: [], total: 0, retirados: [] };
  const { data, error } = await sb.from("producto")
    .select("id_producto,nombre,precio,imagen_url,disponible,activo").in("id_producto", ids);
  if (error) throw error;
  const lineas = [], retirados = [];
  for (const id of ids) {
    const p = (data || []).find(x => x.id_producto === id);
    if (!p || !p.activo || !p.disponible) { retirados.push(p ? p.nombre : "Un producto"); carrito.quitar(id); continue; }
    lineas.push({ ...p, cantidad: items[id], subtotal: p.precio * items[id] });
  }
  return { lineas, total: lineas.reduce((s, l) => s + l.subtotal, 0), retirados };
}

/* ---------- configuración del sitio ---------- */
let _config = null;
export async function config() {
  if (_config) return _config;
  try {
    const cache = JSON.parse(sessionStorage.getItem("lmj_config") || "null");
    if (cache && Date.now() - cache.t < 5 * 60 * 1000) return (_config = cache.v);
  } catch { /* sin cache */ }
  const { data } = await sb.from("configuracion").select("clave,valor");
  _config = Object.fromEntries((data || []).map(r => [r.clave, r.valor]));
  try { sessionStorage.setItem("lmj_config", JSON.stringify({ t: Date.now(), v: _config })); } catch { }
  return _config;
}
export function waLink(cfg, texto = "") {
  const n = String(cfg.whatsapp || "").replace(/\D/g, "");
  return n ? `https://wa.me/${n}${texto ? "?text=" + encodeURIComponent(texto) : ""}` : "contacto.html";
}
export function igLink(cfg) {
  const u = String(cfg.instagram || "").replace(/^@/, "").replace(/[^\w.]/g, "");
  return u ? `https://www.instagram.com/${u}/` : "contacto.html";
}

async function aplicarConfig() {
  const cfg = await config();
  document.querySelectorAll("[data-wa]").forEach(a => { a.href = waLink(cfg, a.dataset.wa || ""); });
  document.querySelectorAll("[data-ig]").forEach(a => { a.href = igLink(cfg); });
  const set = (sel, v) => document.querySelectorAll(sel).forEach(e => { if (v) e.textContent = v; });
  set("[data-cfg=telefono]", cfg.telefono_visible);
  set("[data-cfg=email]", cfg.email);
  set("[data-cfg=direccion]", cfg.direccion);
  set("[data-cfg=horario]", cfg.horario);
}

/* ---------- carrito flotante (en todas las páginas) ---------- */
function montarCarrito() {
  if (document.getElementById("carrito-flotante")) return;
  document.body.insertAdjacentHTML("beforeend", `
  <div class="overlay-carrito" id="overlay-carrito"></div>
  <aside class="carrito-flotante" id="carrito-flotante" aria-label="Carrito de compra" aria-hidden="true">
    <div class="carrito-cabecera">
      <h2 style="margin:0;font-size:2rem">Mi pedido</h2>
      <button class="carrito-cerrar" id="cerrar-carrito" aria-label="Cerrar mi pedido">Cerrar</button>
    </div>
    <div class="carrito-items" id="carrito-items"></div>
    <div class="carrito-pie">
      <div class="carrito-total"><span>Total</span><span id="carrito-total">$0</span></div>
      <a class="btn btn-bloque" id="ir-retiro" href="retiro.html">Continuar con el pedido</a>
    </div>
  </aside>`);
  const el = document.getElementById("carrito-flotante"), ov = document.getElementById("overlay-carrito");
  const abrir = () => { el.classList.add("abierto"); ov.classList.add("abierto"); el.setAttribute("aria-hidden", "false"); pintarCarrito(); };
  const cerrar = () => { el.classList.remove("abierto"); ov.classList.remove("abierto"); el.setAttribute("aria-hidden", "true"); };
  document.querySelectorAll("[data-abrir-carrito]").forEach(b => b.addEventListener("click", abrir));
  document.getElementById("cerrar-carrito").addEventListener("click", cerrar);
  ov.addEventListener("click", cerrar);
  document.addEventListener("keydown", e => { if (e.key === "Escape") cerrar(); });
  document.getElementById("carrito-items").addEventListener("click", e => {
    const b = e.target.closest("button[data-id]");
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.acc === "mas") carrito.sumar(id, 1);
    if (b.dataset.acc === "menos") carrito.sumar(id, -1);
    if (b.dataset.acc === "quitar") carrito.quitar(id);
    pintarCarrito();
  });
  window.abrirCarrito = abrir;
}

export async function pintarCarrito() {
  const cont = document.getElementById("carrito-items");
  if (!cont) return;
  const ir = document.getElementById("ir-retiro");
  if (!carrito.unidades()) {
    cont.innerHTML = '<div class="carrito-vacio">Tu pedido está vacío. Agrega productos desde el catálogo.</div>';
    document.getElementById("carrito-total").textContent = "$0";
    ir.classList.add("deshabilitado"); ir.setAttribute("aria-disabled", "true");
    return;
  }
  ir.classList.remove("deshabilitado"); ir.removeAttribute("aria-disabled");
  try {
    const { lineas, total } = await productosDelCarrito();
    cont.innerHTML = lineas.map(l => `
      <div class="carrito-item">
        <img src="${esc(imgSrc(l.imagen_url))}" alt="">
        <div class="info">
          <h4>${esc(l.nombre)}</h4>
          <div>${l.cantidad} × ${clp(l.precio)}</div>
          <div class="stepper stepper-sm">
            <button type="button" data-id="${l.id_producto}" data-acc="menos" aria-label="Quitar una unidad">–</button>
            <span>${l.cantidad}</span>
            <button type="button" data-id="${l.id_producto}" data-acc="mas" aria-label="Agregar una unidad">+</button>
          </div>
          <button class="quitar" data-id="${l.id_producto}" data-acc="quitar">Quitar</button>
        </div>
      </div>`).join("") || '<div class="carrito-vacio">Los productos de tu carrito ya no están disponibles.</div>';
    document.getElementById("carrito-total").textContent = clp(total);
  } catch {
    cont.innerHTML = '<div class="carrito-vacio">No pudimos cargar tu carrito. Revisa tu conexión.</div>';
  }
}

function actualizarBadge() {
  const n = carrito.unidades();
  document.querySelectorAll(".badge-contador").forEach(b => {
    b.textContent = n;
    b.classList.toggle("hidden", n === 0);
  });
}

export function agregar(id, cant = 1, nombre = "Producto") {
  carrito.sumar(id, cant);
  toast(`Agregaste ${nombre || "el producto"} a tu pedido`);
  document.querySelectorAll(".badge-contador").forEach(b => {
    b.classList.add("pulso"); setTimeout(() => b.classList.remove("pulso"), 350);
  });
}

/* ---------- arranque ---------- */
document.addEventListener("carrito:cambio", () => { actualizarBadge(); });
window.addEventListener("storage", e => { if (e.key === CLAVE) { actualizarBadge(); pintarCarrito(); } });
montarCarrito();
actualizarBadge();
aplicarConfig().catch(() => { /* el sitio funciona con los textos por defecto */ });
