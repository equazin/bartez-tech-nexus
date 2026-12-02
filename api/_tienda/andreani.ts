import { timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

import {
  consultarSeguimientoDeAndreani,
  enlaceDeAndreani,
  hayCredencialesDeAndreani,
  numeroDeAndreani,
  type SeguimientoDeAndreani,
} from "../_shared/andreani.js";
import { fail, methodNotAllowed, ok } from "../_shared/http.js";
import { getRoleFromRequest } from "../_shared/roles.js";
import { getSupabaseAdmin, getSupabaseClient } from "../_shared/supabaseServer.js";
import { cambiarEstadoDeLaTienda, type PedidoActual } from "./orders.js";

/**
 * Seguimiento de los envíos de Andreani (/api/tienda?modulo=andreani&recurso=...):
 * - seguir (cron o panel): consulta en Andreani los envíos cargados a mano que están en camino, guarda lo último que
 *   pasó y pasa la compra a entregada cuando Andreani la entregó al comprador. Con `pedido=<id>` consulta solo esa
 *   compra (el botón "Consultar ahora" del panel), en cualquier estado.
 * - estado (panel): si están las credenciales, la última corrida y la dirección para los avisos de Andreani.
 * - aviso (Andreani, "Novedades push"): un cambio de estado de un envío. No se cree lo que dice: se vuelve a consultar
 *   el envío en la API antes de tocar la compra. Solo anda con ANDREANI_AVISO_USUARIO y ANDREANI_AVISO_CLAVE, que son
 *   las credenciales que se le dan a Andreani al pedir el servicio.
 *
 * Pasar a entregada usa el mismo camino que el panel (cambiarEstadoDeLaTienda): manda el mail de entrega, emite el
 * cupón de la próxima compra si está activo y el trigger de la base acredita los puntos. Repetir una consulta no
 * duplica nada: una compra entregada ya no vuelve a pasar a entregada.
 */

/** Una compra se sigue hasta 60 días después de despachada. */
const DIAS_DE_SEGUIMIENTO = 60;
/** Con el tope de 60 s de la función, no se empieza otra consulta pasados 45 s. */
const TIEMPO_PARA_CONSULTAR_MS = 45_000;
const CLAVE_DE_LA_ULTIMA_CORRIDA = "andreani_seguimiento";

const COLUMNAS =
  "id, client_id, status, origen, pagado_en, order_number, shipping_provider, tracking_number, envio_seguimiento_url, envio_estado, envio_estado_en, envio_movimientos, envio_consultado_en, envio_consulta_error, enviado_en, entregado_en";

interface PedidoConEnvio extends PedidoActual {
  order_number: string | null;
  shipping_provider: string | null;
  tracking_number: string | null;
  envio_seguimiento_url: string | null;
  envio_estado: string | null;
  envio_estado_en: string | null;
  envio_movimientos: unknown;
  envio_consultado_en: string | null;
  envio_consulta_error: string | null;
  enviado_en: string | null;
  entregado_en: string | null;
}

type Resultado = "entregado" | "actualizado" | "sin_numero" | "error";

interface ResultadoDelPedido {
  id: number;
  numero_de_compra: string | null;
  resultado: Resultado;
  estado?: string;
  devolucion?: boolean;
  error?: string;
}

interface Corrida {
  empezo: string;
  termino: string;
  disparada_por: "cron" | "panel" | "aviso";
  consultados: number;
  entregados: number;
  con_error: number;
  pendientes: number;
  error?: string;
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

function esElCron(req: VercelRequest): boolean {
  const secreto = process.env.CRON_SECRET?.trim();
  return Boolean(secreto) && req.headers.authorization === `Bearer ${secreto}`;
}

async function esAdmin(req: VercelRequest): Promise<boolean> {
  const supabase = getSupabaseClient(req);
  return (await getRoleFromRequest(req, supabase)) === "admin";
}

const sitio = () => (process.env.VITE_SITE_URL?.trim() || process.env.API_ALLOWED_ORIGIN?.split(",")[0]?.trim() || "").replace(/\/$/, "");

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const recurso = String(req.query.recurso ?? "");
  try {
    switch (recurso) {
      case "seguir":
        return await seguir(req, res);
      case "estado":
        return await estado(req, res);
      case "aviso":
        return await aviso(req, res);
      default:
        return fail(res, "No existe ese recurso de Andreani.", 404);
    }
  } catch (e: unknown) {
    console.error(`[andreani:${recurso}]`, mensaje(e));
    return fail(res, mensaje(e), 500);
  }
}

// ── Una compra ──────────────────────────────────────────────────────────────

/** Consulta el envío de una compra en Andreani, guarda lo que se supo y la pasa a entregada si corresponde. */
async function seguirPedido(pedido: PedidoConEnvio): Promise<ResultadoDelPedido> {
  const supabase = getSupabaseAdmin();
  const base = { id: pedido.id, numero_de_compra: pedido.order_number };
  const ahora = new Date().toISOString();
  const numero = numeroDeAndreani(pedido.tracking_number);
  if (!numero) {
    const error = "El seguimiento cargado no es un número de Andreani.";
    await supabase.from("orders").update({ envio_consultado_en: ahora, envio_consulta_error: error }).eq("id", pedido.id);
    return { ...base, resultado: "sin_numero", error };
  }

  let seguimiento: SeguimientoDeAndreani;
  try {
    seguimiento = await consultarSeguimientoDeAndreani(numero);
  } catch (e: unknown) {
    const error = mensaje(e).slice(0, 300);
    await supabase.from("orders").update({ envio_consultado_en: ahora, envio_consulta_error: error }).eq("id", pedido.id);
    return { ...base, resultado: "error", error };
  }

  const { error: errorAlGuardar } = await supabase
    .from("orders")
    .update({
      tracking_number: numero,
      envio_seguimiento_url: pedido.envio_seguimiento_url ?? enlaceDeAndreani(numero),
      envio_estado: seguimiento.estado,
      envio_estado_en: seguimiento.estadoEn,
      envio_movimientos: seguimiento.movimientos,
      envio_consultado_en: ahora,
      envio_consulta_error: seguimiento.devolucion ? "Andreani informa que el envío vuelve al remitente: revisalo." : null,
    })
    .eq("id", pedido.id);
  if (errorAlGuardar) console.error("[andreani] No se pudo guardar el seguimiento:", pedido.id, errorAlGuardar.message);

  if (seguimiento.entregado && pedido.status === "enviado") {
    const r = await cambiarEstadoDeLaTienda(pedido, "entregado", {}, null);
    if (r.error) {
      console.error("[andreani] No se pudo pasar a entregada:", pedido.id, r.error);
      return { ...base, resultado: "error", estado: seguimiento.estado, error: r.error };
    }
    return { ...base, resultado: "entregado", estado: seguimiento.estado };
  }
  return { ...base, resultado: "actualizado", estado: seguimiento.estado, devolucion: seguimiento.devolucion };
}

async function leerPedido(id: number): Promise<PedidoConEnvio | null> {
  const { data, error } = await getSupabaseAdmin().from("orders").select(COLUMNAS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as PedidoConEnvio | null) ?? null;
}

// ── Recursos ────────────────────────────────────────────────────────────────

async function seguir(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, ["GET", "POST"]);
  const delCron = esElCron(req);
  if (!delCron && !(await esAdmin(req))) return fail(res, "Solo para administradores", 403);

  if (!hayCredencialesDeAndreani()) {
    if (delCron) return ok(res, { apagado: true });
    return fail(res, "Andreani todavía no está conectado: faltan ANDREANI_USUARIO y ANDREANI_CLAVE en las variables de entorno de Vercel.", 409);
  }

  // Una sola compra: el botón del panel.
  const idPedido = Math.trunc(Number(req.query.pedido ?? 0));
  if (idPedido > 0) {
    const pedido = await leerPedido(idPedido);
    if (!pedido || pedido.origen !== "tienda") return fail(res, "No existe esa compra de la tienda.", 404);
    if ((pedido.shipping_provider ?? "").toLowerCase() !== "andreani") return fail(res, "Esta compra no tiene cargado un envío de Andreani.", 409);
    const resultado = await seguirPedido(pedido);
    return ok(res, { resultado, pedido: await leerPedido(idPedido) });
  }

  return ok(res, await seguirTodos(delCron ? "cron" : "panel"));
}

