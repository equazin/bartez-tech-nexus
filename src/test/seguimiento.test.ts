import { describe, expect, it } from "vitest";
import type { MovimientoDelEnvio, PedidoPublico } from "@/lib/tienda/pedidos";
import { armarSeguimiento, debeConsultarElTransporte, fechaCorta, haceCuanto, nombreDelTransporte } from "@/lib/tienda/seguimiento";

// 15/12/2026 a las 10:00 en Argentina.
const AHORA = new Date("2026-12-15T13:00:00Z");

function pedido(cambios: Partial<PedidoPublico> = {}): PedidoPublico {
  return {
    id: 42,
    numero: "ORD-0042",
    estado: "pagado",
    creado_en: "2026-12-10T17:20:00Z",
    pagado_en: "2026-12-10T17:32:00Z",
    preparando_en: null,
    enviado_en: null,
    entregado_en: null,
    total: 100,
    subtotal: 100,
    envio_costo: 0,
    envio_demora_dias_min: 3,
    envio_demora_dias_max: 6,
    descuento: 0,
    medio_pago: "transferencia",
    seguimiento: null,
    seguimiento_url: null,
    transporte: "Andreani",
    envio_opcion: "domicilio",
    sucursal: null,
    envio: null,
    comprador: { nombre: "Prueba", email: "prueba@ejemplo.com" },
    direccion: null,
    items: [],
    ...cambios,
  };
}

const mov = (fecha: string, evento: string, texto: string, sucursal: string | null = null): MovimientoDelEnvio => ({ fecha, evento, texto, sucursal });

const EN_CAMINO = {
  estado: "enviado",
  preparando_en: "2026-12-10T20:05:00Z",
  enviado_en: "2026-12-11T19:20:00Z",
  seguimiento: "360000012345678",
};

describe("fechas del seguimiento", () => {
  it("dice hoy, ayer o la fecha, en hora de Argentina", () => {
    expect(fechaCorta("2026-12-15T11:30:00Z", AHORA)).toBe("Hoy, 08:30");
    expect(fechaCorta("2026-12-15T01:40:00Z", AHORA)).toBe("Ayer, 22:40");
    expect(fechaCorta("2026-12-14T10:55:00Z", AHORA)).toBe("Ayer, 07:55");
    expect(fechaCorta("2026-12-11T19:20:00Z", AHORA)).toBe("11/12, 16:20");
    expect(fechaCorta(null, AHORA)).toBeNull();
  });

  it("dice hace cuánto se consultó", () => {
    expect(haceCuanto("2026-12-15T12:59:40Z", AHORA)).toBe("hace un momento");
    expect(haceCuanto("2026-12-15T12:48:00Z", AHORA)).toBe("hace 12 minutos");
    expect(haceCuanto("2026-12-15T10:00:00Z", AHORA)).toBe("hace 3 horas");
    expect(haceCuanto("2026-12-12T13:00:00Z", AHORA)).toBe("el 12 de diciembre a las 10:00");
  });

  it("nombra los transportes como se conocen", () => {
    expect(nombreDelTransporte("andreani")).toBe("Andreani");
    expect(nombreDelTransporte("oca")).toBe("OCA");
    expect(nombreDelTransporte("Andesmar")).toBe("Andesmar");
    expect(nombreDelTransporte("propio")).toBeNull();
    expect(nombreDelTransporte("")).toBeNull();
  });
});

