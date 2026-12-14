import { formatearPromedio } from "@/lib/tienda/opiniones";
import { cn } from "@/lib/utils";

/**
 * Cinco estrellas de solo lectura: llenas en el color del texto y vacías en el gris de los bordes. El tamaño lo da la
 * clase de texto que llega en `className`. Se redondea al entero más cercano y un empate (4,5) va para abajo, como en la
 * maqueta: un promedio de 4,5 muestra cuatro estrellas.
 */
export function Estrellas({ valor, className }: { valor: number; className?: string }) {
  const llenas = Number.isFinite(valor) ? Math.min(5, Math.max(0, Math.ceil(valor - 0.5))) : 0;
  // Una calificación entera se lee "4 de 5 estrellas"; un promedio, "4,5 de 5 estrellas".
  const etiqueta = Number.isInteger(valor) ? String(valor) : formatearPromedio(valor);
  // El interlineado va en cada tramo y no en el contenedor: el tamaño que llega en `className` (text-[17px]) le
  // ganaría a un leading-none del contenedor al combinar las clases.
  return (
    <span role="img" aria-label={`${etiqueta} de 5 estrellas`} className={cn("inline-flex shrink-0 tracking-[1px]", className)}>
      <span aria-hidden className="leading-none text-foreground">
        {"★".repeat(llenas)}
      </span>
      <span aria-hidden className="leading-none text-border">
        {"★".repeat(5 - llenas)}
      </span>
    </span>
  );
}
