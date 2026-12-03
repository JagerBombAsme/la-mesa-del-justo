/* Panel administrativo de La Mesa del Justo (Supabase Auth + RLS). */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clp = v => "$" + Math.round(Number(v) || 0).toLocaleString("es-CL");
const fecha = d => new Date(d).toLocaleString("es-CL", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const img = u => u && /^(https:\/\/|imagenes\/)/.test(u) ? u : "imagenes/productos.jpg";
const ESTADOS = { recibido: "Recibido", confirmado: "Confirmado", preparando: "Preparando", listo_para_retirar: "Listo para retirar", retirado: "Retirado", cancelado: "Cancelado" };
const SIGUIENTES = {
  recibido: ["confirmado", "cancelado"], confirmado: ["preparando", "cancelado"],
  preparando: ["listo_para_retirar", "cancelado"], listo_para_retirar: ["retirado", "cancelado"],
  retirado: [], cancelado: [],
};
const GRUPOS = { todos: null, recibido: ["recibido"], proceso: ["confirmado", "preparando", "listo_para_retirar"], cerrados: ["retirado", "cancelado"] };
function fmtHorario(h) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (.+)$/.exec(String(h || ""));
  if (!m) return String(h || "");
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" }) + ", " + m[4];
}
const CONFIG_CAMPOS = [
  ["whatsapp", "WhatsApp (solo números con código país, ej: 56912345678)"],
  ["instagram", "Usuario de Instagram (sin @)"],
  ["telefono_visible", "Teléfono visible en el sitio"],
  ["email", "Correo de contacto"],
  ["direccion", "Dirección del local"],
  ["horario", "Horario de atención"],
  ["horarios_retiro", "Bloques de retiro, formato HH:MM – HH:MM separados por | (ej: 10:00 – 12:00|15:00 – 18:00)"],
  ["dias_retiro", "Días con retiro: 0=domingo, 1=lunes … 6=sábado (ej: 1,2,3,4,5,6)"],
  ["dias_anticipacion", "Cuántos días hacia adelante se puede elegir el retiro"],
  ["max_unidades_pedido", "Máximo de unidades por pedido web"],
  ["fin_ofertas", "Fin de las ofertas (AAAA-MM-DDTHH:MM:SS)"],
];

function toast(msg, icono = "✓") {
  const t = $("toast");
  t.innerHTML = `<span>${esc(icono)}</span><span>${esc(msg)}</span>`;
  t.classList.add("mostrar"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("mostrar"), 2800);
}
function error(msg) { toast(msg, "!"); }

let categorias = [], productos = [], pedidos = [];

/* ============ Sesión ============ */
async function iniciar() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return mostrarLogin();
  const { data: esAdmin } = await sb.rpc("es_admin");
  if (!esAdmin) {
    await sb.auth.signOut();
    return mostrarLogin("Esta cuenta no tiene permisos de administrador.");
  }
  const { data: adm } = await sb.from("administrador").select("nombre").eq("id_administrador", session.user.id).maybeSingle();
  const nombre = adm?.nombre || session.user.email;
  $("nombre-admin").textContent = nombre; $("avatar").textContent = nombre.trim()[0]?.toUpperCase() || "A";
  $("vista-login").classList.add("hidden"); $("vista-panel").classList.remove("hidden");
  await Promise.all([cargarCategorias(), cargarProductos(), cargarPedidos(), cargarMensajes(), cargarConfig()]);
  irA(location.hash.slice(1) || "inicio");
}
function mostrarLogin(msg) {
  $("vista-panel").classList.add("hidden"); $("vista-login").classList.remove("hidden");
  $("login-error").innerHTML = msg ? `<div class="aviso error">${esc(msg)}</div>` : "";
}
$("form-login").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("btn-login"); b.disabled = true; b.setAttribute("data-cargando", "true");
  const { error: err } = await sb.auth.signInWithPassword({ email: $("login-email").value.trim(), password: $("login-pass").value });
  b.disabled = false; b.removeAttribute("data-cargando");
  if (err) return mostrarLogin("Correo o contraseña incorrectos.");
  $("login-pass").value = "";
  iniciar();
});
$("btn-recuperar").addEventListener("click", async () => {
  const email = $("login-email").value.trim();
  if (!email) return mostrarLogin("Escribe tu correo y vuelve a presionar “¿Olvidaste tu contraseña?”.");
  await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/admin.html" });
  mostrarLogin("Si el correo corresponde a un administrador, recibirás un enlace para crear una nueva contraseña.");
});
$("btn-salir").addEventListener("click", async () => { await sb.auth.signOut(); location.hash = ""; mostrarLogin(); });
sb.auth.onAuthStateChange((evento) => {
  if (evento === "PASSWORD_RECOVERY") { irA("configuracion"); toast("Define tu nueva contraseña en Configuración"); }
});

