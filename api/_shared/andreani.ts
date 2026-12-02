/**
 * Cliente de la API de Andreani para seguir los envíos que Teqo despacha directo con Andreani y carga a mano en el
 * panel (documentación: https://developers.andreani.com/document, planillas "Trazas de un Envío v3" y "Maestro de
 * Eventos y Estados").
 *
 * - Login: GET {base}/login con Basic (usuario y contraseña de la API, que se generan en andreani.com › Integraciones).
 *   Devuelve un token que dura 24 horas, en el header `x-authorization-token` (algunas versiones también en el cuerpo).
 * - Estado actual: GET {base}/v3/envios/{numero} → { numeroDeTracking, ciclo, estado, fechaEstado, ... }.
 * - Movimientos: GET {base}/v3/envios/{numero}/trazas → { eventos: [{ Fecha, Ciclo, Evento, Motivo, Submotivo, Estado,
 *   Sucursal, SucursalId, Comentario }] }.
 *
 * Variables de entorno: ANDREANI_USUARIO y ANDREANI_CLAVE (sin las dos, el seguimiento queda apagado) y ANDREANI_API_URL
 * (opcional: producción por defecto; https://apisqa.andreani.com es la de prueba).
 *
 * Ojo con "EnvioEntregado": Andreani usa el mismo evento cuando un envío que no se pudo entregar vuelve al remitente.
 * Solo cuenta como entrega al comprador si pasó en un ciclo de ida (Distribution, Directo, Resend o Reenvio).
 */

const BASE_DE_PRODUCCION = "https://apis.andreani.com";
const ESPERA_MS = 20_000;
/** El token dura 24 horas; se renueva antes, por las dudas. */
const VIDA_DEL_TOKEN_MS = 20 * 60 * 60 * 1000;
const MAXIMO_DE_MOVIMIENTOS = 40;

export const ENLACE_PUBLICO = "https://www.andreani.com/envio/";

export function hayCredencialesDeAndreani(): boolean {
  return Boolean(process.env.ANDREANI_USUARIO?.trim() && process.env.ANDREANI_CLAVE?.trim());
}

function base(): string {
  const url = process.env.ANDREANI_API_URL?.trim() || BASE_DE_PRODUCCION;
  return url.replace(/\/+$/, "");
}

// ── Números y enlaces ───────────────────────────────────────────────────────

/**
 * El número de Andreani de lo que se cargó como seguimiento: el número solo (con o sin espacios o guiones) o el link
 * de la página de Andreani (https://www.andreani.com/envio/<numero>, o los formatos viejos con informacionEnvio o
 * numeroAndreani). Devuelve null si no parece un número de Andreani.
 */
export function numeroDeAndreani(texto: string | null | undefined): string | null {
  const limpio = (texto ?? "").trim();
  if (!limpio) return null;
  const enLink =
    /andreani\.com\/[^\s]*?envio\/([A-Za-z0-9]+)/i.exec(limpio) ??
    /informacionEnvio\/([A-Za-z0-9]+)/i.exec(limpio) ??
    /numeroAndreani=([A-Za-z0-9]+)/i.exec(limpio);
  const candidato = enLink ? enLink[1] : limpio.replace(/[\s-]/g, "");
  return /^[A-Za-z]?\d{8,20}$/.test(candidato) ? candidato.toUpperCase() : null;
}

export const enlaceDeAndreani = (numero: string): string => `${ENLACE_PUBLICO}${encodeURIComponent(numero)}`;

const NOMBRE_DEL_TRANSPORTE: Record<string, string> = { andreani: "Andreani", oca: "OCA" };

interface EnvioGuardado {
  shipping_provider?: string | null;
  tracking_number?: string | null;
}

/**
 * Lo que se suma a un cambio del panel cuando se carga a mano el transporte o el seguimiento de una compra de la tienda:
 * - Andreani: el seguimiento queda como número (si se pegó el link, se saca de ahí), el link va a envio_seguimiento_url
 *   (el botón "Seguir el envío" de los mails y de la página de la compra) y el transporte se llama Andreani.
 * - OCA: el transporte se llama OCA. Otro y logística propia: sin link.
 * - Si cambió el transporte o el número, se borra lo último que se supo del envío: lo vuelve a llenar la consulta.
 * Sin transporte ni seguimiento en el cambio, no suma nada.
 */
