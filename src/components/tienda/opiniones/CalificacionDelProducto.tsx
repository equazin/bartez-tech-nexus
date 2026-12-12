import { Estrellas } from "@/components/tienda/opiniones/Estrellas";
import { formatearPromedio, opinionesVerificadas, type ResumenDeCalificacion } from "@/lib/tienda/opiniones";

/**
 * La línea de calificación bajo el título de la ficha: estrellas, el promedio y cuántas opiniones hay, con un enlace a
 * la sección Opiniones. Sin opiniones publicadas no se muestra.
 */
export function CalificacionDelProducto({ resumen }: { resumen: ResumenDeCalificacion }) {
  const promedio = resumen.promedio;
  if (resumen.cantidad <= 0 || promedio === null) return null;
  return (
    <a href="#opiniones" className="mt-1 inline-flex w-fit flex-wrap items-center gap-2 text-sm">
      <Estrellas valor={promedio} className="text-[17px]" />
      {/* Las estrellas ya dicen el promedio a los lectores de pantalla. */}
      <strong aria-hidden className="tabular-nums">
        {formatearPromedio(promedio)}
      </strong>
      <span className="underline underline-offset-[3px]">{opinionesVerificadas(resumen.cantidad)}</span>
    </a>
  );
}