/* ============ Navegación ============ */
function irA(vista) {
  if (!document.querySelector(`[data-seccion="${vista}"]`)) vista = "inicio";
  document.querySelectorAll("[data-seccion]").forEach(s => s.classList.toggle("hidden", s.dataset.seccion !== vista));
  document.querySelectorAll("#menu-admin button").forEach(b => b.classList.toggle("activo", b.dataset.vista === vista));
  history.replaceState(null, "", "#" + vista);
  if (vista === "inicio") pintarInicio();
}
$("menu-admin").addEventListener("click", e => { const b = e.target.closest("button[data-vista]"); if (b) irA(b.dataset.vista); });

/* ============ Inicio ============ */
function pintarInicio() {
  const hoy = new Date().toDateString();
  const k = [
    ["Pedidos recibidos", pedidos.filter(p => p.estado === "recibido").length],
    ["En preparación", pedidos.filter(p => ["confirmado", "preparando"].includes(p.estado)).length],
    ["Listos para retirar", pedidos.filter(p => p.estado === "listo_para_retirar").length],
    ["Pedidos de hoy", pedidos.filter(p => new Date(p.fecha_creacion).toDateString() === hoy).length],
    ["Productos publicados", productos.filter(p => p.activo).length],
    ["Productos agotados", productos.filter(p => p.activo && !p.disponible).length],
  ];
  $("kpis").innerHTML = k.map(([t, n]) => `<div class="kpi"><span>${n}</span><small>${t}</small></div>`).join("");
  const pend = pedidos.filter(p => !["retirado", "cancelado"].includes(p.estado)).slice(0, 8);
  $("inicio-pedidos").innerHTML = pend.length ? `<div class="tabla-wrap"><table class="tabla"><tbody>${pend.map(filaPedido).join("")}</tbody></table></div>`
    : '<p class="vacio">No hay pedidos pendientes.</p>';
}

