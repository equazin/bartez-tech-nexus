import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import type { CategoriaPublica, ProductoPublico } from "@/lib/tienda/catalogo";
import { SIN_FILTROS, aplicarFiltros, cantidadDeFiltros, escribirSeleccion, estaRebajado, leerSeleccion, quedanPocas } from "@/lib/tienda/filtros";
import { palabrasBuscadas, resumirBusqueda, trozosResaltados } from "@/lib/tienda/sugerenciasDeBusqueda";
import { rutaDeResultados } from "@/components/tienda/PanelDeBusqueda";

let siguienteId = 1;
const producto = (datos: Partial<ProductoPublico>): ProductoPublico =>
  ({
    id: siguienteId++,
    slug: "p",
    nombre: "Producto",
    marca: null,
    categoria_id: null,
    categoria_slug: null,
    categoria_nombre: null,
    hay_stock: true,
    pocas_unidades: false,
    precio_final_ars: 100000,
    precio_lista_ars: null,
    precios_por_medio: null,
    imagen: null,
    imagenes: [],
    ...datos,
  }) as ProductoPublico;

describe("filtros rápidos del listado", () => {
  const rebajado = producto({ precio_lista_ars: 120000 });
  const ultimas = producto({ pocas_unidades: true });
  const sinStock = producto({ hay_stock: false, pocas_unidades: true });
  const comun = producto({});

  it("reconoce lo rebajado y las últimas unidades con stock", () => {
    expect(estaRebajado(rebajado)).toBe(true);
    expect(estaRebajado(comun)).toBe(false);
    expect(quedanPocas(ultimas)).toBe(true);
    expect(quedanPocas(sinStock)).toBe(false);
  });

  it("filtra y se guarda en la dirección sin tocar la búsqueda", () => {
    const lista = [rebajado, ultimas, sinStock, comun];
    expect(aplicarFiltros(lista, { ...SIN_FILTROS, soloOferta: true })).toEqual([rebajado]);
    expect(aplicarFiltros(lista, { ...SIN_FILTROS, soloUltimas: true })).toEqual([ultimas]);

    const url = escribirSeleccion(new URLSearchParams("q=monitor&oferta=1"), { ...SIN_FILTROS, soloUltimas: true });
    expect(url.get("q")).toBe("monitor");
    expect(url.get("oferta")).toBeNull();
    expect(url.get("ultimas")).toBe("1");
    const leida = leerSeleccion(url);
    expect(leida.soloUltimas).toBe(true);
    expect(leida.soloOferta).toBe(false);
    expect(cantidadDeFiltros(leida)).toBe(1);
  });
});

describe("sugerencias del buscador", () => {
  const notebooks: CategoriaPublica = { id: 10, slug: "notebooks", nombre: "Notebooks", hijas: [], cantidad: 2 } as unknown as CategoriaPublica;
  const resultados = [
    producto({ marca: "AOC", categoria_id: 1, categoria_slug: "monitores-para-jugar", categoria_nombre: "Monitores para jugar" }),
    producto({ marca: "Gigabyte", categoria_id: 1, categoria_slug: "monitores-para-jugar", categoria_nombre: "Monitores para jugar" }),
    producto({ marca: "Gigabyte", categoria_id: 2, categoria_slug: "monitores-curvos", categoria_nombre: "Monitores curvos" }),
    producto({ marca: "MSI", categoria_id: 10, categoria_slug: "notebooks", categoria_nombre: "Notebooks" }),
    producto({ marca: "Gigabyte", categoria_id: 1, categoria_slug: "monitores-para-jugar", categoria_nombre: "Monitores para jugar" }),
    producto({ marca: "AOC", categoria_id: 1, categoria_slug: "monitores-para-jugar", categoria_nombre: "Monitores para jugar" }),
  ];

  it("resume productos, total, categorías y marcas por cantidad", () => {
    const resumen = resumirBusqueda(resultados);
    expect(resumen.total).toBe(6);
    expect(resumen.productos).toHaveLength(5);
    expect(resumen.categorias[0]).toEqual({ nombre: "Monitores para jugar", slug: "monitores-para-jugar", cantidad: 4 });
    expect(resumen.categorias).toHaveLength(3);
    expect(resumen.marcas.map((m) => `${m.nombre} ${m.cantidad}`)).toEqual(["Gigabyte 3", "AOC 2", "MSI 1"]);
  });

  it("con una categoría elegida cuenta solo lo de esa categoría", () => {
    const resumen = resumirBusqueda(resultados, notebooks);
    expect(resumen.total).toBe(1);
    expect(resumen.marcas).toEqual([{ nombre: "MSI", slug: "", cantidad: 1 }]);
  });

  it("resalta las palabras buscadas sin importar mayúsculas y sin romper con símbolos", () => {
    expect(palabrasBuscadas("Monitor  gamer m")).toEqual(["monitor", "gamer"]);
    const trozos = trozosResaltados("Monitor gamer AOC de 27 pulgadas", ["monitor", "gamer"]);
    expect(trozos.filter((t) => t.coincide).map((t) => t.texto)).toEqual(["Monitor", "gamer"]);
    expect(trozos.map((t) => t.texto).join("")).toBe("Monitor gamer AOC de 27 pulgadas");
    expect(trozosResaltados("Cable USB-C (1 m)", ["(1"]).map((t) => t.texto).join("")).toBe("Cable USB-C (1 m)");
  });

  it("arma la dirección de resultados con la categoría y la marca", () => {
    expect(rutaDeResultados("monitor gamer", "")).toBe("/buscar?q=monitor+gamer");
    expect(rutaDeResultados("monitor", "monitores", "AOC")).toBe("/buscar?q=monitor&en=monitores&marca=AOC");
  });
});
