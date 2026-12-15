import { createHash, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

import {
  consultarSeguimientoDeAndreani,
  enlaceDeAndreani,
  ErrorDeCredencialesDeAndreani,
  hayCredencialesDeAndreani,
  numeroDeAndreani,
  type SeguimientoDeAndreani,
} from "../_shared/andreani.js";
import type { ResultadoDelAviso } from "../_shared/avisos.js";
import { fail, methodNotAllowed, ok } from "../_shared/http.js";
import { getRoleFromRequest } from "../_shared/roles.js";
import { getSupabaseAdmin, getSupabaseClient } from "../_shared/supabaseServer.js";
import { cambiarEstadoDeLaTienda, type PedidoActual } from "./orders.js";

/**
 * Seguimiento de los envíos de Andreani (/api/tienda?modulo=andreani&recurso=...):
 * - seguir (cron o panel): consulta en Andreani los envíos cargados a mano que están en camino, guarda lo último que
 *   pasó y pasa la compra a entregada cuando Andreani la entregó al comprador. Con `pedido=<id>` consulta solo esa
 *   compra (el botón "Consultar ahora" del panel), en cualquier estado; con `sin_aviso=1`, si pasa a entregada no le
 *   manda el mail al comprador (la casilla "Notificar al cliente" del panel).
 * - estado (panel): si están las credenciales, la última corrida y la dirección para los avisos de Andreani.
 * - aviso (Andreani, "Novedades push"): un cambio de estado de un envío. No se cree lo que dice: se vuelve a consultar
 *   el envío en la API antes de tocar la compra. Solo anda con ANDREANI_AVISO_USUARIO y ANDREANI_AVISO_CLAVE, que son
 *   las credenciales que se le dan a Andreani al pedir el servicio.
 * - actualizar (la tienda): el comprador abrió su compra (con el enlace del email o con su email y el número). Si la
 *   compra va en camino por Andreani y la última consulta tiene más de una hora, se vuelve a consultar. La hora de la
 *   consulta se marca antes de preguntar, así dos páginas abiertas a la vez no consultan dos veces.
 *
 * Pasar a entregada usa el mismo camino que el panel (cambiarEstadoDeLaTienda): manda el mail de entrega, emite el
 * cupón de la próxima compra si está activo y el trigger de la base acredita los puntos, con la fecha en que Andreani
 * la entregó. Repetir una consulta no duplica nada: el paso se hace solo si la compra sigue en camino y con el mismo
 * número de seguimiento que se consultó.
 *
 * Una compra que también lleva productos que despacha directo un mayorista no pasa sola a entregada: Andreani entregó
 * solo lo que despachó Teqo. Queda el aviso en el panel para marcarla a mano cuando llegue lo otro.
 */

/** Una compra se sigue hasta 60 días después de despachada. */
const DIAS_DE_SEGUIMIENTO = 60;
/** Al abrir la compra, se vuelve a consultar Andreani si la última consulta tiene más de una hora. */
const MINUTOS_ENTRE_CONSULTAS_DEL_COMPRADOR = 60;
/** La consulta que pide la página del comprador no lo hace esperar más de esto. */
const TIEMPO_PARA_EL_COMPRADOR_MS = 15_000;
/** Con el tope de 60 s de la función: no se empieza otra consulta pasados 35 s, y ninguna espera más allá de los 50 s. */
const TIEMPO_PARA_EMPEZAR_MS = 35_000;
const TIEMPO_PARA_ESPERAR_MS = 50_000;
/** Si Andreani no conoce el número pasados estos días desde el despacho, probablemente esté mal cargado. */
const DIAS_PARA_AVISAR_NUMERO_DESCONOCIDO = 2;
const TAREA = "andreani_seguimiento";

const COLUMNAS =
  "id, client_id, status, origen, pagado_en, order_number, shipping_provider, tracking_number, envio_seguimiento_url, envio_estado, envio_estado_en, envio_movimientos, envio_consultado_en, envio_consulta_error, enviado_en, entregado_en, created_at";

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
  created_at: string | null;
}

type Resultado = "entregado" | "actualizado" | "sin_numero" | "error";

interface ResultadoDelPedido {
  id: number;
  numero_de_compra: string | null;
  resultado: Resultado;
  estado?: string;
  devolucion?: boolean;
  /** Andreani la entregó, pero la compra lleva productos que despacha directo un mayorista: se marca a mano. */
  falta_lo_directo?: boolean;
  /** El mail de entrega, cuando la consulta del panel la pasó a entregada. */
  mail?: { enviado: boolean; motivo?: string };
  error?: string;
}

