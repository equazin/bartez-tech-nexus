import { Fragment, useEffect, useState, type DependencyList } from "react";
import { Tienda } from "@/components/tienda/Tienda";
import { AccesosDeLaPortada, BloqueDeCategoria, ParDeCategorias, SeccionDelInicioVista, esSeccionDeCategoria } from "@/components/tienda/SeccionesDelInicio";
import { OpinionesDeLaTiendaInicio } from "@/components/tienda/opiniones/OpinionesDeLaTiendaInicio";
import { RegalosPorPresupuesto } from "@/components/tienda/Fiestas";
import { fotosPorCategoria, listarCategorias } from "@/lib/tienda/catalogo";
import { recordarSecciones, seccionesConocidas, sonIguales } from "@/lib/tienda/datosDelInicio";
import { useEsCelular } from "@/lib/tienda/pantalla";
import { SECCIONES_POR_DEFECTO, listarSeccionesDelInicio, type SeccionDelInicio } from "@/lib/tienda/seccionesInicio";
import { usarSeo } from "@/lib/tienda/seo";

/** Sin secciones cargadas en el panel, el inicio de siempre. */
const conLasPorDefecto = (lista: SeccionDelInicio[]): SeccionDelInicio[] => (lista.length > 0 ? lista : SECCIONES_POR_DEFECTO);

function useCarga<T>(cargar: () => Promise<T>, dependencias: DependencyList): T | null {
  const [valor, setValor] = useState<T | null>(null);
  useEffect(() => {
    let cancelado = false;
    cargar()
      .then((v) => {
        if (!cancelado) setValor(v);
      })
      .catch(() => {
        if (!cancelado) setValor(null);
      });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencias);
  return valor;
}

/** El inicio: las secciones activas del panel, en su orden. Sin secciones cargadas, el inicio de siempre. */
export default function Inicio() {
  usarSeo("Notebooks, gaming, monitores, periféricos y componentes", "Tecnología para trabajar, crear y jugar, con envío a domicilio y precios finales con IVA incluido.");

  const raices = useCarga(() => listarCategorias(), []);
  const fotos = useCarga(() => fotosPorCategoria(), []);
  // Abierto por el inicio, las secciones ya vienen escritas en la página: se dibujan sin esperar a la base.
  const [secciones, setSecciones] = useState<SeccionDelInicio[] | null>(() => {
    const conocidas = seccionesConocidas();
    return conocidas ? conLasPorDefecto(conocidas) : null;
  });

  useEffect(() => {
    const cargar = () =>
      listarSeccionesDelInicio()
        .then((lista) => {
          recordarSecciones(lista);
          const nuevas = conLasPorDefecto(lista);
          // Si son las que ya están dibujadas, quedan como están: las secciones no vuelven a pedir sus productos.
          setSecciones((actual) => (actual && sonIguales(actual, nuevas) ? actual : nuevas));
        })
        .catch(() => setSecciones((actual) => actual ?? SECCIONES_POR_DEFECTO));
    cargar();
    // Al volver a la pestaña se releen: un cambio del panel se ve sin recargar.
    const alVolver = () => {
      if (document.visibilityState === "visible") cargar();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, []);

  // En el celular los accesos de la portada (monitores para jugar y componentes) van después de la sección que le
  // sigue, que como está cargado el inicio son las ofertas: así los primeros productos con precio aparecen antes.
  // Si esa fila no tiene productos no se dibuja, y los accesos quedan debajo de la portada, igual que si la portada
  // fuera la última sección. En pantalla ancha siguen dentro de la portada.
  const esCelular = useEsCelular();
  const lista = secciones ?? [];
  const indiceDeLaPortada = lista.findIndex((s) => s.tipo === "portada");
  const accesosDespuesDe = indiceDeLaPortada === -1 ? -1 : Math.min(indiceDeLaPortada + 1, lista.length - 1);
  // Las opiniones van justo antes del bloque de ayuda ("¿Dudás entre dos modelos?"), como en la maqueta que eligió
  // Nico el 14/12/2026; si el panel no tiene ese bloque, al final. Esperan a que se sepan las secciones para no
  // dibujarse al final y después saltar de lugar (y pedir las opiniones dos veces).
  const indiceDeLaAyuda = lista.findIndex((s) => s.tipo === "ayuda");
  const opinionesAlFinal = secciones !== null && indiceDeLaAyuda === -1;
  // Los bloques de categoría (maquetas 1 y 2, elegidas por Nico el 14/12/2026). En la compu van de a dos, en el orden
  // del panel y en el lugar del primero de cada par: para cambiar las parejas alcanza con cambiar el orden en el panel.
  // En el celular cada uno queda en su lugar, compacto.
  const deCategoria = lista.filter(esSeccionDeCategoria);
  const pares = new Map<string, SeccionDelInicio[]>();
  for (let i = 0; i < deCategoria.length; i += 2) pares.set(deCategoria[i].id, deCategoria.slice(i, i + 2));
  const bloque = (s: SeccionDelInicio) => {
    if (!esSeccionDeCategoria(s)) return <SeccionDelInicioVista seccion={s} raices={raices} fotos={fotos} accesosAparte={esCelular} />;
    if (esCelular) return <BloqueDeCategoria seccion={s} raices={raices} />;
    const par = pares.get(s.id);
    return par ? <ParDeCategorias secciones={par} raices={raices} /> : null;
  };

  return (
    <Tienda>
      <div className="flex flex-col gap-14 pb-4">
        {lista.map((s, indice) => (
          <Fragment key={s.id}>
            {indice === indiceDeLaAyuda && <OpinionesDeLaTiendaInicio />}
            {bloque(s)}
            {/* En las fiestas, los regalos por presupuesto van debajo de la portada; fuera de fechas no dibuja nada. */}
            {s.tipo === "portada" && <RegalosPorPresupuesto />}
            {esCelular && indice === accesosDespuesDe && <AccesosDeLaPortada raices={raices} fotos={fotos} aparte />}
          </Fragment>
        ))}
        {/* Fuera de las secciones del panel: aparece sola cuando la tienda tiene opiniones suficientes. */}
        {opinionesAlFinal && <OpinionesDeLaTiendaInicio />}
      </div>
    </Tienda>
  );
}
