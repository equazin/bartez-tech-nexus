import { useEffect, useState, useSyncExternalStore } from "react";
import { encontrarCategoria, idsConDescendientes, listarCategorias, listarProductos, type PrecioPorMedio, type ProductoPublico } from "./catalogo";
import { formatearPesos } from "./dinero";
import { nombreCortoDeMedio, preciosDe } from "./precios";

/**
 * El asesoramiento gamer (maquetas elegidas por Nico el 15/12/2026): cuatro preguntas cortas que terminan en un
 * mensaje de WhatsApp ya escrito, para que la consulta llegue completa y se pueda contestar con opciones concretas.
 * Acá está todo lo que no es pantalla: las preguntas, los rangos de presupuesto, el mensaje y desde dónde se abre.
 */

export type TipoDeConsulta = "notebook" | "pc" | "monitor" | "perifericos";

export interface Opcion {
  id: string;
  etiqueta: string;
  detalle?: string;
}

export interface Grupo {
  id: string;
  titulo: string;
  /** Cómo se nombra en el resumen y en el mensaje. */
  corto: string;
  opciones: Opcion[];
  varias?: boolean;
}

export interface Tipo {
  id: TipoDeConsulta;
  titulo: string;
  detalle: string;
  /** La categoría de donde salen los rangos de presupuesto y los productos del resumen. */
  categoria?: string;
  /** "las notebooks gamer": para decir de dónde salen los rangos. */
  enPlural?: string;
}

export const TIPOS: Tipo[] = [
  { id: "notebook", titulo: "Notebook gamer", detalle: "Para jugar en casa o donde vayas", categoria: "notebooks-gamer", enPlural: "las notebooks gamer" },
  { id: "pc", titulo: "PC de escritorio", detalle: "Armada o pieza por pieza" },
  { id: "monitor", titulo: "Monitor para jugar", detalle: "Hz, resolución y tamaño", categoria: "monitores-para-jugar", enPlural: "los monitores para jugar" },
  { id: "perifericos", titulo: "Periféricos y setup", detalle: "Mouse, teclado, auriculares y silla" },
];

export const tipoDe = (id: TipoDeConsulta | null): Tipo | null => TIPOS.find((t) => t.id === id) ?? null;

export const JUEGOS: Opcion[] = [
  { id: "competitivos", etiqueta: "Competitivos", detalle: "Valorant, CS2, Fortnite" },
  { id: "aaa", etiqueta: "Mundo abierto y AAA", detalle: "GTA V, Cyberpunk 2077, EA Sports FC" },
  { id: "livianos", etiqueta: "Livianos", detalle: "League of Legends, Minecraft, Roblox" },
  { id: "simuladores", etiqueta: "Simuladores", detalle: "F1, Assetto Corsa, Flight Simulator" },
  { id: "streaming", etiqueta: "Streaming o edición de video", detalle: "OBS, Premiere, DaVinci Resolve" },
];

const NO_SE: Opcion = { id: "no-se", etiqueta: "No sé" };

const RESOLUCION: Grupo = {
  id: "resolucion",
  titulo: "Resolución",
  corto: "Resolución",
  opciones: [{ id: "fhd", etiqueta: "Full HD (1080p)" }, { id: "qhd", etiqueta: "QHD (1440p)" }, { id: "4k", etiqueta: "4K" }, NO_SE],
};
const FPS: Grupo = {
  id: "fps",
  titulo: "Cuadros por segundo",
  corto: "FPS",
  opciones: [{ id: "60", etiqueta: "60 estables" }, { id: "144", etiqueta: "144 o más" }, { id: "240", etiqueta: "240 o más" }, NO_SE],
};