interface Corrida {
  empezo: string;
  termino: string;
  disparada_por: "cron" | "panel";
  consultados: number;
  entregados: number;
  con_error: number;
  pendientes: number;
  error?: string;
}

interface OpcionesDelSeguimiento {
  /** Hasta cuándo se espera a Andreani (Date.now()). */
  limite?: number;
  /** El mail de entrega sale después de responder (corridas y avisos) o se espera para contar cómo salió (panel). */
  mailDespues: boolean;
  sinAviso?: boolean;
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Compara dos secretos en tiempo constante, sin dejar ver ni el largo. */
function iguales(a: string, b: string): boolean {
  const resumen = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(resumen(a), resumen(b));
}

function esElCron(req: VercelRequest): boolean {
  const secreto = process.env.CRON_SECRET?.trim();
  return Boolean(secreto) && iguales(req.headers.authorization ?? "", `Bearer ${secreto}`);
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
      case "actualizar":
        return await actualizar(req, res);
      default:
        return fail(res, "No existe ese recurso de Andreani.", 404);
    }
  } catch (e: unknown) {
    console.error(`[andreani:${recurso}]`, mensaje(e));
    return fail(res, mensaje(e), 500);
  }
}

// ── Una compra ──────────────────────────────────────────────────────────────

/** La compra lleva productos de Teqo y productos que despacha directo un mayorista: Andreani no lleva todo. */
async function llevaProductosDirectos(pedidoId: number): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { data: lineas, error } = await supabase.from("order_items").select("product_id, quantity").eq("order_id", pedidoId).not("product_id", "is", null);
  if (error) throw new Error(`No se pudieron leer los productos de la compra: ${error.message}`);
  const items = ((lineas ?? []) as Array<{ product_id: number; quantity: number }>).map((l) => ({ product_id: l.product_id, cantidad: l.quantity }));
  if (items.length === 0) return false;
  const { data: partes, error: errorPartes } = await supabase.rpc("tienda_envio_partes", { p_items: items });
  if (errorPartes) throw new Error(`No se pudo saber quién despacha cada producto: ${errorPartes.message}`);
  const lista = (partes ?? []) as Array<{ directo: boolean }>;
  return lista.some((p) => p.directo) && lista.some((p) => !p.directo);
}

function diasDesde(fecha: string | null): number {
  if (!fecha) return 0;
  const tiempo = new Date(fecha).getTime();
  return Number.isNaN(tiempo) ? 0 : (Date.now() - tiempo) / (24 * 60 * 60 * 1000);
}

/** Lo que se muestra en el panel como aviso de la última consulta, o null si no hay nada que avisar. */
function avisoDelSeguimiento(pedido: PedidoConEnvio, s: SeguimientoDeAndreani, faltaLoDirecto: boolean): string | null {
  if (faltaLoDirecto) return "Andreani entregó lo que despachó Teqo, pero la compra también lleva productos que despacha directo el mayorista. Marcala entregada cuando llegue todo.";
  if (s.devolucion) return "Andreani informa que el envío vuelve al remitente: revisalo.";
  if (!s.encontrado && diasDesde(pedido.enviado_en ?? pedido.created_at) > DIAS_PARA_AVISAR_NUMERO_DESCONOCIDO) {
    return "Andreani no encuentra ese número de envío: revisá que esté bien cargado.";
  }
  return null;
}

/**
 * Consulta el envío de una compra en Andreani, guarda lo que se supo y la pasa a entregada si corresponde. Lo que se
 * guarda y el paso a entregada se hacen solo si la compra sigue con el mismo transporte y el mismo número que se
 * consultaron: si alguien los corrigió en el panel mientras tanto, la consulta no pisa la corrección.
 */
