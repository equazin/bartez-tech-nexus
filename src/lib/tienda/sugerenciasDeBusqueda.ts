import { useEffect, useMemo, useState } from "react";
import { buscarProductos, encontrarCategoria, idsConDescendientes, type CategoriaPublica, type ProductoPublico } from "./catalogo";

/** Cuántos productos pide el buscador: los mismos que la página de resultados, así la cantidad coincide. */
export const LIMITE_DE_LA_BUSQUEDA = 120;
const ESPERA_MS = 180;
const PRODUCTOS_SUGERIDOS = 5;
const CATEGORIAS_SUGERIDAS = 3;
const MARCAS_SUGERIDAS = 5;
const GUARDADAS = 30;

export interface Grupo {
  nombre: string;
  /** El slug de la categoría; vacío para las marcas. */
  slug: string;
  cantidad: number;
}

export interface ResumenDeBusqueda {
  productos: ProductoPublico[];
  total: number;
  categorias: Grupo[];
  marcas: Grupo[];
}

const VACIO: ResumenDeBusqueda = { productos: [], total: 0, categorias: [], marcas: [] };

function agrupar(productos: ProductoPublico[], clave: (p: ProductoPublico) => { nombre: string; slug: string } | null): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const p of productos) {
    const g = clave(p);
    if (!g) continue;
    const previo = grupos.get(g.nombre);
    grupos.set(g.nombre, { ...g, cantidad: (previo?.cantidad ?? 0) + 1 });
  }
  return [...grupos.values()].sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, "es"));
}

/**
 * Lo que muestra el panel del buscador a partir de los resultados: los primeros productos (en el orden de relevancia
 * de la búsqueda), cuántos hay en total y las categorías y marcas que más aparecen, con su cantidad. Con una categoría
 * elegida en el selector del buscador, solo cuenta lo de esa categoría, como la página de resultados.
 */
export function resumirBusqueda(resultados: ProductoPublico[], categoria: CategoriaPublica | null = null): ResumenDeBusqueda {
  const ids = categoria ? new Set(idsConDescendientes(categoria)) : null;
  const productos = ids ? resultados.filter((p) => p.categoria_id !== null && ids.has(p.categoria_id)) : resultados;
  return {
    productos: productos.slice(0, PRODUCTOS_SUGERIDOS),
    total: productos.length,
    categorias: agrupar(productos, (p) => (p.categoria_slug && p.categoria_nombre ? { nombre: p.categoria_nombre, slug: p.categoria_slug } : null)).slice(0, CATEGORIAS_SUGERIDAS),
    marcas: agrupar(productos, (p) => (p.marca ? { nombre: p.marca, slug: "" } : null)).slice(0, MARCAS_SUGERIDAS),
  };
}

/** Las palabras buscadas, para resaltarlas en los nombres: dos letras o más, sin repetir. */
export function palabrasBuscadas(q: string): string[] {
  return [...new Set(q.toLowerCase().split(/\s+/).filter((w) => w.length >= 2))];
}

/** El nombre partido en trozos, marcando los que coinciden con alguna palabra buscada (sin importar mayúsculas). */
export function trozosResaltados(nombre: string, palabras: string[]): Array<{ texto: string; coincide: boolean }> {
  if (palabras.length === 0) return [{ texto: nombre, coincide: false }];
  const escapar = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patron = new RegExp(`(${palabras.map(escapar).join("|")})`, "gi");
  return nombre
    .split(patron)
    .filter((t) => t !== "")
    .map((texto) => ({ texto, coincide: palabras.includes(texto.toLowerCase()) }));
}

// Las búsquedas de esta visita: volver a escribir lo mismo (o borrar una letra) no vuelve a pedirlo.
const guardadas = new Map<string, Promise<ProductoPublico[]>>();

function buscarGuardando(q: string): Promise<ProductoPublico[]> {
  const clave = q.toLowerCase();
  const previa = guardadas.get(clave);
  if (previa) return previa;
  const pedido = buscarProductos(q, LIMITE_DE_LA_BUSQUEDA).catch((e: unknown) => {
    guardadas.delete(clave);
    throw e;
  });
  guardadas.set(clave, pedido);
  if (guardadas.size > GUARDADAS) guardadas.delete(guardadas.keys().next().value as string);
  return pedido;
}

/**
 * Busca mientras se escribe, con una pausa corta para no pedir una búsqueda por letra. Mientras llega la nueva, deja
 * a la vista lo de la anterior: el panel no parpadea. Con menos de dos letras no busca nada.
 */
export function useSugerenciasDeBusqueda(texto: string, categoria: CategoriaPublica | null): { resumen: ResumenDeBusqueda; buscado: string; buscando: boolean } {
  const q = texto.trim();
  const [estado, setEstado] = useState<{ buscado: string; resultados: ProductoPublico[] }>({ buscado: "", resultados: [] });
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (q.length < 2) {
      setEstado({ buscado: "", resultados: [] });
      setBuscando(false);
      return;
    }
    let cancelado = false;
    setBuscando(true);
    const espera = window.setTimeout(() => {
      buscarGuardando(q)
        .then((resultados) => {
          if (!cancelado) setEstado({ buscado: q, resultados });
        })
        .catch(() => {
          if (!cancelado) setEstado({ buscado: q, resultados: [] });
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, ESPERA_MS);
    return () => {
      cancelado = true;
      window.clearTimeout(espera);
    };
  }, [q]);

  const resumen = useMemo(() => (estado.buscado ? resumirBusqueda(estado.resultados, categoria) : VACIO), [estado, categoria]);
  return { resumen, buscado: estado.buscado, buscando };
}

/** La categoría elegida en el selector del buscador, o null para "Todo". */
export function categoriaElegida(raices: CategoriaPublica[], slug: string): CategoriaPublica | null {
  return slug ? encontrarCategoria(raices, slug) : null;
}
