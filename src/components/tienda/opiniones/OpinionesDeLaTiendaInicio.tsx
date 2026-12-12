import { useEffect, useState } from "react";
import { Bloque, EncabezadoDeSeccion } from "@/components/tienda/Seccion";
import { Estrellas } from "@/components/tienda/opiniones/Estrellas";
import { TarjetaDeOpinion } from "@/components/tienda/opiniones/TarjetaDeOpinion";
import { MINIMO_DE_LA_TIENDA, formatearPromedio, leerOpinionesDeLaTienda, todasVerificadas, type OpinionesDeLaTienda } from "@/lib/tienda/opiniones";

/** Cuántas opiniones muestra la franja. */
const EN_LA_FRANJA = 3;

/**
 * La franja "Opiniones de la tienda" del inicio: el promedio, las tres opiniones más nuevas sobre la tienda y cómo se
 * publican. Se carga sola y no ocupa lugar mientras carga, si falla o si todavía no hay `MINIMO_DE_LA_TIENDA`
 * opiniones publicadas. A diferencia de la maqueta no muestra la provincia de quien opinó: el formulario no pide
 * permiso para publicarla.
 */
export function OpinionesDeLaTiendaInicio() {
  const [datos, setDatos] = useState<OpinionesDeLaTienda | null>(null);

  useEffect(() => {
    let cancelado = false;
    leerOpinionesDeLaTienda(EN_LA_FRANJA)
      .then((d) => {
        if (!cancelado) setDatos(d);
      })
      .catch(() => {
        // Es un agregado del inicio: si no se pudo leer, el inicio sigue sin la franja.
        if (!cancelado) setDatos(null);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  if (!datos) return null;
  const { tienda, opiniones } = datos;
  const promedio = tienda.promedio;
  if (tienda.cantidad < MINIMO_DE_LA_TIENDA || promedio === null || opiniones.length === 0) return null;

  return (
    <Bloque etiqueta="Opiniones de la tienda">
      <div className="flex flex-col gap-2.5">
        <EncabezadoDeSeccion titulo="Opiniones de la tienda" enlace={{ texto: "Ver todas", ruta: "/opiniones" }} />
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Las estrellas ya dicen el promedio a los lectores de pantalla. */}
          <span aria-hidden className="text-[28px] font-bold leading-none tabular-nums">
            {formatearPromedio(promedio)}
          </span>
          <Estrellas valor={promedio} className="text-xl tracking-[2px]" />
          <span className="text-sm text-muted-foreground">{todasVerificadas(tienda.cantidad)}</span>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {opiniones.slice(0, EN_LA_FRANJA).map((opinion) => (
          <li key={opinion.id} className="flex">
            <TarjetaDeOpinion opinion={opinion} mostrarCompro variante="franja" className="flex-1" />
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-muted-foreground">Solo opina quien compró en Teqo. Publicamos todas, también las negativas: solo sacamos insultos, datos personales y enlaces.</p>
    </Bloque>
  );
}