async function seguirPedido(pedido: PedidoConEnvio, opciones: OpcionesDelSeguimiento): Promise<ResultadoDelPedido> {
  const supabase = getSupabaseAdmin();
  const base = { id: pedido.id, numero_de_compra: pedido.order_number };
  const ahora = new Date().toISOString();
  const guardarSiSigueIgual = (cambios: Record<string, unknown>) =>
    supabase
      .from("orders")
      .update(cambios)
      .eq("id", pedido.id)
      .eq("shipping_provider", "andreani")
      .eq("tracking_number", pedido.tracking_number ?? "")
      .select("id");

  const numero = numeroDeAndreani(pedido.tracking_number);
  if (!numero) {
    const error = "El seguimiento cargado no es un número de Andreani.";
    await guardarSiSigueIgual({ envio_consultado_en: ahora, envio_consulta_error: error });
    return { ...base, resultado: "sin_numero", error };
  }

  let seguimiento: SeguimientoDeAndreani;
  try {
    seguimiento = await consultarSeguimientoDeAndreani(numero, opciones.limite);
  } catch (e: unknown) {
    if (e instanceof ErrorDeCredencialesDeAndreani) throw e;
    const error = mensaje(e).slice(0, 300);
    await guardarSiSigueIgual({ envio_consultado_en: ahora, envio_consulta_error: error });
    return { ...base, resultado: "error", error };
  }

  const pasaAEntregada = seguimiento.entregado && pedido.status === "enviado";
  const faltaLoDirecto = pasaAEntregada ? await llevaProductosDirectos(pedido.id) : false;

  const { data: guardadas, error: errorAlGuardar } = await guardarSiSigueIgual({
    tracking_number: numero,
    envio_seguimiento_url: pedido.envio_seguimiento_url ?? enlaceDeAndreani(numero),
    envio_estado: seguimiento.estado,
    envio_estado_en: seguimiento.estadoEn,
    envio_movimientos: seguimiento.movimientos,
    envio_consultado_en: ahora,
    envio_consulta_error: avisoDelSeguimiento(pedido, seguimiento, faltaLoDirecto),
  });
  if (errorAlGuardar) {
    console.error("[andreani] No se pudo guardar el seguimiento:", pedido.id, errorAlGuardar.message);
    return { ...base, resultado: "error", estado: seguimiento.estado, error: "No se pudo guardar el seguimiento." };
  }
  // Cambiaron el transporte o el número mientras se consultaba: lo consultado ya no corresponde.
  if (!guardadas || guardadas.length === 0) return { ...base, resultado: "actualizado", estado: seguimiento.estado };

  if (!pasaAEntregada || faltaLoDirecto) {
    return { ...base, resultado: "actualizado", estado: seguimiento.estado, devolucion: seguimiento.devolucion, falta_lo_directo: faltaLoDirecto || undefined };
  }

  const r = await cambiarEstadoDeLaTienda(
    pedido,
    "entregado",
    seguimiento.entregadoEn ? { entregado_en: seguimiento.entregadoEn } : {},
    null,
    { sinAviso: opciones.sinAviso, avisoDespues: opciones.mailDespues },
  );
  if (r.error) {
    // Otro (el panel, un aviso u otra corrida) ya la cambió: no es un error de la consulta.
    if (r.estado === 409) return { ...base, resultado: "actualizado", estado: seguimiento.estado };
    console.error("[andreani] No se pudo pasar a entregada:", pedido.id, r.error);
    return { ...base, resultado: "error", estado: seguimiento.estado, error: r.error };
  }
  const mail = opciones.sinAviso ? { enviado: false, motivo: "No se pidió avisar al comprador." } : mailDelAviso(r.aviso);
  return { ...base, resultado: "entregado", estado: seguimiento.estado, ...(mail ? { mail } : {}) };
}

function mailDelAviso(aviso: ResultadoDelAviso | undefined): ResultadoDelPedido["mail"] {
  if (!aviso) return undefined;
  return aviso.enviado ? { enviado: true } : { enviado: false, motivo: aviso.motivo };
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
    try {
      const resultado = await seguirPedido(pedido, {
        limite: Date.now() + TIEMPO_PARA_ESPERAR_MS,
        mailDespues: false,
        sinAviso: String(req.query.sin_aviso ?? "") === "1",
      });
      return ok(res, { resultado, pedido: await leerPedido(idPedido) });
    } catch (e: unknown) {
      if (e instanceof ErrorDeCredencialesDeAndreani) return fail(res, e.message, 409);
      throw e;
    }
  }

  return ok(res, await seguirTodos(delCron ? "cron" : "panel"));
}

