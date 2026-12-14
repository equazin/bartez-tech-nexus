import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { usePermisoDeCookies } from "@/hooks/usePermisoDeCookies";
import { abrirAvisoDeCookies } from "@/lib/tienda/medicion";
import { PERFIL_EN_TRUSTPILOT, SCRIPT_DE_TRUSTPILOT, TRUSTBOX, trustBoxListo, type ConfiguracionDelTrustBox } from "@/lib/tienda/trustpilot";

declare global {
  interface Window {
    Trustpilot?: { loadFromElement: (elemento: HTMLElement, forzar?: boolean) => void };
  }
}

let cargando: Promise<void> | null = null;

/** El script de Trustpilot se carga una sola vez por visita, recién cuando hay un widget para dibujar. */
function cargarTrustpilot(): Promise<void> {
  if (window.Trustpilot) return Promise.resolve();
  if (!cargando) {
    cargando = new Promise<void>((resolver, rechazar) => {
      const script = document.createElement("script");
      script.src = SCRIPT_DE_TRUSTPILOT;
      script.async = true;
      script.onload = () => resolver();
      script.onerror = () => {
        cargando = null;
        rechazar(new Error("No cargó el widget de Trustpilot."));
      };
      document.head.appendChild(script);
    });
  }
  return cargando;
}

/**
 * Las opiniones de Trustpilot dentro de la web. El widget viene de Trustpilot y puede dejar sus cookies, así que se
 * carga recién cuando la persona aceptó las cookies, como Google y Meta. Mientras tanto, y si falta configurarlo o no
 * carga, queda el enlace a la página de Teqo en Trustpilot: el `<a>` de adentro es el mismo respaldo que pide Trustpilot.
 * `sinPermiso` es lo que se muestra cuando no hay permiso: en /opiniones, el enlace con la opción de aceptar; en el
 * inicio, nada.
 */
export function TrustBox({
  configuracion = TRUSTBOX,
  sinPermiso = "enlace",
  className,
}: {
  configuracion?: ConfiguracionDelTrustBox;
  sinPermiso?: "enlace" | "nada";
  className?: string;
}) {
  const acepta = usePermisoDeCookies();
  const contenedor = useRef<HTMLDivElement>(null);
  const listo = trustBoxListo(configuracion);
  const dibujar = listo && acepta;

  useEffect(() => {
    if (!dibujar) return;
    let cancelado = false;
    cargarTrustpilot()
      .then(() => {
        if (!cancelado && contenedor.current) window.Trustpilot?.loadFromElement(contenedor.current, true);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [dibujar]);

  if (!dibujar) {
    if (sinPermiso === "nada") return null;
    return (
      <div className={cn("flex flex-col gap-2 rounded-2xl border border-border px-5 py-[18px] text-sm", className)}>
        <p className="text-[15px] font-bold">Opiniones en Trustpilot</p>
        <p className="text-muted-foreground">Las opiniones sobre Teqo están en Trustpilot, un sitio independiente donde no elegimos qué se publica.</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a href={PERFIL_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer" className="font-bold underline">
            Ver opiniones en Trustpilot
          </a>
          {listo && (
            <button type="button" onClick={abrirAvisoDeCookies} className="text-left text-muted-foreground underline hover:text-foreground">
              Verlas acá (hay que aceptar las cookies)
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={contenedor}
      className={cn("trustpilot-widget", className)}
      data-locale="es-ES"
      data-template-id={configuracion.plantilla ?? undefined}
      data-businessunit-id={configuracion.negocio ?? undefined}
      data-style-height={configuracion.alto}
      data-style-width="100%"
      data-theme="light"
    >
      <a href={PERFIL_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer">
        Trustpilot
      </a>
    </div>
  );
}
