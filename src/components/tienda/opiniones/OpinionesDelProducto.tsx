import { useEffect, useMemo, useRef, useState } from "react";
import { ComoPublicamos } from "@/components/tienda/opiniones/ComoPublicamos";
import { ResumenDeOpiniones } from "@/components/tienda/opiniones/ResumenDeOpiniones";
import { TarjetaDeOpinion } from "@/components/tienda/opiniones/TarjetaDeOpinion";
import { cantidadDeOpiniones, type OpinionPublica, type OpinionesDelProducto as DatosDeOpiniones } from "@/lib/tienda/opiniones";
import { cn } from "@/lib/utils";

type Filtro = "todas" | "cinco" | "negativas" | "con_respuesta";
type Orden = "recientes" | "mejores" | "peores";

/** Negativas son las de 1 y 2 estrellas: las de 3 no son ni una cosa ni la otra. */
const FILTROS: Array<{ id: Filtro; nombre: string; cumple: (opinion: OpinionPublica) => boolean }> = [
  { id: "todas", nombre: "Todas", cumple: () => true },
  { id: "cinco", nombre: "5 estrellas", cumple: (o) => o.estrellas === 5 },
  { id: "negativas", nombre: "Negativas", cumple: (o) => o.estrellas <= 2 },
  { id: "con_respuesta", nombre: "Con respuesta de Teqo", cumple: (o) => o.respuesta !== null },
];

const ORDENES: Array<{ id: Orden; nombre: string }> = [
  { id: "recientes", nombre: "Más recientes" },
  { id: "mejores", nombre: "Mejor calificación" },
  { id: "peores", nombre: "Peor calificación" },
];

/** Cuántas se ven antes de tocar "Ver las N opiniones". */
const A_LA_VISTA = 3;

const momento = (fecha: string): number => {
  const ms = Date.parse(fecha);
  return Number.isNaN(ms) ? 0 : ms;
};

const masNuevaPrimero = (a: OpinionPublica, b: OpinionPublica): number => momento(b.creadaEn) - momento(a.creadaEn);

/** Ordena una copia: la lista que llega del servidor no se toca. A igual calificación, la más nueva primero. */
function ordenar(opiniones: OpinionPublica[], orden: Orden): OpinionPublica[] {
  const copia = [...opiniones];
  if (orden === "mejores") return copia.sort((a, b) => b.estrellas - a.estrellas || masNuevaPrimero(a, b));
  if (orden === "peores") return copia.sort((a, b) => a.estrellas - b.estrellas || masNuevaPrimero(a, b));
  return copia.sort(masNuevaPrimero);
}

const esOrden = (valor: string): valor is Orden => ORDENES.some((o) => o.id === valor);

/**
 * La sección Opiniones de la ficha: resumen con barras por estrella, cómo se publican, filtros, orden y la lista (tres
 * a la vista y el resto con un botón). Sin opiniones publicadas no se dibuja: la ficha no muestra secciones vacías.
 */
export function OpinionesDelProducto({ opiniones: datos }: { opiniones: DatosDeOpiniones }) {
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [orden, setOrden] = useState<Orden>("recientes");
  const [verTodas, setVerTodas] = useState(false);
  // Al tocar "Ver las N opiniones" el botón desaparece: el foco pasa a la primera de las que estaban ocultas, para que
  // quien usa el teclado o un lector de pantalla siga leyendo desde ahí en vez de volver al principio de la página.
  const primeraOculta = useRef<HTMLLIElement>(null);
  const enfocarAlAbrir = useRef(false);
  useEffect(() => {
    if (!verTodas || !enfocarAlAbrir.current) return;
    enfocarAlAbrir.current = false;
    primeraOculta.current?.focus();
  }, [verTodas]);

  const opiniones = datos.opiniones;
  // Los chips que darían una lista vacía no se muestran, salvo Todas.
  const filtros = useMemo(
    () => FILTROS.map((f) => ({ ...f, cantidad: opiniones.filter(f.cumple).length })).filter((f) => f.id === "todas" || f.cantidad > 0),
    [opiniones],
  );
  const activo = filtros.find((f) => f.id === filtro) ?? filtros[0];
  const visibles = useMemo(() => ordenar(opiniones.filter(activo.cumple), orden), [opiniones, activo, orden]);

  if (datos.producto.cantidad <= 0 || opiniones.length === 0) return null;

  const mostradas = verTodas ? visibles : visibles.slice(0, A_LA_VISTA);

  return (
    <section id="opiniones" aria-labelledby="titulo-opiniones" className="flex scroll-mt-24 flex-wrap items-start gap-10">
      <div className="flex min-w-0 max-w-[380px] flex-[1_1_300px] flex-col gap-5">
        <h2 id="titulo-opiniones" className="font-display text-[26px] font-bold uppercase">
          Opiniones
        </h2>
        <ResumenDeOpiniones resumen={datos.producto} />
        <ComoPublicamos />
      </div>

      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
        {opiniones.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Con un solo chip (Todas) no hay nada que filtrar. */}
            {filtros.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar opiniones">
                {filtros.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={activo.id === f.id}
                    onClick={() => setFiltro(f.id)}
                    className={cn(
                      "inline-flex h-10 items-center rounded-chip border px-3.5 text-sm font-medium transition-colors",
                      activo.id === f.id ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground hover:bg-secondary",
                    )}
                  >
                    {f.nombre} ({f.cantidad})
                  </button>
                ))}
              </div>
            )}
            <label className="ml-auto inline-flex items-center gap-2 text-sm">
              Ordenar
              <select
                value={orden}
                onChange={(e) => {
                  if (esOrden(e.target.value)) setOrden(e.target.value);
                }}
                className="h-10 rounded-xl border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ORDENES.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <ul className="flex flex-col gap-4">
          {mostradas.map((opinion, indice) => (
            <li
              key={opinion.id}
              ref={indice === A_LA_VISTA ? primeraOculta : undefined}
              tabIndex={indice === A_LA_VISTA ? -1 : undefined}
              className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <TarjetaDeOpinion opinion={opinion} />
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          {!verTodas && visibles.length > A_LA_VISTA && (
            <button
              type="button"
              onClick={() => {
                enfocarAlAbrir.current = true;
                setVerTodas(true);
              }}
              className="inline-flex h-11 items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary"
            >
              Ver las {cantidadDeOpiniones(visibles.length)}
            </button>
          )}
          <p className="text-[13px] text-muted-foreground">¿Lo compraste en Teqo? Unos días después de recibirlo te llega un mail para opinar.</p>
        </div>
      </div>
    </section>
  );
}
