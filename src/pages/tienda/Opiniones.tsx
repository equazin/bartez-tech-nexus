import { useEffect, useRef, useState } from "react";
import { MigasDePan } from "@/components/tienda/MigasDePan";
import { NoEncontrado } from "@/components/tienda/NoEncontrado";
import { Tienda } from "@/components/tienda/Tienda";
import { ComoPublicamos } from "@/components/tienda/opiniones/ComoPublicamos";
import { EnTrustpilot } from "@/components/tienda/opiniones/EnTrustpilot";
import { ResumenDeOpiniones } from "@/components/tienda/opiniones/ResumenDeOpiniones";
import { TarjetaDeOpinion } from "@/components/tienda/opiniones/TarjetaDeOpinion";
import { leerOpinionesDeLaTienda, type OpinionPublica, type OpinionesDeLaTienda } from "@/lib/tienda/opiniones";
import { usarNoIndexar, usarSeo } from "@/lib/tienda/seo";

/** De a cuántas se cargan. */
const POR_TANDA = 12;

const TITULO = "Opiniones de la tienda";

/** Suma una tanda nueva sin repetir: si alguien publicó una opinión mientras tanto, la lista se corre una posición. */
function sumarSinRepetir(actuales: OpinionPublica[], nuevas: OpinionPublica[]): OpinionPublica[] {
  const ya = new Set(actuales.map((o) => o.id));
  return [...actuales, ...nuevas.filter((o) => !ya.has(o.id))];
}

/**
 * Opiniones de la tienda: lo que opinaron quienes compraron en Teqo sobre la atención y la entrega, todas de compras
 * verificadas. Resumen con barras, cómo se publican y la lista de a doce con "Ver más". Sin opiniones publicadas la
 * página lo dice y no se indexa.
 */
export default function Opiniones() {
  usarSeo(TITULO, "Opiniones de quienes compraron en Teqo: todas de compras verificadas.");

  const [datos, setDatos] = useState<OpinionesDeLaTienda | null>(null);
  const [error, setError] = useState<string | null>(null);
  // La última tanda llegó incompleta: no queda nada más para traer.
  const [agotadas, setAgotadas] = useState(false);
  const [sumando, setSumando] = useState(false);
  const [errorAlSumar, setErrorAlSumar] = useState<string | null>(null);
  // Después de "Ver más" el foco pasa a la primera opinión nueva: se sigue leyendo desde ahí con el teclado o el lector
  // de pantalla, y el foco no se pierde cuando la última tanda hace desaparecer el botón.
  const [primeraNueva, setPrimeraNueva] = useState<number | null>(null);
  const nuevaParaEnfocar = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (primeraNueva !== null) nuevaParaEnfocar.current?.focus();
  }, [primeraNueva]);

  useEffect(() => {
    let cancelado = false;
    leerOpinionesDeLaTienda(POR_TANDA, 0)
      .then((d) => {
        if (cancelado) return;
        setDatos(d);
        setAgotadas(d.opiniones.length < POR_TANDA);
      })
      .catch((e: unknown) => {
        if (!cancelado) setError(e instanceof Error ? e.message : "No se pudieron cargar las opiniones.");
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const sinOpiniones = datos !== null && datos.opiniones.length === 0;
  // Una página que solo dice que no hay opiniones no le sirve a nadie en un buscador.
  usarNoIndexar(sinOpiniones);

  const verMas = async () => {
    if (!datos || sumando) return;
    setSumando(true);
    setErrorAlSumar(null);
    try {
      const tanda = await leerOpinionesDeLaTienda(POR_TANDA, datos.opiniones.length);
      const ya = new Set(datos.opiniones.map((o) => o.id));
      const nueva = tanda.opiniones.find((o) => !ya.has(o.id));
      setDatos((previo) => (previo ? { tienda: tanda.tienda, opiniones: sumarSinRepetir(previo.opiniones, tanda.opiniones) } : previo));
      setAgotadas(tanda.opiniones.length < POR_TANDA);
      if (nueva) setPrimeraNueva(nueva.id);
    } catch {
      setErrorAlSumar("No pudimos traer más opiniones. Probá de nuevo en un rato.");
    } finally {
      setSumando(false);
    }
  };

  if (error) {
    return (
      <Tienda>
        <NoEncontrado titulo="No pudimos cargar las opiniones" detalle={error} />
      </Tienda>
    );
  }

  const hayMas = datos !== null && !agotadas && datos.opiniones.length < datos.tienda.cantidad;

  return (
    <Tienda>
      <div className="container mx-auto flex flex-col gap-8 px-4 pb-16 pt-7">
        <div className="flex flex-col gap-4">
          <MigasDePan migas={[{ nombre: TITULO }]} />
          <h1 className="text-[40px] font-bold leading-[44px] tracking-[-1px]">{TITULO}</h1>
        </div>

        {!datos ? (
          <p className="text-muted-foreground">Cargando las opiniones</p>
        ) : sinOpiniones ? (
          <div className="flex max-w-3xl flex-col gap-5">
            <p className="rounded-2xl border border-border bg-card p-6 text-muted-foreground">Todavía no hay opiniones publicadas.</p>
            <ComoPublicamos />
            <EnTrustpilot />
          </div>
        ) : (
          <div className="flex flex-wrap items-start gap-10">
            <aside aria-label="Resumen de las opiniones" className="flex min-w-0 max-w-[380px] flex-[1_1_300px] flex-col gap-5">
              <ResumenDeOpiniones resumen={datos.tienda} />
              <ComoPublicamos />
              <EnTrustpilot />
            </aside>

            <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
              <ul className="flex flex-col gap-4">
                {datos.opiniones.map((opinion) => (
                  <li
                    key={opinion.id}
                    ref={opinion.id === primeraNueva ? nuevaParaEnfocar : undefined}
                    tabIndex={opinion.id === primeraNueva ? -1 : undefined}
                    className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <TarjetaDeOpinion opinion={opinion} mostrarCompro />
                  </li>
                ))}
              </ul>
              {hayMas && (
                <button
                  type="button"
                  onClick={() => void verMas()}
                  disabled={sumando}
                  className="inline-flex h-11 w-fit items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground"
                >
                  {sumando ? "Cargando" : "Ver más"}
                </button>
              )}
              {errorAlSumar && (
                <p role="alert" className="text-sm text-danger">
                  {errorAlSumar}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </Tienda>
  );
}
