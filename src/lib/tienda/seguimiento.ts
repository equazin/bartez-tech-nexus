import { textoDeDemora } from "@/lib/tienda/envios";
import type { MovimientoDeAndreani, PedidoPublico } from "@/lib/tienda/pedidos";

/**
 * El estado del envío que ve el comprador en la página de la compra y en "Seguir mi compra".
 *
 * Los pasos usan las fechas que se cargan en el panel al cambiar el estado (pagado, preparando, enviado y entregado).
 * Con Andreani conectado se suman sus movimientos, en palabras simples, y un paso más: "En distribución" o, con retiro
 * en sucursal, "Listo para retirar". Con los demás transportes (o si Andreani todavía no informó nada) queda el
 * botón para seguirlo en la página del transporte.
 */

/** Las fechas se muestran en hora de Argentina, la del comprador y la de Andreani. */
export const ZONA_HORARIA = "America/Argentina/Buenos_Aires";

/** Al abrir la compra se vuelve a consultar Andreani si la última consulta tiene más de una hora. */
export const MINUTOS_ENTRE_CONSULTAS = 60;

const ESTADOS_CON_SEGUIMIENTO = ["pagado", "preparando", "enviado", "entregado"];

export type IconoDelPaso = "pago" | "caja" | "camion" | "domicilio" | "sucursal" | "listo";
export type EstadoDelPaso = "hecho" | "actual" | "pendiente" | "final";

export interface PasoDelEnvio {
  nombre: string;
  /** La fecha del paso, solo si ya pasó. */
  fecha: string | null;
  estado: EstadoDelPaso;
  icono: IconoDelPaso;
  /** Debajo del paso actual, en el celular: la sucursal. */
  detalle: string | null;
}

export interface MovimientoVisible {
  fecha: string | null;
  texto: string;
  lugar: string | null;
}

export interface SeguimientoDelEnvio {
  titulo: string;
  detalle: string;
  pasos: PasoDelEnvio[];
  /** Los movimientos de Andreani, del más nuevo al más viejo. Vacío con los demás transportes. */
  movimientos: MovimientoVisible[];
  transporte: string | null;
  numero: string | null;
  enlace: string | null;
  /** Cuándo se le preguntó a Andreani por última vez, si se muestran sus movimientos. */
  consultadoEn: string | null;
}

// ── Fechas ───────────────────────────────────────────────────────────────────

const formatoHora = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ZONA_HORARIA });
const formatoDiaYMes = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", timeZone: ZONA_HORARIA });
const formatoDiaLargo = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: ZONA_HORARIA });
const formatoDelDia = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA });

const fechaValida = (iso: string | null | undefined): Date | null => {
  if (!iso) return null;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
};

/** Hoy, ayer u otro día, en hora de Argentina. */
function queDia(fecha: Date, ahora: Date): "hoy" | "ayer" | null {
  const dia = formatoDelDia.format(fecha);
  if (dia === formatoDelDia.format(ahora)) return "hoy";
  if (dia === formatoDelDia.format(new Date(ahora.getTime() - 24 * 60 * 60 * 1000))) return "ayer";
  return null;
}

/** "Hoy, 08:30", "Ayer, 22:40" o "14/12, 07:55". */
export function fechaCorta(iso: string | null | undefined, ahora: Date): string | null {
  const fecha = fechaValida(iso);
  if (!fecha) return null;
  const dia = queDia(fecha, ahora);
  return `${dia === "hoy" ? "Hoy" : dia === "ayer" ? "Ayer" : formatoDiaYMes.format(fecha)}, ${formatoHora.format(fecha)}`;
}

/** "hoy a las 08:30", "ayer a las 22:40" o "el 14 de diciembre a las 07:55". */
function cuando(fecha: Date, ahora: Date): string {
  const dia = queDia(fecha, ahora);
  return `${dia ?? `el ${formatoDiaLargo.format(fecha)}`} a las ${formatoHora.format(fecha)}`;
}

/** "hoy", "ayer" o "el 14 de diciembre". */
function queFecha(fecha: Date, ahora: Date): string {
  return queDia(fecha, ahora) ?? `el ${formatoDiaLargo.format(fecha)}`;
}

const conMayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** "hace un momento", "hace 12 minutos", "hace 3 horas" o "el 14 de diciembre a las 07:55". */
export function haceCuanto(iso: string | null | undefined, ahora: Date): string | null {
  const fecha = fechaValida(iso);
  if (!fecha) return null;
  const minutos = Math.floor((ahora.getTime() - fecha.getTime()) / 60_000);
  if (minutos < 1) return "hace un momento";
  if (minutos < 60) return `hace ${minutos} ${minutos === 1 ? "minuto" : "minutos"}`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} ${horas === 1 ? "hora" : "horas"}`;
  return cuando(fecha, ahora);
}

// ── Transporte ───────────────────────────────────────────────────────────────

const NOMBRES_DE_TRANSPORTE: Record<string, string | null> = { andreani: "Andreani", oca: "OCA", entregar: "Entregar", propio: null, otro: null, zipnova: null };

export function nombreDelTransporte(transporte: string | null | undefined): string | null {
  const limpio = transporte?.trim();
  if (!limpio) return null;
  const clave = limpio.toLowerCase();
  return clave in NOMBRES_DE_TRANSPORTE ? NOMBRES_DE_TRANSPORTE[clave] : limpio;
}

/** El enlace al seguimiento: el que se cargó o, con Andreani, su página pública. */
function enlaceDelEnvio(pedido: PedidoPublico): string | null {
  if (pedido.seguimiento_url) return pedido.seguimiento_url;
  if (pedido.envio?.andreani && pedido.seguimiento) return `https://www.andreani.com/envio/${encodeURIComponent(pedido.seguimiento.trim())}`;
  return null;
}

// ── Movimientos de Andreani ──────────────────────────────────────────────────

const evento = (m: MovimientoDeAndreani) => (m.evento ?? "").toLowerCase().replace(/[^a-z]/g, "");
const EVENTOS_DE_REPARTO = new Set(["distribucion", "visita"]);
const EVENTOS_DE_SUCURSAL = new Set(["comienzocustodiaensucursal", "asignacionacaja", "incorporarmarcadecustodia"]);

/** El texto sin la sucursal del final, que se muestra aparte. */
function textoPrincipal(m: MovimientoDeAndreani): string {
  const sufijo = m.sucursal ? ` · Sucursal ${m.sucursal}` : "";
  return sufijo && m.texto.endsWith(sufijo) ? m.texto.slice(0, -sufijo.length) : m.texto;
}

const lugarDe = (m: MovimientoDeAndreani) => (m.sucursal ? `Sucursal ${m.sucursal}` : null);

// ── El seguimiento ───────────────────────────────────────────────────────────

/** Con Andreani y la compra en camino: hay que volver a consultar si la última consulta tiene más de una hora. */
export function debeConsultarAndreani(pedido: PedidoPublico, ahora: Date): boolean {
  if (!pedido.envio?.andreani || pedido.estado !== "enviado" || !pedido.seguimiento) return false;
  const consultado = fechaValida(pedido.envio.consultado_en);
  return !consultado || ahora.getTime() - consultado.getTime() > MINUTOS_ENTRE_CONSULTAS * 60_000;
}

