// © 2026 Martín Viera. Todos los derechos reservados.

// Helpers de red compartidos por todas las páginas del workspace.

/** Clave de administración persistida (misma que usaba la versión clásica). */
export function claveAdmin() {
  return localStorage.getItem('mvAdminKey') || '';
}

// --- Sesión SaaS (cuenta online multi-cliente) ---
// Con sesión iniciada, TODAS las llamadas viajan con el token y el servidor
// aísla los datos de esa cuenta; sin sesión se opera el modo local de siempre.
export const tokenSesion = () => localStorage.getItem('mvToken') || '';
export const cuentaSesion = () => {
  try { return JSON.parse(localStorage.getItem('mvCuenta') || 'null'); } catch { return null; }
};
export function guardarSesion(token, cuenta) {
  localStorage.setItem('mvToken', token);
  localStorage.setItem('mvCuenta', JSON.stringify(cuenta));
}
export function cerrarSesion() {
  localStorage.removeItem('mvToken');
  localStorage.removeItem('mvCuenta');
}

const conAuth = (headers = {}) => {
  const t = tokenSesion();
  return t ? { ...headers, Authorization: `Bearer ${t}` } : headers;
};

/**
 * fetch con X-Admin-Key (y el token de la cuenta SaaS si hay sesión).
 * NUNCA interrumpe con un prompt: ante un 401 simplemente devuelve la
 * respuesta y la UI decide (el workspace invita a iniciar sesión; la clave
 * admin del vendedor se carga a mano desde el menú → "Clave admin").
 */
export async function fetchAdmin(url, opts = {}) {
  opts.headers = conAuth({ ...(opts.headers || {}), 'X-Admin-Key': claveAdmin() });
  return fetch(url, opts);
}

// Un error del servidor se lanza, no se devuelve como si fueran datos: la
// pantalla se queda con lo que tenía en vez de romperse con un { error }.
export const getJSON = (url) => fetchAdmin(url).then((r) => {
  if (!r.ok) throw new Error(`${r.status} en ${url}`);
  return r.json();
});

/**
 * Click en un link del workspace que apunta a la API (planillas, ficha).
 * Un link común no puede llevar la clave ni el token: el servidor lo tomaba como
 * anónimo y a una cuenta online le bajaba la planilla de OTRA agenda. Con
 * credencial se pide por fetch; sin ella (copia local) sigue el link de siempre.
 */
export async function abrirConCredencial(e, url) {
  if (!tokenSesion() && !claveAdmin()) return;
  e.preventDefault();
  e.stopPropagation();
  const a = document.createElement('a');
  const r = await fetchAdmin(url);
  if (!r.ok) return;
  a.href = URL.createObjectURL(await r.blob());
  a.download = url.split('?')[0].split('/').pop();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** Abre la ficha imprimible de una cita en otra pestaña, con la credencial. */
export async function abrirFicha(id, idi) {
  const url = `/api/citas/${id}/ficha?idi=${idi}`;
  if (!tokenSesion() && !claveAdmin()) { window.open(url, '_blank'); return; }
  const w = window.open('', '_blank'); // antes del await: si no, el navegador lo bloquea
  const r = await fetchAdmin(url);
  if (!w) return;
  w.document.write(await r.text());
  w.document.close();
}

export const dinero = (n) => (n != null ? '$ ' + Number(n).toLocaleString('es-UY') : '—');
