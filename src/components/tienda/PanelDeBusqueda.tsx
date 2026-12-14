import { Link } from "react-router-dom";
import { FotoDeProducto } from "@/components/tienda/FotoDeProducto";
import { imagenPrincipal, rutaDelProducto, type ProductoPublico } from "@/lib/tienda/catalogo";
import { formatearPesos } from "@/lib/tienda/dinero";
import { CUOTAS_SIN_INTERES, MEDIO_CON_CUOTAS, medioEnFrase, preciosDe, valorDeLaCuota } from "@/lib/tienda/precios";
import { palabrasBuscadas, trozosResaltados, type ResumenDeBusqueda } from "@/lib/tienda/sugerenciasDeBusqueda";
import { cn } from "@/lib/utils";

/** La dirección de la página de resultados, con la categoría del selector y, si hace falta, una marca ya filtrada. */
export function rutaDeResultados(q: string, donde: string, marca?: string): string {
  const parametros = new URLSearchParams({ q });
  if (donde) parametros.set("en", donde);
  if (marca) parametros.set("marca", marca);
  return `/buscar?${parametros.toString()}`;
}

function Nombre({ nombre, palabras }: { nombre: string; palabras: string[] }) {
  return (
    <>
      {trozosResaltados(nombre, palabras).map((t, i) =>
        t.coincide ? (
          <b key={i} className="font-bold">
            {t.texto}
          </b>
        ) : (
          <span key={i}>{t.texto}</span>
        ),
      )}
    </>
  );
}

function Opcion({ producto, id, activa, palabras, alElegir }: { producto: ProductoPublico; id: string; activa: boolean; palabras: string[]; alElegir: () => void }) {
  const foto = imagenPrincipal(producto);
  const precios = preciosDe(producto);
  const principal = precios[0];
  const enCuotas = precios.find((m) => m.id === MEDIO_CON_CUOTAS && m.precio !== null);
  return (
    <li id={id} role="option" aria-selected={activa}>
      <Link
        to={rutaDelProducto(producto)}
        tabIndex={-1}
        onClick={alElegir}
        className={cn("grid grid-cols-[56px_minmax(0,1fr)] items-center gap-3 rounded-xl p-2 lg:grid-cols-[60px_minmax(0,1fr)_auto]", activa ? "bg-secondary" : "hover:bg-secondary")}
      >
        <span className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-[10px] bg-placa-foto lg:h-[60px] lg:w-[60px]">
          {foto && <FotoDeProducto src={foto} alt="" className="h-12 w-12 object-contain mix-blend-multiply lg:h-[52px] lg:w-[52px]" />}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          {producto.marca && <span className="font-display text-[11px] font-bold uppercase leading-none tracking-[0.08em] text-muted-foreground">{producto.marca}</span>}
          <span className="line-clamp-2 text-sm leading-snug">
            <Nombre nombre={producto.nombre} palabras={palabras} />
          </span>
        </span>
        {principal && principal.precio !== null && (
          <span className="col-start-2 flex flex-wrap items-baseline gap-x-1.5 lg:col-start-3 lg:flex-col lg:items-end lg:gap-0 lg:text-right">
            <span className="whitespace-nowrap text-[15px] font-bold tabular-nums lg:text-base">{formatearPesos(principal.precio)}</span>
            {precios.length > 1 && <span className="text-[11px] text-muted-foreground">con {medioEnFrase(principal)}</span>}
            {enCuotas?.precio && (
              <span className="basis-full whitespace-nowrap text-[11px] font-semibold text-success lg:basis-auto">
                {CUOTAS_SIN_INTERES} × <span className="tabular-nums">{formatearPesos(valorDeLaCuota(enCuotas.precio))}</span> sin interés
              </span>
            )}
          </span>
        )}
      </Link>
    </li>
  );
}

interface Props {
  idDeLaLista: string;
  idDeOpcion: (indice: number) => string;
  resumen: ResumenDeBusqueda;
  buscado: string;
  buscando: boolean;
  donde: string;
  activa: number;
  alElegir: () => void;
  /** En la barra compacta del celular el panel va de borde a borde debajo de la barra, no debajo del campo. */
  deBordeABorde?: boolean;
}