/** Las compras despachadas por Andreani que siguen en camino, empezando por las que hace más que no se consultan. */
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
    .or(`enviado_en.gte."${desde}",and(enviado_en.is.null,created_at.gte."${desde}")`)
    .order("envio_consultado_en", { ascending: true, nullsFirst: true })
    .order("enviado_en", { ascending: true, nullsFirst: true })
    .limit(100);
  if (error) throw new Error(error.message);

  const pedidos = (data ?? []) as unknown as PedidoConEnvio[];
  const resultados: ResultadoDelPedido[] = [];
  let errorGeneral: string | undefined;
  for (const pedido of pedidos) {
    if (Date.now() - inicio > TIEMPO_PARA_EMPEZAR_MS) break;
    try {
      resultados.push(await seguirPedido(pedido, { limite: inicio + TIEMPO_PARA_ESPERAR_MS, mailDespues: true }));
    } catch (e: unknown) {
      // Credenciales rechazadas: no se insiste con las demás compras.
      if (e instanceof ErrorDeCredencialesDeAndreani) {
        errorGeneral = e.message;
        break;
      }
      resultados.push({ id: pedido.id, numero_de_compra: pedido.order_number, resultado: "error", error: mensaje(e).slice(0, 300) });
    }
  }

  const conError = resultados.filter((r) => r.resultado === "error" || r.resultado === "sin_numero").length;
  const errores = [...new Set(resultados.map((r) => r.error).filter((e): e is string => Boolean(e)))];
  const corrida: Corrida = {
    empezo: new Date(inicio).toISOString(),
    termino: new Date().toISOString(),
    disparada_por: disparadaPor,
    consultados: resultados.length,
    entregados: resultados.filter((r) => r.resultado === "entregado").length,
    con_error: conError,
    pendientes: pedidos.length - resultados.length,
    // Si fallaron todas por lo mismo, queda a la vista en el panel.
    ...(errorGeneral
      ? { error: errorGeneral }
      : resultados.length > 0 && conError === resultados.length && errores.length === 1
        ? { error: errores[0] }
        : {}),
  };

  // En su propia tabla: escribir en tienda_configuracion recalcularía los precios de todo el catálogo.
  const { error: errorAlGuardar } = await supabase
    .from("tienda_tareas")
    .upsert({ clave: TAREA, valor: corrida, actualizado_en: corrida.termino }, { onConflict: "clave" });
  if (errorAlGuardar) console.error("[andreani] No se pudo guardar la corrida:", errorAlGuardar.message);

  return { ...corrida, pedidos: resultados };
}

async function estado(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);
  if (!(await esAdmin(req))) return fail(res, "Solo para administradores", 403);
  const { data } = await getSupabaseAdmin().from("tienda_tareas").select("valor").eq("clave", TAREA).maybeSingle();
  const ultima = (data as { valor: Partial<Corrida> } | null)?.valor;
  return ok(res, {
    credenciales: hayCredencialesDeAndreani(),
    prueba: /apisqa/i.test(process.env.ANDREANI_API_URL ?? ""),
    avisos: credencialesDelAviso() !== null,
    direccion_de_avisos: `${sitio()}/api/tienda?modulo=andreani&recurso=aviso`,
    ultima_corrida: ultima && ultima.termino ? ultima : null,
  });
}

// ── La página del comprador ─────────────────────────────────────────────────

const textoDe = (valor: unknown, largo: number): string => (typeof valor === "string" ? valor.trim().slice(0, largo) : "");

/** La compra que abrió el comprador: con el id y el token del enlace, o con el email y el número de pedido. */
async function compraDelComprador(cuerpo: Record<string, unknown>): Promise<number | null> {
  const supabase = getSupabaseAdmin();
  const id = Math.trunc(Number(cuerpo.id ?? 0));
  const token = textoDe(cuerpo.token, 200);
  const email = textoDe(cuerpo.email, 320);
  const numero = textoDe(cuerpo.numero, 40);
  // Las mismas funciones que usa la tienda para mostrar la compra: si no la muestran, no se consulta nada.
  const { data, error } =
    id > 0 && token
      ? await supabase.rpc("tienda_pedido", { p_id: id, p_token: token })
      : email && numero
        ? await supabase.rpc("tienda_pedido_por_email", { p_email: email, p_numero: numero })
        : { data: null, error: null };
  if (error) throw new Error(error.message);
  const encontrado = Number((data as { id?: unknown } | null)?.id ?? 0);
  return encontrado > 0 ? encontrado : null;
}