describe("armarSeguimiento", () => {
  it("no se muestra mientras falta pagar ni en una compra cancelada", () => {
    expect(armarSeguimiento(pedido({ estado: "pendiente_pago", pagado_en: null }), AHORA)).toBeNull();
    expect(armarSeguimiento(pedido({ estado: "cancelado" }), AHORA)).toBeNull();
    expect(armarSeguimiento(pedido({ estado: "vencido" }), AHORA)).toBeNull();
  });

  it("pagada: el pago es el paso actual y avisa la demora", () => {
    const s = armarSeguimiento(pedido(), AHORA)!;
    expect(s.titulo).toBe("Recibimos tu pago");
    expect(s.detalle).toContain("Llega en 3 a 6 días hábiles desde que se acreditó el pago.");
    expect(s.pasos.map((p) => p.estado)).toEqual(["actual", "pendiente", "pendiente", "pendiente"]);
    expect(s.numero).toBeNull();
    expect(s.enlace).toBeNull();
  });

  it("en preparación: el pago queda hecho con su fecha", () => {
    const s = armarSeguimiento(pedido({ estado: "preparando", preparando_en: "2026-12-10T20:05:00Z" }), AHORA)!;
    expect(s.titulo).toBe("Estamos preparando tu compra");
    expect(s.pasos.slice(0, 2).map((p) => [p.estado, p.fecha])).toEqual([
      ["hecho", "2026-12-10T17:32:00Z"],
      ["actual", "2026-12-10T20:05:00Z"],
    ]);
  });

  it("despachada sin movimientos de Andreani: cuatro pasos y el enlace a su página", () => {
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, envio: { andreani: true, consultado_en: null, vuelve: false, movimientos: [] } }), AHORA)!;
    expect(s.titulo).toBe("En camino");
    expect(s.detalle).toBe(
      "Lo despachamos por Andreani el 11 de diciembre. Los movimientos del envío los ves en la página de Andreani. Llega en 3 a 6 días hábiles desde que se acreditó el pago.",
    );
    expect(s.pasos.map((p) => p.nombre)).toEqual(["Pago acreditado", "En preparación", "Despachado", "Entregado"]);
    expect(s.pasos.map((p) => p.estado)).toEqual(["hecho", "hecho", "actual", "pendiente"]);
    expect(s.enlace).toBe("https://www.andreani.com/envio/360000012345678");
    expect(s.consultadoEn).toBeNull();
  });

  it("con OCA: usa el enlace cargado en el panel y no muestra movimientos", () => {
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, transporte: "OCA", seguimiento: "ABC123", seguimiento_url: "https://www.oca.com.ar/" }), AHORA)!;
    expect(s.transporte).toBe("OCA");
    expect(s.enlace).toBe("https://www.oca.com.ar/");
    expect(s.movimientos).toEqual([]);
    expect(s.detalle).toContain("Lo despachamos por OCA el 11 de diciembre.");
  });

  it("con Andreani en reparto: cinco pasos, el reparto es el actual y los movimientos van sin la sucursal en el texto", () => {
    const movimientos = [
      mov("2026-12-15T11:30:00Z", "Distribucion", "Salió a distribución · Sucursal Mendoza Centro", "Mendoza Centro"),
      mov("2026-12-14T10:55:00Z", "RecepcionEnSucursalDestino", "Llegó a la sucursal de destino · Sucursal Mendoza Centro", "Mendoza Centro"),
      mov("2026-12-11T19:20:00Z", "Admision", "Ingresó a Andreani"),
    ];
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, envio: { andreani: true, consultado_en: "2026-12-15T12:48:00Z", vuelve: false, movimientos } }), AHORA)!;
    expect(s.titulo).toBe("Salió a distribución");
    expect(s.detalle).toBe("Hoy a las 08:30. El repartidor de Andreani lo lleva a tu domicilio.");
    expect(s.pasos.map((p) => [p.nombre, p.estado])).toEqual([
      ["Pago acreditado", "hecho"],
      ["En preparación", "hecho"],
      ["En camino", "hecho"],
      ["En distribución", "actual"],
      ["Entregado", "pendiente"],
    ]);
    expect(s.pasos[3]).toMatchObject({ fecha: "2026-12-15T11:30:00Z", detalle: "Sucursal Mendoza Centro" });
    expect(s.movimientos[0]).toEqual({ fecha: "2026-12-15T11:30:00Z", texto: "Salió a distribución", lugar: "Sucursal Mendoza Centro" });
    expect(s.consultadoEn).toBe("2026-12-15T12:48:00Z");
  });

  it("una visita sin entrega no dice que el repartidor lo está llevando", () => {
    const movimientos = [
      mov("2026-12-15T15:00:00Z", "Visita", "Visita al domicilio · Domicilio cerrado"),
      mov("2026-12-15T11:30:00Z", "Distribucion", "Salió a distribución"),
    ];
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, envio: { andreani: true, consultado_en: null, vuelve: false, movimientos } }), new Date("2026-12-15T16:00:00Z"))!;
    expect(s.titulo).toBe("Visita al domicilio · Domicilio cerrado");
    expect(s.detalle).toBe("Hoy a las 12:00.");
  });

  it("con retiro en sucursal: Listo para retirar, con la sucursal", () => {
    const movimientos = [
      mov("2026-12-14T11:10:00Z", "ComienzoCustodiaEnSucursal", "Espera en la sucursal para que lo retiren · Sucursal Mendoza Centro", "Mendoza Centro"),
      mov("2026-12-14T10:55:00Z", "RecepcionEnSucursalDestino", "Llegó a la sucursal de destino · Sucursal Mendoza Centro", "Mendoza Centro"),
    ];
    const s = armarSeguimiento(
      pedido({ ...EN_CAMINO, envio_opcion: "sucursal", envio: { andreani: true, consultado_en: null, vuelve: false, movimientos } }),
      AHORA,
    )!;
    expect(s.pasos.map((p) => p.nombre)).toEqual(["Pago acreditado", "En preparación", "En camino", "Listo para retirar", "Retirado"]);
    expect(s.pasos[3].estado).toBe("actual");
    expect(s.detalle).toBe("Te espera en la Sucursal Mendoza Centro de Andreani desde ayer. Para retirarlo, llevá tu DNI y el número de seguimiento.");
  });

  it("si vuelve al remitente no avanza al último tramo", () => {
    const movimientos = [
      mov("2026-12-15T12:00:00Z", "EnvioNoEntregado", "No se pudo entregar: vuelve al remitente"),
      mov("2026-12-15T11:30:00Z", "Distribucion", "Salió a distribución"),
    ];
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, envio: { andreani: true, consultado_en: null, vuelve: true, movimientos } }), AHORA)!;
    expect(s.titulo).toBe("No se pudo entregar: vuelve al remitente");
    expect(s.pasos[2].estado).toBe("actual");
    expect(s.detalle).toBe("Hoy a las 09:00. Si tenés dudas, respondé el email de la compra.");
  });

  it("entregada: todos los pasos hechos y el último cierra", () => {
    const s = armarSeguimiento(pedido({ ...EN_CAMINO, estado: "entregado", entregado_en: "2026-12-15T12:10:00Z", transporte: "Entregar" }), AHORA)!;
    expect(s.titulo).toBe("Entregado");
    expect(s.detalle).toBe("Lo recibiste hoy. Gracias por comprar en Teqo.");
    expect(s.pasos.map((p) => p.estado)).toEqual(["hecho", "hecho", "hecho", "final"]);
  });
});

