/**
 * Las secciones del inicio. Cada una lee su configuración del panel (Marketing › Secciones del inicio);
 * el panel las usa también para la vista previa.
 */
import { FotoDeProducto } from "@/components/tienda/FotoDeProducto";
import { useCallback, useEffect, useMemo, useRef, useState, type DependencyList, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, CreditCard, MessageCircle, Receipt, RotateCcw, Truck, type LucideIcon } from "lucide-react";
import { Bloque, EncabezadoDeSeccion } from "@/components/tienda/Seccion";
import { ChipsDeDatos, EstadoDeStock, GrillaProductos, TarjetaEsqueleto, TarjetaProducto, agregarYAvisar } from "@/components/tienda/TarjetaProducto";
import { CuotasBreves, PreciosDelProducto } from "@/components/tienda/Precio";
import { Skeleton } from "@/components/ui/skeleton";
import { TablaComparativa } from "@/components/tienda/TablaComparativa";
import {
  categoriasPlanas,
  descuentoDe,
  encontrarCategoria,
  fotoDeCategoria,
  fotosPorCategoria,
  idsConDescendientes,
  imagenPrincipal,
  listarCategorias,
  listarDestacados,
  listarMarcasDeCategoria,
  listarMayoresOfertas,
  listarProductos,
  listarProductosPorIds,
  precioDesde,
  rutaDelProducto,
  type CategoriaPublica,
  type ProductoPublico,
} from "@/lib/tienda/catalogo";
import { formatearPesos } from "@/lib/tienda/dinero";
import { CUOTAS_SIN_INTERES, MEDIO_CON_CUOTAS, medioEnFrase, preciosDe } from "@/lib/tienda/precios";
import { datosClaveConEtiqueta, paresDeFicha } from "@/lib/tienda/ficha";
import { enlaceDeWhatsApp, useContenidoLegal } from "@/lib/tienda/legal";
import { PortadaDelInicio } from "@/components/tienda/PortadaDestacada";
import { AvisoDeEnviosDeFiestas } from "@/components/tienda/Fiestas";
import { CLAVES_PARA_COMPARAR, MAXIMO_EN_CARRUSEL, MAXIMO_EN_GRILLA, type ConfigDeSeccion, type SeccionDelInicio } from "@/lib/tienda/seccionesInicio";
import { cn } from "@/lib/utils";

