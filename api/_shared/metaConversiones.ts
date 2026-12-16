import { createHash } from "node:crypto";

/**
 * API de Conversiones de Meta: la compra también sale desde el servidor, con el mismo id de evento que la del píxel
 * (el número de pedido), así Meta la cuenta una sola vez y no la pierde cuando el navegador bloquea el píxel.
 *
 * - Sin META_CAPI_TOKEN no hace nada (se activa cargando el token en el hosting; nunca va en el repositorio).
 * - El píxel sale de META_PIXEL_ID o, si no está, del mismo que usa el navegador (es público).
 * - Los datos personales viajan solo cifrados con SHA-256 (email y teléfono), como pide Meta. Nunca tira.
 */

const PIXEL_DEL_NAVEGADOR = "1942363966741671";
const VERSION_DE_LA_API = "v21.0";
const ESPERA_MS = 8_000;
const MONEDA = "ARS";

export interface CompraParaMeta {
  numero: string;
  total: number;
  envioCosto: number | null;
  email: string | null;
  telefono: string | null;
  items: Array<{ productoId: number | null; sku: string | null; cantidad: number }>;
}

export interface ContextoDelNavegador {
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  url?: string | null;
}

export const configDeMeta = () => ({
  token: process.env.META_CAPI_TOKEN?.trim() || null,
  pixel: process.env.META_PIXEL_ID?.trim() || PIXEL_DEL_NAVEGADOR,
  codigoDePrueba: process.env.META_CAPI_TEST_CODE?.trim() || null,
});

const sha256 = (valor: string) => createHash("sha256").update(valor).digest("hex");

/** Email en minúsculas y sin espacios, cifrado. */
export function emailCifrado(email: string | null | undefined): string | null {
  const limpio = (email ?? "").trim().toLowerCase();
  return limpio.includes("@") ? sha256(limpio) : null;
}

/** Teléfono solo con dígitos y con el 54 adelante (Argentina), cifrado. */
export function telefonoCifrado(telefono: string | null | undefined): string | null {
  let digitos = (telefono ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (digitos.length < 8) return null;
  if (!digitos.startsWith("54")) digitos = `54${digitos}`;
  return sha256(digitos);
}

/** El evento Purchase tal como lo pide Meta. Igual que el del píxel: valor sin envío, ids de producto = sku o id. */
export function eventoDeCompra(compra: CompraParaMeta, contexto: ContextoDelNavegador, ahora = new Date()) {
  const conProducto = compra.items.filter((i) => i.productoId);
  const ids = conProducto.map((i) => i.sku || String(i.productoId));
  const valor = Math.max(0, Number(compra.total) - Number(compra.envioCosto ?? 0));
  const em = emailCifrado(compra.email);
  const ph = telefonoCifrado(compra.telefono);
  const userData: Record<string, unknown> = {};
  if (em) userData.em = [em];
  if (ph) userData.ph = [ph];
  if (contexto.ip) userData.client_ip_address = contexto.ip;
  if (contexto.userAgent) userData.client_user_agent = contexto.userAgent;
  if (contexto.fbp) userData.fbp = contexto.fbp;
  if (contexto.fbc) userData.fbc = contexto.fbc;
  return {
    event_name: "Purchase",
    event_time: Math.floor(ahora.getTime() / 1000),
    event_id: compra.numero,
    action_source: "website",
    ...(contexto.url ? { event_source_url: contexto.url } : {}),
    user_data: userData,
    custom_data: {
      currency: MONEDA,
      value: Math.round(valor * 100) / 100,
      content_ids: ids,
      content_type: "product",
      num_items: conProducto.length,
      order_id: compra.numero,
    },
  };
}

/** Manda la compra a Meta. Devuelve qué pasó; nunca tira. */
export async function enviarCompraAMeta(compra: CompraParaMeta, contexto: ContextoDelNavegador): Promise<{ enviado: boolean; motivo?: string }> {
  const { token, pixel, codigoDePrueba } = configDeMeta();
  if (!token) return { enviado: false, motivo: "sin_token" };
  const control = new AbortController();
  const corte = setTimeout(() => control.abort(), ESPERA_MS);
  try {
    const respuesta = await fetch(`https://graph.facebook.com/${VERSION_DE_LA_API}/${pixel}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: [eventoDeCompra(compra, contexto)],
        access_token: token,
        ...(codigoDePrueba ? { test_event_code: codigoDePrueba } : {}),
      }),
      signal: control.signal,
    });
    if (!respuesta.ok) {
      const texto = (await respuesta.text().catch(() => "")).slice(0, 300);
      console.error("[meta-capi] Meta respondió", respuesta.status, texto);
      return { enviado: false, motivo: `http_${respuesta.status}` };
    }
    return { enviado: true };
  } catch (e) {
    console.error("[meta-capi]", e instanceof Error ? e.message : e);
    return { enviado: false, motivo: "error_de_red" };
  } finally {
    clearTimeout(corte);
  }
}

/** Lee una cookie del encabezado de la consulta. */
export function cookieDe(encabezado: string | undefined, nombre: string): string | null {
  for (const parte of (encabezado ?? "").split(";")) {
    const [clave, ...resto] = parte.trim().split("=");
    if (clave === nombre) return decodeURIComponent(resto.join("=")) || null;
  }
  return null;
}
