import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cookieDe, emailCifrado, eventoDeCompra, telefonoCifrado } from "../../api/_shared/metaConversiones";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

describe("API de Conversiones de Meta", () => {
  it("cifra el email normalizado y descarta lo que no es email", () => {
    expect(emailCifrado("  Ana@Teqo.com.ar ")).toBe(sha("ana@teqo.com.ar"));
    expect(emailCifrado("sin-arroba")).toBeNull();
    expect(emailCifrado(null)).toBeNull();
  });

  it("cifra el teléfono con el 54 adelante y descarta los cortos", () => {
    expect(telefonoCifrado("011 15-5555-1234")).toBe(sha("54111555551234"));
    expect(telefonoCifrado("+54 9 341 668-4350")).toBe(sha("5493416684350"));
    expect(telefonoCifrado("123")).toBeNull();
  });

  it("arma la compra igual que el píxel: id = número de pedido, valor sin envío", () => {
    const evento = eventoDeCompra(
      {
        numero: "TQ-1001",
        total: 300000,
        envioCosto: 11460,
        email: "ana@teqo.com.ar",
        telefono: null,
        items: [
          { productoId: 35, sku: "SU650-1TB", cantidad: 1 },
          { productoId: null, sku: null, cantidad: 1 },
        ],
      },
      { ip: "1.2.3.4", userAgent: "UA", fbp: "fb.1.1.2", fbc: null, url: "https://teqo.com.ar/compra/1" },
      new Date("2026-12-16T12:00:00Z"),
    );
    expect(evento.event_name).toBe("Purchase");
    expect(evento.event_id).toBe("TQ-1001");
    expect(evento.custom_data.value).toBe(288540);
    expect(evento.custom_data.content_ids).toEqual(["SU650-1TB"]);
    expect(evento.custom_data.num_items).toBe(1);
    expect(evento.user_data).toEqual({ em: [sha("ana@teqo.com.ar")], client_ip_address: "1.2.3.4", client_user_agent: "UA", fbp: "fb.1.1.2" });
    expect(evento.event_time).toBe(Math.floor(Date.parse("2026-12-16T12:00:00Z") / 1000));
  });

  it("lee cookies del encabezado", () => {
    expect(cookieDe("a=1; _fbp=fb.1.123.456; _fbc=fb.1.9.abc", "_fbp")).toBe("fb.1.123.456");
    expect(cookieDe("a=1", "_fbc")).toBeNull();
    expect(cookieDe(undefined, "_fbp")).toBeNull();
  });
});
