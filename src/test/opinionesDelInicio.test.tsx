import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc } }));

import { OpinionesDeLaTiendaInicio } from "@/components/tienda/opiniones/OpinionesDeLaTiendaInicio";

const opinion = (id: number, estrellas: number, extra: Record<string, unknown> = {}) => ({
  id,
  estrellas,
  titulo: null,
  texto: `Texto de la opinión ${id}.`,
  firma: `Persona ${id}`,
  comprado_en: "2026-11",
  creada_en: "2026-12-02T15:00:00Z",
  respuesta: null,
  respondida_en: null,
  editada: false,
  compro: `Producto ${id}`,
  ...extra,
});

function responder(cantidad: number, opiniones: unknown[]) {
  rpc.mockResolvedValue({
    data: { tienda: { promedio: 4.83, cantidad, por_estrellas: { 5: cantidad - 1, 4: 1 } }, opiniones },
    error: null,
  });
}

const dibujar = () =>
  render(
    <MemoryRouter>
      <OpinionesDeLaTiendaInicio />
    </MemoryRouter>,
  );

describe("Opiniones de la tienda en el inicio", () => {
  beforeEach(() => rpc.mockReset());

  it("muestra la nota, el enlace a todas y una tarjeta por opinión", async () => {
    responder(12, [opinion(3, 5), opinion(2, 4, { respuesta: "Gracias por avisar." }), opinion(1, 5)]);
    dibujar();

    const bloque = await screen.findByRole("region", { name: "Opiniones de la tienda" });
    expect(rpc).toHaveBeenCalledWith("tienda_opiniones_de_la_tienda", { p_limite: 10, p_desde: 0 });
    expect(within(bloque).getByText("4,8")).toBeInTheDocument();
    expect(within(bloque).getByRole("img", { name: "4,8 de 5 estrellas" })).toBeInTheDocument();
    expect(within(bloque).getByText("12 opiniones, todas de compras verificadas")).toBeInTheDocument();
    expect(within(bloque).getByRole("link", { name: "Ver todas →" })).toHaveAttribute("href", "/opiniones");

    const tarjetas = within(screen.getByRole("list", { name: "Últimas opiniones" })).getAllByRole("listitem");
    expect(tarjetas).toHaveLength(3);
    expect(within(tarjetas[0]).getByText("Persona 3")).toBeInTheDocument();
    expect(within(tarjetas[0]).getByText("Compra verificada")).toBeInTheDocument();
    expect(within(tarjetas[0]).getByText("Compró: Producto 3")).toBeInTheDocument();
    // La respuesta del equipo se lee entera en /opiniones, no en el carrusel.
    expect(screen.queryByText("Gracias por avisar.")).not.toBeInTheDocument();
    // Al empezar no hay nada a la izquierda: esa flecha no se dibuja.
    expect(screen.queryByRole("button", { name: "Ver las opiniones anteriores" })).not.toBeInTheDocument();
  });

  it("con una sola opinión publicada ya se muestra", async () => {
    responder(1, [opinion(1, 5)]);
    dibujar();
    const bloque = await screen.findByRole("region", { name: "Opiniones de la tienda" });
    expect(within(bloque).getByText("1 opinión de compra verificada")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Últimas opiniones" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("sin opiniones publicadas no ocupa lugar", async () => {
    rpc.mockResolvedValue({ data: { tienda: { promedio: null, cantidad: 0, por_estrellas: {} }, opiniones: [] }, error: null });
    const { container } = dibujar();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((listo) => setTimeout(listo, 0));
    expect(container).toBeEmptyDOMElement();
  });

  it("si no se pudo leer, el inicio sigue sin el bloque", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "sin conexión" } });
    const { container } = dibujar();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((listo) => setTimeout(listo, 0));
    expect(container).toBeEmptyDOMElement();
  });
});