/* ============ Categorías ============ */
async function cargarCategorias() {
  const { data, error: err } = await sb.from("categoria").select("*").order("orden").order("nombre");
  if (err) return error("No se pudieron cargar las categorías");
  categorias = data;
  const opts = categorias.map(c => `<option value="${c.id_categoria}">${esc(c.nombre)}${c.activo ? "" : " (inactiva)"}</option>`).join("");
  $("p-cat").innerHTML = '<option value="">Sin categoría</option>' + opts;
  $("f-prod-cat").innerHTML = '<option value="">Todas las categorías</option>' + opts;
  pintarCategorias();
}
function pintarCategorias() {
  $("tbody-categorias").innerHTML = categorias.map(c => `
    <tr>
      <td><input class="input-mini" type="number" value="${c.orden}" data-orden="${c.id_categoria}" aria-label="Orden de ${esc(c.nombre)}"></td>
      <td><input class="input-tabla" value="${esc(c.nombre)}" data-nombre="${c.id_categoria}" maxlength="100" aria-label="Nombre"></td>
      <td><input class="input-tabla" value="${esc(c.descripcion || "")}" data-desc="${c.id_categoria}" maxlength="200" aria-label="Descripción"></td>
      <td>${productos.filter(p => p.id_categoria === c.id_categoria).length}</td>
      <td><span class="chip ${c.activo ? "ok" : "off"}">${c.activo ? "Activa" : "Inactiva"}</span></td>
      <td class="acciones"><button class="btn-mini" data-guardar-cat="${c.id_categoria}">Guardar</button>
        <button class="btn-mini" data-toggle-cat="${c.id_categoria}">${c.activo ? "Desactivar" : "Activar"}</button></td>
    </tr>`).join("");
}
$("form-categoria").addEventListener("submit", async e => {
  e.preventDefault();
  const nombre = $("cat-nombre").value.trim();
  if (nombre.length < 2) return error("Escribe el nombre de la categoría");
  const slug = nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const { error: err } = await sb.from("categoria").insert({ nombre, slug, descripcion: $("cat-desc").value.trim() || null, orden: categorias.length + 1 });
  if (err) return error(err.code === "23505" ? "Ya existe una categoría con ese nombre" : "No se pudo crear la categoría");
  e.target.reset(); toast("Categoría creada"); cargarCategorias();
});
$("tbody-categorias").addEventListener("click", async e => {
  const g = e.target.dataset.guardarCat, t = e.target.dataset.toggleCat;
  if (g) {
    const nombre = document.querySelector(`[data-nombre="${g}"]`).value.trim();
    if (nombre.length < 2) return error("El nombre es obligatorio");
    const { error: err } = await sb.from("categoria").update({
      nombre, descripcion: document.querySelector(`[data-desc="${g}"]`).value.trim() || null,
      orden: parseInt(document.querySelector(`[data-orden="${g}"]`).value, 10) || 0 }).eq("id_categoria", g);
    if (err) return error("No se pudo guardar");
    toast("Categoría actualizada"); cargarCategorias();
  }
  if (t) {
    const c = categorias.find(x => String(x.id_categoria) === t);
    if (c.activo && productos.some(p => p.id_categoria === c.id_categoria && p.activo) &&
        !confirm(`"${c.nombre}" tiene productos publicados. Se ocultará del filtro del catálogo. ¿Continuar?`)) return;
    const { error: err } = await sb.from("categoria").update({ activo: !c.activo }).eq("id_categoria", t);
    if (err) return error("No se pudo cambiar el estado");
    toast(c.activo ? "Categoría desactivada" : "Categoría activada"); cargarCategorias();
  }
});

/* ============ Productos ============ */
async function cargarProductos() {
  const { data, error: err } = await sb.from("producto").select("*").order("nombre");
  if (err) return error("No se pudieron cargar los productos");
  productos = data; pintarProductos(); pintarCategorias();
}
function pintarProductos() {
  const t = $("f-prod-texto").value.trim().toLowerCase(), c = $("f-prod-cat").value, d = $("f-prod-disp").value, p = $("f-prod-pub").value;
  const l = productos.filter(x => (!t || x.nombre.toLowerCase().includes(t)) && (!c || String(x.id_categoria) === c) &&
    (!d || (d === "si") === x.disponible) && (!p || (p === "si") === x.activo));
  $("tbody-productos").innerHTML = l.map(x => `
    <tr>
      <td><div class="prod-celda"><img src="${esc(img(x.imagen_url))}" alt=""><div><b>${esc(x.nombre)}</b>${x.en_oferta ? ' <span class="chip oferta">Oferta</span>' : ""}${x.destacado ? ' <span class="chip">Destacado</span>' : ""}</div></div></td>
      <td>${esc(categorias.find(k => k.id_categoria === x.id_categoria)?.nombre || "—")}</td>
      <td>${clp(x.precio)}</td>
      <td><button class="chip ${x.disponible ? "ok" : "warn"} chip-btn" data-disp="${x.id_producto}" title="Cambiar disponibilidad">● ${x.disponible ? "Disponible" : "Agotado"}</button></td>
      <td><button class="chip ${x.activo ? "ok" : "off"} chip-btn" data-pub="${x.id_producto}" title="Publicar u ocultar">● ${x.activo ? "Publicado" : "Borrador"}</button></td>
      <td class="acciones">
        <button class="btn-mini" data-editar="${x.id_producto}" aria-label="Editar ${esc(x.nombre)}">Editar</button>
        <a class="btn-mini" href="producto.html?id=${x.id_producto}" target="_blank" rel="noopener" aria-label="Ver en el sitio">Ver</a>
        <button class="btn-mini peligro" data-borrar="${x.id_producto}" aria-label="Eliminar ${esc(x.nombre)}">Eliminar</button>
      </td>
    </tr>`).join("") || '<tr><td colspan="6" class="vacio">No hay productos con esos filtros.</td></tr>';
}
["f-prod-texto", "f-prod-cat", "f-prod-disp", "f-prod-pub"].forEach(id => $(id).addEventListener("input", pintarProductos));