export function datosDelEnvioCargadoAMano(cambios: EnvioGuardado, guardado: EnvioGuardado): Record<string, unknown> {
  if (cambios.shipping_provider === undefined && cambios.tracking_number === undefined) return {};
  const proveedor = (cambios.shipping_provider ?? guardado.shipping_provider ?? "").trim().toLowerCase();
  if (!["andreani", "oca", "otro", "propio"].includes(proveedor)) return {};

  const seguimiento = cambios.tracking_number !== undefined ? cambios.tracking_number : guardado.tracking_number;
  const extra: Record<string, unknown> = {};
  if (NOMBRE_DEL_TRANSPORTE[proveedor]) extra.shipping_transport = NOMBRE_DEL_TRANSPORTE[proveedor];

  let numero: string | null = null;
  if (proveedor === "andreani") {
    numero = numeroDeAndreani(seguimiento);
    if (numero) extra.tracking_number = numero;
    extra.envio_seguimiento_url = numero ? enlaceDeAndreani(numero) : null;
  } else {
    extra.envio_seguimiento_url = null;
  }

  const proveedorGuardado = (guardado.shipping_provider ?? "").trim().toLowerCase();
  const numeroGuardado = proveedorGuardado === "andreani" ? numeroDeAndreani(guardado.tracking_number) : null;
  if (proveedorGuardado !== proveedor || numero !== numeroGuardado) {
    Object.assign(extra, {
      envio_estado: null,
      envio_estado_en: null,
      envio_movimientos: null,
      envio_consultado_en: null,
      envio_consulta_error: null,
    });
  }
  return extra;
}

// ── Acceso a la API ─────────────────────────────────────────────────────────

let tokenEnMemoria: { valor: string; vence: number } | null = null;
let loginEnCurso: Promise<string> | null = null;

/** El token de la API. Si dos consultas lo piden a la vez, comparten el mismo login. */
async function token(renovar = false): Promise<string> {
  if (!renovar && tokenEnMemoria && tokenEnMemoria.vence > Date.now()) return tokenEnMemoria.valor;
  if (loginEnCurso) return loginEnCurso;
  loginEnCurso = pedirToken().finally(() => {
    loginEnCurso = null;
  });
  return loginEnCurso;
}

async function pedirToken(): Promise<string> {
  const usuario = process.env.ANDREANI_USUARIO?.trim();
  const clave = process.env.ANDREANI_CLAVE?.trim();
  if (!usuario || !clave) throw new Error("Faltan ANDREANI_USUARIO y ANDREANI_CLAVE en las variables de entorno.");

  const respuesta = await fetch(`${base()}/login`, {
    method: "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${usuario}:${clave}`).toString("base64")}`, Accept: "application/json" },
    signal: AbortSignal.timeout(ESPERA_MS),
  });
  if (!respuesta.ok) {
    tokenEnMemoria = null;
    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new Error(`Andreani rechazó el usuario y la contraseña de la API (${respuesta.status}). Revisá ANDREANI_USUARIO y ANDREANI_CLAVE.`);
    }
    throw new Error(`El login de Andreani respondió ${respuesta.status}.`);
  }
  let valor = respuesta.headers.get("x-authorization-token")?.trim() ?? "";
  if (!valor) {
    const cuerpo = (await respuesta.json().catch(() => null)) as { token?: string } | null;
    valor = typeof cuerpo?.token === "string" ? cuerpo.token.trim() : "";
  }
  if (!valor) throw new Error("El login de Andreani no devolvió el token.");
  tokenEnMemoria = { valor, vence: Date.now() + VIDA_DEL_TOKEN_MS };
  return valor;
}

