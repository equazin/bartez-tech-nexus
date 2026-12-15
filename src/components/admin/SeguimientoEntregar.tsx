import { useId, useMemo, useState } from "react";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  cambiosDe,
  enlaceSeguro,
  movimientosDe,
  type CambiosDelSeguimiento,
  type CompraConSeguimiento,
} from "@/components/admin/SeguimientoAndreani";
import { consultarEnvioDeEntregar } from "@/lib/api/andreani";
import { diaYHora } from "@/lib/panel/formatos";
import { cn } from "@/lib/utils";

/**
 * Pedidos › detalle de una compra de la tienda › Logística y Envío: el código de Entregar cargado a mano, el link a su
 * página de seguimiento (el mismo que recibe el comprador en los mails) y lo que dice esa página. La tienda la lee sola
 * (al abrir el comprador su compra y cuatro veces por día) y "Consultar ahora" la lee en el momento. Entregar no pasa
 * la compra a entregada: cuando informa la entrega, queda el aviso para marcarla a mano. Se ve si la compra GUARDADA
 * tiene transporte Entregar y código de seguimiento.
 */

interface Props {
  pedido: CompraConSeguimiento;
  /** Mientras se guarda el envío o se cambia el estado, no se consulta (y al revés, ver `onConsultando`). */
  bloqueado?: boolean;
  /** Avisa al detalle que hay una consulta en curso, para que no se guarde el envío al mismo tiempo. */
  onConsultando?: (consultando: boolean) => void;
  /** Mezcla los cambios en la compra `id` (en el detalle y en la lista), sin reemplazarla. */
  onActualizado?: (id: string | number, cambios: CambiosDelSeguimiento) => void;
}

export function SeguimientoEntregar({ pedido, bloqueado = false, onConsultando, onActualizado }: Props) {
  const [consultando, setConsultando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const movimientos = useMemo(() => movimientosDe(pedido.envio_movimientos), [pedido.envio_movimientos]);
  const idDeLaLista = useId();

  const numero = (pedido.tracking_number ?? "").trim();
  const esDeEntregar = pedido.origen === "tienda" && (pedido.shipping_provider ?? "").trim().toLowerCase() === "entregar";
  if (!esDeEntregar || !numero) return null;

  const enlace = enlaceSeguro(pedido.envio_seguimiento_url);
  const ultimoEn = diaYHora(pedido.envio_estado_en);
  const consultadoEn = diaYHora(pedido.envio_consultado_en);

  async function consultar() {
    const id = pedido.id;
    setConsultando(true);
    onConsultando?.(true);
    setError(null);
    try {
      const { resultado, pedido: compra } = await consultarEnvioDeEntregar(id);
      if (compra) onActualizado?.(id, cambiosDe(compra, false));
      if (resultado.resultado === "error" || resultado.resultado === "sin_numero") {
        const texto = resultado.error ?? "No se pudo consultar Entregar.";
        // El error de la consulta ya se ve en el bloque (envio_consulta_error); acá va solo si es otro.
        if (texto !== compra?.envio_consulta_error) setError(texto);
        return;
      }
      toast.success("Seguimiento actualizado");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo consultar Entregar.");
    } finally {
      setConsultando(false);
      onConsultando?.(false);
    }
  }

  return (
    <div className="mb-3 space-y-2.5 rounded-xl border border-border bg-card p-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Seguimiento de Entregar</p>
          <p className="font-mono text-sm font-bold tabular-nums text-foreground">{numero}</p>
        </div>
        {enlace && (
          <a
            href={enlace}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4"
          >
            Ver en Entregar
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>

      {!enlace && (
        <p className="text-muted-foreground">
          Sin link de seguimiento: el código no tiene la forma de los de Entregar (por ejemplo E001406393). Revisalo y guardalo de nuevo.
        </p>
      )}

      <div className="space-y-0.5">
        {pedido.envio_estado ? (
          <p className="text-foreground">
            <span className="text-muted-foreground">Último movimiento: </span>
            <span className="font-semibold">{pedido.envio_estado}</span>
            {ultimoEn && <span className="text-muted-foreground"> ({ultimoEn})</span>}
          </p>
        ) : null}
        <p className="text-muted-foreground">{consultadoEn ? `Consultado en Entregar ${consultadoEn}.` : "Todavía no se consultó en Entregar."}</p>
        {pedido.envio_consulta_error && (
          <p className="text-danger" role="alert">
            {pedido.envio_consulta_error}
          </p>
        )}
      </div>

      {movimientos.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setAbierto((previo) => !previo)}
            aria-expanded={abierto}
            aria-controls={idDeLaLista}
            className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", abierto && "rotate-180")} aria-hidden />
            {abierto ? "Ocultar movimientos" : `Ver movimientos (${movimientos.length})`}
          </button>
          {abierto && (
            <ol id={idDeLaLista} className="mt-2 space-y-1.5 border-l border-border pl-3">
              {movimientos.map((m, i) => (
                <li key={`${m.fecha ?? "sin-fecha"}-${i}`}>
                  <p className="text-foreground">{m.texto}</p>
                  {m.fecha && <p className="text-[11px] text-muted-foreground">{diaYHora(m.fecha)}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {error && (
        <p className="text-danger" role="alert">
          {error}
        </p>
      )}

      <Button type="button" size="sm" variant="outline" onClick={() => void consultar()} disabled={consultando || bloqueado} className="gap-2">
        <RefreshCw className={cn("h-3.5 w-3.5", consultando && "animate-spin")} aria-hidden />
        {consultando ? "Consultando" : "Consultar ahora"}
      </Button>
    </div>
  );
}
