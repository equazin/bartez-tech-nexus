import type { VercelRequest, VercelResponse } from "@vercel/node";

import { avisarAlComprador, ESTADO_DEL_RECORDATORIO, esRecordatorio, sitioPublico, type TipoDeRecordatorio } from "../_shared/avisos.js";
import { fail, methodNotAllowed, ok } from "../_shared/http.js";
import { createMailerTransport, getDefaultFromEmail, registroDelEnvio } from "../_shared/mailer.js";
import { carritoSinTerminarHTML } from "../_shared/plantillas.js";
import { getRoleFromRequest } from "../_shared/roles.js";
import { carritoParaRecordarSchema, tokenDeCarritoSchema } from "../_shared/schemas.js";
import { getSupabaseAdmin, getSupabaseClient } from "../_shared/supabaseServer.js";

/**
 * Recordatorios de lo que quedó sin terminar (/api/tienda?modulo=recordatorios&recurso=...):
 *   POST correr             la base (recordatorios_correr, cada 15 minutos): manda lo que corresponde en ese momento.
 *                           Se identifica con una clave que sirve una sola vez (x-teqo-llamada)
 *   POST mandar {order_id, reenviar}  panel: manda a mano el recordatorio de una compra sin pagar, según su estado.
 *                           Con reenviar sale aunque ya se haya mandado
 *   GET  disponible         público: si el checkout puede ofrecer el recordatorio del carrito
 *   POST guardar            público: guarda el carrito de quien marcó que quiere el recordatorio
 *   GET  carrito&token      público: los productos de ese carrito, para retomarlo
 *   POST olvidar {token}    público: borra ese carrito
 *
 * Qué corresponde mandar y cuándo lo decide la base (recordatorios_pendientes, migración 156). Cada recordatorio sale
 * una sola vez: se anota antes de mandarlo y, si falla, no se reintenta solo.
 */

const TAREA = "recordatorios";
const POR_CORRIDA = 20;
/** Con el tope de 60 s de la función, no se empieza otro mail pasado este tiempo: sale en la corrida siguiente. */
const TIEMPO_PARA_EMPEZAR_MS = 35_000;
const GUARDADOS_POR_MINUTO = 20;

interface Pendiente {
  tipo: string;
  order_id: number | null;
  carrito_id: string | null;
}

interface CarritoGuardado {
  id: string;
  token: string;
  email: string;
  nombre: string | null;
  items: Array<{ product_id: number; quantity: number }>;
  servicios: string[];
}

const intentos = new Map<string, number[]>();
function excedeLaTasa(clave: string): boolean {
  const ahora = Date.now();
  const recientes = [...(intentos.get(clave) ?? []).filter((t) => ahora - t < 60_000), ahora];
  intentos.set(clave, recientes);
  if (intentos.size > 5_000) {
    const masVieja = intentos.keys().next().value;
    if (masVieja !== undefined) intentos.delete(masVieja);
  }
  return recientes.length > GUARDADOS_POR_MINUTO;
}

const ipDe = (req: VercelRequest): string => String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();

async function carritosEncendidos(): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("tienda_tareas").select("valor").eq("clave", TAREA).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean((data as { valor: { carritos_desde?: string | null } | null } | null)?.valor?.carritos_desde);
}

async function leerCarrito(columna: "id" | "token", valor: string): Promise<CarritoGuardado | null> {
  const { data, error } = await getSupabaseAdmin().from("carritos_para_recordar").select("id, token, email, nombre, items, servicios").eq(columna, valor).maybeSingle();
  if (error) throw new Error(error.message);
  return data as CarritoGuardado | null;
}

/** Los productos del carrito que se pueden comprar ahora, con su nombre y su dirección en la tienda. */
async function productosDisponibles(carrito: CarritoGuardado): Promise<Array<{ producto_id: number; slug: string; nombre: string; cantidad: number }>> {
  const { data, error } = await getSupabaseAdmin()
    .from("tienda_productos")
    .select("id, slug, nombre, hay_stock")
    .in("id", carrito.items.map((i) => i.product_id));
  if (error) throw new Error(error.message);
  const porId = new Map(((data ?? []) as Array<{ id: number; slug: string; nombre: string; hay_stock: boolean }>).map((p) => [Number(p.id), p]));
  return carrito.items.flatMap((i) => {
    const p = porId.get(Number(i.product_id));
    return p?.hay_stock ? [{ producto_id: Number(p.id), slug: p.slug, nombre: p.nombre, cantidad: i.quantity }] : [];
  });
}

/** Nunca tira: un carrito que falla no frena a los demás. */
async function recordarCarrito(id: string): Promise<boolean> {
  try {
    const carrito = await leerCarrito("id", id);
    if (!carrito) return false;
    const productos = await productosDisponibles(carrito);
    if (productos.length === 0) return false;
    // Se anota antes de mandar: aunque el correo falle, no se le escribe dos veces a la misma persona en 7 días.
    const { data: anotado, error } = await getSupabaseAdmin().rpc("carrito_anotar_recordatorio", { p_id: id });
    if (error) throw new Error(error.message);
    if (anotado !== true) return false;
    const base = sitioPublico();
    const enviado = await createMailerTransport().sendMail({
      from: `"Teqo" <${getDefaultFromEmail()}>`,
      to: carrito.email,
      subject: "Tu compra en Teqo quedó sin terminar",
      html: carritoSinTerminarHTML({
        nombre: carrito.nombre,
        lineas: productos,
        enlace: `${base}/carrito?retomar=${carrito.token}`,
        enlaceParaOlvidar: `${base}/carrito?olvidar=${carrito.token}`,
      }),
    });
    console.info("[recordatorios] carrito", id, registroDelEnvio(enviado));
    return true;
  } catch (e: unknown) {
    console.error("[recordatorios] carrito", id, e instanceof Error ? e.message : e);
    return false;
  }
}

