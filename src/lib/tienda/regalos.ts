import { supabase } from "@/lib/supabase";
import { categoriasPlanas, type CategoriaPublica } from "./catalogo";

/**
 * La guía de regalos (/regalos) y el bloque "Regalos por presupuesto" del inicio: el catálogo con stock, repartido en
 * cinco rangos por el precio con transferencia (el más bajo), y por perfil de quien recibe el regalo.
 */

export interface RangoDeRegalo {
  id: string;
  /** Cómo se lee: "Hasta" $ 50.000, "Más de" $ 500.000. */
  antes: "Hasta" | "Más de";
  monto: number;
  /** El rango va de `desde` (sin incluirlo) hasta `hasta` (incluido). */
  desde: number | null;
  hasta: number | null;
}

export const RANGOS_DE_REGALO: RangoDeRegalo[] = [
  { id: "hasta-50000", antes: "Hasta", monto: 50_000, desde: null, hasta: 50_000 },
  { id: "hasta-100000", antes: "Hasta", monto: 100_000, desde: 50_000, hasta: 100_000 },
  { id: "hasta-250000", antes: "Hasta", monto: 250_000, desde: 100_000, hasta: 250_000 },
  { id: "hasta-500000", antes: "Hasta", monto: 500_000, desde: 250_000, hasta: 500_000 },
  { id: "mas-de-500000", antes: "Más de", monto: 500_000, desde: 500_000, hasta: null },
];

export const rangoPorId = (id: string | null | undefined): RangoDeRegalo | null => RANGOS_DE_REGALO.find((r) => r.id === id) ?? null;

export function estaEnElRango(precio: number, rango: RangoDeRegalo): boolean {
  return (rango.desde === null || precio > rango.desde) && (rango.hasta === null || precio <= rango.hasta);
}

export interface PerfilDeRegalo {
  id: string;
  nombre: string;
  /** Las categorías del perfil, por su dirección; las que no existan en el catálogo se saltean. */
  categorias: string[];
}

export const PERFILES_DE_REGALO: PerfilDeRegalo[] = [
  { id: "juega", nombre: "Para el que juega", categorias: ["joysticks-y-volantes", "consolas", "auriculares", "mouse", "monitores-para-jugar", "notebooks-gamer", "sim-racing"] },
  {
    id: "estudia-y-trabaja",
    nombre: "Para estudiar y trabajar",
    categorias: ["notebooks-para-estudiar-y-trabajar", "monitores-para-trabajar-y-estudiar", "combos-de-teclado-y-mouse", "impresoras", "mochilas-y-fundas", "ssd-externos-y-pendrives"],
  },
  { id: "transmite", nombre: "Para el que transmite", categorias: ["streaming", "webcams"] },
  { id: "setup", nombre: "Para armar el setup", categorias: ["teclados", "mousepads", "soportes-de-monitor", "sillas-y-escritorios", "monitores-ultrawide-y-curvos"] },
  { id: "arma-su-pc", nombre: "Para el que arma su PC", categorias: ["pc-y-componentes"] },
];

export const perfilPorId = (id: string | null | undefined): PerfilDeRegalo | null => PERFILES_DE_REGALO.find((p) => p.id === id) ?? null;

/** Las categorías raíz de donde salen los productos que la guía muestra primero: lo que se suele regalar. */
const RAICES_PARA_REGALAR = new Set(["perifericos", "gaming", "notebooks", "monitores", "sim-racing"]);
/** Dentro de esas raíces, lo que no va de muestra: son compras de quien ya sabe qué necesita. */
const CATEGORIAS_QUE_NO_VAN_DE_MUESTRA = new Set(["soportes-de-monitor", "impresoras", "pantallas-y-soportes-para-proyector"]);

/** Los ids de las categorías de donde la guía elige sus muestras. */
export function categoriasParaRegalar(raices: CategoriaPublica[]): Set<number> {
  return new Set(
    categoriasPlanas(raices)
      .filter((c) => RAICES_PARA_REGALAR.has(c.raiz.slug) && !CATEGORIAS_QUE_NO_VAN_DE_MUESTRA.has(c.slug))
      .map((c) => c.id),
  );
}

