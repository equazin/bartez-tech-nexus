/**
 * El recordatorio del carrito sin terminar. Es optativo: se ofrece en el checkout solo si está encendido en el panel
 * (Ventas › Sin terminar) y guarda el email y el carrito solo si la persona lo marca. El token de este navegador sirve
 * para borrarlo; los enlaces del email llevan otro, que genera la base.
 */

const CLAVE_DEL_TOKEN = "teqo:recordatorio";

export interface CarritoParaRecordar {
  email: string;
  nombre?: string;
  items: Array<{ product_id: number; quantity: number }>;
  servicios?: string[];
}

export interface CarritoRetomado {
  productos: Array<{ producto_id: number; slug: string; cantidad: number }>;
  servicios: string[];
  /** Cuántos productos del carrito guardado ya no se pueden comprar. */
  sin_stock: number;
}

async function pedir<T>(recurso: string, init: RequestInit = {}): Promise<T> {
  const respuesta = await fetch(`/api/tienda?modulo=recordatorios&recurso=${recurso}`, { headers: { "Content-Type": "application/json" }, ...init });
  const json = (await respuesta.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!respuesta.ok || json.data === undefined) throw new Error(json.error ?? `Error ${respuesta.status}`);
  return json.data;
}

function tokenNuevo(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
}

function tokenDelNavegador(crear: boolean): string | null {
  try {
    const guardado = window.localStorage.getItem(CLAVE_DEL_TOKEN);
    if (guardado || !crear) return guardado;
    const nuevo = tokenNuevo();
    window.localStorage.setItem(CLAVE_DEL_TOKEN, nuevo);
    return nuevo;
  } catch {
    // Sin almacenamiento no habría cómo borrarlo después: no se guarda.
    return null;
  }
}

export async function recordatorioDisponible(): Promise<boolean> {
  return (await pedir<{ carritos: boolean }>("disponible")).carritos;
}

export async function guardarRecordatorio(carrito: CarritoParaRecordar): Promise<void> {
  const token = tokenDelNavegador(true);
  if (!token) return;
  await pedir("guardar", { method: "POST", body: JSON.stringify({ ...carrito, token }) });
}

/** Borra el carrito guardado (el de este navegador, o el del enlace del email) y dice si había alguno. */
export async function olvidarRecordatorio(token: string | null = tokenDelNavegador(false)): Promise<boolean> {
  if (!token) return false;
  return (await pedir<{ habia: boolean }>("olvidar", { method: "POST", body: JSON.stringify({ token }) })).habia;
}

export function retomarCarrito(token: string): Promise<CarritoRetomado> {
  return pedir<CarritoRetomado>(`carrito&token=${encodeURIComponent(token)}`);
}
