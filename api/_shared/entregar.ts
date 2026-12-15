/**
 * Seguimiento de los envíos de Entregar (entregarweb.com). Entregar no tiene una API pública: se lee su página de
 * seguimiento para compradores (https://app.entregarweb.com/tracking/<número>), que trae los movimientos en el HTML.
 *
 * Los movimientos se guardan con la misma forma que los de Andreani (api/_shared/andreani.ts) y, para los pasos de la
 * tarjeta del comprador, los eventos llevan el nombre equivalente de Andreani: "Distribucion" (salió a repartir),
 * "Visita" (llegó y no se pudo entregar), "EnvioEntregado" y "Admision". La dirección de entrega, que también está en
 * la página, no se lee.
 *
 * Si Entregar cambia la página y no se encuentra ningún movimiento, la consulta falla con un error: la compra queda
 * con lo último que se sabía y la tarjeta del comprador sigue mostrando los pasos y el botón para seguirlo en Entregar.
 */

import { enlaceDeEntregar } from "./andreani.js";

const ESPERA_MS = 15_000;

export interface MovimientoDeEntregar {
  fecha: string | null;
  ciclo: null;
  evento: string | null;
  estado: string | null;
  motivo: string | null;
  submotivo: null;
  sucursal: string | null;
  comentario: null;
  /** En palabras: "Salió a distribución", "Ingresó a Entregar · Sucursal BUE". */
  texto: string;
}

export interface SeguimientoDeEntregar {
  numero: string;
  /** Entregar conoce el envío. */
  encontrado: boolean;
  /** El estado actual, en palabras. */
  estado: string;
  estadoEn: string | null;
  entregado: boolean;
  entregadoEn: string | null;
  /** Del más viejo al más nuevo. */
  movimientos: MovimientoDeEntregar[];
}

// ── Lectura de la página ─────────────────────────────────────────────────────

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ordf: "ª", ordm: "º", iexcl: "¡", iquest: "¿" };
/** &aacute;, &ntilde;, &uuml;...: la letra con su tilde. */
const DIACRITICOS: Record<string, string> = { acute: "\u0301", grave: "\u0300", tilde: "\u0303", uml: "\u0308", circ: "\u0302" };

function entidad(entera: string, nombre: string): string {
  if (nombre.startsWith("#")) {
    const codigo = /^#x/i.test(nombre) ? parseInt(nombre.slice(2), 16) : Number(nombre.slice(1));
    return Number.isInteger(codigo) && codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : entera;
  }
  if (Object.prototype.hasOwnProperty.call(ENTIDADES, nombre.toLowerCase())) return ENTIDADES[nombre.toLowerCase()];
  const conTilde = /^([a-z])(acute|grave|tilde|uml|circ)$/i.exec(nombre);
  return conTilde ? `${conTilde[1]}${DIACRITICOS[conTilde[2].toLowerCase()]}`.normalize("NFC") : entera;
}

function textoPlano(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, entidad)
    .replace(/\s+/g, " ")
    .trim();
}

/** El contenido del primer elemento con esa clase dentro del bloque. */
function deLaClase(bloque: string, clase: string): string | null {
  const m = new RegExp(`<[a-z0-9]+[^>]*class="[^"]*\\b${clase}\\b[^"]*"[^>]*>([\\s\\S]*?)</(?:div|span|p|strong)>`, "i").exec(bloque);
  const texto = m ? textoPlano(m[1]) : "";
  return texto || null;
}

/** Sin acentos, sin espacios ni signos y en minúscula. */
const comparable = (texto: string | null | undefined): string =>
  (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

/** "NO RESPONDE" → "No responde". */
function comoOracion(texto: string | null): string | null {
  if (!texto) return null;
  const minuscula = texto === texto.toUpperCase() ? texto.toLowerCase() : texto;
  return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
}

/**
 * La página da el día y la hora sin año ("11/12" y "12:40", hora de Argentina). El año es el de la consulta, salvo que
 * la fecha quede más de dos días en el futuro: entonces es del año anterior (un envío de diciembre visto en enero).
 */
export function fechaDeEntregar(diaYMes: string, hora: string, consulta: Date): string | null {
  const d = /^(\d{1,2})\/(\d{1,2})$/.exec(diaYMes.trim());
  const h = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  if (!d) return null;
  const [dia, mes] = [Number(d[1]), Number(d[2])];
  const [horas, minutos] = h ? [Number(h[1]), Number(h[2])] : [0, 0];
  if (mes < 1 || mes > 12 || horas > 23 || minutos > 59) return null;
  // El 29/02 solo existe en los años bisiestos: se mira con el año que corresponda, abajo.
  const existe = (anio: number) => dia >= 1 && new Date(Date.UTC(anio, mes - 1, dia)).getUTCDate() === dia;
  const dos = (n: number) => String(n).padStart(2, "0");
  const armar = (anio: number) => new Date(`${anio}-${dos(mes)}-${dos(dia)}T${dos(horas)}:${dos(minutos)}:00-03:00`);
  const anioDeLaConsulta = Number(new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }).format(consulta));
  const anio = armar(anioDeLaConsulta).getTime() > consulta.getTime() + 2 * 24 * 60 * 60 * 1000 ? anioDeLaConsulta - 1 : anioDeLaConsulta;
  if (!existe(anio)) return null;
  const fecha = armar(anio);
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
}