describe("con Entregar", () => {
  const EN_CAMINO_POR_ENTREGAR = { ...EN_CAMINO, transporte: "Entregar", seguimiento: "E001234567" };
  const conEntregar = (movimientos: MovimientoDelEnvio[], cambios: Partial<PedidoPublico> = {}) =>
    pedido({
      ...EN_CAMINO_POR_ENTREGAR,
      envio: { transporte: "entregar", andreani: false, consultado_en: "2026-12-15T12:48:00Z", vuelve: false, movimientos },
      ...cambios,
    });

  it("sin movimientos todavía: cuatro pasos y el enlace a su página", () => {
    const s = armarSeguimiento(conEntregar([]), AHORA)!;
    expect(s.titulo).toBe("En camino");
    expect(s.pasos.map((p) => p.nombre)).toEqual(["Pago acreditado", "En preparación", "Despachado", "Entregado"]);
    expect(s.enlace).toBe("https://app.entregarweb.com/tracking/E001234567");
    expect(s.fuente).toBeNull();
  });

  it("en reparto: sus movimientos, con el nombre de Entregar", () => {
    const s = armarSeguimiento(
      conEntregar([
        mov("2026-12-15T11:30:00Z", "Distribucion", "Salió a distribución"),
        mov("2026-12-15T08:10:00Z", "AsignadoAVehiculo", "Asignado a un repartidor"),
        mov("2026-12-14T21:00:00Z", "Admision", "Ingresó a Entregar · Sucursal BUE", "BUE"),
      ]),
      AHORA,
    )!;
    expect(s.titulo).toBe("Salió a distribución");
    expect(s.detalle).toBe("Hoy a las 08:30. El repartidor de Entregar lo lleva a tu domicilio.");
    expect(s.fuente).toBe("Entregar");
    expect(s.pasos.map((p) => p.estado)).toEqual(["hecho", "hecho", "hecho", "actual", "pendiente"]);
    expect(s.movimientos[2]).toEqual({ fecha: "2026-12-14T21:00:00Z", texto: "Ingresó a Entregar", lugar: "Sucursal BUE" });
  });

  it("si Entregar informa la entrega antes de marcarla en el panel, ya se ve entregada", () => {
    const s = armarSeguimiento(
      conEntregar([
        mov("2026-12-15T12:40:00Z", "EnvioEntregado", "Entregado"),
        mov("2026-12-15T11:30:00Z", "Distribucion", "Salió a distribución"),
      ]),
      AHORA,
    )!;
    expect(s.titulo).toBe("Entregado");
    expect(s.detalle).toBe("Entregar informa que lo entregó hoy a las 09:40.");
    expect(s.pasos.map((p) => p.estado)).toEqual(["hecho", "hecho", "hecho", "hecho", "final"]);
    expect(s.pasos[4].fecha).toBe("2026-12-15T12:40:00Z");
  });

  it("con Andreani, la entrega la marca el servidor: el evento solo no la da por entregada", () => {
    const s = armarSeguimiento(
      pedido({ ...EN_CAMINO, envio: { andreani: true, consultado_en: null, vuelve: false, movimientos: [mov("2026-12-15T12:40:00Z", "EnvioEntregado", "Entregado")] } }),
      AHORA,
    )!;
    expect(s.pasos[4].estado).toBe("pendiente");
  });
});