/** Las compras despachadas por Andreani que siguen en camino, de la más vieja a la más nueva. */
async function seguirTodos(disparadaPor: Corrida["disparada_por"]): Promise<Corrida & { pedidos: ResultadoDelPedido[] }> {
  const inicio = Date.now();
  const desde = new Date(inicio - DIAS_DE_SEGUIMIENTO * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("orders")
    .select(COLUMNAS)
    .eq("origen", "tienda")
    .eq("shipping_provider", "andreani")
    .eq("status", "enviado")
    .not("tracking_number", "is", null)
    .or(`enviado_en.is.null,enviado_en.gte."${desde}"`)
    .order("enviado_en", { ascending: true, nullsFirst: true })
    .limit(100);
  if (error) throw new Error(error.message);

  const pedidos = (data ?? []) as unknown as PedidoConEnvio[];
  const resultados: ResultadoDelPedido[] = [];
  for (const pedido of pedidos) {
    if (Date.now() - inicio > TIEMPO_PARA_CONSULTAR_MS) break;
    resultados.push(await seguirPedido(pedido));
  }

  const corrida: Corrida = {
    empezo: new Date(inicio).toISOString(),
    termino: new Date().toISOString(),
    disparada_por: disparadaPor,
    consultados: resultados.length,
    entregados: resultados.filter((r) => r.resultado === "entregado").length,
    con_error: resultados.filter((r) => r.resultado === "error" || r.resultado === "sin_numero").length,
    pendientes: pedidos.length - resultados.length,
  };
  // Si fallaron todas por lo mismo (por ejemplo, credenciales rechazadas), queda a la vista en el panel.
  const errores = [...new Set(resultados.map((r) => r.error).filter((e): e is string => Boolean(e)))];
  if (resultados.length > 0 && corrida.con_error === resultados.length && errores.length === 1) corrida.error = errores[0];

  const { error: errorAlGuardar } = await supabase
    .from("tienda_configuracion")
    .upsert({ clave: CLAVE_DE_LA_ULTIMA_CORRIDA, valor: corrida, actualizado_en: corrida.termino }, { onConflict: "clave" });
  if (errorAlGuardar) console.error("[andreani] No se pudo guardar la corrida:", errorAlGuardar.message);

  return { ...corrida, pedidos: resultados };
}

async function estado(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);
  if (!(await esAdmin(req))) return fail(res, "Solo para administradores", 403);
  const { data } = await getSupabaseAdmin().from("tienda_configuracion").select("valor").eq("clave", CLAVE_DE_LA_ULTIMA_CORRIDA).maybeSingle();
  const ultima = (data as { valor: Partial<Corrida> } | null)?.valor;
  return ok(res, {
    credenciales: hayCredencialesDeAndreani(),
    prueba: Boolean(process.env.ANDREANI_API_URL?.trim() && /apisqa/i.test(process.env.ANDREANI_API_URL)),
    avisos: credencialesDelAviso() !== null,
    direccion_de_avisos: `${sitio()}/api/tienda?modulo=andreani&recurso=aviso`,
    ultima_corrida: ultima && ultima.termino ? ultima : null,
  });
}

