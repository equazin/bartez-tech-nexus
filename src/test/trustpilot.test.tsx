import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pedirOpinionHTML } from "../../api/_shared/plantillas";
import { EnTrustpilot } from "@/components/tienda/opiniones/EnTrustpilot";
import { TrustBox } from "@/components/tienda/opiniones/TrustBox";
import { OPINAR_EN_TRUSTPILOT, PERFIL_EN_TRUSTPILOT, TRUSTBOX, trustBoxListo } from "@/lib/tienda/trustpilot";

describe("Trustpilot", () => {
  it("los enlaces van a la página de Teqo en Trustpilot", () => {
    expect(PERFIL_EN_TRUSTPILOT).toBe("https://www.trustpilot.com/review/teqo.com.ar");
    expect(OPINAR_EN_TRUSTPILOT).toBe("https://www.trustpilot.com/evaluate/teqo.com.ar");
  });

  it("la invitación lleva a opinar en Trustpilot, en otra pestaña y sin signos de exclamación", () => {
    const html = renderToStaticMarkup(<EnTrustpilot />);
    expect(html).toContain(`href="${OPINAR_EN_TRUSTPILOT}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("!");
  });

  it("el widget necesita el negocio y la plantilla del panel de Trustpilot", () => {
    expect(trustBoxListo({ negocio: null, plantilla: null, alto: "240px" })).toBe(false);
    expect(trustBoxListo({ negocio: "abc", plantilla: " ", alto: "240px" })).toBe(false);
    expect(trustBoxListo({ negocio: "abc", plantilla: "def", alto: "240px" })).toBe(true);
  });

  it("sin permiso de cookies no se dibuja el widget: queda el enlace a Trustpilot", () => {
    const html = renderToStaticMarkup(<TrustBox configuracion={{ negocio: "abc", plantilla: "def", alto: "240px" }} />);
    expect(html).not.toContain("trustpilot-widget");
    expect(html).toContain(`href="${PERFIL_EN_TRUSTPILOT}"`);
    expect(renderToStaticMarkup(<TrustBox configuracion={TRUSTBOX} sinPermiso="nada" />)).toBe("");
  });

  it("con permiso de cookies se dibuja el widget con los datos del panel de Trustpilot", () => {
    window.localStorage.setItem("teqo:cookies", "si");
    try {
      const html = renderToStaticMarkup(<TrustBox configuracion={{ negocio: "negocio-1", plantilla: "plantilla-1", alto: "300px" }} />);
      expect(html).toContain("trustpilot-widget");
      expect(html).toContain('data-businessunit-id="negocio-1"');
      expect(html).toContain('data-template-id="plantilla-1"');
      expect(html).toContain('data-style-height="300px"');
      expect(html).toContain('data-locale="es-ES"');
    } finally {
      window.localStorage.removeItem("teqo:cookies");
    }
  });

  it("el mail de los 10 días invita a Trustpilot y deja darse de baja", () => {
    const html = pedirOpinionHTML({ nombre: "Martín", numero: "ORD-0017", enlaceParaFrenar: "https://teqo.com.ar/opinar?t=abc&frenar=1" });
    expect(html).toContain(`href="${OPINAR_EN_TRUSTPILOT}"`);
    expect(html).toContain("Opinar en Trustpilot");
    expect(html).toContain("frenar=1");
    expect(html).toContain("ORD-0017");
    expect(html).not.toContain("/opinar?t=abc&amp;tienda=");
  });
});
