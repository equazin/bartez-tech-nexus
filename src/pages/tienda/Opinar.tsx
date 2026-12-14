import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Tienda } from "@/components/tienda/Tienda";
import { NoEncontrado } from "@/components/tienda/NoEncontrado";
import { EnTrustpilot } from "@/components/tienda/opiniones/EnTrustpilot";
import { ErrorAlOpinar, dejarDePedirOpiniones, leerFormularioDeOpinion, tomarTokenDeOpinion, type FormularioDeOpinion } from "@/lib/tienda/opinar";
import { usarNoIndexar, usarSeo } from "@/lib/tienda/seo";
import { cn } from "@/lib/utils";

/**
 * La página del enlace del mail que sale a los 10 días de entregada la compra. Las opiniones sobre Teqo se dejan en
 * Trustpilot: el botón del mail va directo allá, y esta página queda para el enlace "dejá de recibirlos" (?frenar=1),
 * que se confirma con un botón, y para invitar a Trustpilot a quien llegue igual. No pide cuenta: el token del enlace
 * alcanza.
 */

const formatoDeLaEntrega = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

const ANCHO = "mx-auto w-full max-w-[640px] px-4";
const CAJA_DE_ERROR = "rounded-xl bg-error-fondo p-3 text-sm text-danger";

type Carga =
  | { tipo: "cargando" }
  | { tipo: "no_existe" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "listo"; formulario: FormularioDeOpinion };

function fechaDeEntrega(iso: string | null): string | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : formatoDeLaEntrega.format(fecha);
}

/** El enlace "dejá de recibirlos" del mail llega con ?frenar=1: la persona lo confirma acá con un botón. */
function DejarDeRecibir({ token, yaFrenado }: { token: string; yaFrenado: boolean }) {
  const [frenado, setFrenado] = useState(yaFrenado);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function frenar() {
    setGuardando(true);
    setError(null);
    try {
      await dejarDePedirOpiniones(token);
      setFrenado(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No pudimos guardarlo. Probá de nuevo en un rato.");
    } finally {
      setGuardando(false);
    }
  }

  if (frenado) {
    return (
      <p role="status" className="rounded-2xl border border-border bg-secondary p-4 text-sm">
        Listo: no te vamos a pedir más opiniones.
      </p>
    );
  }
  return (
    <section aria-labelledby="titulo-frenar" className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-secondary p-5">
      <h2 id="titulo-frenar" className="text-[15px] font-bold leading-snug">
        ¿Querés dejar de recibir pedidos de opinión?
      </h2>
      <Button type="button" variant="outline" onClick={frenar} disabled={guardando}>
        {guardando ? "Guardando" : "Dejar de recibirlos"}
      </Button>
      {error && <p className={CAJA_DE_ERROR}>{error}</p>}
    </section>
  );
}

function InvitacionATrustpilot({ formulario, token }: { formulario: FormularioDeOpinion; token: string }) {
  const [parametros] = useSearchParams();
  const pideFrenar = parametros.get("frenar") === "1";
  const entrega = fechaDeEntrega(formulario.entregadaEn);
  return (
    <div className="flex flex-col gap-6">
      {pideFrenar && <DejarDeRecibir token={token} yaFrenado={formulario.frenado} />}
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[26px] font-bold leading-tight md:text-[32px]">¿Cómo te fue con tu compra?</h1>
        {formulario.numero && (
          <p className="text-sm text-muted-foreground">
            Compra {formulario.numero}
            {entrega ? ` · la recibiste el ${entrega}` : ""}.
          </p>
        )}
      </div>
      <EnTrustpilot />
      <Button asChild variant="outline" className="w-fit">
        <Link to="/">Volver a la tienda</Link>
      </Button>
    </div>
  );
}

export default function Opinar() {
  const [token] = useState(() => tomarTokenDeOpinion());
  const [carga, setCarga] = useState<Carga>(() => (token ? { tipo: "cargando" } : { tipo: "no_existe" }));
  const [intento, setIntento] = useState(0);
  const noExiste = carga.tipo === "no_existe" || !token;
  // Sin enlace válido el título lo pone NoEncontrado: este efecto corre después y, si no, lo pisaría.
  usarSeo(noExiste ? null : "Tu opinión sobre la compra");
  // El formulario es de cada comprador: nunca se indexa (también figura entre las privadas de RouteSeo).
  usarNoIndexar();

  useEffect(() => {
    if (!token) return;
    let cancelado = false;
    leerFormularioDeOpinion(token)
      .then((formulario) => {
        if (!cancelado) setCarga({ tipo: "listo", formulario });
      })
      .catch((e: unknown) => {
        if (cancelado) return;
        if (e instanceof ErrorAlOpinar && e.estado === 404) setCarga({ tipo: "no_existe" });
        else setCarga({ tipo: "error", mensaje: e instanceof Error ? e.message : "No se pudo cargar tu compra." });
      });
    return () => {
      cancelado = true;
    };
  }, [token, intento]);

  function probarDeNuevo() {
    setCarga({ tipo: "cargando" });
    setIntento((n) => n + 1);
  }

  if (noExiste) {
    return (
      <Tienda>
        <NoEncontrado titulo="No encontramos ese pedido de opinión" detalle="Revisá que el enlace del mail esté completo." />
      </Tienda>
    );
  }

  return (
    <Tienda>
      <div className={cn(ANCHO, "pb-16 pt-6 md:pt-10")}>
        {carga.tipo === "cargando" && <p className="py-16 text-muted-foreground">Cargando tu compra</p>}
        {carga.tipo === "error" && (
          <div className="flex flex-col items-start gap-4 py-16">
            <h1 className="text-[28px] font-bold leading-[34px]">No pudimos cargar tu compra</h1>
            <p className="text-muted-foreground">{carga.mensaje}</p>
            <Button type="button" onClick={probarDeNuevo}>
              Probar de nuevo
            </Button>
          </div>
        )}
        {carga.tipo === "listo" && <InvitacionATrustpilot formulario={carga.formulario} token={token} />}
        <p className="mt-8 text-center text-[13px] text-muted-foreground">
          ¿Tuviste un problema con la compra?{" "}
          <Link to="/ayuda#contacto" className="font-medium text-foreground underline">
            Escribinos desde Ayuda
          </Link>{" "}
          y lo vemos aparte.
        </p>
      </div>
    </Tienda>
  );
}
