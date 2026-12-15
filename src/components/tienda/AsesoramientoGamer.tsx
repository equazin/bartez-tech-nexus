import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import * as Dialogo from "@radix-ui/react-dialog";
import { ArrowRight, Check, ChevronLeft, Cpu, Gamepad2, Laptop, Monitor, Mouse, X } from "lucide-react";
import { FotoDeProducto } from "@/components/tienda/FotoDeProducto";
import {
  JUEGOS,
  PASO_3,
  SIN_DEFINIR,
  TIPOS,
  abrirAsesoramiento,
  armarMensaje,
  cerrarAsesoramiento,
  enlaceConMensaje,
  filasDelResumen,
  productosCercanos,
  respuestasIniciales,
  tipoDe,
  useAsesoramiento,
  useDatosDelTipo,
  type Contexto,
  type Origen,
  type PedidoDeAsesoramiento,
  type Respuestas,
  type TipoDeConsulta,
} from "@/lib/tienda/asesoramiento";
import { imagenPrincipal, rutaDelProducto, type ProductoPublico } from "@/lib/tienda/catalogo";
import { formatearPesos } from "@/lib/tienda/dinero";
import { enMinuscula, enlaceDeWhatsApp, useContenidoLegal } from "@/lib/tienda/legal";
import { medirConsultaDeAsesoramiento } from "@/lib/tienda/medicion";
import { useEsCelular } from "@/lib/tienda/pantalla";
import { CUOTAS_SIN_INTERES, MEDIO_CON_CUOTAS, medioEnFrase, nombreCortoDeMedio, precioConMedio, preciosDe, valorDeLaCuota } from "@/lib/tienda/precios";
import { cn } from "@/lib/utils";

const TRAZO_DE_WHATSAPP =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

const ICONOS: Record<TipoDeConsulta, ReactNode> = {
  notebook: <Laptop className="h-[22px] w-[22px]" aria-hidden />,
  pc: <Cpu className="h-[22px] w-[22px]" aria-hidden />,
  monitor: <Monitor className="h-[22px] w-[22px]" aria-hidden />,
  perifericos: <Mouse className="h-[22px] w-[22px]" aria-hidden />,
};

const PASOS = 4;
const RESUMEN = PASOS + 1;
const ENFOQUE = "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground";

/** Hay asesoramiento solo si la tienda tiene un WhatsApp cargado en el panel. */
function useEnlaceDeLaTienda(): string | null {
  const { datos_legales: datos } = useContenidoLegal();
  return enlaceDeWhatsApp(datos.telefono);
}

interface PropsDelBoton {
  tipo: TipoDeConsulta | null;
  origen: Origen;
  /** "claro" sobre la franja grafito; "borde" sobre fondo claro. */
  variante: "claro" | "borde";
  className?: string;
}

/** "Te ayudamos a elegir": abre el asesoramiento con el tipo ya elegido según desde dónde se toca. */
export function BotonDeAsesoramiento({ tipo, origen, variante, className }: PropsDelBoton) {
  const enlace = useEnlaceDeLaTienda();
  if (!enlace) return null;
  return (
    <button
      type="button"
      onClick={() => abrirAsesoramiento(tipo, origen)}
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-2.5 whitespace-nowrap rounded-xl px-4 text-[15px] font-bold transition-colors",
        variante === "claro" ? "bg-background text-foreground hover:bg-background/90" : "border border-foreground bg-card text-foreground hover:bg-secondary",
        className,
      )}
    >
      <Gamepad2 className="h-5 w-5" aria-hidden />
      Te ayudamos a elegir
    </button>
  );
}

/** Debajo de la caja de compra de los productos gamer. */
export function TarjetaDeAsesoramiento({ tipo, origen }: { tipo: TipoDeConsulta | null; origen: Origen }) {
  const enlace = useEnlaceDeLaTienda();
  if (!enlace) return null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex items-start gap-3.5 sm:flex-1">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
          <Gamepad2 className="h-[22px] w-[22px]" aria-hidden />
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-[15px] font-bold">¿Te sirve para lo que jugás?</span>
          <span className="text-[13px] leading-snug text-muted-foreground">Contanos qué jugás y a cuántos FPS, y te respondemos por WhatsApp con una recomendación.</span>
        </span>
      </div>
      <BotonDeAsesoramiento tipo={tipo} origen={origen} variante="borde" className="w-full sm:w-auto" />
    </div>
  );
}

