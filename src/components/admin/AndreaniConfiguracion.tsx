import { useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SurfaceCard } from "@/components/ui/surface-card";
import {
  estadoDeAndreani,
  seguirTodosLosEnviosDeAndreani,
  type CorridaConDetalle,
  type CorridaDeAndreani,
  type EstadoDeAndreani,
  type ResultadoDeUnaCompra,
} from "@/lib/api/andreani";
import { contar, diaYHora } from "@/lib/panel/formatos";
import { cn } from "@/lib/utils";

const ORIGEN_DE_LA_CORRIDA: Record<CorridaDeAndreani["disparada_por"], string> = {
  cron: "automática",
  panel: "desde el panel",
};

/** Los crons de vercel.json en hora de Argentina. En el plan Hobby cada uno corre en algún momento de esa hora. */
const HORARIOS = "cerca de las 11, 15, 19 y 22:30";

function resumenDeLaCorrida(corrida: Partial<CorridaDeAndreani>): string {
  const consultados = corrida.consultados ?? 0;
  const pendientes = corrida.pendientes ?? 0;
  if (consultados === 0 && pendientes === 0) return "No había envíos de Andreani en camino.";
  const partes = [
    contar(consultados, "compra consultada", "compras consultadas"),
    contar(corrida.entregados ?? 0, "pasó a entregada", "pasaron a entregadas"),
    contar(corrida.con_error ?? 0, "con error", "con error"),
  ];
  if (pendientes > 0) partes.push(contar(pendientes, "quedó para la próxima corrida", "quedaron para la próxima corrida"));
  return `${partes.join(" · ")}.`;
}

/** Lo que vale la pena mirar de una consulta: las que pasaron a entregadas, las que fallaron y las que vuelven al remitente. */
function textoDelResultado(r: ResultadoDeUnaCompra): string {
  if (r.resultado === "entregado") return "Pasó a entregada.";
  if (r.falta_lo_directo) return "Andreani la entregó, pero falta lo que despacha el mayorista: marcala a mano cuando llegue.";
  if (r.resultado === "actualizado" && r.devolucion) return "Vuelve al remitente: revisala.";
  return r.error ?? "No se pudo consultar.";
}

/**
 * Configuración › Envíos › Andreani: el seguimiento de los envíos que Teqo despacha directo con Andreani y carga a mano
 * en la compra (api/_tienda/andreani.ts). Muestra si está conectado, la última corrida automática, deja consultar todo
 * en el momento y da la dirección para los avisos de Andreani. Las credenciales se cargan solo en Vercel.
 */