/** Carga asíncrona con cancelación: el valor queda en null mientras carga o si falla. */
function useCarga<T>(cargar: () => Promise<T>, dependencias: DependencyList): T | null {
  const [valor, setValor] = useState<T | null>(null);
  useEffect(() => {
    let cancelado = false;
    setValor(null);
    cargar()
      .then((v) => {
        if (!cancelado) setValor(v);
      })
      .catch(() => {
        if (!cancelado) setValor(null);
      });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencias);
  return valor;
}

/** `enCelular`: el título que se muestra en el celular, donde la promesa va sin su descripción. */
const PROMESAS: Array<{ icono: LucideIcon; titulo: string; enCelular?: string; texto: string }> = [
  { icono: Truck, titulo: "Envío a domicilio", texto: "A todo el país, salvo Tierra del Fuego. El costo lo ves antes de pagar." },
  { icono: Receipt, titulo: "Precio final", enCelular: "Precio final con IVA", texto: "Con IVA incluido, sin sorpresas al pagar." },
  { icono: CreditCard, titulo: `${CUOTAS_SIN_INTERES} cuotas sin interés`, texto: "Con tarjeta de crédito por Mercado Pago, o contado por transferencia." },
  { icono: RotateCcw, titulo: "10 días para arrepentirte", texto: "Desde que lo recibís, sin registrarte." },
];

/** Las subcategorías que van primero en "Qué estás buscando"; el resto completa hasta doce. */
const ACCESOS_PREFERIDOS = [
  "notebooks-para-estudiar-y-trabajar",
  "notebooks-gamer",
  "monitores-para-jugar",
  "monitores-para-trabajar-y-estudiar",
  "teclados",
  "mouse",
  "auriculares",
  "placas-de-video",
  "procesadores",
  "memorias-ram",
  "discos-internos",
  "routers-y-wifi",
];

function idsDe(raices: CategoriaPublica[] | null, slug: string): number[] {
  if (!raices) return [];
  const nodo = encontrarCategoria(raices, slug);
  return nodo ? idsConDescendientes(nodo) : [];
}

interface AccesoDeLaPortada {
  clave: string;
  rotulo: string;
  titulo: ReactNode;
  texto: string;
  /** En el celular la tarjeta es angosta: un texto y un enlace más cortos. */
  textoCorto?: string;
  enlace: string;
  enlaceCorto?: string;
  ruta: string;
  foto: string | null;
}

/**
 * Los dos accesos de la portada: monitores para jugar y PC y componentes. En el celular son dos tarjetas chicas lado
 * a lado, con la foto arriba, y el inicio las muestra después de la sección que sigue a la portada (`aparte`); desde
 * 768 px son dos tarjetas anchas dentro de la portada, con la foto al costado.
 */
export function AccesosDeLaPortada({ raices, fotos, aparte = false }: { raices: CategoriaPublica[] | null; fotos: Map<number, string> | null; aparte?: boolean }) {
  const jugar = raices ? encontrarCategoria(raices, "monitores-para-jugar") : null;
  const componentes = raices ? encontrarCategoria(raices, "pc-y-componentes") : null;
  const desdeJugar = useCarga(() => (jugar ? precioDesde(idsConDescendientes(jugar)) : Promise.resolve(null)), [jugar?.id]);

  const accesos = [
    jugar && {
      clave: "jugar",
      rotulo: "Gaming",
      titulo: (
        <>
          Más FPS. <span className="text-primary">Menos excusas.</span>
        </>
      ),
      texto: desdeJugar ? `Monitores para jugar desde ${formatearPesos(desdeJugar)}.` : "Monitores para jugar, con el dato que importa a la vista.",
      enlace: "Ver monitores para jugar",
      enlaceCorto: "Ver monitores",
      ruta: `/${jugar.slug}`,
      foto: fotos ? fotoDeCategoria(jugar, fotos) : null,
    },
    componentes && {
      clave: "componentes",
      rotulo: "Nuevo en Teqo",
      titulo: <>PC y componentes</>,
      texto: "Placas de video, procesadores, memorias, discos, fuentes y gabinetes.",
      textoCorto: "Placas de video, procesadores, memorias y más.",
      enlace: "Ver componentes",
      ruta: `/${componentes.slug}`,
      foto: fotos ? fotoDeCategoria(componentes, fotos) : null,
    },
  ].filter(Boolean) as AccesoDeLaPortada[];

  if (accesos.length === 0) return null;

  const tarjetas = (
    <div className="grid min-w-0 grid-cols-2 gap-3 md:gap-4">
      {accesos.map((a) => (
        <Link
          key={a.clave}
          to={a.ruta}
          className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 transition-colors hover:border-input md:min-h-[170px] md:flex-row md:items-center md:gap-4 md:p-6"
        >
          {/* La foto va primero para quedar arriba en el celular; en pantalla ancha pasa al costado derecho. */}
          {a.foto && (
            <span className="flex h-24 w-full shrink-0 items-center justify-center rounded-xl bg-placa-foto md:order-last md:h-[140px] md:w-[140px]">
              <FotoDeProducto src={a.foto} className="max-h-[84px] max-w-[84px] object-contain mix-blend-multiply md:max-h-[120px] md:max-w-[120px]" />
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="font-display text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{a.rotulo}</span>
            <span className="font-display text-[20px] font-bold uppercase leading-none md:text-[28px]">{a.titulo}</span>
            <span className="text-[13px] leading-snug text-muted-foreground md:text-sm">
              <span className="md:hidden">{a.textoCorto ?? a.texto}</span>
              <span className="hidden md:inline">{a.texto}</span>
            </span>
            {/* `mt-auto`: en el celular los dos enlaces quedan a la misma altura aunque un texto ocupe más renglones. */}
            <span className="mt-auto text-[13px] font-bold md:text-sm">
              <span className="md:hidden">{a.enlaceCorto ?? a.enlace}</span>
              <span className="hidden md:inline">{a.enlace}</span> →
            </span>
          </div>
        </Link>
      ))}
    </div>
  );

  return aparte ? <Bloque etiqueta="Accesos">{tarjetas}</Bloque> : tarjetas;
}

/**
 * La portada del inicio: el carrusel, los accesos y las promesas. Con `accesosAparte` los accesos no van acá: el
 * inicio los muestra más abajo (en el celular, después de la sección que sigue a la portada).
 */
export function Portada({ raices, fotos, accesosAparte = false }: { raices: CategoriaPublica[] | null; fotos: Map<number, string> | null; accesosAparte?: boolean }) {
  return (
    <Bloque className="gap-4 pt-6 md:gap-5" etiqueta="Portada">
      <div className="flex flex-col gap-4">
        <PortadaDelInicio />
        {!accesosAparte && <AccesosDeLaPortada raices={raices} fotos={fotos} />}
      </div>
      {/* En el celular, un bloque de dos por dos solo con el título; desde 640 px vuelve la descripción. */}
      <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border xl:grid-cols-4">
        {PROMESAS.map(({ icono: Icono, titulo, enCelular, texto }) => (
          <li key={titulo} className="flex min-h-[60px] items-center gap-2.5 bg-card px-3 py-2.5 sm:gap-3.5 sm:px-5 sm:py-[18px]">
            <Icono className="h-[22px] w-[22px] shrink-0 sm:h-7 sm:w-7" strokeWidth={1.8} aria-hidden />
            <div>
              <p className="text-sm font-bold leading-[18px] sm:text-[15px] sm:leading-normal">
                <span className="sm:hidden">{enCelular ?? titulo}</span>
                <span className="hidden sm:inline">{titulo}</span>
              </p>
              <p className="hidden text-[13px] text-muted-foreground sm:block">{texto}</p>
            </div>
          </li>
        ))}
      </ul>
      {/* En las fiestas, las fechas de los envíos que cargó el panel; sin fechas no hay aviso. */}
      <AvisoDeEnviosDeFiestas />
    </Bloque>
  );
}

function QueEstasBuscando({ raices, fotos, titulo, slugs }: { raices: CategoriaPublica[] | null; fotos: Map<number, string> | null; titulo: string; slugs?: string[] }) {
  const accesos = useMemo(() => {
    if (!raices) return [];
    const todas = categoriasPlanas(raices).filter((c) => c.cantidad > 0);
    // Elegidas en el panel, en ese orden; si no hay, las de siempre.
    if (slugs && slugs.length > 0) return slugs.map((slug) => todas.find((c) => c.slug === slug)).filter((c): c is (typeof todas)[number] => Boolean(c)).slice(0, 12);
    const hojas = todas.filter((c) => c.hijas.length === 0);
    const preferidas = ACCESOS_PREFERIDOS.map((slug) => hojas.find((c) => c.slug === slug)).filter((c): c is (typeof hojas)[number] => Boolean(c));
    const resto = hojas.filter((c) => !preferidas.includes(c)).sort((a, b) => b.cantidad - a.cantidad);
    return [...preferidas, ...resto].slice(0, 12);
  }, [raices, (slugs ?? []).join(",")]);

  if (accesos.length === 0) return null;

  // En el celular, tres por fila con la foto más chica: de a dos, las doce categorías ocupaban más de 1.300 px.
  return (
    <Bloque etiqueta="Categorías">
      <EncabezadoDeSeccion titulo={titulo} />
      <ul className="grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-4 xl:grid-cols-6">
        {accesos.map((c) => {
          const foto = fotos ? fotoDeCategoria(c, fotos) : null;
          return (
            <li key={c.id}>
              <Link to={`/${c.slug}`} className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-2 transition-colors hover:border-input sm:gap-2.5 sm:p-3">
                <span className="flex h-[72px] items-center justify-center rounded-xl bg-placa-foto sm:h-[120px]">
                  {foto && <FotoDeProducto src={foto} loading="lazy" className="max-h-[60px] max-w-[82%] object-contain mix-blend-multiply sm:max-h-[100px]" />}
                </span>
                <span className="flex flex-col gap-0.5 px-1 pb-1">
                  <span className="text-[13px] font-bold leading-tight sm:text-[15px]">{c.nombre}</span>
                  <span className="text-[11px] text-muted-foreground sm:text-[13px]">{c.cantidad === 1 ? "1 producto" : `${c.cantidad} productos`}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Bloque>
  );
}

/** Los productos de una sección: elegidos a mano, los marcados como destacados, los de una categoría o los que están en oferta. */
function useProductosDeSeccion(raices: CategoriaPublica[] | null, config: ConfigDeSeccion, idsDeCategoria: number[] = []): ProductoPublico[] | null {
  const cantidad = Math.max(1, Math.min(config.cantidad ?? 6, config.formato === "carrusel" ? MAXIMO_EN_CARRUSEL : MAXIMO_EN_GRILLA));
  const fuente = config.fuente ?? "destacados";
  const idsCategoria = fuente === "categoria" ? idsDe(raices, config.categoria ?? "") : idsDeCategoria;
  const elegidos = (config.ids ?? []).slice(0, MAXIMO_EN_CARRUSEL);
  return useCarga(async () => {
    if (fuente === "mano") {
      const lista = await listarProductosPorIds(elegidos);
      const porId = new Map(lista.map((p) => [p.id, p]));
      return elegidos.map((id) => porId.get(id)).filter((p): p is ProductoPublico => Boolean(p) && Boolean(p?.hay_stock)).slice(0, cantidad);
    }
    // Primero las que más bajan; entre las que bajan lo mismo queda el orden de siempre (destacadas y por nombre).
    if (fuente === "ofertas") return listarMayoresOfertas(cantidad);
    if (fuente === "categoria" && idsCategoria.length === 0) return [];
    const r = await listarProductos({ categoriaIds: idsCategoria, orden: fuente === "destacados" ? "destacados" : (config.orden ?? "destacados"), porPagina: cantidad, soloConStock: true });
    return r.productos;
  }, [fuente, idsCategoria.join(","), elegidos.join(","), cantidad, config.orden ?? ""]);
}

/** Lo que puede faltar para el borde y que igual cuenta como llegar: el desplazamiento no siempre da justo. */
const TOLERANCIA = 4;

/**
 * Una fila que se desliza: flechas en la computadora, arrastre con el dedo en el celular. La pista es una grilla con una
 * columna por producto y las nueve filas de la tarjeta compartidas, así el nombre, la caja del precio y los botones
 * quedan a la misma altura en todas aunque un producto esté rebajado y otro no. Cada flecha aparece solo si hay algo de
 * ese lado: al empezar no está la de los anteriores, que tapaba la primera tarjeta.
 */
function CarruselDeProductos({ productos, cargando }: { productos: ProductoPublico[]; cargando: boolean }) {
  const pista = useRef<HTMLDivElement>(null);
  const [bordes, setBordes] = useState({ alPrincipio: true, alFinal: false });
  const medir = useCallback(() => {
    const p = pista.current;
    if (!p) return;
    const alPrincipio = p.scrollLeft <= TOLERANCIA;
    const alFinal = p.scrollLeft + p.clientWidth >= p.scrollWidth - TOLERANCIA;
    setBordes((b) => (b.alPrincipio === alPrincipio && b.alFinal === alFinal ? b : { alPrincipio, alFinal }));
  }, []);
  useEffect(() => {
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [medir, productos.length]);
  const mover = (sentido: -1 | 1) => pista.current?.scrollBy({ left: sentido * pista.current.clientWidth * 0.9, behavior: "smooth" });
  if (cargando && productos.length === 0) return <GrillaProductos productos={[]} cargando cantidadEsqueletos={5} columnas="cinco" />;
  return (
    <div className="relative">
      <div
        ref={pista}
        onScroll={medir}
        className="grid snap-x snap-mandatory auto-cols-[220px] grid-flow-col gap-x-3 overflow-x-auto scroll-smooth pb-1 [grid-template-rows:repeat(9,auto)] [scrollbar-width:none] sm:auto-cols-[240px] [&::-webkit-scrollbar]:hidden"
      >
        {productos.map((p) => (
          <TarjetaProducto key={p.id} producto={p} className="snap-start" />
        ))}
      </div>
      {productos.length > 4 && (
        <>
          {!bordes.alPrincipio && (
            <button type="button" onClick={() => mover(-1)} aria-label="Ver los anteriores" className="absolute -left-3 top-1/3 hidden h-11 w-11 items-center justify-center rounded-full border border-border bg-card shadow-md hover:bg-secondary md:flex">
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
          )}
          {!bordes.alFinal && (
            <button type="button" onClick={() => mover(1)} aria-label="Ver más" className="absolute -right-3 top-1/3 hidden h-11 w-11 items-center justify-center rounded-full border border-border bg-card shadow-md hover:bg-secondary md:flex">
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ProductosDeSeccion({ productos, config }: { productos: ProductoPublico[] | null; config: ConfigDeSeccion }) {
  if (config.formato === "carrusel") return <CarruselDeProductos productos={productos ?? []} cargando={productos === null} />;
  const cantidad = Math.min(config.cantidad ?? 6, MAXIMO_EN_GRILLA);
  return <GrillaProductos productos={productos ?? []} cargando={productos === null} cantidadEsqueletos={cantidad} columnas={cantidad <= 4 ? "cuatro" : cantidad === 5 ? "cinco" : "seis"} />;
}

function SeccionDeProductos({ raices, seccion }: { raices: CategoriaPublica[] | null; seccion: SeccionDelInicio }) {
  const config = seccion.config;
  const conPestanas = config.fuente === "destacados" && config.pestanas;
  const pestanas = useMemo(() => {
    const raicesConProductos = (raices ?? []).filter((c) => c.cantidad > 0);
    const elegidas = ["monitores", "notebooks", "perifericos", "pc-y-componentes"]
      .map((slug) => raicesConProductos.find((c) => c.slug === slug))
      .filter((c): c is CategoriaPublica => Boolean(c));
    return [{ id: "todo", nombre: "Todo", ids: [] as number[] }, ...elegidas.map((c) => ({ id: c.slug, nombre: c.nombre, ids: idsConDescendientes(c) }))];
  }, [raices]);
  const [actual, setActual] = useState("todo");
  const pestana = pestanas.find((p) => p.id === actual) ?? pestanas[0];
  const productos = useProductosDeSeccion(raices, config, conPestanas ? pestana.ids : []);
  // De la categoría salen los productos (fuente "categoria") y el enlace para ver todos. Una fila elegida a mano
  // también lleva ese enlace si tiene una categoría cargada.
  const conCategoria = config.fuente === "categoria" || (config.fuente === "mano" && Boolean(config.categoria));
  const nodo = conCategoria && raices ? encontrarCategoria(raices, config.categoria ?? "") : null;
  if (config.fuente === "categoria" && raices && (!nodo || nodo.cantidad === 0)) return null;
  if (productos && productos.length === 0 && !conPestanas) return null;
  // La fila de ofertas lleva a la página con todas; las demás, a su categoría si tienen una.
  const enlace = nodo
    ? { texto: nodo.cantidad === 1 ? "Ver el producto" : `Ver los ${nodo.cantidad}`, ruta: `/${nodo.slug}` }
    : config.fuente === "ofertas"
      ? { texto: "Ver todas las ofertas", ruta: "/ofertas" }
      : undefined;

  return (
    <Bloque etiqueta={seccion.titulo}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <EncabezadoDeSeccion titulo={seccion.titulo} bajada={seccion.bajada || undefined} enlace={enlace} />
        {conPestanas && (
          <div role="tablist" aria-label="Filtrar destacados" className="flex flex-wrap gap-2">
            {pestanas.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === pestana.id}
                onClick={() => setActual(p.id)}
                className={cn(
                  "h-10 rounded-chip border px-4 text-sm font-bold transition-colors",
                  p.id === pestana.id ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-input",
                )}
              >
                {p.nombre}
              </button>
            ))}
          </div>
        )}
      </div>
      <ProductosDeSeccion productos={productos} config={config} />
    </Bloque>
  );
}

function ElegidoDeLaSemana({ titulo, productoId }: { titulo: string; productoId?: number | null }) {
  const elegido = useCarga(
    () => (productoId ? listarProductosPorIds([productoId]).then((lista) => lista[0] ?? null) : listarDestacados(1).then((lista) => lista[0] ?? null)),
    [productoId ?? 0],
  );
  if (!elegido || elegido.precio_final_ars === null) return null;
  const foto = imagenPrincipal(elegido);
  const datos = datosClaveConEtiqueta(elegido, 5);
  const puntos = paresDeFicha(elegido)
    .filter((p) => !/color|peso|ean/i.test(p.clave))
    .slice(0, 3);

  return (
    <Bloque etiqueta={titulo}>
      {/* En el celular va compacto: la foto más baja, sin la lista de puntos (los datos ya están en las etiquetas) y con
          el precio como en las tarjetas. Desde 768 px, como siempre. */}
      <div className="flex flex-wrap items-stretch gap-5 rounded-2xl border border-border bg-card p-4 md:gap-8 md:p-6">
        <Link to={rutaDelProducto(elegido)} className="relative flex min-h-[210px] min-w-0 flex-[1_1_340px] items-center justify-center rounded-xl bg-placa-foto md:min-h-[320px]">
          <span className="absolute left-3 top-3 z-[1] rounded-chip md:left-4 md:top-4 bg-primary px-3 py-1.5 font-display text-[13px] font-bold uppercase tracking-[0.08em] text-primary-foreground">
            {titulo}
          </span>
          {foto && <FotoDeProducto src={foto} uso="ficha" alt={elegido.nombre} className="max-h-[180px] max-w-[82%] object-contain mix-blend-multiply md:max-h-[280px]" />}
        </Link>
        <div className="flex min-w-0 flex-[1.2_1_360px] flex-col justify-center gap-3 md:gap-4">
          <p className="font-display text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {[elegido.marca, elegido.categoria_nombre].filter(Boolean).join(" · ")}
          </p>
          <h2 className="text-[22px] font-bold leading-tight md:text-[30px]">
            <Link to={rutaDelProducto(elegido)} className="hover:underline">
              {elegido.nombre}
            </Link>
          </h2>
          <ChipsDeDatos datos={datos.map((d) => d.valor)} className="[&>li]:px-3 [&>li]:py-1.5 [&>li]:text-sm" />
          {puntos.length > 0 && (
            <ul className="hidden flex-col gap-2.5 md:flex">
              {puntos.map((p) => (
                <li key={p.clave} className="flex items-start gap-2.5 text-[15px] leading-snug text-muted-foreground">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
                  <span>
                    <span className="text-foreground">{p.clave}:</span> {p.valor}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex min-w-[240px] flex-[1_1_240px] flex-col justify-center gap-3 md:flex-[0_1_280px] md:rounded-2xl md:border md:border-border md:bg-background md:p-5">
          <PreciosDelProducto producto={elegido} className="md:hidden" />
          <PreciosDelProducto producto={elegido} tamano="destacado" className="hidden md:flex" />
          <EstadoDeStock producto={elegido} />
          <button
            type="button"
            disabled={!elegido.hay_stock}
            onClick={() => agregarYAvisar(elegido)}
            className="h-12 rounded-xl bg-primary font-bold text-primary-foreground hover:bg-primary/90 disabled:bg-secondary disabled:text-muted-foreground"
          >
            Agregar al carrito
          </button>
          <Link to={rutaDelProducto(elegido)} className="flex h-11 items-center justify-center rounded-xl border border-input text-sm font-bold hover:bg-secondary">
            Ver la ficha completa
          </Link>
        </div>
      </div>
    </Bloque>
  );
}

/**
 * Si la sección se dibuja como bloque de categoría (maquetas 1 y 2, elegidas por Nico el 14/12/2026): la de componentes
 * y las filas de productos de una sola categoría, salgan de la categoría o estén elegidas a mano con una categoría
 * cargada. Las ofertas, los destacados y las filas con pestañas siguen siendo filas de productos.
 */
export function esSeccionDeCategoria(seccion: SeccionDelInicio): boolean {
  if (seccion.tipo === "componentes") return true;
  if (seccion.tipo !== "productos" || seccion.config.pestanas) return false;
  return seccion.config.fuente === "categoria" || (seccion.config.fuente === "mano" && Boolean(seccion.config.categoria));
}

/** Un producto en una fila: la foto chica a la izquierda y los datos de compra a la derecha (bloque compacto del celular). */
function FilaDeProducto({ producto }: { producto: ProductoPublico }) {
  const imagen = imagenPrincipal(producto);
  const precios = preciosDe(producto);
  const principal = precios[0];
  const enCuotas = precios.find((m) => m.id === MEDIO_CON_CUOTAS && m.precio !== null);
  const hayOferta = typeof producto.precio_lista_ars === "number" && typeof principal?.precio === "number" && producto.precio_lista_ars > principal.precio;
  // Una rebaja de menos de 1 % se anuncia sin número, como en la tarjeta.
  const descuento = descuentoDe(producto);
  return (
    <li>
      <Link to={rutaDelProducto(producto)} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 px-3.5 py-3 transition-colors hover:bg-secondary">
        <span className="relative flex h-24 items-center justify-center rounded-xl bg-placa-foto">
          {imagen ? (
            <FotoDeProducto src={imagen} loading="lazy" className="max-h-[78px] max-w-[82%] object-contain mix-blend-multiply" />
          ) : (
            <span className="text-xs text-texto-placa">Sin foto</span>
          )}
          {hayOferta && (
            <span className="absolute left-1.5 top-1.5 z-[1] rounded-chip bg-primary px-[7px] py-0.5 text-[11px] font-bold tabular-nums text-primary-foreground">
              {descuento >= 1 ? `−${descuento} %` : "Oferta"}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          {producto.marca && <span className="font-display text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{producto.marca}</span>}
          <span className="line-clamp-2 text-sm font-medium leading-[1.3]">{producto.nombre}</span>
          {hayOferta && <span className="mt-0.5 text-xs tabular-nums text-muted-foreground line-through">{formatearPesos(producto.precio_lista_ars as number)}</span>}
          {principal && principal.precio !== null ? (
            <span className="leading-tight">
              <span className="text-lg font-bold tabular-nums">{formatearPesos(principal.precio)}</span>
              {precios.length > 1 && <span className="text-xs font-semibold"> con {medioEnFrase(principal)}</span>}
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">Precio a confirmar</span>
          )}
          {enCuotas?.precio ? <CuotasBreves monto={enCuotas.precio} /> : null}
        </span>
      </Link>
    </li>
  );
}

function FilaEsqueleto() {
  return (
    <li className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 px-3.5 py-3">
      <Skeleton className="h-24 rounded-xl" />
      <span className="flex flex-col gap-2">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-5 w-28" />
      </span>
    </li>
  );
}

/**
 * Una categoría en un recuadro: la franja grafito con el título, la bajada del panel y el enlace a la categoría, y
 * debajo sus productos. `compacto` (el celular): dos productos en filas, con la foto chica. Si no, tres tarjetas, o seis
 * si el bloque va solo a todo el ancho. Los productos son los de la sección: de la categoría o elegidos a mano.
 * En un par, el recuadro toma diez filas del par (la franja y las nueve de las tarjetas) y las comparte con el de al
 * lado: las franjas, las cajas del precio y los botones de los dos quedan a la misma altura.
 */
function PanelDeCategoria({ seccion, raices, compacto = false, solo = false }: { seccion: SeccionDelInicio; raices: CategoriaPublica[] | null; compacto?: boolean; solo?: boolean }) {
  const config = seccion.config;
  const esDeComponentes = seccion.tipo === "componentes";
  const slug = esDeComponentes ? config.categoria || "pc-y-componentes" : (config.categoria ?? "");
  const nodo = raices && slug ? encontrarCategoria(raices, slug) : null;
  const mostrar = compacto ? 2 : solo ? 6 : 3;
  const deProductos: ConfigDeSeccion = esDeComponentes ? { ...config, fuente: config.fuente === "mano" ? "mano" : "categoria", categoria: nodo?.slug ?? "" } : config;
  const productos = useProductosDeSeccion(raices, { ...deProductos, cantidad: mostrar });
  if (deProductos.fuente === "categoria" && raices && (!nodo || nodo.cantidad === 0)) return null;
  if (productos && productos.length === 0) return null;
  const titulo = seccion.titulo || nodo?.nombre || "";
  const ver = nodo && nodo.cantidad > 0 ? { texto: nodo.cantidad === 1 ? "Ver el producto" : `Ver los ${nodo.cantidad}`, ruta: `/${nodo.slug}` } : null;

  return (
    <section
      aria-label={titulo}
      className={cn(
        "min-w-0 overflow-hidden rounded-2xl border border-border bg-card",
        compacto || solo ? "flex flex-col" : "grid gap-y-0 [grid-row:span_10] [grid-template-rows:subgrid]",
      )}
    >
      <div className="flex items-center justify-between gap-3 bg-foreground px-3.5 py-3 text-background md:min-h-[72px] md:gap-4 md:px-[18px]">
        <div className="min-w-0">
          <h2 className="font-display text-[22px] font-bold uppercase leading-none md:text-[26px]">{titulo}</h2>
          {seccion.bajada && <p className="mt-1 text-xs leading-snug text-background/75 md:text-[13px]">{seccion.bajada}</p>}
        </div>
        <div className="flex shrink-0 gap-2">
          {esDeComponentes && !compacto && (
            <Link to="/arma-tu-pc" className="whitespace-nowrap rounded-xl border border-background/50 px-3.5 py-[9px] text-sm font-bold transition-colors hover:bg-background/10">
              Armá tu PC
            </Link>
          )}
          {ver && (
            <Link to={ver.ruta} className="whitespace-nowrap rounded-xl bg-background px-3 py-2 text-[13px] font-bold text-foreground transition-colors hover:bg-background/90 md:px-3.5 md:py-[9px] md:text-sm">
              {ver.texto}
            </Link>
          )}
        </div>
      </div>
      {compacto ? (
        <ul className="flex flex-col divide-y divide-border">
          {productos === null ? [0, 1].map((i) => <FilaEsqueleto key={i} />) : productos.slice(0, mostrar).map((p) => <FilaDeProducto key={p.id} producto={p} />)}
          {esDeComponentes && (
            <li>
              <Link to="/arma-tu-pc" className="flex items-center justify-between px-3.5 py-3 text-sm font-bold transition-colors hover:bg-secondary">
                Armá tu PC pieza por pieza
                <span aria-hidden>→</span>
              </Link>
            </li>
          )}
        </ul>
      ) : (
        <div className={cn("grid gap-3 p-3.5", solo ? "grid-cols-3 lg:grid-cols-6" : "grid-cols-3 gap-y-0 [grid-row:span_9] [grid-template-rows:subgrid]")}>
          {productos === null
            ? Array.from({ length: mostrar }).map((_, i) => <TarjetaEsqueleto key={i} />)
            : productos.slice(0, mostrar).map((p) => <TarjetaProducto key={p.id} producto={p} />)}
        </div>
      )}
    </section>
  );
}

/** Un bloque de categoría solo y compacto: el del celular, con dos productos en filas (maqueta 1). */
export function BloqueDeCategoria({ seccion, raices }: { seccion: SeccionDelInicio; raices: CategoriaPublica[] | null }) {
  // `empty:hidden`: si la categoría no tiene productos el bloque no se dibuja y no deja un hueco entre secciones.
  return (
    <div className="container mx-auto px-4 empty:hidden">
      <PanelDeCategoria seccion={seccion} raices={raices} compacto />
    </div>
  );
}

/**
 * Los bloques de categoría de a dos, lado a lado desde 1280 px, con tres productos cada uno (maqueta 2). Si queda uno
 * solo, ocupa todo el ancho y muestra seis. Más angosto, uno debajo del otro.
 */
export function ParDeCategorias({ secciones, raices }: { secciones: SeccionDelInicio[]; raices: CategoriaPublica[] | null }) {
  const solo = secciones.length === 1;
  return (
    <div className="container mx-auto grid gap-5 px-4 empty:hidden xl:grid-cols-2 xl:[&>*:only-child]:col-span-2">
      {secciones.map((s) => (
        <PanelDeCategoria key={s.id} seccion={s} raices={raices} solo={solo} />
      ))}
    </div>
  );
}

function AccesoPorUso({ nodo, titulo, fotos }: { nodo: CategoriaPublica; titulo: string; fotos: Map<number, string> | null }) {
  const desde = useCarga(() => precioDesde(idsConDescendientes(nodo)), [nodo.id]);
  const foto = fotos ? fotoDeCategoria(nodo, fotos) : null;
  return (
    // En el celular, compacto: la foto chica a la izquierda y al lado el título, el precio desde y el enlace, sin la
    // descripción (al lado de la foto bajaba en renglones de dos palabras). Desde 640 px, la descripción vuelve y la
    // foto pasa a la derecha.
    <Link
      to={`/${nodo.slug}`}
      className="flex min-w-0 flex-[1_1_420px] flex-row-reverse items-center gap-3.5 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-input sm:flex-row sm:gap-5 sm:p-7"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:gap-2">
        <span className="font-display text-xl font-bold uppercase leading-none sm:text-[26px]">{titulo}</span>
        <span className="text-sm leading-snug text-muted-foreground sm:text-[15px]">
          <span className="hidden sm:inline">{nodo.descripcion ?? `${nodo.nombre}.`} </span>
          {desde ? `Desde ${formatearPesos(desde)}.` : ""}
        </span>
        <span className="text-sm font-bold">Ver {nodo.nombre.toLowerCase()} →</span>
      </div>
      {foto && (
        <span className="flex h-[88px] w-[96px] shrink-0 items-center justify-center rounded-xl bg-placa-foto sm:h-[130px] sm:w-[150px]">
          <FotoDeProducto src={foto} loading="lazy" className="max-h-[72px] max-w-[84px] object-contain mix-blend-multiply sm:max-h-[110px] sm:max-w-[130px]" />
        </span>
      )}
    </Link>
  );
}


function Comparador({ raices, seccion }: { raices: CategoriaPublica[] | null; seccion: SeccionDelInicio }) {
  const slug = seccion.config.categoria || "monitores-para-jugar";
  const nodo = raices ? encontrarCategoria(raices, slug) : null;
  const ids = idsDe(raices, slug);
  const elegidos = (seccion.config.ids ?? []).slice(0, 3);
  const productos = useCarga(async () => {
    if (elegidos.length >= 2) {
      const lista = await listarProductosPorIds(elegidos);
      const porId = new Map(lista.map((p) => [p.id, p]));
      return elegidos.map((id) => porId.get(id)).filter((p): p is ProductoPublico => Boolean(p));
    }
    return ids.length ? (await listarProductos({ categoriaIds: ids, orden: "destacados", porPagina: 3, soloConStock: true })).productos : [];
  }, [ids.join(","), elegidos.join(",")]);
  if (!nodo || !productos || productos.length < 2) return null;
  const claves = CLAVES_PARA_COMPARAR.find((c) => c.patron.test(slug))?.claves;
  return (
    <Bloque etiqueta="Comparador">
      {/* En el celular, compacto: sin el párrafo y con la tabla angosta, así se ven los tres productos lado a lado sin
          deslizar (antes se veía uno y los otros quedaban fuera de la pantalla). */}
      <div className="flex flex-wrap gap-5 rounded-2xl border border-border bg-card p-4 sm:gap-8 sm:p-7">
        <div className="flex flex-[1_1_280px] flex-col justify-center gap-3">
          <p className="font-display text-[13px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Comparador</p>
          <h2 className="font-display text-[24px] font-bold uppercase leading-[1.05] sm:text-[30px]">{seccion.titulo || `Tres ${nodo.nombre.toLowerCase()}, lado a lado.`}</h2>
          <p className="hidden text-[15px] leading-relaxed text-muted-foreground sm:block">
            {seccion.bajada || "Marcá hasta tres productos en cualquier lista y te mostramos qué cambia de verdad. Lo que mejora queda resaltado."}
          </p>
          <Link to={`/${nodo.slug}`} className="flex h-11 items-center self-start rounded-xl bg-primary px-5 text-[15px] font-bold text-primary-foreground hover:bg-primary/90">
            Ver {nodo.nombre.toLowerCase()}
          </Link>
        </div>
        <TablaComparativa productos={productos} claves={claves} cortos className="min-w-0 flex-[2_1_560px]" />
      </div>
    </Bloque>
  );
}

function Marcas({ titulo }: { titulo: string }) {
  const marcas = useCarga(() => listarMarcasDeCategoria([]), []);
  if (!marcas || marcas.length === 0) return null;
  return (
    <Bloque etiqueta="Marcas">
      <EncabezadoDeSeccion titulo={titulo} />
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-7">
        {marcas.slice(0, 14).map((m) => (
          <li key={m.id}>
            <Link
              to={`/buscar?q=${encodeURIComponent(m.nombre)}`}
              className="flex h-12 items-center justify-center rounded-xl border border-border bg-card px-2 text-center font-display text-[15px] font-bold tracking-[0.04em] transition-colors hover:border-input sm:h-16 sm:text-[17px]"
            >
              {m.nombre}
            </Link>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}

function Ayuda() {
  const { datos_legales: datos } = useContenidoLegal();
  const whatsapp = enlaceDeWhatsApp(datos.telefono);
  return (
    <Bloque etiqueta="Ayuda">
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-border bg-card px-7 py-6">
        <div className="flex min-w-0 flex-[1_1_420px] items-center gap-4">
          <MessageCircle className="h-9 w-9 shrink-0" strokeWidth={1.8} aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="text-lg font-bold">¿Dudás entre dos modelos?</p>
            <p className="text-[15px] text-muted-foreground">
              {whatsapp ? `Escribinos por WhatsApp al ${datos.telefono}. Te contestamos con la ficha en la mano.` : "Mirá cómo comprar, pagar y recibir, o escribinos y te contestamos con la ficha en la mano."}
            </p>
          </div>
        </div>
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary">
            Escribinos
          </a>
        ) : (
          <Link to="/ayuda" className="flex h-11 items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary">
            Ver la ayuda
          </Link>
        )}
      </div>
    </Bloque>
  );
}


function PorUso({ raices, fotos }: { raices: CategoriaPublica[] | null; fotos: Map<number, string> | null }) {
  const paraTrabajar = raices ? encontrarCategoria(raices, "monitores-para-trabajar-y-estudiar") : null;
  const notebooks = raices ? encontrarCategoria(raices, "notebooks") : null;
  if ((paraTrabajar?.cantidad ?? 0) + (notebooks?.cantidad ?? 0) === 0) return null;
  return (
    <Bloque etiqueta="Por uso">
      <div className="flex flex-wrap gap-3 sm:gap-4">
        {paraTrabajar && paraTrabajar.cantidad > 0 && <AccesoPorUso nodo={paraTrabajar} titulo="Para trabajar y estudiar" fotos={fotos} />}
        {notebooks && notebooks.cantidad > 0 && <AccesoPorUso nodo={notebooks} titulo="Notebooks de fábrica" fotos={fotos} />}
      </div>
    </Bloque>
  );
}

/**
 * Una sección del inicio según su tipo y su configuración del panel. `accesosAparte` solo cuenta para la portada: el
 * inicio lo pasa en el celular, donde muestra los accesos más abajo con `AccesosDeLaPortada`.
 */
export function SeccionDelInicioVista({
  seccion,
  raices,
  fotos,
  accesosAparte = false,
}: {
  seccion: SeccionDelInicio;
  raices: CategoriaPublica[] | null;
  fotos: Map<number, string> | null;
  accesosAparte?: boolean;
}) {
  switch (seccion.tipo) {
    case "portada":
      return <Portada raices={raices} fotos={fotos} accesosAparte={accesosAparte} />;
    case "categorias":
      return <QueEstasBuscando raices={raices} fotos={fotos} titulo={seccion.titulo || "Qué estás buscando"} slugs={seccion.config.slugs} />;
    case "productos":
      return esSeccionDeCategoria(seccion) ? <ParDeCategorias secciones={[seccion]} raices={raices} /> : <SeccionDeProductos raices={raices} seccion={seccion} />;
    case "elegido":
      return <ElegidoDeLaSemana titulo={seccion.titulo || "Elegido de la semana"} productoId={seccion.config.producto_id} />;
    case "componentes":
      return <ParDeCategorias secciones={[seccion]} raices={raices} />;
    case "comparador":
      return <Comparador raices={raices} seccion={seccion} />;
    case "por_uso":
      return <PorUso raices={raices} fotos={fotos} />;
    case "marcas":
      return <Marcas titulo={seccion.titulo || "Marcas"} />;
    case "ayuda":
      return <Ayuda />;
    default:
      return null;
  }
}
