import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La cotización del envío usa node:https (para poder mandar cuerpo); acá se simula New Bytes.
const simulado = vi.hoisted(() => {
  const pedidos: { metodo: string; url: string; cuerpo: string }[] = [];
  const estado = { respuestas: [] as { status: number; cuerpo: unknown }[] };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EventEmitter } = require("node:events") as typeof import("node:events");
  function request(url: string, opciones: { method: string }, alResponder: (r: unknown) => void) {
    const pedido = Object.assign(new EventEmitter(), {
      destroy: () => {},
      end: (datos: Buffer) => {
        pedidos.push({ metodo: opciones.method, url, cuerpo: datos.toString("utf8") });
        const siguiente = estado.respuestas.shift() ?? { status: 500, cuerpo: { message: "sin respuesta simulada" } };
        const respuesta = Object.assign(new EventEmitter(), { statusCode: siguiente.status });
        alResponder(respuesta);
        respuesta.emit("data", Buffer.from(JSON.stringify(siguiente.cuerpo)));
        respuesta.emit("end");
      },
    });
    return pedido;
  }
  return { pedidos, estado, request };
});

vi.mock("node:https", () => ({ request: simulado.request, default: { request: simulado.request } }));

const pedidos = simulado.pedidos;

const { cotizarDropshipping, ErrorDeNewBytes } = await import("../../api/_shared/newBytesCompras");
const { NB_API_PRODUCCION, olvidarTokenDeNewBytes } = await import("../../api/_shared/newBytesServidor");

const cotizacion = {
  estimated: false,
  quotes: [{ carrierId: 4065, carrierName: "Andreani", total: 9876, deliveryEstimate: "3 a 5 días", deliveryDays: 5, dropshippingEnabled: true }],
  package: { weightKg: 2, sizeCm: 40, amount: 1 },
};

describe("cotizar el envío con dropshipping", () => {
  beforeEach(() => {
    pedidos.length = 0;
    simulado.estado.respuestas = [];
    olvidarTokenDeNewBytes();
    vi.stubEnv("NB_API_USER", "usuario");
    vi.stubEnv("NB_API_PASSWORD", "clave");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ token: "tok" }), { status: 200 })));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("pide la cotización por POST con los productos en el cuerpo", async () => {
    simulado.estado.respuestas = [{ status: 200, cuerpo: cotizacion }];
    const leida = await cotizarDropshipping(NB_API_PRODUCCION, [{ productId: 123101, cantidad: 1 }], "2000");
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].metodo).toBe("POST");
    expect(pedidos[0].url).toBe(`${NB_API_PRODUCCION}/dropshipping/shippingQuote?postalCode=2000`);
    expect(JSON.parse(pedidos[0].cuerpo)).toEqual({ items: [{ itemId: 123101, quantity: 1 }] });
    expect(leida.opciones.map((o) => o.id)).toEqual([4065]);
  });

  it("si POST no existe prueba GET antes de rendirse", async () => {
    simulado.estado.respuestas = [{ status: 404, cuerpo: { message: "Not found" } }, { status: 200, cuerpo: cotizacion }];
    const leida = await cotizarDropshipping(NB_API_PRODUCCION, [{ productId: 123101, cantidad: 1 }], "2000");
    expect(pedidos.map((p) => p.metodo)).toEqual(["POST", "GET"]);
    expect(leida.opciones).toHaveLength(1);
  });

  it("si las dos fallan avisa con el error de New Bytes", async () => {
    simulado.estado.respuestas = [{ status: 404, cuerpo: { message: "Not found" } }, { status: 404, cuerpo: { message: "Not found" } }];
    await expect(cotizarDropshipping(NB_API_PRODUCCION, [{ productId: 123101, cantidad: 1 }], "2000")).rejects.toBeInstanceOf(ErrorDeNewBytes);
  });

  it("un 400 de POST no se reintenta por GET", async () => {
    simulado.estado.respuestas = [{ status: 400, cuerpo: { message: "Producto sin stock" } }];
    await expect(cotizarDropshipping(NB_API_PRODUCCION, [{ productId: 123101, cantidad: 1 }], "2000")).rejects.toThrow(/400/);
    expect(pedidos).toHaveLength(1);
  });
});
