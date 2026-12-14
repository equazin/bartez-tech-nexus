import { supabase } from "@/lib/supabase";

/**
 * Opiniones de compras verificadas, lectura pública (migración 158). Los RPC `tienda_opiniones_del_producto` y
 * `tienda_opiniones_de_la_tienda` devuelven solo las opiniones publicadas y, de la compra, nada más que el mes:
 * ni el número, ni el email, ni lo que costó. Se leen con la clave pública, como el catálogo.
 *
 * Decisión de Nico del 11/12/2026: opina solo quien compró, desde el mail que le llega a los 10 días de recibir la
 * compra; se publican todas, también las negativas, y solo se sacan insultos, datos personales y enlaces.
 */

export type CantidadDeEstrellas = 1 | 2 | 3 | 4 | 5;

/** De 5 a 1, el orden en que se muestran las barras por estrella. */
export const ESTRELLAS_DE_MAYOR_A_MENOR: readonly CantidadDeEstrellas[] = [5, 4, 3, 2, 1];

export interface ResumenDeCalificacion {
  /** Promedio con un decimal; null si no hay opiniones publicadas. */
  promedio: number | null;
  cantidad: number;
  porEstrellas: Record<CantidadDeEstrellas, number>;
}

export interface OpinionPublica {
  id: number;
  estrellas: number;
  /** Solo las opiniones de un producto tienen título. */
  titulo: string | null;
  texto: string | null;
  /** "Martín G." o "Comprador de Teqo": lo que eligió quien opinó. */
  firma: string;
  /** Mes de la compra, "2026-11". */
  compradoEn: string | null;
  creadaEn: string;
  respuesta: string | null;
  respondidaEn: string | null;
  /** Teqo la editó para quitar datos personales. */
  editada: boolean;
  /** En las opiniones de la tienda: el primer producto de esa compra. */
  compro: string | null;
}

export interface OpinionesDelProducto {
  producto: ResumenDeCalificacion;
  /** De la tienda llegan el promedio y la cantidad; las barras por estrella quedan en cero. */
  tienda: ResumenDeCalificacion;
  opiniones: OpinionPublica[];
}

export interface OpinionesDeLaTienda {
  tienda: ResumenDeCalificacion;
  opiniones: OpinionPublica[];
}

/** La calificación de la tienda se muestra desde 2 opiniones publicadas (decisión de Nico del 14/12/2026): con una sola no dice nada. */
export const MINIMO_DE_LA_TIENDA = 2;

type Crudo = Record<string, unknown>;

