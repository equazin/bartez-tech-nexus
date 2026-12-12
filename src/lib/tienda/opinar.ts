/**
 * El formulario para opinar sobre una compra. Se llega desde el mail que sale una sola vez, a los 10 días de
 * entregada la compra (api/_tienda/opiniones.ts). El enlace trae un token que solo sirve para opinar sobre esa
 * compra y para dejar de recibir estos pedidos: no abre la compra ni muestra datos de quien compró.
 */

const CLAVE_DEL_TOKEN = "teqo:opinar";
const RUTA_DEL_FORMULARIO = "/opinar";
const TOKEN = /^[0-9a-f]{48}$/;

export interface FormularioDeOpinion {
  /** ORD-0017: es su propia compra, la puede ver. */
  numero: string;
  entregadaEn: string | null;
  /** false si la compra no se entregó, se reintegró o tiene un pedido de arrepentimiento. */
  disponible: boolean;
  /** Lo que se le muestra cuando no está disponible. */
  motivo: string | null;
  /** Ya pidió no recibir más pedidos de opinión. */
  frenado: boolean;
  /** "Martín G." (null si el nombre de la compra no sirve para firmar) y "Comprador de Teqo". */
  firmas: { conNombre: string | null; sinNombre: string };
  tienda: { ya: boolean };
  productos: Array<{ id: number; nombre: string; imagen: string | null; ruta: string | null; ya: boolean }>;
}

export type FirmaDeLaOpinion = "nombre" | "anonima";

/** Lo que se manda: al menos la opinión de la tienda o la de un producto. */
export interface OpinionesParaMandar {
  token: string;
  firma: FirmaDeLaOpinion;
  tienda?: { estrellas: number; texto?: string };
  productos?: Array<{ producto_id: number; estrellas: number; titulo?: string; texto?: string }>;
}

export interface OpinionesMandadas {
  guardadas: number;
  /** Las que ya estaban guardadas (por ejemplo, si se mandó dos veces desde dos pestañas). */
  yaEstaban: number;
}

/** El error de la API con su código: la página distingue un enlace que no existe (404) de una falla para reintentar. */
export class ErrorAlOpinar extends Error {
  readonly estado: number;

  constructor(mensaje: string, estado: number) {
    super(mensaje);
    this.name = "ErrorAlOpinar";
    this.estado = estado;
  }
}

async function pedir<T>(recurso: string, cuerpo: unknown): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api/tienda?modulo=opiniones&recurso=${recurso}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
  } catch {
    // Sin conexión, fetch tira un error en inglés que no sirve para mostrar.
    throw new ErrorAlOpinar("No pudimos conectarnos con la tienda. Revisá tu conexión y probá de nuevo.", 0);
  }
  const json = (await respuesta.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!respuesta.ok || json.data === undefined) {
    throw new ErrorAlOpinar(json.error ?? "No se pudo completar. Probá de nuevo en un rato.", respuesta.status);
  }
  return json.data;
}

const textoONulo = (valor: unknown): string | null => (typeof valor === "string" && valor.trim() !== "" ? valor : null);

/** La respuesta pasada en limpio: lo que falte queda en su valor más prudente (no disponible, nada opinado). */
function aFormulario(crudo: Partial<FormularioDeOpinion>): FormularioDeOpinion {
  const productos = Array.isArray(crudo.productos) ? crudo.productos : [];
  return {
    numero: String(crudo.numero ?? ""),
    entregadaEn: textoONulo(crudo.entregadaEn),
    disponible: crudo.disponible === true,
    motivo: textoONulo(crudo.motivo),
    frenado: crudo.frenado === true,
    firmas: {
      conNombre: textoONulo(crudo.firmas?.conNombre),
      sinNombre: textoONulo(crudo.firmas?.sinNombre) ?? "Comprador de Teqo",
    },
    tienda: { ya: crudo.tienda?.ya === true },
    productos: productos
      .map((p) => ({
        id: Number(p.id),
        nombre: String(p.nombre ?? ""),
        imagen: textoONulo(p.imagen),
        ruta: textoONulo(p.ruta),
        ya: p.ya === true,
      }))
      .filter((p) => Number.isInteger(p.id) && p.id > 0),
  };
}

export async function leerFormularioDeOpinion(token: string): Promise<FormularioDeOpinion> {
  return aFormulario(await pedir<Partial<FormularioDeOpinion>>("formulario", { token }));
}

export async function mandarOpiniones(datos: OpinionesParaMandar): Promise<OpinionesMandadas> {
  const r = await pedir<Partial<OpinionesMandadas>>("enviar", datos);
  return { guardadas: Number(r.guardadas ?? 0), yaEstaban: Number(r.yaEstaban ?? 0) };
}

/** Deja de pedirle opiniones a ese email (la base guarda el hash, nunca el email). */
export async function dejarDePedirOpiniones(token: string): Promise<void> {
  await pedir<{ frenado: boolean }>("frenar", { token });
}

/**
 * Como el token de una compra (tokenDeCompra.ts): apenas carga la página se guarda en esta pestaña y se saca de la
 * dirección, antes de que corra cualquier etiqueta de medición. Los demás parámetros (las estrellas que se tocaron
 * en el mail, ?frenar=1) quedan en la dirección para que la página los lea.
 */
export function guardarTokenDeOpinion(): void {
  const { pathname, search, hash } = window.location;
  if (pathname !== RUTA_DEL_FORMULARIO) return;
  const parametros = new URLSearchParams(search);
  const token = parametros.get("t");
  if (token === null) return;
  const valido = TOKEN.test(token);
  try {
    // Un enlace nuevo reemplaza al anterior de esta pestaña; uno incompleto no deja abierto el de antes.
    if (valido) window.sessionStorage.setItem(CLAVE_DEL_TOKEN, token);
    else window.sessionStorage.removeItem(CLAVE_DEL_TOKEN);
  } catch {
    // Sin almacenamiento el token queda en la dirección y el formulario igual funciona; la medición no se activa ahí.
    if (valido) return;
  }
  parametros.delete("t");
  const resto = parametros.toString();
  window.history.replaceState(window.history.state, "", `${pathname}${resto ? `?${resto}` : ""}${hash}`);
}

/**
 * El token de esta pestaña. Primero el de la dirección, como en la página de la compra: si quedó ahí es porque no se
 * pudo guardar, y es el del enlace que se acaba de abrir (no uno anterior). No se borra al leerlo: recargar la página
 * tiene que seguir mostrando el formulario.
 */
export function tomarTokenDeOpinion(): string | null {
  const enLaDireccion = new URLSearchParams(window.location.search).get("t");
  if (enLaDireccion && TOKEN.test(enLaDireccion)) return enLaDireccion;
  try {
    const guardado = window.sessionStorage.getItem(CLAVE_DEL_TOKEN);
    return guardado && TOKEN.test(guardado) ? guardado : null;
  } catch {
    return null;
  }
}
