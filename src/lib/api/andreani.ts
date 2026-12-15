import { supabase } from "@/lib/supabase";

/**
 * Panel › seguimiento de los envíos de Andreani (/api/tienda?modulo=andreani, api/_tienda/andreani.ts):
 * - seguir con `pedido`: consulta una compra en el momento (el botón "Consultar ahora" del detalle).
 * - seguir sin `pedido`: consulta todas las compras enviadas con Andreani que siguen en camino.
 * - estado: si están las credenciales, la última corrida y la dirección para los avisos de Andreani.
 * Las tres son solo para administradores y van con el token de la sesión del panel.
 *
 * Entregar (/api/tienda?modulo=seguimiento&recurso=entregar, api/_tienda/seguimiento.ts) se consulta igual, leyendo su
 * página de seguimiento, pero no pasa la compra a entregada.
 */

/** Un movimiento del envío como lo guarda el servidor en orders.envio_movimientos (del más viejo al más nuevo). */
export interface MovimientoDelEnvio {
  fecha: string | null;
  ciclo: string | null;
  evento: string | null;
  estado: string | null;
  motivo: string | null;
  submotivo: string | null;
  sucursal: string | null;
  comentario: string | null;
  /** El movimiento en palabras. */
  texto: string;
}

export type ResultadoDelSeguimiento = "entregado" | "actualizado" | "sin_numero" | "error";

/** Cómo terminó la consulta de una compra. */
export interface ResultadoDeUnaCompra {
  id: number;
  numero_de_compra: string | null;
  resultado: ResultadoDelSeguimiento;
  /** Lo último que pasó, en palabras. */
  estado?: string;
  /** El envío vuelve (o volvió) al remitente. */
  devolucion?: boolean;
  /** Andreani la entregó, pero la compra lleva productos que despacha directo un mayorista: se marca a mano. */
  falta_lo_directo?: boolean;
  /** El mail de entrega, cuando la consulta la pasó a entregada. */
  mail?: { enviado: boolean; motivo?: string };
  error?: string;
}

/** La compra como quedó después de la consulta: solo las columnas que lee el servidor. */
export interface CompraConEnvioDeAndreani {
  id: number;
  client_id: string | null;
  status: string;
  origen: string | null;
  pagado_en: string | null;
  order_number: string | null;
  shipping_provider: string | null;
  tracking_number: string | null;
  envio_seguimiento_url: string | null;
  envio_estado: string | null;
  envio_estado_en: string | null;
  /** jsonb: una lista de MovimientoDelEnvio. Se valida antes de mostrarla. */
  envio_movimientos: unknown;
  envio_consultado_en: string | null;
  envio_consulta_error: string | null;
  enviado_en: string | null;
  entregado_en: string | null;
}

export interface ConsultaDeUnaCompra {
  resultado: ResultadoDeUnaCompra;
  /** Nulo solo si la compra se borró mientras se consultaba. */
  pedido: CompraConEnvioDeAndreani | null;
}

export interface CorridaDeAndreani {
  empezo: string;
  termino: string;
  disparada_por: "cron" | "panel";
  consultados: number;
  entregados: number;
  con_error: number;
  /** Las que no llegaron a consultarse por el tope de tiempo: siguen en la próxima corrida. */
  pendientes: number;
  /** Si todas fallaron por lo mismo (por ejemplo, credenciales rechazadas). */
  error?: string;
}

export interface CorridaConDetalle extends CorridaDeAndreani {
  pedidos: ResultadoDeUnaCompra[];
}

export interface EstadoDeAndreani {
  credenciales: boolean;
  /** ANDREANI_API_URL apunta a la API de prueba (apisqa). */
  prueba: boolean;
  /** Están ANDREANI_AVISO_USUARIO y ANDREANI_AVISO_CLAVE. */
  avisos: boolean;
  direccion_de_avisos: string;
  /** La guarda el servidor como la recibe: los números pueden faltar en una corrida vieja. */
  ultima_corrida: (Partial<CorridaDeAndreani> & { termino: string }) | null;
}

async function cabeceras(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

async function llamar<T>(
  recurso: "seguir" | "estado" | "entregar",
  init: { method?: "GET" | "POST"; pedido?: number; sinAviso?: boolean } = {},
): Promise<T> {
  const consulta = new URLSearchParams({ modulo: recurso === "entregar" ? "seguimiento" : "andreani", recurso });
  if (init.pedido !== undefined) consulta.set("pedido", String(init.pedido));
  if (init.sinAviso) consulta.set("sin_aviso", "1");
  const respuesta = await fetch(`/api/tienda?${consulta.toString()}`, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(await cabeceras()) },
  });
  const json = (await respuesta.json().catch(() => ({}))) as { ok?: boolean; data?: T; error?: string };
  if (!respuesta.ok || json.ok === false) {
    const transporte = recurso === "entregar" ? "Entregar" : "Andreani";
    throw new Error(json.error ?? `No se pudo consultar el seguimiento de ${transporte} (error ${respuesta.status}).`);
  }
  return json.data as T;
}

/**
 * Consulta en Andreani el envío de una compra de la tienda y devuelve cómo quedó la compra. Con `sinAviso`, si
 * Andreani ya la entregó, la compra pasa a entregada sin mandarle el mail al comprador.
 */
export function consultarEnvioDeAndreani(pedidoId: string | number, opciones: { sinAviso?: boolean } = {}): Promise<ConsultaDeUnaCompra> {
  const id = Math.trunc(Number(pedidoId));
  if (!Number.isFinite(id) || id <= 0) return Promise.reject(new Error("La compra no tiene un número válido."));
  return llamar<ConsultaDeUnaCompra>("seguir", { method: "POST", pedido: id, sinAviso: opciones.sinAviso });
}

/** Consulta todas las compras enviadas con Andreani que siguen en camino (lo mismo que la corrida automática). */
export const seguirTodosLosEnviosDeAndreani = () => llamar<CorridaConDetalle>("seguir", { method: "POST" });

export const estadoDeAndreani = () => llamar<EstadoDeAndreani>("estado");

/** Lee en la página de Entregar el envío de una compra de la tienda y devuelve cómo quedó. La compra no cambia de estado. */
export function consultarEnvioDeEntregar(pedidoId: string | number): Promise<ConsultaDeUnaCompra> {
  const id = Math.trunc(Number(pedidoId));
  if (!Number.isFinite(id) || id <= 0) return Promise.reject(new Error("La compra no tiene un número válido."));
  return llamar<ConsultaDeUnaCompra>("entregar", { method: "POST", pedido: id });
}