/** En Armá tu PC: para quien prefiere que la armemos con él. */
export function TarjetaDeAsesoramientoParaPc({ className }: { className?: string }) {
  const enlace = useEnlaceDeLaTienda();
  if (!enlace) return null;
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-2xl bg-foreground p-5 text-background", className)}>
      <p className="text-[17px] font-bold">¿Preferís armarla con nosotros?</p>
      <p className="mb-2 text-sm leading-relaxed text-background/75">Respondé 4 preguntas sobre lo que jugás y tu presupuesto, y te mandamos una propuesta por WhatsApp.</p>
      <BotonDeAsesoramiento tipo="pc" origen={{ nombre: "Armá tu PC", ruta: "/arma-tu-pc" }} variante="claro" className="w-full" />
    </div>
  );
}

// ---------- Las opciones ----------

interface PropsDeOpcion {
  tipo: "radio" | "checkbox";
  name: string;
  marcada: boolean;
  alCambiar: () => void;
  titulo: string;
  detalle?: string;
  icono?: ReactNode;
}

function OpcionGrande({ tipo, name, marcada, alCambiar, titulo, detalle, icono }: PropsDeOpcion) {
  return (
    <label
      className={cn(
        "flex min-h-[56px] cursor-pointer items-center gap-3.5 rounded-xl border bg-card px-4 py-3 transition-colors",
        marcada ? "border-foreground ring-1 ring-foreground" : "border-border hover:border-input",
        ENFOQUE,
      )}
    >
      <input type={tipo} name={name} checked={marcada} onChange={alCambiar} className="sr-only" />
      {icono && <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", marcada ? "bg-foreground text-background" : "bg-secondary")}>{icono}</span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold leading-snug">{titulo}</span>
        {detalle && <span className="text-[13px] leading-snug text-muted-foreground">{detalle}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "flex h-[22px] w-[22px] shrink-0 items-center justify-center border-[1.5px]",
          tipo === "radio" ? "rounded-full" : "rounded-md",
          marcada ? "border-foreground bg-foreground text-background" : "border-input",
        )}
      >
        {marcada && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
      </span>
    </label>
  );
}

function Pastilla({ tipo, name, marcada, alCambiar, titulo }: PropsDeOpcion) {
  return (
    <label
      className={cn(
        "inline-flex h-11 cursor-pointer items-center whitespace-nowrap rounded-full border px-4 text-[15px] font-semibold transition-colors",
        marcada ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-input",
        ENFOQUE,
      )}
    >
      <input type={tipo} name={name} checked={marcada} onChange={alCambiar} className="sr-only" />
      {titulo}
    </label>
  );
}

function Grupo({ titulo, children, enFila = false }: { titulo: string; children: ReactNode; enFila?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 text-[15px] font-bold">{titulo}</legend>
      <div className={enFila ? "flex flex-wrap gap-2" : "flex flex-col gap-2.5"}>{children}</div>
    </fieldset>
  );
}

const CAMPO = "w-full rounded-xl border border-input bg-card px-3.5 text-base placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foreground";

function Campo({ etiqueta, children }: { etiqueta: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[15px] font-bold">
        {etiqueta} <span className="font-normal text-muted-foreground">(opcional)</span>
      </label>
      {children(id)}
    </div>
  );
}

const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);

// ---------- El asistente ----------

