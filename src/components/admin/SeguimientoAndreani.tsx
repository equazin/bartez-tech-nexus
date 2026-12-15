import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { consultarEnvioDeAndreani, type CompraConEnvioDeAndreani } from "@/lib/api/andreani";
import { diaYHora } from "@/lib/panel/formatos";
import { cn } from "@/lib/utils";

/**
 * Pedidos › detalle de una compra de la tienda › Logística y Envío: lo que informa Andreani del envío cargado a mano.
 * Se ve solo si la compra GUARDADA tiene transporte Andreani y número de seguimiento (lo que se está escribiendo en
 * el formulario no cuenta hasta guardarlo). "Consultar ahora" pregunta en Andreani en el momento; si Andreani ya lo
 * entregó, el servidor pasa la compra a entregada y le manda el mail al comprador (salvo que "Notificar al cliente"
 * esté destildada).
 */

/** Lo que el bloque lee de la compra guardada. */
export interface CompraConSeguimiento {
  id: string | number;
  origen?: string | null;
  shipping_provider?: string | null;
  tracking_number?: string | null;
  envio_seguimiento_url?: string | null;
  envio_estado?: string | null;
  envio_estado_en?: string | null;
  envio_movimientos?: unknown;
  envio_consultado_en?: string | null;
  envio_consulta_error?: string | null;
}

/**
 * Lo que el bloque le pasa al detalle después de consultar: solo los campos del envío y, si Andreani lo entregó,
 * también el estado de la compra. El resto de la compra (y el formulario de envío) no se toca.
 */
export interface CambiosDelSeguimiento {
  tracking_number?: string;
  envio_seguimiento_url?: string | null;
  envio_estado?: string | null;
  envio_estado_en?: string | null;
  envio_movimientos?: unknown;
  envio_consultado_en?: string | null;
  envio_consulta_error?: string | null;
  status?: string;
  entregado_en?: string | null;
}

export interface Movimiento {
  texto: string;
  fecha: string | null;
}

interface Mensaje {
  tono: "exito" | "error";
  texto: string;
}

/** Qué decir cuando la consulta pasó la compra a entregada, según cómo salió el mail. */
function mensajeDeEntrega(mail: { enviado: boolean; motivo?: string } | undefined, notificar: boolean): Mensaje {
  if (!notificar) return { tono: "exito", texto: "Andreani lo entregó: la compra pasó a entregada, sin mail al comprador." };
  if (mail?.enviado) return { tono: "exito", texto: "Andreani lo entregó: la compra pasó a entregada y se le mandó el mail al comprador." };
  const motivo = mail?.motivo ? ` (${mail.motivo})` : "";
  return { tono: "error", texto: `Andreani lo entregó y la compra pasó a entregada, pero el mail al comprador no salió${motivo}. Reenvialo desde este pedido.` };
}

function tieneSeguimientoDeAndreani(pedido: CompraConSeguimiento): boolean {
  return (
    pedido.origen === "tienda" &&
    (pedido.shipping_provider ?? "").trim().toLowerCase() === "andreani" &&
    Boolean((pedido.tracking_number ?? "").trim())
  );
}

/** envio_movimientos es jsonb: se toman solo los movimientos con texto, del más nuevo al más viejo. */
export function movimientosDe(valor: unknown): Movimiento[] {
  if (!Array.isArray(valor)) return [];
  const validos = valor.flatMap((crudo): Movimiento[] => {
    if (!crudo || typeof crudo !== "object") return [];
    const { texto, fecha } = crudo as Record<string, unknown>;
    if (typeof texto !== "string" || !texto.trim()) return [];
    return [{ texto: texto.trim(), fecha: typeof fecha === "string" ? fecha : null }];
  });
  return [...validos].reverse();
}

/** Solo enlaces https: el valor sale de la base, pero va a un href. */
export function enlaceSeguro(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const direccion = new URL(url);
    return direccion.protocol === "https:" ? direccion.toString() : null;
  } catch {
    return null;
  }
}

export function cambiosDe(compra: CompraConEnvioDeAndreani, entregada: boolean): CambiosDelSeguimiento {
  const envio: CambiosDelSeguimiento = {
    ...(compra.tracking_number ? { tracking_number: compra.tracking_number } : {}),
    envio_seguimiento_url: compra.envio_seguimiento_url,
    envio_estado: compra.envio_estado,
    envio_estado_en: compra.envio_estado_en,
    envio_movimientos: compra.envio_movimientos,
    envio_consultado_en: compra.envio_consultado_en,
    envio_consulta_error: compra.envio_consulta_error,
  };
  return entregada ? { ...envio, status: compra.status, entregado_en: compra.entregado_en } : envio;
}

