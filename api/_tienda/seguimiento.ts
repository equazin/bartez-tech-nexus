import type { VercelRequest, VercelResponse } from "@vercel/node";

import { enlaceDeEntregar, ErrorDeCredencialesDeAndreani, hayCredencialesDeAndreani, numeroDeEntregar } from "../_shared/andreani.js";
import { consultarSeguimientoDeEntregar, type SeguimientoDeEntregar } from "../_shared/entregar.js";
import { fail, methodNotAllowed, ok } from "../_shared/http.js";
import { getSupabaseAdmin } from "../_shared/supabaseServer.js";
import {
  COLUMNAS,
  type Corrida,
  DIAS_DE_SEGUIMIENTO,
  diasDesde,
  esAdmin,
  esElCron,
  leerPedido,
  mensaje,
  type PedidoConEnvio,
  type ResultadoDelPedido,
  seguirPedido as seguirPedidoDeAndreani,
  TIEMPO_PARA_EMPEZAR_MS,
  TIEMPO_PARA_ESPERAR_MS,
} from "./andreani.js";

/**
 * El seguimiento de los envíos que ve el comprador (/api/tienda?modulo=seguimiento&recurso=...):
 * - actualizar (la tienda): el comprador abrió su compra (con el enlace del email o con su email y el número). Si la
 *   compra va en camino por Andreani (con las credenciales cargadas) o por Entregar y la última consulta tiene más de
 *   una hora, se vuelve a consultar el transporte. La hora de la consulta se marca antes de preguntar, así dos páginas
 *   abiertas a la vez no consultan dos veces.
 * - entregar (cron o panel): lee en la página de Entregar los envíos que siguen en camino y guarda sus movimientos.
 *   Con `pedido=<id>` consulta solo esa compra (el botón "Consultar ahora" del panel), en cualquier estado.
 *
 * Entregar no pasa la compra a entregada: cuando informa la entrega, queda el aviso en el panel para marcarla a mano.
 */

/** Al abrir la compra, se vuelve a consultar el transporte si la última consulta tiene más de una hora. */
const MINUTOS_ENTRE_CONSULTAS_DEL_COMPRADOR = 60;
/** La consulta que pide la página del comprador no lo hace esperar más de esto. */
const TIEMPO_PARA_EL_COMPRADOR_MS = 15_000;
/** Si Entregar no conoce el código pasados estos días desde el despacho, probablemente esté mal cargado. */
const DIAS_PARA_AVISAR_CODIGO_DESCONOCIDO = 2;
const TAREA_DE_ENTREGAR = "entregar_seguimiento";

const proveedorDe = (pedido: { shipping_provider: string | null }) => (pedido.shipping_provider ?? "").trim().toLowerCase();

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const recurso = String(req.query.recurso ?? "");
  try {
    switch (recurso) {
      case "actualizar":
        return await actualizar(req, res);
      case "entregar":
        return await entregar(req, res);
      default:
        return fail(res, "No existe ese recurso del seguimiento.", 404);
    }
  } catch (e: unknown) {
    console.error(`[seguimiento:${recurso}]`, mensaje(e));
    return fail(res, mensaje(e), 500);
  }
}

// ── Entregar ────────────────────────────────────────────────────────────────

const formatoDeLaEntrega = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
});

/** Lo que se muestra en el panel como aviso de la última consulta, o null si no hay nada que avisar. */
function avisoDeEntregar(pedido: PedidoConEnvio, s: SeguimientoDeEntregar): string | null {
  if (s.entregado && pedido.status === "enviado") {
    const fecha = s.entregadoEn ? ` el ${formatoDeLaEntrega.format(new Date(s.entregadoEn)).replace(", ", " a las ")}` : "";
    return `Entregar informa que lo entregó${fecha}. Marcala entregada desde este pedido.`;
  }
  if (!s.encontrado && diasDesde(pedido.enviado_en ?? pedido.created_at) > DIAS_PARA_AVISAR_CODIGO_DESCONOCIDO) {
    return "Entregar no encuentra ese código de envío: revisá que esté bien cargado.";
  }
  return null;
}

/**
 * Lee en la página de Entregar el envío de una compra y guarda lo que se supo. Se guarda solo si la compra sigue con el
 * mismo transporte y el mismo código que se consultaron: si alguien los corrigió en el panel mientras tanto, la
 * consulta no pisa la corrección. La compra no cambia de estado.
 */
export async function seguirPedidoDeEntregar(pedido: PedidoConEnvio, limite?: number): Promise<ResultadoDelPedido> {
  const supabase = getSupabaseAdmin();
  const base = { id: pedido.id, numero_de_compra: pedido.order_number };
  const ahora = new Date().toISOString();
  const guardarSiSigueIgual = (cambios: Record<string, unknown>) =>
    supabase
      .from("orders")
      .update(cambios)
      .eq("id", pedido.id)
      .eq("shipping_provider", "entregar")
      .eq("tracking_number", pedido.tracking_number ?? "")
      .select("id");

  const numero = numeroDeEntregar(pedido.tracking_number);
  if (!numero) {
    const error = "El seguimiento cargado no es un código de Entregar.";
    await guardarSiSigueIgual({ envio_consultado_en: ahora, envio_consulta_error: error });
    return { ...base, resultado: "sin_numero", error };
  }

  let seguimiento: SeguimientoDeEntregar;
  try {
    seguimiento = await consultarSeguimientoDeEntregar(numero, limite);
  } catch (e: unknown) {
    const error = mensaje(e).slice(0, 300);
    await guardarSiSigueIgual({ envio_consultado_en: ahora, envio_consulta_error: error });
    return { ...base, resultado: "error", error };
  }

  // Si Entregar no lo encuentra, queda lo último que se sabía.
  const { error: errorAlGuardar } = await guardarSiSigueIgual({
    envio_seguimiento_url: pedido.envio_seguimiento_url ?? enlaceDeEntregar(numero),
    ...(seguimiento.encontrado
      ? { envio_estado: seguimiento.estado, envio_estado_en: seguimiento.estadoEn, envio_movimientos: seguimiento.movimientos }
      : {}),
    envio_consultado_en: ahora,
    envio_consulta_error: avisoDeEntregar(pedido, seguimiento),
  });
  if (errorAlGuardar) {
    console.error("[entregar] No se pudo guardar el seguimiento:", pedido.id, errorAlGuardar.message);
    return { ...base, resultado: "error", estado: seguimiento.estado, error: "No se pudo guardar el seguimiento." };
  }
  return { ...base, resultado: "actualizado", estado: seguimiento.estado };
}