describe("debeConsultarElTransporte", () => {
  const conAndreani = (consultado_en: string | null, estado = "enviado") =>
    pedido({ ...EN_CAMINO, estado, envio: { andreani: true, consultado_en, vuelve: false, movimientos: [] } });

  it("consulta si nunca se consultó o pasó más de una hora", () => {
    expect(debeConsultarElTransporte(conAndreani(null), AHORA)).toBe(true);
    expect(debeConsultarElTransporte(conAndreani("2026-12-15T11:30:00Z"), AHORA)).toBe(true);
  });

  it("no consulta si se consultó hace menos de una hora, ni fuera de camino, ni con otro transporte", () => {
    expect(debeConsultarElTransporte(conAndreani("2026-12-15T12:30:00Z"), AHORA)).toBe(false);
    expect(debeConsultarElTransporte(conAndreani(null, "entregado"), AHORA)).toBe(false);
    expect(debeConsultarElTransporte(pedido({ ...EN_CAMINO, transporte: "OCA" }), AHORA)).toBe(false);
  });

  it("también consulta Entregar", () => {
    const conEntregar = pedido({ ...EN_CAMINO, envio: { transporte: "entregar", andreani: false, consultado_en: null, vuelve: false, movimientos: [] } });
    expect(debeConsultarElTransporte(conEntregar, AHORA)).toBe(true);
  });
});
