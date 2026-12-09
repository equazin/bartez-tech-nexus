/**
 * El enlace de una compra (email, Mercado Pago, Mi cuenta) trae el token de acceso al pedido en la dirección. Apenas
 * carga la página se guarda en esta pestaña y se saca de la dirección, antes de que corra cualquier etiqueta de
 * medición: Google y Meta reciben la dirección de cada página y no tienen que ver ese token.
 */

const clave = (id: string) => `teqo:compra:${id}`;

export function guardarTokenDeLaDireccion(): void {
  const { pathname, search, hash } = window.location;
  const compra = /^\/compra\/(\d+)/.exec(pathname);
  if (!compra) return;
  const parametros = new URLSearchParams(search);
  const token = parametros.get("t");
  if (!token) return;
  try {
    window.sessionStorage.setItem(clave(compra[1]), token);
  } catch {
    // Sin almacenamiento el token queda en la dirección y la compra se sigue viendo; la medición no se activa ahí.
    return;
  }
  parametros.delete("t");
  const resto = parametros.toString();
  window.history.replaceState(window.history.state, "", `${pathname}${resto ? `?${resto}` : ""}${hash}`);
}

const CLAVE_DEL_CARRITO = "teqo:carrito-del-email";

/** Los enlaces del recordatorio del carrito: /carrito?retomar=token y /carrito?olvidar=token. */
export interface EnlaceDelCarrito {
  accion: "retomar" | "olvidar";
  token: string;
}

function enlaceEnLaDireccion(parametros: URLSearchParams): EnlaceDelCarrito | null {
  for (const accion of ["retomar", "olvidar"] as const) {
    const token = parametros.get(accion);
    if (token) return { accion, token };
  }
  return null;
}

/** Igual que con la compra: el token del carrito se saca de la dirección antes de que corra la medición. */
export function guardarEnlaceDelCarrito(): void {
  const { pathname, search, hash } = window.location;
  if (pathname !== "/carrito") return;
  const parametros = new URLSearchParams(search);
  const enlace = enlaceEnLaDireccion(parametros);
  if (!enlace) return;
  try {
    window.sessionStorage.setItem(CLAVE_DEL_CARRITO, JSON.stringify(enlace));
  } catch {
    return;
  }
  parametros.delete("retomar");
  parametros.delete("olvidar");
  const resto = parametros.toString();
  window.history.replaceState(window.history.state, "", `${pathname}${resto ? `?${resto}` : ""}${hash}`);
}

/** Lee el enlace y lo da por usado: recargar la página no lo repite. */
export function tomarEnlaceDelCarrito(): EnlaceDelCarrito | null {
  try {
    const guardado = window.sessionStorage.getItem(CLAVE_DEL_CARRITO);
    window.sessionStorage.removeItem(CLAVE_DEL_CARRITO);
    if (guardado) return JSON.parse(guardado) as EnlaceDelCarrito;
  } catch {
    // Sin almacenamiento, el enlace sigue en la dirección.
  }
  return enlaceEnLaDireccion(new URLSearchParams(window.location.search));
}

/** Guarda el token de una compra recién creada: su página abre en esta pestaña sin llevarlo en la dirección. */
export function guardarToken(id: string, token: string): boolean {
  try {
    window.sessionStorage.setItem(clave(id), token);
    return true;
  } catch {
    return false;
  }
}

export function tokenGuardado(id: string): string | null {
  try {
    return window.sessionStorage.getItem(clave(id));
  } catch {
    return null;
  }
}