/** Los ids de las categorías de un perfil, con sus subcategorías. */
export function categoriasDelPerfil(raices: CategoriaPublica[], perfil: PerfilDeRegalo): number[] {
  const slugs = new Set(perfil.categorias);
  return categoriasPlanas(raices)
    .filter((c) => slugs.has(c.slug) || slugs.has(c.raiz.slug))
    .map((c) => c.id);
}

/** Lo justo de cada producto con stock para repartirlo en rangos y elegir las muestras. */
export interface FilaParaRegalar {
  id: number;
  precio_final_ars: number | null;
  categoria_id: number | null;
  destacado: boolean;
  oferta: boolean;
}

const POR_PEDIDO = 1000;
const MAXIMO_DE_PEDIDOS = 6;
let enMemoria: Promise<FilaParaRegalar[]> | null = null;

/** Todos los productos con stock y precio, con lo mínimo de cada uno. Una sola vez por visita. */
export function catalogoParaRegalar(): Promise<FilaParaRegalar[]> {
  if (!enMemoria) {
    enMemoria = (async () => {
      const filas: FilaParaRegalar[] = [];
      // La base devuelve hasta mil filas por pedido: se pide de a tramos hasta que uno venga incompleto.
      for (let pedido = 0; pedido < MAXIMO_DE_PEDIDOS; pedido += 1) {
        const { data, error } = await supabase
          .from("tienda_productos")
          .select("id, precio_final_ars, categoria_id, destacado, oferta")
          .eq("hay_stock", true)
          .not("precio_final_ars", "is", null)
          .order("id", { ascending: true })
          .range(pedido * POR_PEDIDO, (pedido + 1) * POR_PEDIDO - 1);
        if (error) throw new Error(`No se pudo cargar la guía de regalos: ${error.message}`);
        const tramo = (data ?? []) as unknown as FilaParaRegalar[];
        filas.push(...tramo);
        if (tramo.length < POR_PEDIDO) break;
      }
      return filas;
    })().catch((e: unknown) => {
      enMemoria = null;
      throw e;
    });
  }
  return enMemoria;
}

export interface ResumenDeRango {
  rango: RangoDeRegalo;
  /** Cuántos productos con stock hay en el rango. */
  total: number;
  /** Los ids de las muestras del rango, en el orden en que van. */
  muestras: number[];
}

/**
 * Reparte el catálogo en los cinco rangos y elige las muestras de cada uno: primero las ideas de regalo elegidas en el
 * panel, después lo que se suele regalar, y dentro de eso los destacados, las ofertas y lo de mayor precio del rango.
 * Las muestras se toman de categorías distintas mientras haya, para que no salgan cuatro teclados seguidos.
 */
export function resumirPorRango(filas: FilaParaRegalar[], opciones: { paraRegalar: Set<number>; ideas: number[]; porRango: number }): ResumenDeRango[] {
  const ideas = new Set(opciones.ideas);
  const puntaje = (f: FilaParaRegalar): number =>
    (ideas.has(f.id) ? 8 : 0) + (f.categoria_id !== null && opciones.paraRegalar.has(f.categoria_id) ? 4 : 0) + (f.destacado ? 2 : 0) + (f.oferta ? 1 : 0);
  return RANGOS_DE_REGALO.map((rango) => {
    const delRango = filas.filter((f) => f.precio_final_ars !== null && estaEnElRango(f.precio_final_ars, rango));
    const ordenadas = [...delRango].sort((a, b) => puntaje(b) - puntaje(a) || (b.precio_final_ars ?? 0) - (a.precio_final_ars ?? 0) || a.id - b.id);
    const muestras: FilaParaRegalar[] = [];
    const categoriasUsadas = new Set<number | null>();
    // Primera pasada: una por categoría. Las ideas elegidas a mano entran siempre, aunque repitan categoría.
    for (const f of ordenadas) {
      if (muestras.length >= opciones.porRango) break;
      if (!ideas.has(f.id) && categoriasUsadas.has(f.categoria_id)) continue;
      muestras.push(f);
      categoriasUsadas.add(f.categoria_id);
    }
    // Segunda pasada: si no alcanzaron las categorías, completa con lo que sigue.
    for (const f of ordenadas) {
      if (muestras.length >= opciones.porRango) break;
      if (!muestras.includes(f)) muestras.push(f);
    }
    return { rango, total: delRango.length, muestras: muestras.map((f) => f.id) };
  });
}