/**
 * El panel de sugerencias del buscador (maqueta 1, elegida por Nico el 14/12/2026): mientras se escribe muestra los
 * productos que coinciden, con foto, precio y cuotas, y al costado las categorías y las marcas donde aparecen, con su
 * cantidad. Abajo, el enlace a todos los resultados. En el celular las categorías van arriba, en píldoras.
 */
export function PanelDeBusqueda({ idDeLaLista, idDeOpcion, resumen, buscado, buscando, donde, activa, alElegir, deBordeABorde = false }: Props) {
  const palabras = palabrasBuscadas(buscado);
  const sinResultados = !buscando && resumen.total === 0;

  return (
    <div
      className={cn(
        "absolute z-50 overflow-y-auto overscroll-contain border-y border-border bg-card text-foreground shadow-[0_24px_48px_rgba(0,0,0,0.18)]",
        deBordeABorde
          ? "inset-x-0 top-full max-h-[calc(100dvh-72px)]"
          : "-left-4 -right-4 top-[calc(100%+6px)] max-h-[calc(100dvh-220px)] md:left-0 md:right-0 md:max-h-[calc(100dvh-140px)] md:rounded-2xl md:border",
      )}
    >
      <p className="sr-only" aria-live="polite">
        {sinResultados ? "Sin resultados" : resumen.total === 1 ? "1 resultado" : `${resumen.total} resultados`}
      </p>
      {sinResultados ? (
        <p className="px-4 py-5 text-sm text-muted-foreground">
          No encontramos productos con “{buscado}”. Probá con la marca o el modelo.
        </p>
      ) : (
        <>
          <div className="lg:grid lg:grid-cols-[230px_minmax(0,1fr)]">
            {(resumen.categorias.length > 0 || resumen.marcas.length > 1) && (
              <div className="flex flex-col gap-3 border-b border-border bg-background px-4 py-3 lg:gap-4 lg:border-b-0 lg:border-r lg:py-4">
                {resumen.categorias.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="font-display text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Categorías</p>
                    <ul className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-0.5">
                      {resumen.categorias.map((c) => (
                        <li key={c.slug}>
                          <Link
                            to={rutaDeResultados(buscado, c.slug)}
                            onClick={alElegir}
                            className="flex items-center gap-1.5 rounded-chip border border-border bg-card px-3 py-1.5 text-[13px] font-bold hover:bg-secondary lg:justify-between lg:gap-2 lg:rounded-[10px] lg:border-0 lg:bg-transparent lg:px-2.5 lg:py-2 lg:text-sm"
                          >
                            <span>{c.nombre}</span>
                            <span className="font-medium tabular-nums text-muted-foreground">{c.cantidad}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {resumen.marcas.length > 1 && (
                  <div className="hidden flex-col gap-2 lg:flex">
                    <p className="font-display text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">Marcas</p>
                    <ul className="flex flex-wrap gap-1.5">
                      {resumen.marcas.map((m) => (
                        <li key={m.nombre}>
                          <Link
                            to={rutaDeResultados(buscado, donde, m.nombre)}
                            onClick={alElegir}
                            className="flex items-center gap-1 rounded-chip border border-border bg-card px-2.5 py-1 text-[13px] font-bold hover:bg-secondary"
                          >
                            {m.nombre}
                            <span className="font-medium tabular-nums text-muted-foreground">{m.cantidad}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
            <ul id={idDeLaLista} role="listbox" aria-label="Productos sugeridos" className={cn("flex flex-col p-2 transition-opacity", buscando && "opacity-60")}>
              {resumen.productos.map((p, i) => (
                <Opcion key={p.id} producto={p} id={idDeOpcion(i)} activa={i === activa} palabras={palabras} alElegir={alElegir} />
              ))}
            </ul>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
            <Link to={rutaDeResultados(buscado, donde)} onClick={alElegir} className="text-sm font-bold hover:underline">
              {resumen.total === 1 ? `Ver el resultado de “${buscado}”` : `Ver los ${resumen.total} resultados de “${buscado}”`} →
            </Link>
            <span className="hidden text-[13px] text-muted-foreground lg:inline">Enter para buscar</span>
          </div>
        </>
      )}
    </div>
  );
}
