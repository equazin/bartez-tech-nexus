import { supabase } from "@/lib/supabase";
import { formatearPesos } from "@/lib/tienda/dinero";

export interface CotizacionDeEnvio {
  precio: number | null;
  demora_dias_min: number | null;
  demora_dias_max: number | null;
  gratis: boolean;
  disponible: boolean;
}

export interface ItemDeEnvio {
  product_id: number;
  cantidad: number;
}

/**
 * Lo que se sabe del envío antes de tener el destino (ficha y carrito). Lo que despacha un mayorista directo
 * (New Bytes) paga su tarifa fija, igual en todo el país, una por pedido. Lo que despacha Teqo se cotiza con el
 * transporte según el destino: acá sale sin costo ni plazo ("no disponible"), salvo que el envío sea sin cargo.
 * El servidor vuelve a calcular todo al confirmar la compra.
 */
export async function cotizarEnvio(items: ItemDeEnvio[], subtotal: number): Promise<CotizacionDeEnvio> {
  const { data, error } = await supabase.rpc("tienda_cotizar_envio_carrito", { p_items: items, p_subtotal: subtotal });
  if (error) throw new Error(`No se pudo cotizar el envío: ${error.message}`);
  const fila = (Array.isArray(data) ? data[0] : data) as CotizacionDeEnvio | undefined;
  return fila ?? { precio: null, demora_dias_min: null, demora_dias_max: null, gratis: false, disponible: false };
}

export interface SucursalDeEnvio {
  id: number;
  nombre: string;
  direccion: string;
  horario: string | null;
}

export type FormaDeEntrega = "domicilio" | "sucursal";

/**
 * Una opción de envío cotizada para un destino: un transporte, a domicilio o con retiro en una de sus sucursales.
 * Con el envío sin cargo, la más barata de cada forma sale sin cargo y las demás cobran solo la diferencia.
 */
export interface OpcionDeEnvio {
  /** "domicilio" (la única opción, sin Zipnova) o "<forma>-<transporte>": lo que se manda al confirmar. */
  id: string;
  forma?: FormaDeEntrega;
  precio: number;
  gratis: boolean;
  demora_dias_min: number | null;
  demora_dias_max: number | null;
  entrega_estimada: string | null;
  transporte: string | null;
  sucursales?: SucursalDeEnvio[];
}

export interface DestinoDeEnvio {
  codigo_postal: string;
  localidad: string;
  provincia: string;
}

/**
 * Cotiza el envío a un destino con el servidor (Zipnova para lo que despacha Teqo, la tarifa plana para lo que
 * despacha un mayorista directo). El servidor vuelve a cotizar al confirmar la compra.
 */
export async function cotizarEnvioADestino(
  items: ItemDeEnvio[],
  subtotal: number,
  destino: DestinoDeEnvio,
): Promise<{ opciones: OpcionDeEnvio[]; error: string | null }> {
  const respuesta = await fetch("/api/envios?recurso=cotizar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items, subtotal, destino }),
  });
  const json = (await respuesta.json().catch(() => ({}))) as { data?: { opciones?: OpcionDeEnvio[]; error?: string }; error?: string };
  if (!respuesta.ok) return { opciones: [], error: json.error ?? "No pudimos cotizar el envío. Probá en un rato." };
  return { opciones: json.data?.opciones ?? [], error: json.data?.error ?? null };
}

export const formaDe = (o: Pick<OpcionDeEnvio, "id" | "forma">): FormaDeEntrega => o.forma ?? (o.id === "sucursal" ? "sucursal" : "domicilio");

/**
 * La fecha que estima el transporte, en palabras ("jueves 17 de diciembre"), o null si no vino o ya pasó. Zipnova la
 * manda como fecha (2026-12-17) o fecha y hora; se toma el día en Argentina.
 */
export function fechaEstimada(texto: string | null | undefined, hoy: Date = new Date()): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto ?? "");
  if (!partes) return null;
  // Al mediodía de Argentina, para que el huso no la corra de día.
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]), 15));
  if (Number.isNaN(fecha.getTime()) || fecha.getTime() < hoy.getTime() - 24 * 3_600_000) return null;
  return new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" })
    .format(fecha)
    .replace(",", "");
}

/** Para ordenar por rapidez: los días hábiles máximos (o mínimos) y, a igual plazo, la fecha estimada. */
export function plazoDe(o: Pick<OpcionDeEnvio, "demora_dias_min" | "demora_dias_max" | "entrega_estimada">): number {
  const dias = o.demora_dias_max ?? o.demora_dias_min;
  const fecha = /^(\d{4})-(\d{2})-(\d{2})/.exec(o.entrega_estimada ?? "");
  const desempate = fecha ? Date.UTC(Number(fecha[1]), Number(fecha[2]) - 1, Number(fecha[3])) / 1e13 : 0.99;
  return (dias ?? 999) + desempate;
}

export function textoDeDemora(cotizacion: Pick<CotizacionDeEnvio, "demora_dias_min" | "demora_dias_max">): string {
  const { demora_dias_min: min, demora_dias_max: max } = cotizacion;
  if (min === null || max === null) return "";
  if (min === max) return `Llega en ${min} ${min === 1 ? "día hábil" : "días hábiles"}`;
  return `Llega en ${min} a ${max} días hábiles`;
}

export interface ResumenDelEnvio {
  /** El costo, "Sin cargo", "A calcular" (depende del destino) o "Cotizando". */
  costo: string;
  /** Cuándo llega, o de qué depende. */
  plazo: string;
  /** El costo ya es el definitivo: no cambia con el destino. */
  costoFirme: boolean;
  /** El costo y el plazo son los mismos en cualquier provincia: solo entonces la tienda lo dice. */
  igualEnTodoElPais: boolean;
}

/**
 * Cómo contar el envío en la ficha y en el carrito, antes de que el comprador cargue su dirección. No promete lo
 * que no se sabe: si el costo depende del destino dice "A calcular", nunca un importe ni un plazo.
 */
export function resumenDelEnvio(cotizacion: CotizacionDeEnvio | null): ResumenDelEnvio {
  if (!cotizacion) return { costo: "Cotizando", plazo: "Consultando el envío", costoFirme: false, igualEnTodoElPais: false };
  if (!cotizacion.disponible) return { costo: "A calcular", plazo: "Depende de tu dirección", costoFirme: false, igualEnTodoElPais: false };
  const demora = textoDeDemora(cotizacion);
  return {
    costo: cotizacion.gratis ? "Sin cargo" : formatearPesos(cotizacion.precio ?? 0),
    plazo: demora ? `${demora} desde que se acredita el pago` : "El plazo depende de tu dirección",
    costoFirme: true,
    igualEnTodoElPais: demora !== "",
  };
}

/** Las 24 jurisdicciones, para el formulario de envío. */
export const PROVINCIAS = [
  "Buenos Aires",
  "Ciudad Autónoma de Buenos Aires",
  "Catamarca",
  "Chaco",
  "Chubut",
  "Córdoba",
  "Corrientes",
  "Entre Ríos",
  "Formosa",
  "Jujuy",
  "La Pampa",
  "La Rioja",
  "Mendoza",
  "Misiones",
  "Neuquén",
  "Río Negro",
  "Salta",
  "San Juan",
  "San Luis",
  "Santa Cruz",
  "Santa Fe",
  "Santiago del Estero",
  "Tierra del Fuego",
  "Tucumán",
] as const;

export type Provincia = (typeof PROVINCIAS)[number];