const objeto = (valor: unknown): Crudo => (valor !== null && typeof valor === "object" && !Array.isArray(valor) ? (valor as Crudo) : {});
const lista = (valor: unknown): unknown[] => (Array.isArray(valor) ? valor : []);
const texto = (valor: unknown): string | null => (typeof valor === "string" && valor.trim() !== "" ? valor : null);

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function numeroONulo(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

const entero = (valor: unknown): number => Math.max(0, Math.trunc(numero(valor)));

function aResumen(valor: unknown): ResumenDeCalificacion {
  const crudo = objeto(valor);
  const porEstrellas = objeto(crudo.por_estrellas);
  const cantidad = entero(crudo.cantidad);
  return {
    // Sin opiniones no hay promedio, aunque la base mande un número.
    promedio: cantidad > 0 ? numeroONulo(crudo.promedio) : null,
    cantidad,
    porEstrellas: {
      1: entero(porEstrellas["1"]),
      2: entero(porEstrellas["2"]),
      3: entero(porEstrellas["3"]),
      4: entero(porEstrellas["4"]),
      5: entero(porEstrellas["5"]),
    },
  };
}

function aOpinion(valor: unknown): OpinionPublica | null {
  const crudo = objeto(valor);
  const id = numero(crudo.id);
  const estrellas = Math.round(numero(crudo.estrellas));
  // Una fila sin id o con estrellas fuera de rango no se muestra: mejor una opinión menos que una inventada.
  if (id <= 0 || estrellas < 1 || estrellas > 5) return null;
  return {
    id,
    estrellas,
    titulo: texto(crudo.titulo),
    texto: texto(crudo.texto),
    firma: texto(crudo.firma) ?? "Comprador de Teqo",
    compradoEn: texto(crudo.comprado_en),
    creadaEn: texto(crudo.creada_en) ?? "",
    respuesta: texto(crudo.respuesta),
    respondidaEn: texto(crudo.respondida_en),
    editada: crudo.editada === true,
    compro: texto(crudo.compro),
  };
}

function aOpiniones(valor: unknown): OpinionPublica[] {
  return lista(valor).flatMap((fila) => {
    const opinion = aOpinion(fila);
    return opinion ? [opinion] : [];
  });
}

/** Las opiniones publicadas del producto (las 100 más nuevas), su resumen y el de la tienda. */
export async function leerOpinionesDelProducto(productoId: number): Promise<OpinionesDelProducto> {
  const { data, error } = await supabase.rpc("tienda_opiniones_del_producto", { p_producto: productoId });
  if (error) throw new Error(`No se pudieron cargar las opiniones: ${error.message}`);
  const crudo = objeto(data);
  return { producto: aResumen(crudo.producto), tienda: aResumen(crudo.tienda), opiniones: aOpiniones(crudo.opiniones) };
}

/** Las opiniones publicadas sobre la tienda, de las más nuevas a las más viejas, de a `limite` desde `desde`. */
export async function leerOpinionesDeLaTienda(limite = 12, desde = 0): Promise<OpinionesDeLaTienda> {
  const { data, error } = await supabase.rpc("tienda_opiniones_de_la_tienda", { p_limite: limite, p_desde: desde });
  if (error) throw new Error(`No se pudieron cargar las opiniones: ${error.message}`);
  const crudo = objeto(data);
  return { tienda: aResumen(crudo.tienda), opiniones: aOpiniones(crudo.opiniones) };
}

const FORMATO_DEL_PROMEDIO = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FORMATO_DE_CANTIDAD = new Intl.NumberFormat("es-AR");

/** 4.5 → "4,5"; siempre con un decimal, como se muestra el promedio. */
export const formatearPromedio = (n: number): string => FORMATO_DEL_PROMEDIO.format(n);

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "2026-11" → "noviembre de 2026". Se arma a mano para que la zona horaria del navegador no cambie el mes. */
export function mesDeCompra(compradoEn: string | null): string | null {
  const partes = /^(\d{4})-(\d{2})/.exec(compradoEn ?? "");
  if (!partes) return null;
  const mes = MESES[Number(partes[2]) - 1];
  return mes ? `${mes} de ${partes[1]}` : null;
}

const FORMATO_DE_FECHA = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

/** "28 de noviembre de 2026", en hora de la Argentina; null si la fecha no se puede leer. */
export function fechaDeOpinion(fecha: string | null): string | null {
  if (!fecha) return null;
  const momento = new Date(fecha);
  return Number.isNaN(momento.getTime()) ? null : FORMATO_DE_FECHA.format(momento);
}

/** "1 opinión de compra verificada" / "8 opiniones de compras verificadas". */
export function opinionesVerificadas(cantidad: number): string {
  return cantidad === 1 ? "1 opinión de compra verificada" : `${FORMATO_DE_CANTIDAD.format(cantidad)} opiniones de compras verificadas`;
}

/** "1 opinión de compra verificada" / "8 opiniones, todas de compras verificadas". */
export function todasVerificadas(cantidad: number): string {
  return cantidad === 1 ? "1 opinión de compra verificada" : `${FORMATO_DE_CANTIDAD.format(cantidad)} opiniones, todas de compras verificadas`;
}

/** "1 opinión" / "12 opiniones". */
export function cantidadDeOpiniones(cantidad: number): string {
  return cantidad === 1 ? "1 opinión" : `${FORMATO_DE_CANTIDAD.format(cantidad)} opiniones`;
}