/** GET a la API con el token. Devuelve null si Andreani no conoce el envío (404). Ante un 401 renueva el token una vez. */
async function pedirJson<T>(ruta: string): Promise<T | null> {
  for (let intento = 0; intento < 2; intento++) {
    const respuesta = await fetch(`${base()}${ruta}`, {
      method: "GET",
      headers: { "x-authorization-token": await token(intento > 0), Accept: "application/json" },
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (respuesta.status === 404) return null;
    if (respuesta.status === 401 && intento === 0) continue;
    if (!respuesta.ok) {
      const texto = (await respuesta.text().catch(() => "")).replace(/\s+/g, " ").trim();
      throw new Error(`Andreani respondió ${respuesta.status}${texto && !texto.startsWith("<") ? `: ${texto.slice(0, 200)}` : ""}`);
    }
    const texto = await respuesta.text();
    if (!texto.trim()) return null;
    return JSON.parse(texto) as T;
  }
  throw new Error("Andreani no aceptó el token de la API.");
}

// ── Lectura de los datos ────────────────────────────────────────────────────

type Crudo = Record<string, unknown>;

/** Lee un campo sin distinguir mayúsculas: la API manda "Fecha" en las trazas y "fechaEstado" en el envío. */
function campo(objeto: Crudo | null | undefined, ...nombres: string[]): string | null {
  if (!objeto) return null;
  for (const nombre of nombres) {
    const clave = Object.keys(objeto).find((k) => k.toLowerCase() === nombre.toLowerCase());
    const valor = clave ? objeto[clave] : undefined;
    if (typeof valor === "string" && valor.trim()) return valor.trim();
    if (typeof valor === "number") return String(valor);
  }
  return null;
}

/** Las fechas de Andreani vienen sin zona (hora de Argentina) y a veces con siete decimales. */
export function fechaDeAndreani(texto: string | null): string | null {
  if (!texto) return null;
  let limpio = texto.trim().replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(limpio)) limpio += "-03:00";
  const fecha = new Date(limpio);
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
}

const comparable = (texto: string | null): string =>
  (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

const CICLOS_DE_IDA = new Set(["distribution", "directo", "resend", "reenvio"]);
const CICLOS_DE_VUELTA = new Set(["drop", "devolucion", "logisticainversa", "rescate", "siniestro"]);
const EVENTOS_DE_VUELTA = new Set(["envionoentregado", "solicitudderescate", "rescate", "siniestro", "destruccion"]);

export interface MovimientoDeAndreani {
  fecha: string | null;
  ciclo: string | null;
  evento: string | null;
  estado: string | null;
  motivo: string | null;
  submotivo: string | null;
  sucursal: string | null;
  comentario: string | null;
  /** El movimiento en palabras, para el panel. */
  texto: string;
}

/** Los eventos más comunes, en palabras de todos los días. Los demás usan el estado que manda Andreani. */
const EVENTO_EN_PALABRAS: Record<string, string> = {
  ordendeenviosolicitada: "Pendiente de ingreso a Andreani",
  ordendeenviocreada: "Pendiente de ingreso a Andreani",
  admision: "Ingresó a Andreani",
  altaautomatica: "Ingresó a Andreani",
  altamanual: "Ingresó a Andreani",
  altaremota: "Pendiente de ingreso a Andreani",
  envioconsolidado: "En viaje",
  enviodespachado: "En viaje",
  expedicionhojaderutacabecera: "En viaje",
  expedicionhojaderutadeviaje: "En viaje",
  recepcionensucursaldestino: "Llegó a la sucursal de destino",
  distribucion: "Salió a distribución",
  visita: "Visita al domicilio",
  comienzocustodiaensucursal: "Espera en la sucursal para que lo retiren",
  asignacionacaja: "Espera en la sucursal para que lo retiren",
  incorporarmarcadecustodia: "Espera en la sucursal para que lo retiren",
  fincustodiaensucursal: "Terminó la espera en la sucursal",
  envioentregado: "Entregado",
  envionoentregado: "No se pudo entregar: vuelve al remitente",
  cambiodedestino: "Cambio de destino",
  nuevafechadeentregapactada: "Nueva fecha de entrega acordada",
  nuevafechadeentregarepactada: "Nueva fecha de entrega acordada",
  solicitudderescate: "Rescate pedido: vuelve al remitente",
  siniestro: "Siniestro informado por Andreani",
  envioanulado: "Envío anulado",
};

function textoDelMovimiento(m: Omit<MovimientoDeAndreani, "texto">): string {
  const evento = comparable(m.evento);
  let principal = EVENTO_EN_PALABRAS[evento] ?? m.estado ?? (m.evento ? m.evento.replace(/([a-z])([A-Z])/g, "$1 $2") : "Movimiento");
  if (evento === "envioentregado" && CICLOS_DE_VUELTA.has(comparable(m.ciclo))) principal = "Devuelto al remitente";
  const detalle = [m.motivo, m.submotivo].filter((t): t is string => Boolean(t) && comparable(t) !== comparable(principal));
  const partes = [principal, ...new Set(detalle)];
  if (m.sucursal) partes.push(`Sucursal ${m.sucursal}`);
  return partes.join(" · ");
}

function movimientoDe(crudo: Crudo): MovimientoDeAndreani {
  const datos = {
    fecha: fechaDeAndreani(campo(crudo, "Fecha", "FechaEstado")),
    ciclo: campo(crudo, "Ciclo"),
    evento: campo(crudo, "Evento"),
    estado: campo(crudo, "Estado"),
    motivo: campo(crudo, "Motivo"),
    submotivo: campo(crudo, "Submotivo", "SubMotivo"),
    sucursal: campo(crudo, "Sucursal"),
    comentario: campo(crudo, "Comentario"),
  };
  return { ...datos, texto: textoDelMovimiento(datos) };
}

const esEntrega = (m: MovimientoDeAndreani): boolean =>
  comparable(m.evento) === "envioentregado" || (!m.evento && comparable(m.estado) === "entregado");

export interface SeguimientoDeAndreani {
  numero: string;
  /** Lo último que pasó, en palabras (o "Todavía sin movimientos"). */
  estado: string;
  estadoEn: string | null;
  /** Se entregó al comprador: un "EnvioEntregado" en un ciclo de ida. */
  entregado: boolean;
  entregadoEn: string | null;
  /** El envío está volviendo (o volvió) al remitente: no se pudo entregar, rescate o siniestro. */
  devolucion: boolean;
  /** Del más viejo al más nuevo, hasta los últimos 40. */
  movimientos: MovimientoDeAndreani[];
}

/**
 * Arma el seguimiento con lo que devolvió Andreani. Exportada para poder razonarla sola: no llama a nada.
 * `envio` es la respuesta de /v3/envios/{n} y `eventos`, la lista de /v3/envios/{n}/trazas (cualquiera puede faltar).
 */
export function resumirSeguimiento(numero: string, envio: Crudo | null, eventos: Crudo[]): SeguimientoDeAndreani {
  const movimientos = eventos
    .map(movimientoDe)
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.fecha ?? "").localeCompare(b.m.fecha ?? "") || a.i - b.i)
    .map(({ m }) => m);

  const hayVuelta = movimientos.some((m) => CICLOS_DE_VUELTA.has(comparable(m.ciclo)) || EVENTOS_DE_VUELTA.has(comparable(m.evento)));
  const entregaDeIda = [...movimientos]
    .reverse()
    .find((m) => esEntrega(m) && (CICLOS_DE_IDA.has(comparable(m.ciclo)) || (!m.ciclo && !hayVuelta)));

  const estadoDelEnvio = campo(envio, "estado");
  const cicloDelEnvio = campo(envio, "ciclo");
  const fechaDelEnvio = fechaDeAndreani(campo(envio, "fechaEstado"));
  const entregadoSegunElEnvio = comparable(estadoDelEnvio) === "entregado" && CICLOS_DE_IDA.has(comparable(cicloDelEnvio));

  const ultimo = movimientos[movimientos.length - 1];
  const entregado = Boolean(entregaDeIda) || entregadoSegunElEnvio;
  const devolucion = !entregado && (hayVuelta || CICLOS_DE_VUELTA.has(comparable(cicloDelEnvio)));

  let estado = ultimo?.texto ?? (estadoDelEnvio ? estadoDelEnvio : "Todavía sin movimientos en Andreani");
  let estadoEn = ultimo?.fecha ?? fechaDelEnvio;
  // Si el estado del envío es más nuevo que el último movimiento, manda el del envío.
  if (estadoDelEnvio && fechaDelEnvio && (!estadoEn || fechaDelEnvio > estadoEn)) {
    estado = estadoDelEnvio;
    estadoEn = fechaDelEnvio;
  }
  if (entregado && !entregaDeIda) estado = "Entregado";

  return {
    numero,
    estado,
    estadoEn,
    entregado,
    entregadoEn: entregaDeIda?.fecha ?? (entregadoSegunElEnvio ? fechaDelEnvio : null),
    devolucion,
    movimientos: movimientos.slice(-MAXIMO_DE_MOVIMIENTOS),
  };
}

/** Consulta el estado y los movimientos de un envío. Un envío que Andreani todavía no conoce vuelve sin movimientos. */
export async function consultarSeguimientoDeAndreani(numero: string): Promise<SeguimientoDeAndreani> {
  const ruta = `/v3/envios/${encodeURIComponent(numero)}`;
  const [envio, trazas] = await Promise.all([pedirJson<Crudo>(ruta), pedirJson<Crudo | Crudo[]>(`${ruta}/trazas`)]);
  const eventos = Array.isArray(trazas) ? trazas : trazas ? Object.entries(trazas).find(([k]) => k.toLowerCase() === "eventos")?.[1] : undefined;
  const lista = Array.isArray(eventos) ? (eventos as unknown[]) : [];
  return resumirSeguimiento(numero, envio, lista.filter((e): e is Crudo => Boolean(e) && typeof e === "object" && !Array.isArray(e)));
}
