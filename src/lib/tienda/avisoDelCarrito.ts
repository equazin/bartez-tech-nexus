import { useSyncExternalStore } from "react";
import type { ProductoPublico } from "./catalogo";

/** Lo que el carrito lateral necesita del producto recién agregado: lo demás lo lee del carrito. */
export type ProductoAgregado = Pick<ProductoPublico, "id" | "slug" | "nombre"> &
  Partial<Pick<ProductoPublico, "imagen" | "imagenes" | "categoria_slug" | "marca">>;

export interface AvisoDelCarrito {
  producto: ProductoAgregado;
  cantidad: number;
  /** Cambia en cada agregado: agregar dos veces el mismo producto vuelve a abrir el panel. */
  vez: number;
}

let actual: AvisoDelCarrito | null = null;
let vez = 0;
const oyentes = new Set<() => void>();

function avisar() {
  oyentes.forEach((oyente) => oyente());
}

/** Abre el carrito lateral con el producto que se acaba de agregar. */
export function abrirAvisoDelCarrito(producto: ProductoAgregado, cantidad: number) {
  vez += 1;
  actual = { producto, cantidad, vez };
  avisar();
}

export function cerrarAvisoDelCarrito() {
  if (actual === null) return;
  actual = null;
  avisar();
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

/** El último producto agregado mientras el carrito lateral está abierto; null si está cerrado. */
export function useAvisoDelCarrito(): AvisoDelCarrito | null {
  return useSyncExternalStore(
    suscribir,
    () => actual,
    () => null,
  );
}