$("tbody-productos").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const id = b.dataset.disp || b.dataset.pub || b.dataset.editar || b.dataset.borrar;
  const p = productos.find(x => String(x.id_producto) === id);
  if (b.dataset.disp) { await actualizar(id, { disponible: !p.disponible }, p.disponible ? "Marcado como agotado" : "Marcado como disponible"); }
  if (b.dataset.pub) { await actualizar(id, { activo: !p.activo }, p.activo ? "Producto oculto del catálogo" : "Producto publicado"); }
  if (b.dataset.editar) abrirProducto(p);
  if (b.dataset.borrar) {
    if (!confirm(`¿Eliminar definitivamente "${p.nombre}"?\n\nRecomendación: si solo dejará de venderse, use "Borrador" para ocultarlo. Los pedidos anteriores conservan el nombre del producto.`)) return;
    const { error: err } = await sb.from("producto").delete().eq("id_producto", id);
    if (err) return error("No se pudo eliminar");
    toast("Producto eliminado"); cargarProductos();
  }
});
async function actualizar(id, cambios, msg) {
  const { error: err } = await sb.from("producto").update(cambios).eq("id_producto", id);
  if (err) return error("No se pudo actualizar");
  toast(msg); await cargarProductos();
}

let editando = null;
function abrirProducto(p = null) {
  editando = p;
  $("titulo-modal").textContent = p ? "Editar producto" : "Nuevo producto";
  $("p-nombre").value = p?.nombre || ""; $("p-cat").value = p?.id_categoria || "";
  $("p-precio").value = p?.precio ?? ""; $("p-antes").value = p?.precio_antes ?? "";
  $("p-desc").value = p?.descripcion || ""; $("p-img").value = "";
  $("p-disp").checked = p ? p.disponible : true; $("p-activo").checked = p ? p.activo : true;
  $("p-dest").checked = !!p?.destacado; $("p-oferta").checked = !!p?.en_oferta; $("p-etq").value = p?.etiqueta_oferta || "";
  const pv = $("p-preview");
  if (p?.imagen_url) { pv.src = img(p.imagen_url); pv.classList.remove("hidden"); } else pv.classList.add("hidden");
  $("error-producto").innerHTML = "";
  document.querySelectorAll("#form-producto .campo").forEach(c => c.classList.remove("con-error"));
  $("modal-producto").showModal();
}
$("nuevo-producto").addEventListener("click", () => abrirProducto());
$("cancelar-producto").addEventListener("click", () => $("modal-producto").close());
$("p-img").addEventListener("change", () => {
  const f = $("p-img").files[0]; if (!f) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 2 * 1024 * 1024) {
    $("p-img").value = ""; return error("La imagen debe ser JPG, PNG o WebP y pesar menos de 2 MB");
  }
  $("p-preview").src = URL.createObjectURL(f); $("p-preview").classList.remove("hidden");
});
$("form-producto").addEventListener("submit", async e => {
  e.preventDefault();
  const nombre = $("p-nombre").value.trim(), precio = parseInt($("p-precio").value, 10);
  const okN = nombre.length >= 2, okP = Number.isInteger(precio) && precio >= 1;
  $("campo-p-nombre").classList.toggle("con-error", !okN); $("campo-p-precio").classList.toggle("con-error", !okP);
  if (!okN || !okP) return;
  const antes = parseInt($("p-antes").value, 10);
  const btn = $("guardar-producto"); btn.disabled = true; btn.setAttribute("data-cargando", "true");
  try {
    let imagen_url = editando?.imagen_url || null;
    const f = $("p-img").files[0];
    if (f) {
      const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[f.type];
      const ruta = `productos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await sb.storage.from("productos").upload(ruta, f, { contentType: f.type, upsert: false });
      if (up.error) throw new Error("No se pudo subir la imagen");
      imagen_url = sb.storage.from("productos").getPublicUrl(ruta).data.publicUrl;
    }
    const datos = {
      nombre, precio, imagen_url, descripcion: $("p-desc").value.trim() || null,
      id_categoria: $("p-cat").value ? parseInt($("p-cat").value, 10) : null,
      precio_antes: Number.isInteger(antes) && antes > 0 ? antes : null,
      disponible: $("p-disp").checked, activo: $("p-activo").checked, destacado: $("p-dest").checked,
      en_oferta: $("p-oferta").checked, etiqueta_oferta: $("p-etq").value.trim() || null,
    };
    const q = editando ? sb.from("producto").update(datos).eq("id_producto", editando.id_producto) : sb.from("producto").insert(datos);
    const { error: err } = await q;
    if (err) throw new Error("No se pudo guardar el producto");
    $("modal-producto").close(); toast(editando ? "Producto actualizado" : "Producto creado"); cargarProductos();
  } catch (ex) {
    $("error-producto").innerHTML = `<div class="aviso error">${esc(ex.message)}</div>`;
  } finally { btn.disabled = false; btn.removeAttribute("data-cargando"); }
});

/* ============ Pedidos ============ */
let grupoPedidos = "todos";
$("f-ped-estado").innerHTML += Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
async function cargarPedidos() {
  const { data, error: err } = await sb.from("pedido").select("*, detalle_pedido(*)").order("fecha_creacion", { ascending: false }).limit(500);
  if (err) return error("No se pudieron cargar los pedidos");
  pedidos = data; pintarPedidos();
  const n = pedidos.filter(p => p.estado === "recibido").length;
  $("pill-pedidos").textContent = n || ""; $("pill-pedidos").classList.toggle("hidden", !n);
  if (!$("vista-panel").classList.contains("hidden") && location.hash === "#inicio") pintarInicio();
}
function filaPedido(p) {
  return `<tr>
    <td><b>${esc(p.codigo)}</b></td>
    <td>${esc(p.nombre_cliente)}<br><small>${esc(p.telefono)}</small></td>
    <td>${fecha(p.fecha_creacion)}</td>
    <td>${esc(fmtHorario(p.horario_retiro))}</td>
    <td>${clp(p.total)}</td>
    <td><span class="estado-pedido ${esc(p.estado)}">${ESTADOS[p.estado]}</span></td>
    <td><button class="btn-mini" data-ver-pedido="${p.id_pedido}">Ver detalle ›</button></td>
  </tr>`;
}
function pintarPedidos() {
  const t = $("f-ped-texto").value.trim().toLowerCase(), f = $("f-ped-fecha").value, est = $("f-ped-estado").value;
  const g = GRUPOS[grupoPedidos];
  const l = pedidos.filter(p => (!g || g.includes(p.estado)) && (!est || p.estado === est) &&
    (!t || p.codigo.toLowerCase().includes(t) || p.nombre_cliente.toLowerCase().includes(t)) &&
    (!f || new Date(p.fecha_creacion).toLocaleDateString("en-CA") === f));
  document.querySelectorAll("#tabs-pedidos button").forEach(b => {
    const gg = GRUPOS[b.dataset.grupo]; const n = pedidos.filter(p => !gg || gg.includes(p.estado)).length;
    b.innerHTML = `${{ todos: "Todos", recibido: "Recibidos", proceso: "En proceso", cerrados: "Completados" }[b.dataset.grupo]} <small>${n}</small>`;
  });
  $("tbody-pedidos").innerHTML = l.map(filaPedido).join("") || '<tr><td colspan="7" class="vacio">No hay pedidos con esos filtros.</td></tr>';
}
$("tabs-pedidos").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  grupoPedidos = b.dataset.grupo;
  document.querySelectorAll("#tabs-pedidos button").forEach(x => x.classList.toggle("activo", x === b)); pintarPedidos();
});
["f-ped-texto", "f-ped-fecha", "f-ped-estado"].forEach(id => $(id).addEventListener("input", pintarPedidos));
$("recargar-pedidos").addEventListener("click", async () => { await cargarPedidos(); toast("Pedidos actualizados"); });
document.addEventListener("click", e => { const b = e.target.closest("[data-ver-pedido]"); if (b) verPedido(b.dataset.verPedido); });

async function verPedido(id) {
  const p = pedidos.find(x => String(x.id_pedido) === String(id)); if (!p) return;
  const wa = String(p.telefono).replace(/\D/g, "");
  const msjListo = `Hola ${p.nombre_cliente.split(" ")[0]}, tu pedido ${p.codigo} de La Mesa del Justo está listo para retirar (${fmtHorario(p.horario_retiro)}). Total: ${clp(p.total)}. ¡Te esperamos!`;
  const sig = SIGUIENTES[p.estado];
  $("detalle-pedido").innerHTML = `
    <div class="cabecera-seccion"><div><div class="kicker">Pedido</div><h2>${esc(p.codigo)}</h2></div>
    <span class="estado-pedido ${esc(p.estado)}">${ESTADOS[p.estado]}</span></div>
    <div class="grid-2 datos-pedido">
      <p><small>Cliente</small><b>${esc(p.nombre_cliente)}</b></p>
      <p><small>WhatsApp</small><b><a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${esc(p.telefono)}</a></b></p>
      <p><small>Correo</small><b>${esc(p.email || "—")}</b></p>
      <p><small>Horario de retiro</small><b>${esc(fmtHorario(p.horario_retiro))}</b></p>
      <p><small>Creado</small><b>${fecha(p.fecha_creacion)}</b></p>
      <p><small>Última actualización</small><b>${fecha(p.fecha_actualizacion)}</b></p>
    </div>
    ${p.observaciones ? `<div class="aviso"><b>Observaciones del cliente:</b> ${esc(p.observaciones)}</div>` : ""}
    <table class="tabla"><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Subtotal</th></tr></thead><tbody>
      ${p.detalle_pedido.map(d => `<tr><td>${esc(d.nombre_producto)}</td><td>${d.cantidad}</td><td>${clp(d.precio_referencial)}</td><td>${clp(d.cantidad * d.precio_referencial)}</td></tr>`).join("")}
      <tr><td colspan="3"><b>Total referencial</b></td><td><b>${clp(p.total)}</b></td></tr></tbody></table>
    <div class="campo"><label for="nota-interna">Observación interna (solo la ve el negocio)</label><textarea id="nota-interna" maxlength="500">${esc(p.nota_interna || "")}</textarea></div>
    ${sig.length ? `<div class="campo"><label for="nuevo-estado">Cambiar estado a</label><select id="nuevo-estado">${sig.map(s => `<option value="${s}">${ESTADOS[s]}</option>`).join("")}</select></div>`
      : '<p class="ayuda">Este pedido está cerrado; su estado ya no puede cambiar.</p>'}
    <div class="acciones-modal">
      <a class="btn btn-outline" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(msjListo)}" target="_blank" rel="noopener">Avisar “listo” por WhatsApp</a>
      <button class="btn btn-outline" id="cerrar-pedido" type="button">Cerrar</button>
      <button class="btn" id="guardar-pedido" type="button">Guardar cambios</button>
    </div>`;
  $("modal-pedido").showModal();
  $("cerrar-pedido").onclick = () => $("modal-pedido").close();
  $("guardar-pedido").onclick = async () => {
    const cambios = { nota_interna: $("nota-interna").value.trim() || null };
    const ns = $("nuevo-estado")?.value;
    if (ns && ns !== p.estado) {
      if (ns === "cancelado" && !confirm(`¿Cancelar el pedido ${p.codigo}? Esta acción no se puede deshacer.`)) return;
      cambios.estado = ns;
    }
    const { error: err } = await sb.from("pedido").update(cambios).eq("id_pedido", p.id_pedido);
    if (err) return error("No se pudo guardar el pedido");
    $("modal-pedido").close(); toast(cambios.estado ? `Pedido ${p.codigo}: ${ESTADOS[cambios.estado]}` : "Pedido guardado");
    cargarPedidos();
  };
}

/* ============ Mensajes ============ */
let mensajes = [], tipoMsj = "";
async function cargarMensajes() {
  const { data, error: err } = await sb.from("mensaje_contacto").select("*").order("fecha_creacion", { ascending: false }).limit(300);
  if (err) return error("No se pudieron cargar los mensajes");
  mensajes = data; pintarMensajes();
}
function pintarMensajes() {
  const n = mensajes.filter(m => !m.atendido).length;
  $("pill-mensajes").textContent = n || ""; $("pill-mensajes").classList.toggle("hidden", !n);
  const l = mensajes.filter(m => !tipoMsj || m.tipo === tipoMsj);
  $("lista-mensajes").innerHTML = l.map(m => `
    <div class="tarjeta mensaje ${m.atendido ? "atendido" : ""}">
      <div class="cabecera-seccion"><div><span class="chip ${m.tipo === "mayorista" ? "oferta" : ""}">${m.tipo === "mayorista" ? "Cotización mayorista" : "Contacto"}</span>
      <b>${esc(m.negocio || m.nombre)}</b> <small>${fecha(m.fecha_creacion)}</small></div>
      <button class="btn-mini" data-atender="${m.id_mensaje}">${m.atendido ? "Marcar pendiente" : "Marcar atendido ✓"}</button></div>
      <p>${esc(m.mensaje)}</p>
      <small>${[m.whatsapp && "WhatsApp: " + esc(m.whatsapp), m.email && "Correo: " + esc(m.email), m.rubro && esc(m.rubro), m.volumen && "Volumen: " + esc(m.volumen)].filter(Boolean).join(" · ")}</small>
    </div>`).join("") || '<p class="vacio">No hay mensajes.</p>';
}
$("tabs-mensajes").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; tipoMsj = b.dataset.tipo;
  document.querySelectorAll("#tabs-mensajes button").forEach(x => x.classList.toggle("activo", x === b)); pintarMensajes();
});
$("lista-mensajes").addEventListener("click", async e => {
  const id = e.target.dataset.atender; if (!id) return;
  const m = mensajes.find(x => String(x.id_mensaje) === id);
  const { error: err } = await sb.from("mensaje_contacto").update({ atendido: !m.atendido }).eq("id_mensaje", id);
  if (err) return error("No se pudo actualizar");
  cargarMensajes();
});

/* ============ Configuración ============ */
async function cargarConfig() {
  const { data } = await sb.from("configuracion").select("*");
  const cfg = Object.fromEntries((data || []).map(r => [r.clave, r.valor]));
  $("form-config").innerHTML = "<h2>Datos del sitio</h2>" + CONFIG_CAMPOS.map(([k, t]) =>
    `<div class="campo"><label for="cfg-${k}">${t}</label><input id="cfg-${k}" data-clave="${k}" value="${esc(cfg[k] || "")}" maxlength="300"></div>`).join("") +
    '<button class="btn" type="submit">Guardar configuración</button>';
}
$("form-config").addEventListener("submit", async e => {
  e.preventDefault();
  const filas = [...e.target.querySelectorAll("[data-clave]")].map(i => ({ clave: i.dataset.clave, valor: i.value.trim() }));
  const fin = filas.find(f => f.clave === "fin_ofertas");
  if (fin && isNaN(new Date(fin.valor))) return error("La fecha de fin de ofertas no es válida (ej: 2026-12-31T23:59:00)");
  const { error: err } = await sb.from("configuracion").upsert(filas);
  if (err) return error("No se pudo guardar la configuración");
  try { sessionStorage.removeItem("lmj_config"); } catch { }
  toast("Configuración guardada (el sitio se actualiza en unos minutos)");
});
$("form-pass").addEventListener("submit", async e => {
  e.preventDefault();
  const a = $("pass-nueva").value, b = $("pass-rep").value;
  if (a.length < 10) return error("La contraseña debe tener al menos 10 caracteres");
  if (a !== b) return error("Las contraseñas no coinciden");
  const { error: err } = await sb.auth.updateUser({ password: a });
  if (err) return error("No se pudo cambiar la contraseña");
  e.target.reset(); toast("Contraseña actualizada");
});

/* Actualización automática de pedidos cada 60 s */
setInterval(() => { if (!$("vista-panel").classList.contains("hidden") && !$("modal-pedido").open) cargarPedidos(); }, 60000);

iniciar();