/** Las preguntas del paso 3 cambian según lo que se busca. */
export const PASO_3: Record<TipoDeConsulta, { pregunta: string; ayuda: string; grupos: Grupo[] }> = {
  notebook: {
    pregunta: "¿Cómo querés jugar?",
    ayuda: "Si no sabés, elegí No sé y lo vemos juntos.",
    grupos: [
      RESOLUCION,
      FPS,
      { id: "movilidad", titulo: "¿La vas a mover seguido?", corto: "Uso", opciones: [{ id: "la-llevo", etiqueta: "La llevo conmigo" }, { id: "queda", etiqueta: "Queda en un lugar" }] },
    ],
  },
  pc: {
    pregunta: "¿Cómo querés jugar?",
    ayuda: "Si no sabés, elegí No sé y lo vemos juntos.",
    grupos: [
      RESOLUCION,
      FPS,
      {
        id: "equipo",
        titulo: "¿Tenés monitor y periféricos?",
        corto: "Equipo",
        opciones: [{ id: "tengo", etiqueta: "Tengo todo" }, { id: "monitor", etiqueta: "Me falta el monitor" }, { id: "todo", etiqueta: "Me falta todo" }],
      },
    ],
  },
  monitor: {
    pregunta: "¿Cómo querés jugar?",
    ayuda: "Si no sabés, elegí No sé y lo vemos juntos.",
    grupos: [
      RESOLUCION,
      { id: "hz", titulo: "Frecuencia", corto: "Frecuencia", opciones: [{ id: "75", etiqueta: "60 a 75 Hz" }, { id: "144", etiqueta: "144 a 180 Hz" }, { id: "240", etiqueta: "240 Hz o más" }, NO_SE] },
      {
        id: "con",
        titulo: "¿Con qué lo vas a usar?",
        corto: "Lo uso con",
        varias: true,
        opciones: [
          { id: "pc", etiqueta: "PC" },
          { id: "notebook", etiqueta: "Notebook" },
          { id: "playstation", etiqueta: "PlayStation" },
          { id: "xbox", etiqueta: "Xbox" },
          { id: "switch", etiqueta: "Nintendo Switch" },
        ],
      },
    ],
  },
  perifericos: {
    pregunta: "¿Qué necesitás?",
    ayuda: "Marcá todo lo que te falta.",
    grupos: [
      {
        id: "necesito",
        titulo: "Para tu setup",
        corto: "Necesito",
        varias: true,
        opciones: [
          { id: "mouse", etiqueta: "Mouse" },
          { id: "teclado", etiqueta: "Teclado" },
          { id: "auriculares", etiqueta: "Auriculares" },
          { id: "mousepad", etiqueta: "Mousepad" },
          { id: "silla", etiqueta: "Silla o escritorio" },
          { id: "joystick", etiqueta: "Joystick o volante" },
          { id: "streaming", etiqueta: "Micrófono o cámara" },
        ],
      },
      { id: "conexion", titulo: "¿Con cable o inalámbrico?", corto: "Conexión", opciones: [{ id: "cable", etiqueta: "Con cable" }, { id: "inalambrico", etiqueta: "Inalámbrico" }, { id: "igual", etiqueta: "Me da igual" }] },
    ],
  },
};

// ---------- Presupuesto ----------

export interface Rango {
  id: string;
  etiqueta: string;
  desde: number | null;
  hasta: number | null;
}

export const SIN_DEFINIR = "no-se";

/** El precio con el medio más barato: el que se muestra primero en toda la tienda. */
export function precioPrincipal(producto: Pick<ProductoPublico, "precio_final_ars" | "precios_por_medio">): number | null {
  return preciosDe(producto)[0]?.precio ?? producto.precio_final_ars;
}

function cuantil(ordenados: number[], q: number): number {
  const pos = (ordenados.length - 1) * q;
  const abajo = Math.floor(pos);
  const arriba = Math.ceil(pos);
  return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (pos - abajo);
}

/** Medio paso de la cifra más grande: 500.000 para millones, 50.000 para cientos de miles. */
function pasoRedondo(valor: number): number {
  return 10 ** Math.floor(Math.log10(valor)) / 2;
}

/**
 * Tres rangos que reparten en tercios los precios de lo que hay en stock, con cortes redondos, y "Todavía no sé".
 * Con menos de tres precios no hay con qué armarlos: el presupuesto se escribe a mano.
 */
export function rangosDePresupuesto(precios: number[]): Rango[] | null {
  const ordenados = precios.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (ordenados.length < 3) return null;
  const paso = pasoRedondo(cuantil(ordenados, 0.5));
  const a = Math.max(paso, Math.round(cuantil(ordenados, 1 / 3) / paso) * paso);
  const b = Math.max(a + paso, Math.round(cuantil(ordenados, 2 / 3) / paso) * paso);
  return [
    { id: "r1", etiqueta: `Menos de ${formatearPesos(a)}`, desde: null, hasta: a },
    { id: "r2", etiqueta: `De ${formatearPesos(a)} a ${formatearPesos(b)}`, desde: a, hasta: b },
    { id: "r3", etiqueta: `Más de ${formatearPesos(b)}`, desde: b, hasta: null },
    { id: SIN_DEFINIR, etiqueta: "Todavía no sé", desde: null, hasta: null },
  ];
}

/**
 * Lo que hay cerca del presupuesto, para mirar mientras llega la respuesta: primero lo que entra en el rango, del más
 * barato al más caro, y si no alcanza, lo más cercano por arriba o por abajo. Sin rango, los primeros del listado.
 */
