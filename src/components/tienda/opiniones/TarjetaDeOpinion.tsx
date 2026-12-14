import { Check } from "lucide-react";
import { Estrellas } from "@/components/tienda/opiniones/Estrellas";
import { fechaDeOpinion, mesDeCompra, type OpinionPublica } from "@/lib/tienda/opiniones";
import { cn } from "@/lib/utils";

interface Props {
  opinion: OpinionPublica;
  /** Suma "Compró: {producto}": en las opiniones de la tienda dice qué compró quien opina. */
  mostrarCompro?: boolean;
  /**
   * "lista": la tarjeta con borde de la ficha del producto y de la página de opiniones, con la fecha arriba.
   * "franja": sobre fondo gris y con los datos de la compra al pie.
   * "carrusel": la del inicio, con borde, el texto cortado a cuatro líneas y sin la respuesta del equipo, que se lee
   * entera en /opiniones.
   */
  variante?: "lista" | "franja" | "carrusel";
  className?: string;
}

/** La respuesta del equipo, debajo de la opinión. En la franja va sobre el fondo de tarjeta para que se distinga del gris. */
function Respuesta({ respuesta, respondidaEn, sobreGris }: { respuesta: string; respondidaEn: string | null; sobreGris: boolean }) {
  const fecha = fechaDeOpinion(respondidaEn);
  return (
    <div className={cn("mt-1 flex flex-col gap-1 rounded-xl px-4 py-3.5 text-sm", sobreGris ? "bg-card" : "bg-secondary")}>
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <strong>Respondió el equipo de Teqo</strong>
        {fecha && <span className="text-[13px] text-muted-foreground">{fecha}</span>}
      </p>
      <p className="whitespace-pre-line break-words">{respuesta}</p>
    </div>
  );
}

function CompraVerificada({ mes, conIcono }: { mes: string | null; conIcono: boolean }) {
  if (!conIcono) {
    return <span className="font-bold text-success">{mes ? `Compra verificada · ${mes}` : "Compra verificada"}</span>;
  }
  return (
    <>
      <span className="inline-flex items-center gap-1.5 font-bold text-success">
        <Check className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
        Compra verificada
      </span>
      {mes && <span>Compró en Teqo en {mes}</span>}
    </>
  );
}

/**
 * Una opinión publicada: estrellas, título, texto, quién la firma y que la compra está verificada. Si Teqo la editó para
 * quitar datos personales lo dice, y si el equipo respondió, la respuesta va debajo.
 */
export function TarjetaDeOpinion({ opinion, mostrarCompro = false, variante = "lista", className }: Props) {
  const mes = mesDeCompra(opinion.compradoEn);
  const fecha = fechaDeOpinion(opinion.creadaEn);
  const compro = mostrarCompro ? opinion.compro : null;
  const editada = opinion.editada ? <p className="text-[13px] text-muted-foreground">Editada por Teqo para quitar datos personales.</p> : null;
  const respuesta = opinion.respuesta ? <Respuesta respuesta={opinion.respuesta} respondidaEn={opinion.respondidaEn} sobreGris={variante === "franja"} /> : null;

  if (variante === "carrusel") {
    return (
      // min-w-0: sin eso, el nombre largo de "Compró" (que se corta con …) ensancha la tarjeta más allá del carrusel.
      <article className={cn("flex min-w-0 flex-col gap-2.5 rounded-2xl border border-border bg-card p-5", className)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Estrellas valor={opinion.estrellas} className="text-base" />
          {fecha && <span className="text-[13px] text-muted-foreground">{fecha}</span>}
        </div>
        {opinion.titulo && <h3 className="font-bold">{opinion.titulo}</h3>}
        {opinion.texto && <p className="line-clamp-4 whitespace-pre-line break-words text-[15px]">{opinion.texto}</p>}
        {editada}
        <div className="mt-auto flex flex-col gap-0.5 pt-1 text-[13px]">
          <strong>{opinion.firma}</strong>
          <span className="flex">
            <CompraVerificada mes={null} conIcono />
          </span>
          {compro && <span className="truncate text-muted-foreground">Compró: {compro}</span>}
        </div>
      </article>
    );
  }

  if (variante === "franja") {
    return (
      <article className={cn("flex flex-col gap-3 rounded-2xl bg-secondary p-[22px]", className)}>
        <Estrellas valor={opinion.estrellas} className="text-[17px]" />
        {opinion.titulo && <h3 className="text-[17px] font-bold">{opinion.titulo}</h3>}
        {opinion.texto && <p className="whitespace-pre-line break-words text-base">{opinion.texto}</p>}
        {editada}
        <div className="mt-auto flex flex-col gap-0.5 text-[13px] text-muted-foreground">
          <strong className="text-foreground">{opinion.firma}</strong>
          <CompraVerificada mes={mes} conIcono={false} />
          {compro && <span>Compró: {compro}</span>}
        </div>
        {respuesta}
      </article>
    );
  }

  return (
    <article className={cn("flex flex-col gap-2.5 rounded-2xl border border-border bg-card px-[22px] py-5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Estrellas valor={opinion.estrellas} className="text-[17px]" />
        {fecha && <span className="text-[13px] text-muted-foreground">{fecha}</span>}
      </div>
      {opinion.titulo && <h3 className="text-[17px] font-bold">{opinion.titulo}</h3>}
      {opinion.texto && <p className="whitespace-pre-line break-words">{opinion.texto}</p>}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-muted-foreground">
        <strong className="text-foreground">{opinion.firma}</strong>
        <CompraVerificada mes={mes} conIcono />
        {compro && <span>Compró: {compro}</span>}
      </div>
      {editada}
      {respuesta}
    </article>
  );
}
