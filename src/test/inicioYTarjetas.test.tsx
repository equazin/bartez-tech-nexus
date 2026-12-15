import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import { PreciosDelProducto, ahorroEnPorcentaje, partesDelPrecioDeTarjeta } from "@/components/tienda/Precio";
import { esSeccionDeCategoria } from "@/components/tienda/SeccionesDelInicio";
import { medioEnFrase } from "@/lib/tienda/precios";
import type { SeccionDelInicio } from "@/lib/tienda/seccionesInicio";

const transferencia = { id: "transferencia", nombre: "Transferencia bancaria", precio: 120000 };
const mercadoPago = { id: "mercadopago", nombre: "Mercado Pago", precio: 130000 };

describe("precio de la tarjeta (variante C)", () => {
  it("redondea el ahorro hacia abajo y no lo muestra sin otro medio", () => {
    expect(ahorroEnPorcentaje(transferencia, mercadoPago)).toBe(7);
    expect(ahorroEnPorcentaje(transferencia, undefined)).toBe(0);
    expect(ahorroEnPorcentaje(mercadoPago, transferencia)).toBe(0);
  });

  it("siempre da cuatro partes, rebajado o no, para que las filas de las tarjetas coincidan", () => {
    const comun = { precio_final_ars: 120000, precio_lista_ars: null, precios_por_medio: [transferencia, mercadoPago] };
    expect(partesDelPrecioDeTarjeta(comun)).toHaveLength(4);
    expect(partesDelPrecioDeTarjeta({ ...comun, precio_lista_ars: 150000 })).toHaveLength(4);
    expect(partesDelPrecioDeTarjeta({ precio_final_ars: null, precio_lista_ars: null, precios_por_medio: null })).toHaveLength(4);
  });

  it("muestra el precio con transferencia y cuánto menos sale frente a Mercado Pago", () => {
    render(<PreciosDelProducto producto={{ precio_final_ars: 120000, precio_lista_ars: null, precios_por_medio: [transferencia, mercadoPago] }} />);
    expect(screen.getByText("−7 %")).toBeInTheDocument();
    expect(screen.getByText(/7 % menos que con/)).toBeInTheDocument();
    expect(screen.getByText("con transferencia")).toBeInTheDocument();
  });

  it("deja las marcas con mayúscula dentro de la frase", () => {
    expect(medioEnFrase(transferencia)).toBe("transferencia");
    expect(medioEnFrase(mercadoPago)).toBe("Mercado Pago");
    expect(medioEnFrase({ id: "mercadopago_cuotas", nombre: "Mercado Pago en cuotas" })).toBe("6 cuotas sin interés");
  });
});

const seccion = (tipo: SeccionDelInicio["tipo"], config: SeccionDelInicio["config"]): SeccionDelInicio => ({ id: "x", tipo, titulo: "", bajada: "", config });

describe("bloques de categoría del inicio", () => {
  it("toma los componentes y las filas de una categoría, y deja como fila las ofertas y los destacados", () => {
    expect(esSeccionDeCategoria(seccion("componentes", {}))).toBe(true);
    expect(esSeccionDeCategoria(seccion("productos", { fuente: "categoria", categoria: "notebooks" }))).toBe(true);
    expect(esSeccionDeCategoria(seccion("productos", { fuente: "mano", categoria: "perifericos", ids: [1, 2] }))).toBe(true);
    expect(esSeccionDeCategoria(seccion("productos", { fuente: "mano", ids: [1, 2] }))).toBe(false);
    expect(esSeccionDeCategoria(seccion("productos", { fuente: "ofertas" }))).toBe(false);
    expect(esSeccionDeCategoria(seccion("productos", { fuente: "destacados", pestanas: true }))).toBe(false);
  });
});
