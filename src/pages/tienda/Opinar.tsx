import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tienda } from "@/components/tienda/Tienda";
import { NoEncontrado } from "@/components/tienda/NoEncontrado";
import { FotoDeProducto } from "@/components/tienda/FotoDeProducto";
import { EnTrustpilot } from "@/components/tienda/opiniones/EnTrustpilot";
import { imagenPrincipal } from "@/lib/tienda/catalogo";
import {
  ErrorAlOpinar,
  dejarDePedirOpiniones,
  leerFormularioDeOpinion,
  mandarOpiniones,
  tomarTokenDeOpinion,
  type FirmaDeLaOpinion,
  type FormularioDeOpinion,
  type OpinionesMandadas,
  type OpinionesParaMandar,
} from "@/lib/tienda/opinar";
import { usarNoIndexar, usarSeo } from "@/lib/tienda/seo";
import { cn } from "@/lib/utils";

/**
 * El formulario para opinar sobre una compra, desde el enlace del mail que sale a los 10 días de entregada. No pide
 * cuenta: el token del enlace alcanza. Las opiniones quedan para revisar y se publican cuando el panel las aprueba.
 */

const MAXIMO_DEL_TEXTO = 2000;
const MAXIMO_DEL_TITULO = 80;
/** El contador aparece cerca del límite: antes no hace falta. */
const CONTADOR_DESDE = 1800;
const TEXTO_DE_LAS_ESTRELLAS = ["", "Malo", "Regular", "Bueno", "Muy bueno", "Excelente"] as const;
const FALTAN_ESTRELLAS = "Elegí las estrellas";
const CLAVE_DE_LA_TIENDA = "opinion-tienda";
const claveDelProducto = (id: number) => `opinion-producto-${id}`;
const formatoDeLaEntrega = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

const ANCHO = "mx-auto w-full max-w-[640px] px-4";
const TARJETA = "flex scroll-mt-24 flex-col gap-3 rounded-2xl border border-border bg-card p-[18px] md:p-6";
const CAMPO =
  "flex w-full rounded-xl border border-input bg-card px-3.5 py-3 text-base placeholder:text-muted-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[15px]";
const CAJA_DE_ERROR = "rounded-xl bg-error-fondo p-3 text-sm text-danger";

interface OpinionDeLaTienda {
  estrellas: number | null;
  texto: string;
}

interface OpinionDeProducto {
  estrellas: number | null;
  titulo: string;
  texto: string;
}

const SIN_OPINION: OpinionDeProducto = { estrellas: null, titulo: "", texto: "" };

type Carga =
  | { tipo: "cargando" }
  | { tipo: "no_existe" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "listo"; formulario: FormularioDeOpinion };

/** Las estrellas que vienen en la dirección (las que se tocaron en el mail): de 1 a 5, si no, ninguna. */
function estrellasDe(valor: string | null): number | null {
  if (valor === null) return null;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

function fechaDeEntrega(iso: string | null): string | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : formatoDeLaEntrega.format(fecha);
}

const conTexto = <K extends string>(clave: K, valor: string): Partial<Record<K, string>> =>
  valor.trim() ? ({ [clave]: valor.trim() } as Partial<Record<K, string>>) : {};

/** Lleva a la tarjeta que tiene el error y pone el foco en sus estrellas, para elegirlas sin buscarlas. */
function llevarA(clave: string) {
  const tarjeta = document.getElementById(clave);
  tarjeta?.querySelector<HTMLButtonElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
  tarjeta?.scrollIntoView({ behavior: "smooth", block: "center" });
}

