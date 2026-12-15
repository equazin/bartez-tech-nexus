import { describe, expect, it } from "vitest";
import {
  armarMensaje,
  enlaceConMensaje,
  filasDelResumen,
  presupuestoEscrito,
  productosCercanos,
  rangosDePresupuesto,
  respuestasIniciales,
  tipoParaCadena,
  type Contexto,
} from "@/lib/tienda/asesoramiento";
import type { ProductoPublico } from "@/lib/tienda/catalogo";

const sinEspacioDuro = (s: string) => s.replace(/\u00a0/g, " ");

const producto = (id: number, precio: number, extra: Partial<ProductoPublico> = {}): ProductoPublico =>
  ({
    id,
    slug: `p-${id}`,
    nombre: `Producto ${id}`,
    hay_stock: true,
    precio_final_ars: precio,
    precios_por_medio: [
      { id: "transferencia", nombre: "Transferencia bancaria", precio },
      { id: "mercadopago_cuotas", nombre: "6 cuotas sin interés", precio: Math.round(precio * 1.2) },
    ],
    ...extra,
  }) as ProductoPublico;

describe("rangos de presupuesto", () => {
  it("reparte en tercios con cortes redondos", () => {
    const rangos = rangosDePresupuesto([2865360, 3946290, 4071090]);
    expect(rangos?.map((r) => sinEspacioDuro(r.etiqueta))).toEqual(["Menos de $ 3.500.000", "De $ 3.500.000 a $ 4.000.000", "Más de $ 4.000.000", "Todavía no sé"]);
    expect(rangos?.[1]).toMatchObject({ desde: 3500000, hasta: 4000000 });
  });

  it("usa cortes de 50.000 para montos de cientos de miles", () => {
    const rangos = rangosDePresupuesto([183100, 210000, 227350, 250000, 291360, 320000, 450000, 504730, 900000]);
    expect(rangos?.[0].hasta).toBe(250000);
    expect(rangos?.[1].hasta).toBe(350000);
  });

  it("los cortes nunca quedan iguales", () => {
    const rangos = rangosDePresupuesto([100000, 100000, 100000]);
    expect(rangos?.[0].hasta).toBeLessThan(rangos?.[1].hasta ?? 0);
  });

  it("con menos de tres precios, el presupuesto se escribe a mano", () => {
    expect(rangosDePresupuesto([2865360, 4071090])).toBeNull();
    expect(sinEspacioDuro(presupuestoEscrito("1.500.000"))).toBe("$ 1.500.000");
    expect(sinEspacioDuro(presupuestoEscrito("$1500000"))).toBe("$ 1.500.000");
    expect(presupuestoEscrito("un palo y medio")).toBe("un palo y medio");
  });
});

describe("productos cercanos al presupuesto", () => {
  const lista = [producto(1, 2865360), producto(2, 4071090), producto(3, 3946290), producto(4, 1000000, { hay_stock: false })];

  it("primero lo que entra en el rango y después lo más cercano", () => {
    const [, medio] = rangosDePresupuesto([2865360, 3946290, 4071090]) ?? [];
    expect(productosCercanos(lista, medio).map((p) => p.id)).toEqual([3, 2, 1]);
  });

  it("sin rango, los primeros del listado con stock", () => {
    expect(productosCercanos(lista, null, 2).map((p) => p.id)).toEqual([1, 2]);
  });
});