async function correr(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  const clave = req.headers["x-teqo-llamada"];
  if (typeof clave !== "string" || !/^[0-9a-f]{64}$/.test(clave)) return fail(res, "Sin permiso", 401);
  const supabase = getSupabaseAdmin();
  const { data: valida, error: errorDeClave } = await supabase.rpc("tienda_usar_llamada", { p_clave: clave, p_tarea: TAREA });
  if (errorDeClave) throw new Error(errorDeClave.message);
  if (valida !== true) return fail(res, "Sin permiso", 401);

  const { data, error } = await supabase.rpc("recordatorios_pendientes");
  if (error) throw new Error(error.message);
  const empezo = Date.now();
  let enviados = 0;
  for (const pendiente of ((data ?? []) as Pendiente[]).slice(0, POR_CORRIDA)) {
    if (Date.now() - empezo > TIEMPO_PARA_EMPEZAR_MS) break;
    if (pendiente.order_id !== null && esRecordatorio(pendiente.tipo)) {
      const resultado = await avisarAlComprador(Number(pendiente.order_id), pendiente.tipo, { unSoloIntento: true });
      if (resultado.enviado) enviados += 1;
    } else if (pendiente.carrito_id !== null && (await recordarCarrito(pendiente.carrito_id))) {
      enviados += 1;
    }
  }
  return ok(res, { enviados });
}

async function mandar(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  const rol = await getRoleFromRequest(req, getSupabaseClient(req));
  if (rol !== "admin" && rol !== "vendedor" && rol !== "sales") return fail(res, "Solo para el panel", 403);
  const cuerpo = (req.body ?? {}) as { order_id?: unknown; reenviar?: unknown };
  const orderId = Number(cuerpo.order_id);
  if (!Number.isInteger(orderId) || orderId <= 0) return fail(res, "Falta la compra.");
  const { data, error } = await getSupabaseAdmin().from("orders").select("status").eq("id", orderId).eq("origen", "tienda").maybeSingle();
  if (error) throw new Error(error.message);
  const estado = (data as { status: string } | null)?.status;
  const tipo = (Object.keys(ESTADO_DEL_RECORDATORIO) as TipoDeRecordatorio[]).find((t) => ESTADO_DEL_RECORDATORIO[t] === estado);
  if (!tipo) return fail(res, "Esa compra ya no está sin pagar: actualizá la pantalla.", 409);
  const resultado = await avisarAlComprador(orderId, tipo, { reenviar: cuerpo.reenviar === true });
  return resultado.enviado === true ? ok(res, { tipo }) : fail(res, resultado.motivo, 409);
}

async function disponible(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  return ok(res, { carritos: await carritosEncendidos() });
}

async function guardar(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  if (excedeLaTasa(ipDe(req))) return fail(res, "Demasiados intentos seguidos. Esperá un minuto y volvé a probar.", 429);
  const parseado = carritoParaRecordarSchema.safeParse(req.body ?? {});
  if (!parseado.success) return fail(res, "No se pudo guardar el recordatorio: revisá el email.");
  if (!(await carritosEncendidos())) return fail(res, "El recordatorio no está disponible.", 409);
  const { token, email, nombre, items, servicios } = parseado.data;
  const supabase = getSupabaseAdmin();
  // Un carrito por email y uno por navegador: si la persona corrige el email, el anterior no queda guardado.
  const { error: errorAlBorrar } = await supabase.from("carritos_para_recordar").delete().eq("token_navegador", token).neq("email", email);
  if (errorAlBorrar) throw new Error(errorAlBorrar.message);
  const { error } = await supabase
    .from("carritos_para_recordar")
    .upsert({ token_navegador: token, email, nombre: nombre || null, items, servicios: servicios ?? [], actualizado_en: new Date().toISOString() }, { onConflict: "email" });
  if (error) throw new Error(error.message);
  return ok(res, { guardado: true });
}

async function carrito(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);
  const token = tokenDeCarritoSchema.safeParse(req.query.token);
  const guardado = token.success ? await leerCarrito("token", token.data) : null;
  if (!guardado) return fail(res, "Ese carrito ya no está guardado.", 404);
  res.setHeader("Cache-Control", "no-store");
  const productos = await productosDisponibles(guardado);
  return ok(res, { productos: productos.map(({ producto_id, slug, cantidad }) => ({ producto_id, slug, cantidad })), servicios: guardado.servicios, sin_stock: guardado.items.length - productos.length });
}

async function olvidar(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return methodNotAllowed(res, ["POST"]);
  const token = tokenDeCarritoSchema.safeParse((req.body as { token?: unknown } | undefined)?.token);
  if (!token.success) return fail(res, "El enlace no es válido.");
  const { data, error } = await getSupabaseAdmin().rpc("carrito_olvidar", { p_token: token.data });
  if (error) throw new Error(error.message);
  return ok(res, { habia: data === true });
}

const RECURSOS: Record<string, (req: VercelRequest, res: VercelResponse) => Promise<unknown>> = { correr, mandar, disponible, guardar, carrito, olvidar };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const recurso = typeof req.query.recurso === "string" ? req.query.recurso : "";
  const manejador = Object.prototype.hasOwnProperty.call(RECURSOS, recurso) ? RECURSOS[recurso] : undefined;
  if (!manejador) return fail(res, "No existe ese recurso.", 404);
  try {
    return await manejador(req, res);
  } catch (e: unknown) {
    console.error("[recordatorios]", recurso, e instanceof Error ? e.message : e);
    return fail(res, "No se pudo completar. Probá de nuevo en un rato.", 500);
  }
}
