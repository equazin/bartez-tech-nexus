import { describe, expect, it } from "vitest";
import { fechaDeEntregar, leerPaginaDeEntregar } from "../../api/_shared/entregar";

/** Una página de seguimiento de Entregar inventada, con la forma de la real (del más nuevo al más viejo). */
const evento = (clase: string, titulo: string, cuando: string, extra = "") => `
  <li class="trk-evento ${clase}">
    <div class="trk-evento-punto"></div>
    <div class="trk-evento-cuerpo">
      <div class="trk-evento-titulo">${titulo}</div>
      ${extra}
    </div>
    <div class="trk-evento-cuando">${cuando}</div>
  </li>`;

const PAGINA = `<!doctype html><html><body>
  <section class="trk-hero trk-hero--ok"><div class="trk-hero-estado"><h1>Entregado</h1><p>Entregado el vie 11/12 a las 12:40, en la 2&ordf; visita.</p></div></section>
  <section class="trk-destino"><p>Calle Inventada 123</p></section>
  <ul class="trk-eventos">
    ${evento("trk-evento--ok trk-evento--visita", "Llego a su destino", "11/12<br>12:40", '<div class="trk-evento-estado">Entregado</div>')}
    ${evento("", "En ruta al destino", "11/12<br>07:50")}
    ${evento("", "Recepcion en sucursal de ingreso", "10/12<br>21:25", '<div class="trk-evento-detalle">Sucursal: BUE</div>')}
    ${evento("trk-evento--fail trk-evento--visita", "Llego a su destino", "10/12<br>14:02", '<div class="trk-evento-estado">No Entregado</div><div class="trk-evento-motivo">Motivo: NO RESPONDE</div>')}
    ${evento("trk-evento--extra", "Recepcion en sucursal de ingreso", "09/12<br>17:55", '<div class="trk-evento-detalle">Sucursal: BUE</div>')}
    ${evento("trk-evento--extra", "Tu pedido esta en preparaci&oacute;n", "09/12<br>11:32")}
  </ul>
</body></html>`;

const CONSULTA = new Date("2026-12-15T13:00:00Z");

describe("la página de Entregar", () => {
  it("lee los movimientos del más viejo al más nuevo, en palabras, sin la dirección", () => {
    const s = leerPaginaDeEntregar(PAGINA, "E001234567", CONSULTA);
    expect(s.encontrado).toBe(true);
    expect(s.movimientos.map((m) => [m.evento, m.texto])).toEqual([
      ["OrdenDeEnvioCreada", "Envío registrado en Entregar"],
      ["Admision", "Ingresó a Entregar · Sucursal BUE"],
      ["Visita", "Visita al domicilio: no se pudo entregar · No responde"],
      ["Admision", "De vuelta en la sucursal de Entregar · Sucursal BUE"],
      ["Distribucion", "Salió a distribución"],
      ["EnvioEntregado", "Entregado"],
    ]);
    expect(s.movimientos[0].fecha).toBe("2026-12-09T14:32:00.000Z");
    expect(s.movimientos[1].sucursal).toBe("BUE");
    expect(JSON.stringify(s)).not.toContain("Inventada");
  });

  it("da la entrega con su fecha", () => {
    const s = leerPaginaDeEntregar(PAGINA, "E001234567", CONSULTA);
    expect(s).toMatchObject({ entregado: true, entregadoEn: "2026-12-11T15:40:00.000Z", estado: "Entregado" });
  });

  it("sin entrega, el estado es el último movimiento", () => {
    const enCamino = PAGINA.replace(/<li class="trk-evento trk-evento--ok[\s\S]*?<\/li>/, "");
    const s = leerPaginaDeEntregar(enCamino, "E001234567", CONSULTA);
    expect(s).toMatchObject({ entregado: false, entregadoEn: null, estado: "Salió a distribución", estadoEn: "2026-12-11T10:50:00.000Z" });
  });

  it("un código que Entregar no conoce no tiene movimientos", () => {
    const s = leerPaginaDeEntregar("<main><p>No existe el envío buscado</p></main>", "E000000001", CONSULTA);
    expect(s).toMatchObject({ encontrado: false, entregado: false, movimientos: [] });
  });

  it("si la página cambió y no hay movimientos, falla en vez de borrar lo que se sabía", () => {
    expect(() => leerPaginaDeEntregar("<main><p>Otra cosa</p></main>", "E001234567", CONSULTA)).toThrow();
  });

  it("deduce el año de las fechas, también un envío de diciembre visto en enero", () => {
    expect(fechaDeEntregar("11/12", "12:40", CONSULTA)).toBe("2026-12-11T15:40:00.000Z");
    expect(fechaDeEntregar("30/12", "18:00", new Date("2027-01-03T12:00:00Z"))).toBe("2026-12-30T21:00:00.000Z");
    expect(fechaDeEntregar("31/02", "10:00", CONSULTA)).toBeNull();
    expect(fechaDeEntregar("15/12", "", CONSULTA)).toBe("2026-12-15T03:00:00.000Z");
    expect(fechaDeEntregar("sin fecha", "", CONSULTA)).toBeNull();
  });
});