export function productosCercanos(productos: ProductoPublico[], rango: Rango | null, cantidad = 3): ProductoPublico[] {
  const conPrecio = productos.filter((p) => p.hay_stock && precioPrincipal(p) !== null);
  if (!rango || rango.id === SIN_DEFINIR) return conPrecio.slice(0, cantidad);
  const desde = rango.desde ?? -Infinity;
  const hasta = rango.hasta ?? Infinity;
  const distancia = (p: ProductoPublico) => {
    const precio = precioPrincipal(p) as number;
    return precio < desde ? desde - precio : precio >= hasta ? precio - hasta : 0;
  };
  return [...conPrecio].sort((x, y) => distancia(x) - distancia(y) || (precioPrincipal(x) as number) - (precioPrincipal(y) as number)).slice(0, cantidad);
}

/** "1.500.000", "1500000" o "$ 1,5 millones": si es un número, con el formato de la tienda; si no, tal cual. */
export function presupuestoEscrito(texto: string): string {
  const limpio = texto.trim();
  if (/^\$?\s*[\d.]+$/.test(limpio)) {
    const valor = Number(limpio.replace(/[^\d]/g, ""));
    if (valor > 0) return formatearPesos(valor);
  }
  return limpio;
}

// ---------- Respuestas, resumen y mensaje ----------

export interface Respuestas {
  tipo: TipoDeConsulta | null;
  juegos: string[];
  juegoEnParticular: string;
  /** Lo elegido en el paso 3, por grupo. */
  elecciones: Record<string, string[]>;
  rango: string | null;
  presupuestoLibre: string;
  pago: string | null;
  algoMas: string;
  llamada: boolean;
}

export const respuestasIniciales = (tipo: TipoDeConsulta | null = null): Respuestas => ({
  tipo,
  juegos: [],
  juegoEnParticular: "",
  elecciones: {},
  rango: null,
  presupuestoLibre: "",
  pago: null,
  algoMas: "",
  llamada: false,
});

/** Desde dónde se abrió: un producto, una categoría o Armá tu PC. */
export interface Origen {
  nombre: string;
  ruta: string;
}

export interface Contexto {
  rangos: Rango[] | null;
  medios: Array<Pick<PrecioPorMedio, "id" | "nombre">>;
  origen: Origen | null;
}

export interface FilaDelResumen {
  etiqueta: string;
  valor: string;
  /** El paso al que lleva "Cambiar". */
  paso: number;
}

const etiquetasDe = (opciones: Opcion[], ids: string[]) => opciones.filter((o) => ids.includes(o.id)).map((o) => o.etiqueta);

/** Las respuestas en orden, sin las que quedaron vacías: lo que se ve antes de enviar y lo que dice el mensaje. */
export function filasDelResumen(r: Respuestas, contexto: Contexto): FilaDelResumen[] {
  const filas: FilaDelResumen[] = [];
  const tipo = tipoDe(r.tipo);
  if (tipo) filas.push({ etiqueta: "Busco", valor: tipo.titulo, paso: 1 });

  const juegos = etiquetasDe(JUEGOS, r.juegos).join(", ");
  const particular = r.juegoEnParticular.trim();
  if (juegos || particular) filas.push({ etiqueta: "Juego", valor: [juegos, particular && (juegos ? `En particular, ${particular}` : particular)].filter(Boolean).join(". "), paso: 2 });

  if (r.tipo) {
    for (const grupo of PASO_3[r.tipo].grupos) {
      const valor = etiquetasDe(grupo.opciones, r.elecciones[grupo.id] ?? []).join(", ");
      if (valor) filas.push({ etiqueta: grupo.corto, valor, paso: 3 });
    }
  }

  const rango = contexto.rangos?.find((x) => x.id === r.rango);
  const presupuesto = contexto.rangos ? rango?.etiqueta : presupuestoEscrito(r.presupuestoLibre);
  if (presupuesto) filas.push({ etiqueta: "Presupuesto", valor: presupuesto, paso: 4 });
  const medio = contexto.medios.find((m) => m.id === r.pago);
  if (medio) filas.push({ etiqueta: "Pago", valor: nombreCortoDeMedio(medio), paso: 4 });
  const algoMas = r.algoMas.trim();
  if (algoMas) filas.push({ etiqueta: "Algo más", valor: algoMas, paso: 4 });
  return filas;
}

/** El texto que se abre en WhatsApp, con negritas de WhatsApp (*así*) y la dirección de la página de origen. */
export function armarMensaje(r: Respuestas, contexto: Contexto, base: string): string {
  const lineas = ["*Consulta de asesoramiento desde teqo.com.ar*", "Hola, quiero que me ayuden a elegir."];
  for (const fila of filasDelResumen(r, contexto)) lineas.push(`*${fila.etiqueta}:* ${fila.valor}`);
  if (r.llamada) lineas.push("*Prefiero:* que me llamen por teléfono o videollamada");
  if (contexto.origen) {
    lineas.push(`*Vengo de:* ${contexto.origen.nombre}`);
    lineas.push(`${base.replace(/\/$/, "")}${contexto.origen.ruta}`);
  }
  return lineas.join("\n");
}