describe("mensaje de WhatsApp", () => {
  const contexto: Contexto = {
    rangos: rangosDePresupuesto([2865360, 3946290, 4071090]),
    medios: [
      { id: "transferencia", nombre: "Transferencia bancaria" },
      { id: "mercadopago", nombre: "Mercado Pago" },
    ],
    origen: { nombre: "Notebook gamer MSI Cyborg 15", ruta: "/notebooks-gamer/msi-cyborg-15" },
  };
  const respuestas = {
    ...respuestasIniciales("notebook"),
    juegos: ["competitivos", "aaa"],
    juegoEnParticular: " Warzone ",
    elecciones: { resolucion: ["fhd"], fps: ["144"], movilidad: ["la-llevo"] },
    rango: "r2",
    pago: "transferencia",
    algoMas: "La uso también para la facu.",
    llamada: true,
  };

  it("arma el resumen en orden y con el paso de cada respuesta", () => {
    const filas = filasDelResumen(respuestas, contexto).map((f) => [f.etiqueta, sinEspacioDuro(f.valor), f.paso]);
    expect(filas).toEqual([
      ["Busco", "Notebook gamer", 1],
      ["Juego", "Competitivos, Mundo abierto y AAA. En particular, Warzone", 2],
      ["Resolución", "Full HD (1080p)", 3],
      ["FPS", "144 o más", 3],
      ["Uso", "La llevo conmigo", 3],
      ["Presupuesto", "De $ 3.500.000 a $ 4.000.000", 4],
      ["Pago", "Transferencia", 4],
      ["Algo más", "La uso también para la facu.", 4],
    ]);
  });

  it("deja afuera lo que no se respondió", () => {
    expect(filasDelResumen(respuestasIniciales("monitor"), contexto).map((f) => f.etiqueta)).toEqual(["Busco"]);
  });

  it("escribe el mensaje con negritas, la llamada y la página de origen", () => {
    const texto = sinEspacioDuro(armarMensaje(respuestas, contexto, "https://teqo.com.ar/"));
    expect(texto.split("\n")).toEqual([
      "*Consulta de asesoramiento desde teqo.com.ar*",
      "Hola, quiero que me ayuden a elegir.",
      "*Busco:* Notebook gamer",
      "*Juego:* Competitivos, Mundo abierto y AAA. En particular, Warzone",
      "*Resolución:* Full HD (1080p)",
      "*FPS:* 144 o más",
      "*Uso:* La llevo conmigo",
      "*Presupuesto:* De $ 3.500.000 a $ 4.000.000",
      "*Pago:* Transferencia",
      "*Algo más:* La uso también para la facu.",
      "*Prefiero:* que me llamen por teléfono o videollamada",
      "*Vengo de:* Notebook gamer MSI Cyborg 15",
      "https://teqo.com.ar/notebooks-gamer/msi-cyborg-15",
    ]);
  });

  it("pone el texto en el enlace de WhatsApp", () => {
    expect(enlaceConMensaje("https://wa.me/5493415591073", "Hola *vos*\nchau")).toBe("https://wa.me/5493415591073?text=Hola%20*vos*%0Achau");
  });
});

describe("dónde aparece", () => {
  it("elige el tipo según la categoría", () => {
    expect(tipoParaCadena(["notebooks", "notebooks-gamer"])).toBe("notebook");
    expect(tipoParaCadena(["monitores", "monitores-para-jugar"])).toBe("monitor");
    expect(tipoParaCadena(["gaming"])).toBeNull();
    expect(tipoParaCadena(["gaming", "consolas"])).toBeNull();
    expect(tipoParaCadena(["gaming", "sillas-y-escritorios"])).toBe("perifericos");
    expect(tipoParaCadena(["sim-racing", "volantes-y-pedaleras"])).toBe("perifericos");
  });

  it("no aparece fuera de lo gamer, y en periféricos solo en productos gamer", () => {
    expect(tipoParaCadena(["notebooks", "notebooks-para-estudiar-y-trabajar"])).toBeUndefined();
    expect(tipoParaCadena(["perifericos", "teclados"])).toBeUndefined();
    expect(tipoParaCadena(["perifericos", "teclados"], "Teclado de oficina Logitech K120")).toBeUndefined();
    expect(tipoParaCadena(["perifericos", "mouse"], "Mouse gamer ASUS ROG Harpe Ace")).toBe("perifericos");
  });
});