interface Props {
  pedido: CompraConSeguimiento;
  /** La casilla "Notificar al cliente por email": si está destildada, pasar a entregada no le manda el mail. */
  notificar: boolean;
  /** Mientras se guarda el envío o se cambia el estado, no se consulta (y al revés, ver `onConsultando`). */
  bloqueado?: boolean;
  /** Avisa al detalle que hay una consulta en curso, para que no se guarde el envío al mismo tiempo. */
  onConsultando?: (consultando: boolean) => void;
  /** Mezcla los cambios en la compra `id` (en el detalle y en la lista), sin reemplazarla. */
  onActualizado: (id: string | number, cambios: CambiosDelSeguimiento) => void;
}

export function SeguimientoAndreani({ pedido, notificar, bloqueado = false, onConsultando, onActualizado }: Props) {
  const [consultando, setConsultando] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [abierto, setAbierto] = useState(false);
  const movimientos = useMemo(() => movimientosDe(pedido.envio_movimientos), [pedido.envio_movimientos]);
  const idDeLaLista = useId();
  // El número que dejó la última consulta: si después se guarda otro, el mensaje de esa consulta ya no corresponde.
  const numeroDeLaConsulta = useRef<string | null>(null);
  useEffect(() => {
    if ((pedido.tracking_number ?? null) !== numeroDeLaConsulta.current) setMensaje(null);
  }, [pedido.tracking_number]);

  if (!tieneSeguimientoDeAndreani(pedido)) return null;

  const enlace = enlaceSeguro(pedido.envio_seguimiento_url);
  const ultimoEn = diaYHora(pedido.envio_estado_en);
  const consultadoEn = diaYHora(pedido.envio_consultado_en);
  const hayMovimientos = movimientos.length > 0 || Boolean(pedido.envio_estado_en);

  async function consultar() {
    const id = pedido.id;
    setConsultando(true);
    onConsultando?.(true);
    setMensaje(null);
    try {
      const { resultado, pedido: compra } = await consultarEnvioDeAndreani(id, { sinAviso: !notificar });
      const entregada = resultado.resultado === "entregado";
      numeroDeLaConsulta.current = compra?.tracking_number ?? pedido.tracking_number ?? null;
      if (compra) onActualizado(id, cambiosDe(compra, entregada));

      if (entregada) {
        setMensaje(mensajeDeEntrega(resultado.mail, notificar));
        return;
      }
      if (resultado.falta_lo_directo) {
        setMensaje({ tono: "error", texto: "Andreani lo entregó, pero la compra también lleva productos que despacha directo el mayorista. Marcala entregada cuando llegue todo." });
        return;
      }
      if (resultado.resultado === "error" || resultado.resultado === "sin_numero") {
        const error = resultado.error ?? "No se pudo consultar Andreani.";
        // El error de la consulta ya se ve en el bloque (envio_consulta_error); acá va solo si es otro, por ejemplo
        // que Andreani lo entregó pero la compra no pudo pasar a entregada.
        if (error !== compra?.envio_consulta_error) setMensaje({ tono: "error", texto: error });
        return;
      }
      toast.success("Seguimiento actualizado");
    } catch (e: unknown) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo consultar Andreani." });
    } finally {
      setConsultando(false);
      onConsultando?.(false);
    }
  }

  return (
    <div className="mb-3 space-y-2.5 rounded-xl border border-border bg-card p-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Seguimiento de Andreani</p>
          <p className="font-mono text-sm font-bold tabular-nums text-foreground">{pedido.tracking_number}</p>
        </div>
        {enlace && (
          <a
            href={enlace}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4"
          >
            Ver en Andreani
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>

      <div className="space-y-0.5">
        {pedido.envio_estado ? (
          <p className="text-foreground">
            {hayMovimientos && <span className="text-muted-foreground">Último movimiento: </span>}
            <span className="font-semibold">{pedido.envio_estado}</span>
            {ultimoEn && <span className="text-muted-foreground"> ({ultimoEn})</span>}
          </p>
        ) : null}
        <p className="text-muted-foreground">{consultadoEn ? `Consultado en Andreani ${consultadoEn}.` : "Todavía no se consultó en Andreani."}</p>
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

      {mensaje &&
        (mensaje.tono === "exito" ? (
          <p className="font-semibold text-success" role="status" aria-live="polite">
            {mensaje.texto}
          </p>
        ) : (
          <p className="text-danger" role="alert">
            {mensaje.texto}
          </p>
        ))}

      <Button type="button" size="sm" variant="outline" onClick={() => void consultar()} disabled={consultando || bloqueado} className="gap-2">
        <RefreshCw className={cn("h-3.5 w-3.5", consultando && "animate-spin")} aria-hidden />
        {consultando ? "Consultando" : "Consultar ahora"}
      </Button>
    </div>
  );
}