/** Los movimientos más comunes, en palabras de todos los días y con el evento equivalente de Andreani. */
const EVENTOS: Record<string, { evento: string; texto: string }> = {
  tupedidoestaenpreparacion: { evento: "OrdenDeEnvioCreada", texto: "Envío registrado en Entregar" },
  encaminoasucursaldeingreso: { evento: "EnCaminoASucursal", texto: "En camino a la sucursal de Entregar" },
  recepcionensucursaldeingreso: { evento: "Admision", texto: "Ingresó a Entregar" },
  asignadoenvehiculo: { evento: "AsignadoAVehiculo", texto: "Asignado a un repartidor" },
  enrutaaldestino: { evento: "Distribucion", texto: "Salió a distribución" },
};

function enPalabras(titulo: string, estado: string | null, motivo: string | null, yaIngreso: boolean): { evento: string | null; principal: string } {
  const clave = comparable(titulo);
  // Después de una visita sin entrega, el envío vuelve a la sucursal y Entregar repite "Recepción en sucursal".
  if (clave === "recepcionensucursaldeingreso" && yaIngreso) return { evento: "Admision", principal: "De vuelta en la sucursal de Entregar" };
  if (clave === "llegoasudestino") {
    if (comparable(estado) === "entregado") return { evento: "EnvioEntregado", principal: "Entregado" };
    if (comparable(estado) === "noentregado") return { evento: "Visita", principal: `Visita al domicilio: no se pudo entregar${motivo ? ` · ${motivo}` : ""}` };
  }
  const conocido = EVENTOS[clave];
  if (conocido) return { evento: conocido.evento, principal: conocido.texto };
  const principal = comoOracion(titulo) ?? "Movimiento";
  return { evento: null, principal: [principal, comoOracion(estado), motivo].filter(Boolean).join(" · ") };
}

/** Lee los movimientos de la página de seguimiento de Entregar. */
export function leerPaginaDeEntregar(html: string, numero: string, consulta: Date = new Date()): SeguimientoDeEntregar {
  if (/No existe el env[ií]o buscado/i.test(html)) {
    return { numero, encontrado: false, estado: "Todavía sin movimientos en Entregar", estadoEn: null, entregado: false, entregadoEn: null, movimientos: [] };
  }

  // La página los muestra del más nuevo al más viejo; se leen (y se guardan, como los de Andreani) del más viejo al más nuevo.
  const bloques = html
    .split(/<li[^>]*class="[^"]*\btrk-evento\b/i)
    .slice(1)
    .map((b) => b.split(/<\/li>/i)[0])
    .reverse();
  const movimientos: MovimientoDeEntregar[] = [];
  for (const bloque of bloques) {
    const titulo = deLaClase(bloque, "trk-evento-titulo");
    if (!titulo) continue;
    const estado = deLaClase(bloque, "trk-evento-estado");
    const motivo = comoOracion(deLaClase(bloque, "trk-evento-motivo")?.replace(/^motivo:\s*/i, "") ?? null);
    const sucursal = deLaClase(bloque, "trk-evento-detalle")?.match(/^sucursal:\s*(.+)$/i)?.[1]?.trim() ?? null;
    const cuando = /class="[^"]*\btrk-evento-cuando\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(bloque)?.[1] ?? "";
    const [diaYMes = "", hora = ""] = cuando.split(/<br\s*\/?>/i).map(textoPlano);
    const { evento, principal } = enPalabras(titulo, estado, motivo, movimientos.some((m) => m.evento === "Admision"));
    movimientos.push({
      fecha: fechaDeEntregar(diaYMes, hora, consulta),
      ciclo: null,
      evento,
      estado,
      motivo,
      submotivo: null,
      sucursal,
      comentario: null,
      texto: [principal, ...(sucursal ? [`Sucursal ${sucursal}`] : [])].join(" · "),
    });
  }
  if (movimientos.length === 0) throw new Error("No se pudieron leer los movimientos de la página de Entregar.");

  // Por las dudas, en orden de fecha (sort es estable: los de la misma hora quedan como venían).
  movimientos.sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
  const ultimo = movimientos[movimientos.length - 1];
  const entrega = [...movimientos].reverse().find((m) => m.evento === "EnvioEntregado") ?? null;
  return {
    numero,
    encontrado: true,
    estado: entrega ? "Entregado" : ultimo.texto,
    estadoEn: entrega?.fecha ?? ultimo.fecha,
    entregado: entrega !== null,
    entregadoEn: entrega?.fecha ?? null,
    movimientos: movimientos.slice(-40),
  };
}

/** Consulta la página de seguimiento de Entregar. `limite` es hasta cuándo esperar (Date.now()). */
export async function consultarSeguimientoDeEntregar(numero: string, limite?: number): Promise<SeguimientoDeEntregar> {
  const espera = limite ? Math.max(1_000, Math.min(ESPERA_MS, limite - Date.now())) : ESPERA_MS;
  const respuesta = await fetch(enlaceDeEntregar(numero), {
    headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; seguimiento de envios)" },
    signal: AbortSignal.timeout(espera),
  });
  if (!respuesta.ok) throw new Error(`La página de Entregar respondió ${respuesta.status}.`);
  return leerPaginaDeEntregar(await respuesta.text(), numero);
}