/** Cinco estrellas para elegir, como un grupo de opciones: con el teclado se mueven con las flechas. */
function ElegirEstrellas({
  id,
  valor,
  onCambiar,
  etiqueta,
  error,
}: {
  id: string;
  valor: number | null;
  onCambiar: (n: number) => void;
  etiqueta: string;
  error?: string;
}) {
  const botones = useRef<Array<HTMLButtonElement | null>>([]);
  const idDelError = `${id}-error`;

  function alTeclear(evento: KeyboardEvent<HTMLDivElement>) {
    // Sin estrellas elegidas, las flechas parten de la que tiene el foco (la primera), como en un grupo de opciones:
    // la flecha a la derecha elige la segunda en vez de quedarse en la misma.
    const enFoco = botones.current.findIndex((boton) => boton !== null && boton === document.activeElement) + 1;
    const actual = valor ?? enFoco;
    const siguiente =
      evento.key === "ArrowRight" || evento.key === "ArrowUp"
        ? Math.min(5, actual + 1)
        : evento.key === "ArrowLeft" || evento.key === "ArrowDown"
          ? Math.max(1, actual - 1)
          : evento.key === "Home"
            ? 1
            : evento.key === "End"
              ? 5
              : null;
    if (siguiente === null) return;
    evento.preventDefault();
    onCambiar(siguiente);
    botones.current[siguiente - 1]?.focus();
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-0.5">
        <div role="radiogroup" aria-label={etiqueta} aria-describedby={error ? idDelError : undefined} onKeyDown={alTeclear} className="flex">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              ref={(boton) => {
                botones.current[n - 1] = boton;
              }}
              type="button"
              role="radio"
              aria-checked={valor === n}
              aria-label={n === 1 ? "1 estrella" : `${n} estrellas`}
              // Una sola estrella entra en el recorrido con Tab: la elegida, o la primera si todavía no hay ninguna.
              tabIndex={valor === n || (valor === null && n === 1) ? 0 : -1}
              onClick={() => onCambiar(n)}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-xl text-[34px] leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                valor !== null && n <= valor ? "text-foreground" : "text-muted-foreground/40 hover:text-muted-foreground",
              )}
            >
              <span aria-hidden="true">★</span>
            </button>
          ))}
        </div>
        {valor !== null && (
          <span className="ml-2 text-sm font-bold" aria-hidden="true">
            {TEXTO_DE_LAS_ESTRELLAS[valor]}
          </span>
        )}
      </div>
      {error && (
        <p id={idDelError} className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Opcional({ children }: { children: ReactNode }) {
  return (
    <span className="block text-sm font-bold">
      {children} <span className="font-normal text-muted-foreground">(opcional)</span>
    </span>
  );
}

function AreaDeTexto({ etiqueta, valor, onCambiar, placeholder, filas }: { etiqueta: string; valor: string; onCambiar: (texto: string) => void; placeholder: string; filas: number }) {
  return (
    <div className="space-y-1">
      <label className="block space-y-1.5">
        <Opcional>{etiqueta}</Opcional>
        <textarea value={valor} onChange={(e) => onCambiar(e.target.value)} maxLength={MAXIMO_DEL_TEXTO} rows={filas} placeholder={placeholder} className={CAMPO} />
      </label>
      {/* Fuera de la etiqueta: el contador no forma parte del nombre del campo. */}
      {valor.length > CONTADOR_DESDE && (
        <p className="text-right text-xs tabular-nums text-muted-foreground">
          {valor.length} de {MAXIMO_DEL_TEXTO}
        </p>
      )}
    </div>
  );
}

function TarjetaDeLaTienda({ ya, opinion, onCambiar, error }: { ya: boolean; opinion: OpinionDeLaTienda; onCambiar: (cambio: Partial<OpinionDeLaTienda>) => void; error?: string }) {
  return (
    <section id={CLAVE_DE_LA_TIENDA} aria-labelledby="titulo-tienda" className={TARJETA}>
      <div>
        <h2 id="titulo-tienda" className="text-[17px] font-bold leading-snug">
          La tienda
        </h2>
        <p className="text-[13px] text-muted-foreground">Cómo te atendimos y cómo te llegó la compra.</p>
      </div>
      {ya ? (
        <p className="text-sm text-muted-foreground">Ya nos dejaste tu opinión sobre la tienda.</p>
      ) : (
        <>
          <ElegirEstrellas
            id={`${CLAVE_DE_LA_TIENDA}-estrellas`}
            valor={opinion.estrellas}
            onCambiar={(estrellas) => onCambiar({ estrellas })}
            etiqueta="Calificación de la tienda"
            error={error}
          />
          <AreaDeTexto etiqueta="Contanos más" valor={opinion.texto} onCambiar={(texto) => onCambiar({ texto })} placeholder="La atención, el embalaje, el envío" filas={3} />
        </>
      )}
    </section>
  );
}

function TarjetaDeProducto({
  producto,
  opinion,
  onCambiar,
  error,
}: {
  producto: FormularioDeOpinion["productos"][number];
  opinion: OpinionDeProducto;
  onCambiar: (cambio: Partial<OpinionDeProducto>) => void;
  error?: string;
}) {
  const foto = imagenPrincipal({ imagenes: [], imagen: producto.imagen });
  const idDelTitulo = `titulo-producto-${producto.id}`;
  return (
    <section id={claveDelProducto(producto.id)} aria-labelledby={idDelTitulo} className={TARJETA}>
      <div className="flex items-center gap-3">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-placa-foto">
          {foto && <FotoDeProducto src={foto} loading="lazy" className="max-h-[52px] max-w-[52px] object-contain mix-blend-multiply" />}
        </div>
        <h2 id={idDelTitulo} className="text-[15px] font-bold leading-snug">
          {producto.nombre}
        </h2>
      </div>
      {producto.ya ? (
        <p className="text-sm text-muted-foreground">Ya opinaste sobre este producto.</p>
      ) : (
        <>
          <ElegirEstrellas
            id={`${claveDelProducto(producto.id)}-estrellas`}
            valor={opinion.estrellas}
            onCambiar={(estrellas) => onCambiar({ estrellas })}
            etiqueta={`Calificación de ${producto.nombre}`}
            error={error}
          />
          <label className="block space-y-1.5">
            <Opcional>Título</Opcional>
            <Input
              value={opinion.titulo}
              onChange={(e) => onCambiar({ titulo: e.target.value })}
              maxLength={MAXIMO_DEL_TITULO}
              placeholder="En pocas palabras"
              className="h-12 text-base md:text-[15px]"
            />
          </label>
          <AreaDeTexto
            etiqueta="Tu opinión del producto"
            valor={opinion.texto}
            onCambiar={(texto) => onCambiar({ texto })}
            placeholder="Qué te gustó, qué no, para qué lo usás"
            filas={4}
          />
        </>
      )}
    </section>
  );
}

function ElegirFirma({ firmas, valor, onCambiar }: { firmas: FormularioDeOpinion["firmas"]; valor: FirmaDeLaOpinion; onCambiar: (firma: FirmaDeLaOpinion) => void }) {
  const opciones: Array<{ id: FirmaDeLaOpinion; nombre: string; detalle: string }> = [
    ...(firmas.conNombre ? [{ id: "nombre" as const, nombre: firmas.conNombre, detalle: "(nombre e inicial)" }] : []),
    { id: "anonima", nombre: firmas.sinNombre, detalle: "(sin nombre)" },
  ];
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-1.5 text-sm font-bold">Cómo querés que aparezca tu nombre</legend>
      {opciones.map((opcion) => (
        <label
          key={opcion.id}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors",
            valor === opcion.id ? "border-foreground bg-secondary" : "border-border bg-card hover:bg-secondary",
          )}
        >
          <input type="radio" name="firma" value={opcion.id} checked={valor === opcion.id} onChange={() => onCambiar(opcion.id)} className="h-[18px] w-[18px] shrink-0 accent-foreground" />
          <span>
            {opcion.nombre} <span className="text-[13px] text-muted-foreground">{opcion.detalle}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** El enlace "dejá de recibirlos" del mail llega con ?frenar=1: la persona lo confirma acá con un botón. */
function DejarDeRecibir({ token, yaFrenado, hayFormulario }: { token: string; yaFrenado: boolean; hayFormulario: boolean }) {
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
        {hayFormulario ? "Listo: no te vamos a pedir más opiniones. Igual podés opinar sobre esta compra abajo." : "Listo: no te vamos a pedir más opiniones."}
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

/**
 * El cierre: después de mandar, o si al abrir el enlace ya no quedaba nada por opinar. Después de mandar, el botón
 * que tenía el foco desaparece: el foco pasa al título para que un lector de pantalla diga qué pasó.
 */
function Cierre({ numero, titulo, texto, enfocar = false, children }: { numero: string; titulo: string; texto?: string; enfocar?: boolean; children?: ReactNode }) {
  const encabezado = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (enfocar) encabezado.current?.focus({ preventScroll: true });
  }, [enfocar]);
  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-8">
      {numero && <p className="font-display text-xs font-semibold uppercase tracking-[1px] text-muted-foreground">Compra {numero}</p>}
      <h1 ref={encabezado} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none md:text-[32px]">
        {titulo}
      </h1>
      {texto && <p className="text-muted-foreground">{texto}</p>}
      {children}
      <Button asChild variant="outline">
        <Link to="/">Volver a la tienda</Link>
      </Button>
    </div>
  );
}

/** Con `invitar` en false (la compra no queda para opinar) no se invita a opinar justo antes de decir que no se puede. */
function EncabezadoDelFormulario({ formulario, invitar = true }: { formulario: FormularioDeOpinion; invitar?: boolean }) {
  const entrega = fechaDeEntrega(formulario.entregadaEn);
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-[26px] font-bold leading-tight md:text-[32px]">¿Cómo te fue con tu compra?</h1>
      <p className="text-sm text-muted-foreground">
        Compra {formulario.numero}
        {entrega ? ` · la recibiste el ${entrega}` : ""}.{invitar ? " Te lleva un minuto y ayuda a quien está por comprar." : ""}
      </p>
    </div>
  );
}

function FormularioParaOpinar({ formulario, token }: { formulario: FormularioDeOpinion; token: string }) {
  const [parametros] = useSearchParams();
  const pideFrenar = parametros.get("frenar") === "1";
  // Las estrellas que se tocaron en el mail llegan ya elegidas: ?tienda=N o ?producto=ID&estrellas=N.
  const [tienda, setTienda] = useState<OpinionDeLaTienda>(() => ({
    estrellas: formulario.tienda.ya ? null : estrellasDe(parametros.get("tienda")),
    texto: "",
  }));
  const [productos, setProductos] = useState<Readonly<Record<number, OpinionDeProducto>>>(() => {
    const elegido = Number(parametros.get("producto"));
    const estrellas = estrellasDe(parametros.get("estrellas"));
    return Object.fromEntries(formulario.productos.map((p) => [p.id, { ...SIN_OPINION, estrellas: !p.ya && p.id === elegido ? estrellas : null }]));
  });
  const [firma, setFirma] = useState<FirmaDeLaOpinion>(formulario.firmas.conNombre ? "nombre" : "anonima");
  const [errores, setErrores] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<OpinionesMandadas | null>(null);

  const quedaAlgo = !formulario.tienda.ya || formulario.productos.some((p) => !p.ya);
  const hayFormulario = formulario.disponible && quedaAlgo;

  const sacarError = (clave: string) =>
    setErrores((previo) => (clave in previo ? Object.fromEntries(Object.entries(previo).filter(([c]) => c !== clave)) : previo));

  function cambiarTienda(cambio: Partial<OpinionDeLaTienda>) {
    setTienda((previo) => ({ ...previo, ...cambio }));
    if (cambio.estrellas !== undefined) sacarError(CLAVE_DE_LA_TIENDA);
  }

  function cambiarProducto(id: number, cambio: Partial<OpinionDeProducto>) {
    setProductos((previo) => ({ ...previo, [id]: { ...(previo[id] ?? SIN_OPINION), ...cambio } }));
    if (cambio.estrellas !== undefined) sacarError(claveDelProducto(id));
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    const pendientes = formulario.productos.filter((p) => !p.ya).map((p) => ({ id: p.id, opinion: productos[p.id] ?? SIN_OPINION }));
    // Lo escrito sin estrellas no se puede publicar: se avisa en esa tarjeta en vez de perderlo sin decir nada.
    const sinEstrellas = [
      ...(!formulario.tienda.ya && tienda.estrellas === null && tienda.texto.trim() ? [CLAVE_DE_LA_TIENDA] : []),
      ...pendientes.filter(({ opinion }) => opinion.estrellas === null && (opinion.titulo.trim() || opinion.texto.trim())).map(({ id }) => claveDelProducto(id)),
    ];
    if (sinEstrellas.length > 0) {
      setErrores(Object.fromEntries(sinEstrellas.map((clave) => [clave, FALTAN_ESTRELLAS])));
      setError("Elegí las estrellas donde escribiste algo, o borrá lo que escribiste.");
      llevarA(sinEstrellas[0]);
      return;
    }
    const opinionDeLaTienda = !formulario.tienda.ya && tienda.estrellas !== null ? { estrellas: tienda.estrellas, ...conTexto("texto", tienda.texto) } : null;
    const opinionesDeProductos = pendientes.flatMap(({ id, opinion }) =>
      opinion.estrellas === null ? [] : [{ producto_id: id, estrellas: opinion.estrellas, ...conTexto("titulo", opinion.titulo), ...conTexto("texto", opinion.texto) }],
    );
    if (!opinionDeLaTienda && opinionesDeProductos.length === 0) {
      setErrores({});
      setError("Tocá las estrellas de la tienda o de algún producto para mandar tu opinión.");
      return;
    }
    const datos: OpinionesParaMandar = {
      token,
      firma: formulario.firmas.conNombre ? firma : "anonima",
      ...(opinionDeLaTienda ? { tienda: opinionDeLaTienda } : {}),
      ...(opinionesDeProductos.length > 0 ? { productos: opinionesDeProductos } : {}),
    };
    setEnviando(true);
    setErrores({});
    setError(null);
    try {
      setResultado(await mandarOpiniones(datos));
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo mandar tu opinión. Probá de nuevo en un rato.");
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    return resultado.guardadas > 0 ? (
      // Trustpilot se ofrece a todos los que opinaron, sin mirar las estrellas.
      <Cierre numero={formulario.numero} titulo="Gracias por tu opinión" texto="La vamos a leer y la publicamos en unos días." enfocar>
        <EnTrustpilot invitar />
      </Cierre>
    ) : (
      <Cierre numero={formulario.numero} titulo="Ya nos dejaste tu opinión sobre esta compra. Gracias." enfocar />
    );
  }

  const freno = pideFrenar ? <DejarDeRecibir token={token} yaFrenado={formulario.frenado} hayFormulario={hayFormulario} /> : null;

  if (!formulario.disponible) {
    return (
      <div className="flex flex-col gap-6">
        {freno}
        <EncabezadoDelFormulario formulario={formulario} invitar={false} />
        <div className="space-y-4 rounded-2xl border border-border bg-secondary p-6 text-sm">
          <p>{formulario.motivo ?? "Esta compra no queda para opinar."}</p>
          <Button asChild variant="outline">
            <Link to="/">Volver a la tienda</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!quedaAlgo) {
    return (
      <div className="flex flex-col gap-6">
        {freno}
        <Cierre numero={formulario.numero} titulo="Ya nos dejaste tu opinión sobre esta compra. Gracias." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {freno}
      <EncabezadoDelFormulario formulario={formulario} />
      <form onSubmit={enviar} noValidate className="flex flex-col gap-6">
        <TarjetaDeLaTienda ya={formulario.tienda.ya} opinion={tienda} onCambiar={cambiarTienda} error={errores[CLAVE_DE_LA_TIENDA]} />
        {formulario.productos.map((producto) => (
          <TarjetaDeProducto
            key={producto.id}
            producto={producto}
            opinion={productos[producto.id] ?? SIN_OPINION}
            onCambiar={(cambio) => cambiarProducto(producto.id, cambio)}
            error={errores[claveDelProducto(producto.id)]}
          />
        ))}
        <ElegirFirma firmas={formulario.firmas} valor={formulario.firmas.conNombre ? firma : "anonima"} onCambiar={setFirma} />
        <div className="flex flex-col gap-1.5 rounded-xl bg-secondary px-4 py-3.5 text-[13px]">
          <p>Antes de publicarla la leemos. Publicamos todas, también las negativas: solo sacamos insultos, datos personales y enlaces.</p>
          <p>Opinar es voluntario y no te damos nada a cambio.</p>
        </div>
        {error && (
          <p role="alert" className={CAJA_DE_ERROR}>
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={enviando} className="h-[52px] w-full text-base">
          {enviando ? "Enviando" : "Enviar mi opinión"}
        </Button>
      </form>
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
        {carga.tipo === "listo" && <FormularioParaOpinar formulario={carga.formulario} token={token} />}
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
