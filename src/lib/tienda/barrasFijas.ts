import { useSyncExternalStore } from "react";

/**
 * Si la barra de compra fija de la ficha está a la vista. La miran el encabezado compacto (en la compu la barra ocupa
 * su lugar arriba, así no se apilan dos barras) y el botón de WhatsApp (en el celular sube para no taparla).
 */
let barraDeCompra = false;
const oyentes = new Set<() => void>();

export function marcarBarraDeCompra(visible: boolean) {
  if (barraDeCompra === visible) return;
  barraDeCompra = visible;
  oyentes.forEach((oyente) => oyente());
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function useBarraDeCompraVisible(): boolean {
  return useSyncExternalStore(
    suscribir,
    () => barraDeCompra,
    () => false,
  );
}