export function armarSeguimiento(pedido: PedidoPublico, ahora: Date = new Date()): SeguimientoDelEnvio | null {
  if (!ESTADOS_CON_SEGUIMIENTO.includes(pedido.estado)) return null;

  const enSucursal = pedido.envio_opcion === "sucursal";
  const transporte = nombreDelTransporte(pedido.transporte);
  const movimientos = (pedido.envio?.andreani ? pedido.envio.movimientos : []).filter((m) => m.texto);
  const conAndreani = movimientos.length > 0;
  const vuelve = Boolean(pedido.envio?.vuelve);
  const entregado = pedido.estado === "entregado";
  // El último tramo: en reparto hacia el domicilio, o esperando en la sucursal para que lo retiren.
  const tramo = movimientos.find((m) => (enSucursal ? EVENTOS_DE_SUCURSAL : EVENTOS_DE_REPARTO).has(evento(m))) ?? null;
  const masViejo = movimientos[movimientos.length - 1] ?? null;
  const ultimo = movimientos[0] ?? null;

  const base: Array<Omit<PasoDelEnvio, "estado">> = [
    { nombre: "Pago acreditado", fecha: pedido.pagado_en, icono: "pago", detalle: null },
    { nombre: "En preparación", fecha: pedido.preparando_en ?? null, icono: "caja", detalle: null },
  ];
  const final: Omit<PasoDelEnvio, "estado"> = { nombre: enSucursal ? "Retirado" : "Entregado", fecha: pedido.entregado_en ?? null, icono: "listo", detalle: null };
  const lista = conAndreani
    ? [
        ...base,
        { nombre: "En camino", fecha: pedido.enviado_en ?? masViejo?.fecha ?? null, icono: "camion" as const, detalle: null },
        enSucursal
          ? { nombre: "Listo para retirar", fecha: tramo?.fecha ?? null, icono: "sucursal" as const, detalle: (tramo && lugarDe(tramo)) ?? pedido.sucursal ?? null }
          : { nombre: "En distribución", fecha: tramo?.fecha ?? null, icono: "domicilio" as const, detalle: tramo ? lugarDe(tramo) : null },
        final,
      ]
    : [...base, { nombre: "Despachado", fecha: pedido.enviado_en ?? null, icono: "camion" as const, detalle: null }, final];

  const actual =
    pedido.estado === "pagado" ? 0 : pedido.estado === "preparando" ? 1 : entregado ? lista.length - 1 : conAndreani && tramo && !vuelve ? 3 : 2;
  const pasos: PasoDelEnvio[] = lista.map((paso, i) => {
    const estado: EstadoDelPaso = i < actual ? "hecho" : i > actual ? "pendiente" : entregado ? "final" : "actual";
    return { ...paso, estado, fecha: estado === "pendiente" ? null : paso.fecha, detalle: estado === "actual" ? paso.detalle : null };
  });

  const demora = textoDeDemora({ demora_dias_min: pedido.envio_demora_dias_min, demora_dias_max: pedido.envio_demora_dias_max });
  const conDemora = (texto: string) => (demora ? `${texto} ${demora} desde que se acreditó el pago.` : texto);

  let titulo: string;
  let detalle: string;
  if (pedido.estado === "pagado") {
    titulo = "Recibimos tu pago";
    detalle = conDemora("Ahora preparamos tu compra. Cuando la despachemos, vas a ver acá el número de seguimiento.");
  } else if (pedido.estado === "preparando") {
    titulo = "Estamos preparando tu compra";
    detalle = conDemora("Cuando la despachemos, vas a ver acá el número de seguimiento.");
  } else if (entregado) {
    titulo = enSucursal ? "Retirado" : "Entregado";
    const fecha = fechaValida(pedido.entregado_en);
    detalle = `${fecha ? `${enSucursal ? "Lo retiraste" : "Lo recibiste"} ${queFecha(fecha, ahora)}. ` : ""}Gracias por comprar en Teqo.`;
  } else if (conAndreani && ultimo) {
    titulo = textoPrincipal(ultimo);
    const fecha = fechaValida(ultimo.fecha);
    const cuandoFue = fecha ? `${conMayuscula(cuando(fecha, ahora))}.` : "";
    if (vuelve) {
      detalle = `${cuandoFue} Si tenés dudas, respondé el email de la compra.`.trim();
    } else if (tramo && enSucursal) {
      const desde = fechaValida(tramo.fecha);
      detalle = `Te espera en ${tramo.sucursal ? `la Sucursal ${tramo.sucursal}` : "la sucursal"} de Andreani${desde ? ` desde ${queFecha(desde, ahora)}` : ""}. Para retirarlo, llevá tu DNI y el número de seguimiento.`;
    } else if (tramo === ultimo && evento(ultimo) === "distribucion") {
      detalle = `${cuandoFue} El repartidor de Andreani lo lleva a tu domicilio.`.trim();
    } else {
      detalle = cuandoFue ? `${cuandoFue.slice(0, -1)}${ultimo.sucursal ? `, en la Sucursal ${ultimo.sucursal}` : ""}.` : "";
    }
  } else {
    titulo = "En camino";
    const fecha = fechaValida(pedido.enviado_en);
    const despacho = `Lo despachamos${transporte ? ` por ${transporte}` : ""}${fecha ? ` ${queFecha(fecha, ahora)}` : ""}.`;
    const dondeSeguirlo = enlaceDelEnvio(pedido) ? ` Los movimientos del envío los ves en la página de ${transporte ?? "el transporte"}.` : "";
    detalle = conDemora(`${despacho}${dondeSeguirlo}`);
  }

  return {
    titulo,
    detalle,
    pasos,
    movimientos: movimientos.map((m) => ({ fecha: m.fecha, texto: textoPrincipal(m), lugar: lugarDe(m) })),
    transporte,
    numero: pedido.estado === "enviado" || entregado ? (pedido.seguimiento?.trim() || null) : null,
    enlace: pedido.estado === "enviado" || entregado ? enlaceDelEnvio(pedido) : null,
    consultadoEn: conAndreani ? (pedido.envio?.consultado_en ?? null) : null,
  };
}

// ── La consulta al abrir la compra ───────────────────────────────────────────

/** Cómo abrió la compra el comprador: con el enlace del email (id y token) o con su email y el número de pedido. */
export type AccesoALaCompra = { id: number; token: string } | { email: string; numero: string };

/** Le pide al servidor que vuelva a consultar Andreani. Devuelve si hay algo nuevo para mostrar. */
export async function actualizarSeguimiento(acceso: AccesoALaCompra): Promise<boolean> {
  const respuesta = await fetch("/api/tienda?modulo=andreani&recurso=actualizar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(acceso),
  });
  const json = (await respuesta.json().catch(() => ({}))) as { data?: { actualizado?: boolean } };
  return respuesta.ok && json.data?.actualizado === true;
}
