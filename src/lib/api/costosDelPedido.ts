/**
 * Lo que se pagó de verdad por una compra (tabla pedido_costos, migración 154): el envío y los productos, con IVA.
 * Solo un administrador la puede leer y escribir; para cualquier otro la base responde vacío.
 */

import { supabase } from "@/lib/supabase";
import type { CostosReales } from "@/lib/panel/cuentasDelPedido";

const TABLA = "pedido_costos";
const COLUMNAS = "order_id, envio_con_iva, productos, nota";
/** Lo que entrega la base en una consulta: alcanza para las últimas mil compras con costos cargados. */
const TOPE = 1000;

interface Fila {
  order_id: number;
  envio_con_iva: number | string | null;
  productos: unknown;
  nota: string | null;
}

let ultimoCambio = 0;
/** Cuándo se guardó un costo por última vez en esta pestaña: el tablero vuelve a leer si es posterior a lo que muestra. */
export const ultimoCambioDeCostos = (): number => ultimoCambio;

function leerProductos(crudo: unknown): Record<string, number> {
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) return {};
  return Object.fromEntries(
    Object.entries(crudo)
      .map(([clave, valor]): [string, number] => [clave, Number(valor)])
      .filter(([, valor]) => Number.isFinite(valor) && valor >= 0),
  );
}

const aCostos = (fila: Fila): CostosReales => ({
  envioConIva: fila.envio_con_iva === null ? null : Number(fila.envio_con_iva),
  productos: leerProductos(fila.productos),
  nota: fila.nota,
});

export const sinCostosReales = (costos: CostosReales): boolean => costos.envioConIva === null && Object.keys(costos.productos).length === 0 && !costos.nota;

export async function leerCostosDelPedido(orderId: number): Promise<CostosReales | null> {
  const { data, error } = await supabase.from(TABLA).select(COLUMNAS).eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(`No se pudieron leer los costos cargados: ${error.message}`);
  return data ? aCostos(data as unknown as Fila) : null;
}

export async function leerCostosDeLosPedidos(): Promise<Map<number, CostosReales>> {
  const { data, error } = await supabase.from(TABLA).select(COLUMNAS).order("order_id", { ascending: false }).limit(TOPE);
  if (error) throw new Error(`No se pudieron leer los costos cargados: ${error.message}`);
  return new Map(((data ?? []) as unknown as Fila[]).map((fila) => [Number(fila.order_id), aCostos(fila)]));
}

/** Guarda los costos de la compra. Sin nada cargado borra la fila: vuelven a valer los guardados al vender. */
export async function guardarCostosDelPedido(orderId: number, costos: CostosReales): Promise<CostosReales | null> {
  if (sinCostosReales(costos)) {
    const { error } = await supabase.from(TABLA).delete().eq("order_id", orderId);
    if (error) throw new Error(`No se pudieron guardar los costos: ${error.message}`);
    ultimoCambio = Date.now();
    return null;
  }
  const { data, error } = await supabase
    .from(TABLA)
    .upsert({ order_id: orderId, envio_con_iva: costos.envioConIva, productos: costos.productos, nota: costos.nota }, { onConflict: "order_id" })
    .select(COLUMNAS)
    .single();
  if (error) throw new Error(`No se pudieron guardar los costos: ${error.message}`);
  ultimoCambio = Date.now();
  return aCostos(data as unknown as Fila);
}