// ── Avisos de Andreani (Novedades push) ─────────────────────────────────────

function credencialesDelAviso(): { usuario: string; clave: string } | null {
  const usuario = process.env.ANDREANI_AVISO_USUARIO?.trim();
  const clave = process.env.ANDREANI_AVISO_CLAVE?.trim();
  return usuario && clave ? { usuario, clave } : null;
}

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Andreani se autentica con Basic (usuario y clave) o con Bearer (la clave sola), según lo que se le pida al darlo de alta. */
function avisoAutorizado(req: VercelRequest): boolean {
  const credenciales = credencialesDelAviso();
  const encabezado = req.headers.authorization ?? "";
  if (!credenciales || !encabezado) return false;
  if (encabezado.startsWith("Bearer ")) return iguales(encabezado.slice(7).trim(), credenciales.clave);
  if (encabezado.startsWith("Basic ")) {
    const decodificado = Buffer.from(encabezado.slice(6).trim(), "base64").toString("utf8");
    return iguales(decodificado, `${credenciales.usuario}:${credenciales.clave}`);
  }
  return false;
}

/** Andreani espera { message, error, status: "OK" | "ERROR" }; ante un 5xx reintenta tres veces, cada 5 minutos. */
function respuestaDelAviso(res: VercelResponse, codigo: number, estadoDelAviso: "OK" | "ERROR", texto: string) {
  return res.status(codigo).json({ message: estadoDelAviso === "OK" ? texto : "", error: estadoDelAviso === "ERROR" ? texto : "", status: estadoDelAviso });
}

async function aviso(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  if (!avisoAutorizado(req)) return respuestaDelAviso(res, 401, "ERROR", "Aviso no autorizado.");
  if (!hayCredencialesDeAndreani()) return respuestaDelAviso(res, 503, "ERROR", "El seguimiento de Andreani está apagado.");

  const cuerpo = (req.body ?? {}) as Record<string, unknown>;
  const crudo = Object.entries(cuerpo).find(([k]) => k.toLowerCase() === "numerodeenvio")?.[1];
  const numero = numeroDeAndreani(typeof crudo === "number" ? String(crudo) : typeof crudo === "string" ? crudo : null);
  if (!numero) return respuestaDelAviso(res, 200, "OK", "Sin número de envío: ignorado.");

  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .select(COLUMNAS)
    .eq("origen", "tienda")
    .eq("shipping_provider", "andreani")
    .eq("tracking_number", numero)
    .limit(5);
  if (error) return respuestaDelAviso(res, 500, "ERROR", "No se pudo leer la compra.");
  const pedidos = (data ?? []) as unknown as PedidoConEnvio[];
  if (pedidos.length === 0) return respuestaDelAviso(res, 200, "OK", "No hay una compra con ese envío.");

  const resultados: ResultadoDelPedido[] = [];
  for (const pedido of pedidos) resultados.push(await seguirPedido(pedido));
  // Si la consulta a la API falló, un 5xx hace que Andreani reintente.
  if (resultados.some((r) => r.resultado === "error")) return respuestaDelAviso(res, 502, "ERROR", "No se pudo confirmar el envío con la API de Andreani.");
  return respuestaDelAviso(res, 200, "OK", resultados.some((r) => r.resultado === "entregado") ? "Compra entregada." : "Recibido.");
}