async function entregar(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, ["GET", "POST"]);
  const delCron = esElCron(req);
  if (!delCron && !(await esAdmin(req))) return fail(res, "Solo para administradores", 403);

  // Una sola compra: el botón del panel.
  const idPedido = Math.trunc(Number(req.query.pedido ?? 0));
  if (idPedido > 0) {
    const pedido = await leerPedido(idPedido);
    if (!pedido || pedido.origen !== "tienda") return fail(res, "No existe esa compra de la tienda.", 404);
    if (proveedorDe(pedido) !== "entregar") return fail(res, "Esta compra no tiene cargado un envío de Entregar.", 409);
    const resultado = await seguirPedidoDeEntregar(pedido, Date.now() + TIEMPO_PARA_ESPERAR_MS);
    return ok(res, { resultado, pedido: await leerPedido(idPedido) });
  }

  return ok(res, await seguirLosDeEntregar(delCron ? "cron" : "panel"));
}

/** Las compras despachadas por Entregar que siguen en camino, empezando por las que hace más que no se consultan. */
async function seguirLosDeEntregar(disparadaPor: Corrida["disparada_por"]): Promise<Corrida & { pedidos: ResultadoDelPedido[] }> {
  const inicio = Date.now();
  const desde = new Date(inicio - DIAS_DE_SEGUIMIENTO * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("orders")
    .select(COLUMNAS)
    .eq("origen", "tienda")
    .eq("shipping_provider", "entregar")
    .eq("status", "enviado")
    .not("tracking_number", "is", null)
    .or(`enviado_en.gte."${desde}",and(enviado_en.is.null,created_at.gte."${desde}")`)
    .order("envio_consultado_en", { ascending: true, nullsFirst: true })
    .order("enviado_en", { ascending: true, nullsFirst: true })
    .limit(100);
  if (error) throw new Error(error.message);

  const pedidos = (data ?? []) as unknown as PedidoConEnvio[];
  const resultados: ResultadoDelPedido[] = [];
  // De a una: es la página pública de Entregar.
  for (const pedido of pedidos) {
    if (Date.now() - inicio > TIEMPO_PARA_EMPEZAR_MS) break;
    try {
      resultados.push(await seguirPedidoDeEntregar(pedido, inicio + TIEMPO_PARA_ESPERAR_MS));
    } catch (e: unknown) {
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
    entregados: 0,
    con_error: conError,
    pendientes: pedidos.length - resultados.length,
    // Si fallaron todas por lo mismo (por ejemplo, Entregar cambió su página), queda a la vista.
    ...(resultados.length > 0 && conError === resultados.length && errores.length === 1 ? { error: errores[0] } : {}),
  };

  const { error: errorAlGuardar } = await supabase
    .from("tienda_tareas")
    .upsert({ clave: TAREA_DE_ENTREGAR, valor: corrida, actualizado_en: corrida.termino }, { onConflict: "clave" });
  if (errorAlGuardar) console.error("[entregar] No se pudo guardar la corrida:", errorAlGuardar.message);

  return { ...corrida, pedidos: resultados };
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

  const pedido = await leerPedido(id);
  const proveedor = pedido ? proveedorDe(pedido) : "";
  const seConsulta = proveedor === "entregar" || (proveedor === "andreani" && hayCredencialesDeAndreani());
  const ahora = Date.now();
  const sigueEnCamino =
    pedido !== null &&
    seConsulta &&
    pedido.origen === "tienda" &&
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
    .eq("shipping_provider", pedido.shipping_provider ?? "")
    .eq("status", "enviado")
    .or(`envio_consultado_en.is.null,envio_consultado_en.lt."${hace}"`)
    .select("id");
  if (error) throw new Error(error.message);
  if (!tomadas || tomadas.length === 0) return ok(res, { actualizado: false });

  const limite = ahora + TIEMPO_PARA_EL_COMPRADOR_MS;
  try {
    const resultado =
      proveedor === "entregar" ? await seguirPedidoDeEntregar(pedido, limite) : await seguirPedidoDeAndreani(pedido, { limite, mailDespues: true });
    return ok(res, { actualizado: resultado.resultado === "actualizado" || resultado.resultado === "entregado" });
  } catch (e: unknown) {
    // Credenciales de Andreani rechazadas: la página sigue con lo último que se sabía.
    if (e instanceof ErrorDeCredencialesDeAndreani) return ok(res, { actualizado: false });
    throw e;
  }
}