function ProductoCercano({ producto }: { producto: ProductoPublico }) {
  const foto = imagenPrincipal(producto);
  const principal = preciosDe(producto)[0];
  const enCuotas = precioConMedio(producto, MEDIO_CON_CUOTAS);
  const conCuotas = (producto.precios_por_medio ?? []).some((m) => m.id === MEDIO_CON_CUOTAS);
  return (
    <li>
      <Link to={rutaDelProducto(producto)} onClick={cerrarAsesoramiento} className="flex items-center gap-3 rounded-xl border border-border p-2.5 transition-colors hover:border-input">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-placa-foto">
          {foto && <FotoDeProducto src={foto} alt="" className="h-14 w-14 object-contain mix-blend-multiply" />}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="line-clamp-2 text-[13px] font-semibold leading-snug">{producto.nombre}</span>
          {principal && principal.precio !== null && (
            <span className="text-[15px] font-bold tabular-nums">
              {formatearPesos(principal.precio)} <span className="text-xs font-normal text-muted-foreground">con {medioEnFrase(principal)}</span>
            </span>
          )}
          {conCuotas && enCuotas !== null && (
            <span className="text-xs font-semibold text-success">
              {CUOTAS_SIN_INTERES} × {formatearPesos(valorDeLaCuota(enCuotas))} sin interés
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

function Asistente({ pedido, enlace }: { pedido: PedidoDeAsesoramiento; enlace: string }) {
  const celular = useEsCelular();
  const { datos_legales: legales } = useContenidoLegal();
  const [paso, setPaso] = useState(1);
  const [r, setR] = useState<Respuestas>(() => respuestasIniciales(pedido.tipo));
  const { datos, cargando } = useDatosDelTipo(r.tipo);
  const cuerpo = useRef<HTMLDivElement>(null);
  const pregunta = useRef<HTMLHeadingElement>(null);
  const primeraVez = useRef(true);
  const nombre = useId();

  // Cada paso arranca arriba y el lector de pantalla lee la pregunta nueva.
  useEffect(() => {
    cuerpo.current?.scrollTo({ top: 0 });
    if (primeraVez.current) {
      primeraVez.current = false;
      return;
    }
    pregunta.current?.focus();
  }, [paso]);

  const tipo = tipoDe(r.tipo);
  const contexto: Contexto = useMemo(() => ({ rangos: datos?.rangos ?? null, medios: datos?.medios ?? [], origen: pedido.origen }), [datos, pedido.origen]);
  const rango = contexto.rangos?.find((x) => x.id === r.rango) ?? null;
  // Sin el producto desde el que se abrió: ya lo está mirando.
  const cercanos = useMemo(
    () => (tipo?.categoria && datos ? productosCercanos(datos.productos.filter((p) => rutaDelProducto(p) !== pedido.origen?.ruta), rango) : []),
    [tipo, datos, rango, pedido.origen],
  );
  const conLado = paso === RESUMEN && (cercanos.length > 0 || (r.tipo === "pc" && pedido.origen?.ruta !== "/arma-tu-pc"));
  const mensaje = paso === RESUMEN ? armarMensaje(r, contexto, window.location.origin) : "";

  const elegirTipo = (id: TipoDeConsulta) => setR((x) => (x.tipo === id ? x : { ...x, tipo: id, elecciones: {}, rango: null, presupuestoLibre: "" }));
  const cambiar = (parcial: Partial<Respuestas>) => setR((x) => ({ ...x, ...parcial }));

  let titulo = "";
  let ayuda = "";
  let contenido: ReactNode = null;
  if (paso === 1) {
    titulo = "¿Qué estás buscando?";
    ayuda = "Elegí una opción. Después podés sumar otra cosa en la misma consulta.";
    contenido = (
      <div role="radiogroup" aria-label={titulo} className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
        {TIPOS.map((t) => (
          <OpcionGrande key={t.id} tipo="radio" name={`${nombre}-tipo`} marcada={r.tipo === t.id} alCambiar={() => elegirTipo(t.id)} titulo={t.titulo} detalle={t.detalle} icono={ICONOS[t.id]} />
        ))}
      </div>
    );
  } else if (paso === 2) {
    titulo = "¿Qué jugás?";
    ayuda = "Marcá todo lo que corresponda.";
    contenido = (
      <>
        <div role="group" aria-label={titulo} className="flex flex-col gap-2.5">
          {JUEGOS.map((j) => (
            <OpcionGrande key={j.id} tipo="checkbox" name={`${nombre}-juegos`} marcada={r.juegos.includes(j.id)} alCambiar={() => cambiar({ juegos: alternar(r.juegos, j.id) })} titulo={j.etiqueta} detalle={j.detalle} />
          ))}
        </div>
        <Campo etiqueta="¿Algún juego en particular?">
          {(id) => <input id={id} value={r.juegoEnParticular} onChange={(e) => cambiar({ juegoEnParticular: e.target.value })} maxLength={80} placeholder="Por ejemplo, Warzone" className={cn(CAMPO, "h-12")} />}
        </Campo>
      </>
    );
  } else if (paso === 3 && r.tipo) {
    const datos3 = PASO_3[r.tipo];
    titulo = datos3.pregunta;
    ayuda = datos3.ayuda;
    contenido = datos3.grupos.map((g) => (
      <Grupo key={g.id} titulo={g.titulo} enFila>
        {g.opciones.map((o) => {
          const elegidas = r.elecciones[g.id] ?? [];
          return (
            <Pastilla
              key={o.id}
              tipo={g.varias ? "checkbox" : "radio"}
              name={`${nombre}-${g.id}`}
              marcada={elegidas.includes(o.id)}
              alCambiar={() => cambiar({ elecciones: { ...r.elecciones, [g.id]: g.varias ? alternar(elegidas, o.id) : [o.id] } })}
              titulo={o.etiqueta}
            />
          );
        })}
      </Grupo>
    ));
  } else if (paso === 4) {
    titulo = "¿Cuánto querés invertir?";
    ayuda = contexto.rangos && tipo?.enPlural ? `Los rangos salen de ${tipo.enPlural} que tenemos hoy.` : "Con un número aproximado alcanza.";
    contenido = (
      <>
        {cargando ? (
          <p className="text-sm text-muted-foreground">Cargando los rangos de precio</p>
        ) : contexto.rangos ? (
          <div role="radiogroup" aria-label="Presupuesto" className="flex flex-col gap-2.5">
            {contexto.rangos.map((x) => (
              <OpcionGrande key={x.id} tipo="radio" name={`${nombre}-rango`} marcada={r.rango === x.id} alCambiar={() => cambiar({ rango: x.id })} titulo={x.etiqueta} />
            ))}
          </div>
        ) : (
          <Campo etiqueta="Tu presupuesto">
            {(id) => (
              <input
                id={id}
                value={r.presupuestoLibre}
                onChange={(e) => cambiar({ presupuestoLibre: e.target.value })}
                inputMode="numeric"
                maxLength={30}
                placeholder="Por ejemplo, $ 1.500.000"
                className={cn(CAMPO, "h-12")}
              />
            )}
          </Campo>
        )}
        {contexto.medios.length > 1 && (
          <Grupo titulo="¿Cómo pensás pagar?" enFila>
            {contexto.medios.map((m) => (
              <Pastilla key={m.id} tipo="radio" name={`${nombre}-pago`} marcada={r.pago === m.id} alCambiar={() => cambiar({ pago: m.id })} titulo={nombreCortoDeMedio(m)} />
            ))}
          </Grupo>
        )}
        <Campo etiqueta="¿Algo más que tengamos que saber?">
          {(id) => (
            <textarea
              id={id}
              value={r.algoMas}
              onChange={(e) => cambiar({ algoMas: e.target.value })}
              maxLength={300}
              rows={3}
              placeholder="Por ejemplo, la uso también para estudiar"
              className={cn(CAMPO, "resize-none py-3")}
            />
          )}
        </Campo>
      </>
    );
  } else if (paso === RESUMEN) {
    titulo = "Tu consulta está lista";
    ayuda = "Revisala y mandala. Si querés cambiar algo, tocá Cambiar.";
    const filas = filasDelResumen(r, contexto);
    contenido = (
      <div className={cn("grid gap-5", conLado && "md:grid-cols-[minmax(0,1fr)_320px] md:gap-7")}>
        <div className="flex flex-col gap-4">
          <dl className="flex flex-col overflow-hidden rounded-2xl border border-border">
            {filas.map((f) => (
              <div key={f.etiqueta} className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-baseline gap-3 border-t border-border px-3.5 py-3 first:border-t-0 sm:grid-cols-[112px_minmax(0,1fr)_auto] sm:px-4">
                <dt className="text-sm text-muted-foreground">{f.etiqueta}</dt>
                <dd className="text-[15px] font-semibold leading-snug">{f.valor}</dd>
                <button type="button" onClick={() => setPaso(f.paso)} className="text-[13px] underline underline-offset-2 hover:no-underline" aria-label={`Cambiar ${f.etiqueta.toLowerCase()}`}>
                  Cambiar
                </button>
              </div>
            ))}
          </dl>
          <label className={cn("flex cursor-pointer items-center gap-3 text-[15px] leading-snug", ENFOQUE)}>
            <input type="checkbox" checked={r.llamada} onChange={() => cambiar({ llamada: !r.llamada })} className="sr-only" />
            <span
              aria-hidden
              className={cn(
                "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border-[1.5px]",
                r.llamada ? "border-foreground bg-foreground text-background" : "border-input",
              )}
            >
              {r.llamada && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
            </span>
            Prefiero que me llamen por teléfono o videollamada
          </label>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Se abre WhatsApp con tu consulta ya escrita.{legales.horario ? ` Te respondemos ${enMinuscula(legales.horario)}.` : ""}
          </p>
        </div>
        {conLado && (
          <aside aria-label="Mientras te respondemos" className="flex flex-col gap-3">
            <p className="font-display text-[13px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Mientras te respondemos</p>
            {cercanos.length > 0 ? (
              <>
                <p className="-mt-1 text-[13px] text-muted-foreground">{tipo?.enPlural ? `Mirá ${tipo.enPlural} que tenemos ${rango && rango.id !== SIN_DEFINIR ? "cerca de tu presupuesto" : "hoy"}.` : "Mirá lo que tenemos."}</p>
                <ul className="flex flex-col gap-2.5">
                  {cercanos.map((p) => (
                    <ProductoCercano key={p.id} producto={p} />
                  ))}
                </ul>
              </>
            ) : (
              <Link to="/arma-tu-pc" onClick={cerrarAsesoramiento} className="flex items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3.5 transition-colors hover:border-input">
                <span className="flex items-center gap-3">
                  <Cpu className="h-6 w-6 shrink-0 text-primary" aria-hidden />
                  <span className="flex flex-col">
                    <span className="text-[15px] font-bold">Probá Armá tu PC</span>
                    <span className="text-[13px] text-muted-foreground">Elegí pieza por pieza y te mostramos solo las compatibles.</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
              </Link>
            )}
          </aside>
        )}
      </div>
    );
  }

  return (
    // Un punto arriba del velo: el contenido se monta antes que el velo y, con el mismo z-index, quedaría tapado.
    <Dialogo.Content
      aria-describedby={undefined}
      className={cn(
        "fixed z-[51] flex flex-col bg-card text-foreground shadow-[0_24px_64px_rgba(0,0,0,0.3)] focus:outline-none data-[state=open]:animate-in data-[state=open]:duration-300",
        celular
          ? "inset-x-0 bottom-0 top-7 rounded-t-2xl data-[state=open]:slide-in-from-bottom"
          : cn(
              "inset-0 m-auto h-fit max-h-[min(820px,calc(100dvh-48px))] rounded-2xl data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
              conLado ? "w-[min(1000px,calc(100vw-48px))]" : "w-[min(720px,calc(100vw-48px))]",
            ),
      )}
    >
      {celular && <span aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-input" />}
      <div className="flex items-start justify-between gap-3 px-[18px] pt-3 md:px-6 md:pt-5">
        <div className="flex flex-col gap-1.5">
          <Dialogo.Title className="flex items-center gap-2 font-display text-[13px] font-bold uppercase leading-none tracking-[0.1em]">
            <Gamepad2 className="h-[18px] w-[18px]" aria-hidden />
            Te ayudamos a elegir
          </Dialogo.Title>
          <p className="text-[13px] text-muted-foreground">{paso <= PASOS ? `Paso ${paso} de ${PASOS}` : "Listo para enviar"}</p>
        </div>
        <Dialogo.Close className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border hover:bg-secondary" aria-label="Cerrar">
          <X className="h-5 w-5" aria-hidden />
        </Dialogo.Close>
      </div>
      <div aria-hidden className="grid grid-cols-4 gap-1.5 px-[18px] pt-3 md:px-6 md:pt-3.5">
        {Array.from({ length: PASOS }, (_, i) => (
          <span key={i} className={cn("h-1 rounded-full", i < paso ? "bg-foreground" : "bg-border")} />
        ))}
      </div>

      <div ref={cuerpo} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-[18px] pb-5 pt-[18px] md:gap-[18px] md:px-6 md:pb-6 md:pt-5">
        <div className="flex flex-col gap-2">
          <h3 ref={pregunta} tabIndex={-1} className="font-display text-[30px] font-bold uppercase leading-none focus:outline-none md:text-[34px]">
            {titulo}
          </h3>
          <p className="text-[15px] leading-relaxed text-muted-foreground">{ayuda}</p>
        </div>
        {contenido}
      </div>

      <div className="flex gap-2.5 border-t border-border px-[18px] pb-[max(18px,env(safe-area-inset-bottom))] pt-3 md:px-6 md:pb-[18px] md:pt-3.5">
        {paso > 1 && (
          <button
            type="button"
            onClick={() => setPaso(paso - 1)}
            className="flex h-12 min-w-[108px] items-center justify-center gap-1.5 rounded-xl border border-foreground px-4 text-[15px] font-bold hover:bg-secondary"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
            Atrás
          </button>
        )}
        {paso < RESUMEN ? (
          <button
            type="button"
            disabled={paso === 1 && !r.tipo}
            onClick={() => setPaso(paso + 1)}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[15px] font-bold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {paso === PASOS ? "Revisar la consulta" : "Siguiente"}
            <ArrowRight className="h-[18px] w-[18px]" aria-hidden />
          </button>
        ) : (
          <a
            href={enlaceConMensaje(enlace, mensaje)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => medirConsultaDeAsesoramiento(r.tipo)}
            className="flex h-12 flex-1 items-center justify-center gap-2.5 rounded-xl bg-success px-4 text-base font-bold text-success-foreground hover:bg-success/90"
          >
            <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] shrink-0 fill-current" aria-hidden>
              <path d={TRAZO_DE_WHATSAPP} />
            </svg>
            Enviar por WhatsApp
          </a>
        )}
      </div>
    </Dialogo.Content>
  );
}

/**
 * El asesoramiento gamer (maquetas elegidas por Nico el 15/12/2026): cuatro preguntas (qué busca, qué juega, cómo
 * quiere jugar y presupuesto), un resumen para revisar y el botón que abre WhatsApp con la consulta ya escrita. En la
 * compu es una ventana centrada; en el celular sube desde abajo. Se cierra con la X, con Escape, tocando afuera o al
 * cambiar de página. Va una sola vez en la tienda y lo abren los botones "Te ayudamos a elegir".
 */
export function AsesoramientoGamer() {
  const pedido = useAsesoramiento();
  const enlace = useEnlaceDeLaTienda();
  const { pathname } = useLocation();

  useEffect(() => {
    cerrarAsesoramiento();
  }, [pathname]);

  return (
    <Dialogo.Root open={pedido !== null && enlace !== null} onOpenChange={(abierto) => !abierto && cerrarAsesoramiento()}>
      <Dialogo.Portal>
        <Dialogo.Overlay className="fixed inset-0 z-50 bg-foreground/45 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        {pedido && enlace && <Asistente key={pedido.vez} pedido={pedido} enlace={enlace} />}
      </Dialogo.Portal>
    </Dialogo.Root>
  );
}
