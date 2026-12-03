/* Utilidades compartidas por todas las páginas del sitio */

function iniciarMenu(){
  var toggle = document.getElementById("menu-toggle");
  var nav = document.getElementById("nav-principal");
  if(!toggle || !nav) return;
  toggle.addEventListener("click", function(){
    var abierto = nav.classList.toggle("abierto");
    toggle.classList.toggle("abierto", abierto);
    toggle.setAttribute("aria-expanded", abierto ? "true" : "false");
  });
}

function mostrarToast(mensaje, icono){
  var contenedor = document.getElementById("toast");
  if(!contenedor) return;
  contenedor.innerHTML = "<span>" + (icono || "✓") + "</span><span>" + mensaje + "</span>";
  contenedor.classList.add("mostrar");
  clearTimeout(contenedor._t);
  contenedor._t = setTimeout(function(){
    contenedor.classList.remove("mostrar");
  }, 2600);
}

function formatoCLP(valor){
  return "$" + Math.round(valor).toLocaleString("es-CL");
}

document.addEventListener("DOMContentLoaded", iniciarMenu);