export function AndreaniConfiguracion() {
  const [estado, setEstado] = useState<EstadoDeAndreani | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [resultado, setResultado] = useState<CorridaConDetalle | null>(null);
  const [errorDeLaConsulta, setErrorDeLaConsulta] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    estadoDeAndreani()
      .then((nuevo) => {
        if (!cancelado) setEstado(nuevo);
      })
      .catch((e: unknown) => {
        if (!cancelado) setError(e instanceof Error ? e.message : "No se pudo leer el seguimiento de Andreani.");
      });
    return () => {
      cancelado = true;
    };
  }, []);

  async function consultarTodos() {
    setConsultando(true);
    setErrorDeLaConsulta(null);
    try {
      const corrida = await seguirTodosLosEnviosDeAndreani();
      setResultado(corrida);
      setEstado((previo) => (previo ? { ...previo, ultima_corrida: corrida } : previo));
      if (corrida.error || corrida.con_error > 0) {
        toast.error("La consulta terminó con errores", { description: corrida.error ?? resumenDeLaCorrida(corrida) });
      } else {
        toast.success("Consulta terminada", { description: resumenDeLaCorrida(corrida) });
      }
    } catch (e: unknown) {
      setResultado(null);
      setErrorDeLaConsulta(e instanceof Error ? e.message : "No se pudo consultar Andreani.");
    } finally {
      setConsultando(false);
    }
  }

  async function copiarDireccion(direccion: string) {
    try {
      await navigator.clipboard.writeText(direccion);
      toast.success("Dirección copiada");
    } catch {
      toast.error("No se pudo copiar la dirección. Copiala a mano.");
    }
  }

  if (error) return <SurfaceCard className="text-sm text-danger lg:col-span-2">{error}</SurfaceCard>;
  if (!estado) return <SurfaceCard className="text-sm text-muted-foreground lg:col-span-2">Cargando el seguimiento de Andreani</SurfaceCard>;

  const ultima = estado.ultima_corrida;
  const destacados = (resultado?.pedidos ?? []).filter((r) => r.resultado !== "actualizado" || r.devolucion || r.falta_lo_directo);
  const direccionCompleta = estado.direccion_de_avisos.startsWith("https://");

  return (
    <SurfaceCard className="space-y-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">Seguimiento de Andreani</h2>
            <Badge variant={estado.credenciales ? "success" : "muted"}>{estado.credenciales ? "Conectado" : "Sin conectar"}</Badge>
            {estado.prueba && <Badge variant="outline">API de prueba</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Las compras enviadas con Andreani (transporte y número cargados en el detalle) se consultan solas {HORARIOS}, hasta 60 días después
            del despacho. Cuando Andreani las entrega, pasan a entregadas y se le manda el mail de entrega al comprador. Si un envío vuelve al
            remitente, o si la compra también lleva productos que despacha directo el mayorista, la compra no cambia y el aviso queda en su detalle.
          </p>
          {!estado.credenciales && (
            <p className="mt-2 text-sm text-danger">
              Generá el usuario y la contraseña de la API en andreani.com › Integraciones, con la cuenta de Andreani de Teqo, y cargalos en Vercel como
              ANDREANI_USUARIO y ANDREANI_CLAVE. Después hacé un Redeploy para que los tome.
            </p>
          )}
        </div>
        <Button type="button" variant="outline" onClick={() => void consultarTodos()} disabled={consultando || !estado.credenciales} className="gap-2">
          <RefreshCw className={cn("h-4 w-4", consultando && "animate-spin")} aria-hidden />
          {consultando ? "Consultando" : "Consultar todos ahora"}
        </Button>
      </div>

      <div className="space-y-1 rounded-xl bg-secondary/60 p-3 text-sm">
        {ultima ? (
          <>
            <p className="font-medium">
              Última corrida: {diaYHora(ultima.termino)}
              {ultima.disparada_por ? ` (${ORIGEN_DE_LA_CORRIDA[ultima.disparada_por] ?? ultima.disparada_por})` : ""}
            </p>
            <p className="text-muted-foreground">{resumenDeLaCorrida(ultima)}</p>
            {ultima.error && <p className="text-danger">{ultima.error}</p>}
          </>
        ) : (
          <p className="text-muted-foreground">
            Todavía no corrió.{estado.credenciales ? ` La primera corrida automática es ${HORARIOS}, la que llegue antes.` : ""}
          </p>
        )}
      </div>

      {errorDeLaConsulta && (
        <p className="text-sm text-danger" role="alert">
          {errorDeLaConsulta}
        </p>
      )}
      {destacados.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {destacados.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2">
              <span className="font-bold">{r.numero_de_compra ?? `Compra ${r.id}`}</span>
              <span className={r.resultado === "entregado" ? "text-success" : "text-danger"}>{textoDelResultado(r)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-3 border-t border-border pt-4">
        <div>
          <h3 className="font-bold">Avisos de Andreani (opcional)</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Con los avisos, Andreani le cuenta a la tienda cada cambio de estado en el momento, sin esperar la próxima consulta. Se piden a Andreani como
            «Novedades push»: pasale esta dirección y el usuario y la clave de los avisos (los puede mandar como Basic, usuario y clave, o como Bearer,
            solo la clave). Cada aviso se confirma con la API antes de tocar la compra.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            readOnly
            value={estado.direccion_de_avisos}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Dirección para los avisos de Andreani"
            className="min-w-[240px] flex-1 font-mono text-xs"
          />
          <Button type="button" variant="outline" onClick={() => void copiarDireccion(estado.direccion_de_avisos)} className="gap-2">
            <Copy className="h-4 w-4" aria-hidden />
            Copiar
          </Button>
        </div>
        {!direccionCompleta && <p className="text-sm text-danger">Falta VITE_SITE_URL en Vercel: sin eso la dirección no es completa.</p>}
        <p className={cn("text-sm", estado.avisos ? "text-success" : "text-muted-foreground")}>
          {estado.avisos
            ? "ANDREANI_AVISO_USUARIO y ANDREANI_AVISO_CLAVE están cargadas en Vercel: son los datos que se le pasan a Andreani."
            : "Faltan ANDREANI_AVISO_USUARIO y ANDREANI_AVISO_CLAVE en Vercel: elegí un usuario y una clave larga al azar, cargalos ahí y pasáselos a Andreani. Sin eso, la tienda rechaza los avisos."}
        </p>
      </div>
    </SurfaceCard>
  );
}
