import { Estrellas } from "@/components/tienda/opiniones/Estrellas";
import { ESTRELLAS_DE_MAYOR_A_MENOR, formatearPromedio, todasVerificadas, type ResumenDeCalificacion } from "@/lib/tienda/opiniones";

/**
 * El promedio grande, sus estrellas, cuántas opiniones hay y una barra por estrella de 5 a 1 con su cantidad. Lo usan
 * la ficha del producto y la página de opiniones de la tienda. Sin opiniones no dibuja nada.
 */
export function ResumenDeOpiniones({ resumen }: { resumen: ResumenDeCalificacion }) {
  const { promedio, cantidad, porEstrellas } = resumen;
  if (cantidad <= 0 || promedio === null) return null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <p className="text-[56px] font-bold leading-none tabular-nums" aria-hidden>
          {formatearPromedio(promedio)}
        </p>
        <div className="flex flex-col gap-1">
          <Estrellas valor={promedio} className="text-[22px] tracking-[2px]" />
          <p className="text-sm text-muted-foreground">{todasVerificadas(cantidad)}</p>
        </div>
      </div>
      <ul className="flex flex-col gap-2 text-[13px]" aria-label="Opiniones por estrellas">
        {ESTRELLAS_DE_MAYOR_A_MENOR.map((estrellas) => {
          const deEsas = porEstrellas[estrellas];
          const ancho = Math.min(100, (deEsas / cantidad) * 100);
          return (
            <li key={estrellas} className="flex items-center gap-2.5">
              <span className="w-16 shrink-0">{estrellas === 1 ? "1 estrella" : `${estrellas} estrellas`}</span>
              <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-accent">
                <span className="block h-full rounded-full bg-foreground" style={{ width: `${ancho}%` }} />
              </span>
              <span className="w-6 shrink-0 text-right tabular-nums">{deEsas}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