/** El enlace de WhatsApp de la tienda con el mensaje ya escrito. */
export function enlaceConMensaje(enlace: string, texto: string): string {
  return `${enlace}${enlace.includes("?") ? "&" : "?"}text=${encodeURIComponent(texto)}`;
}

// ---------- Dónde aparece ----------

/** Las subcategorías de Gaming que son parte del setup (las demás, como consolas, abren sin elegir). */
const SETUP_DE_GAMING = new Set(["joysticks-y-volantes", "sillas-y-escritorios", "streaming"]);

/**
 * Qué se ofrece según la ruta de categorías (de la raíz a la hoja): el tipo ya elegido, null para abrir sin elegir, o
 * undefined si ahí no va el asesoramiento. En Periféricos solo va en productos gamer: la categoría mezcla oficina.
 */
export function tipoParaCadena(slugs: string[], nombreDelProducto?: string): TipoDeConsulta | null | undefined {
  const [raiz] = slugs;
  const hoja = slugs[slugs.length - 1];
  if (slugs.includes("notebooks-gamer")) return "notebook";
  if (slugs.includes("monitores-para-jugar")) return "monitor";
  if (raiz === "gaming") return SETUP_DE_GAMING.has(hoja) ? "perifericos" : null;
  if (raiz === "sim-racing") return "perifericos";
  if (raiz === "perifericos" && nombreDelProducto && /\bgam(er|ing)\b/i.test(nombreDelProducto)) return "perifericos";
  return undefined;
}

// ---------- Abrir y cerrar ----------

export interface PedidoDeAsesoramiento {
  tipo: TipoDeConsulta | null;
  origen: Origen | null;
  /** Cambia en cada apertura: arranca de cero aunque se abra desde el mismo lugar. */
  vez: number;
}

let abierto: PedidoDeAsesoramiento | null = null;
let vez = 0;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((oyente) => oyente());

export function abrirAsesoramiento(tipo: TipoDeConsulta | null, origen: Origen | null): void {
  vez += 1;
  abierto = { tipo, origen, vez };
  avisar();
}

export function cerrarAsesoramiento(): void {
  if (abierto === null) return;
  abierto = null;
  avisar();
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function useAsesoramiento(): PedidoDeAsesoramiento | null {
  return useSyncExternalStore(
    suscribir,
    () => abierto,
    () => null,
  );
}

// ---------- Datos del tipo elegido ----------

export interface DatosDelTipo {
  productos: ProductoPublico[];
  rangos: Rango[] | null;
  medios: PrecioPorMedio[];
}

const enMemoria = new Map<string, Promise<DatosDelTipo>>();

async function cargarDatos(tipo: Tipo): Promise<DatosDelTipo> {
  let productos: ProductoPublico[] = [];
  if (tipo.categoria) {
    const nodo = encontrarCategoria(await listarCategorias(), tipo.categoria);
    if (nodo) productos = (await listarProductos({ categoriaIds: idsConDescendientes(nodo), soloConStock: true, porPagina: 200 })).productos;
  }
  // Los medios activos salen de los precios de los productos, como en el resto de la tienda.
  const muestra = productos[0] ?? (await listarProductos({ soloConStock: true, porPagina: 1 })).productos[0];
  const medios = muestra ? preciosDe(muestra).filter((m) => m.id !== "contado") : [];
  const rangos = tipo.categoria ? rangosDePresupuesto(productos.map((p) => precioPrincipal(p) ?? 0)) : null;
  return { productos, rangos, medios };
}

/** Los productos, los rangos y los medios de pago para el tipo elegido; se leen una vez por visita. */
export function useDatosDelTipo(id: TipoDeConsulta | null): { datos: DatosDelTipo | null; cargando: boolean } {
  const [estado, setEstado] = useState<{ id: TipoDeConsulta | null; datos: DatosDelTipo | null }>({ id: null, datos: null });
  useEffect(() => {
    const tipo = tipoDe(id);
    if (!tipo) return;
    let cancelado = false;
    if (!enMemoria.has(tipo.id)) {
      enMemoria.set(
        tipo.id,
        cargarDatos(tipo).catch((e) => {
          enMemoria.delete(tipo.id);
          throw e;
        }),
      );
    }
    enMemoria
      .get(tipo.id)!
      .then((datos) => {
        if (!cancelado) setEstado({ id: tipo.id, datos });
      })
      .catch(() => {
        if (!cancelado) setEstado({ id: tipo.id, datos: { productos: [], rangos: null, medios: [] } });
      });
    return () => {
      cancelado = true;
    };
  }, [id]);
  const listo = estado.id === id;
  return { datos: listo ? estado.datos : null, cargando: id !== null && !listo };
}