async function actualizar(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  const id = await compraDelComprador((req.body ?? {}) as Record<string, unknown>);
  if (!id) return fail(res, "No encontramos esa compra.", 404);
  if (!hayCredencialesDeAndreani()) return ok(res, { actualizado: false });

  const pedido = await leerPedido(id);
  const ahora = Date.now();
  const sigueEnCamino =
    pedido !== null &&
    pedido.origen === "tienda" &&
    (pedido.shipping_provider ?? "").toLowerCase() === "andreani" &&
    pedido.status === "enviado" &&
    Boolean(pedido.tracking_number) &&
    diasDesde(pedido.enviado_en ?? pedido.created_at) <= DIAS_DE_SEGUIMIENTO;
  if (!pedido || !sigueEnCamino) return ok(res, { actualizado: false });

  // Se marca la hora antes de consultar: si otra página ya la marcó en la última hora, no se consulta de nuevo.
  const hace = new Date(ahora - MINUTOS_ENTRE_CONSULTAS_DEL_COMPRADOR * 60 * 1000).toISOString();
  const { data: tomadas, error } = await getSupabaseAdmin()
    .from("orders")
    .update({ envio_consultado_en: new Date(ahora).toISOString() })
    .eq("id", id)
    .eq("shipping_provider", "andreani")
    .eq("status", "enviado")
    .or(`envio_consultado_en.is.null,envio_consultado_en.lt."${hace}"`)
    .select("id");
  if (error) throw new Error(error.message);
  if (!tomadas || tomadas.length === 0) return ok(res, { actualizado: false });

  try {
    const resultado = await seguirPedido(pedido, { limite: ahora + TIEMPO_PARA_EL_COMPRADOR_MS, mailDespues: true });
    return ok(res, { actualizado: resultado.resultado === "actualizado" || resultado.resultado === "entregado" });
  } catch (e: unknown) {
    // Credenciales rechazadas: la página sigue con lo último que se sabía.
    if (e instanceof ErrorDeCredencialesDeAndreani) return ok(res, { actualizado: false });
    throw e;
  }
}

// ── Avisos de Andreani (Novedades push) ─────────────────────────────────────

function credencialesDelAviso(): { usuario: string; clave: string } | null {
  const usuario = process.env.ANDREANI_AVISO_USUARIO?.trim();
  const clave = process.env.ANDREANI_AVISO_CLAVE?.trim();
  return usuario && clave ? { usuario, clave } : null;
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

async function comprasConElEnvio(numero: string): Promise<PedidoConEnvio[]> {
  const supabase = getSupabaseAdmin();
  const consulta = () => supabase.from("orders").select(COLUMNAS).eq("origen", "tienda").eq("shipping_provider", "andreani");
  const { data, error } = await consulta().eq("tracking_number", numero).limit(5);
  if (error) throw new Error(error.message);
  if (data && data.length > 0) return data as unknown as PedidoConEnvio[];
  // Un número cargado con otro formato (el link, espacios, minúsculas): el número ya se validó, son solo letras y cifras.
  const { data: parecidas, error: errorParecidas } = await consulta().ilike("tracking_number", `%${numero}%`).limit(5);
  if (errorParecidas) throw new Error(errorParecidas.message);
  return ((parecidas ?? []) as unknown as PedidoConEnvio[]).filter((p) => numeroDeAndreani(p.tracking_number) === numero);
}

async function aviso(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  if (!avisoAutorizado(req)) return respuestaDelAviso(res, 401, "ERROR", "Aviso no autorizado.");
  if (!hayCredencialesDeAndreani()) return respuestaDelAviso(res, 503, "ERROR", "El seguimiento de Andreani está apagado.");

  const cuerpo = (req.body ?? {}) as Record<string, unknown>;
  const crudo = Object.entries(cuerpo).find(([k]) => k.toLowerCase() === "numerodeenvio")?.[1];
  const texto = typeof crudo === "number" ? String(crudo) : typeof crudo === "string" ? crudo : "";
  const numero = texto.length <= 40 ? numeroDeAndreani(texto) : null;
  // Siempre la misma respuesta, haya o no una compra con ese envío.
  if (!numero) return respuestaDelAviso(res, 200, "OK", "Recibido.");

  let pedidos: PedidoConEnvio[];
  try {
    pedidos = await comprasConElEnvio(numero);
  } catch {
    return respuestaDelAviso(res, 500, "ERROR", "No se pudo leer la compra.");
  }

  const resultados: ResultadoDelPedido[] = [];
  try {
    for (const pedido of pedidos) resultados.push(await seguirPedido(pedido, { limite: Date.now() + TIEMPO_PARA_ESPERAR_MS, mailDespues: true }));
  } catch {
    return respuestaDelAviso(res, 502, "ERROR", "No se pudo confirmar el envío con la API de Andreani.");
  }
  // Si la consulta a la API falló, un 5xx hace que Andreani reintente.
  if (resultados.some((r) => r.resultado === "error")) return respuestaDelAviso(res, 502, "ERROR", "No se pudo confirmar el envío con la API de Andreani.");
  return respuestaDelAviso(res, 200, "OK", "Recibido.");
}
