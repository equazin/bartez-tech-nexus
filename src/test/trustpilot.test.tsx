import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EnTrustpilot } from "@/components/tienda/opiniones/EnTrustpilot";
import { OPINAR_EN_TRUSTPILOT, PERFIL_EN_TRUSTPILOT } from "@/lib/tienda/trustpilot";

describe("Trustpilot", () => {
  it("los enlaces van a la página de Teqo en Trustpilot", () => {
    expect(PERFIL_EN_TRUSTPILOT).toBe("https://www.trustpilot.com/review/teqo.com.ar");
    expect(OPINAR_EN_TRUSTPILOT).toBe("https://www.trustpilot.com/evaluate/teqo.com.ar");
  });

  it("en /opiniones solo ofrece ver las opiniones, en otra pestaña", () => {
    const html = renderToStaticMarkup(<EnTrustpilot />);
    expect(html).toContain(`href="${PERFIL_EN_TRUSTPILOT}"`);
    expect(html).not.toContain(OPINAR_EN_TRUSTPILOT);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("después de opinar invita a opinar en Trustpilot, sin signos de exclamación", () => {
    const html = renderToStaticMarkup(<EnTrustpilot invitar />);
    expect(html).toContain(`href="${OPINAR_EN_TRUSTPILOT}"`);
    expect(html).toContain("Opinar en Trustpilot");
    expect(html).not.toContain("!");
  });
});
