/**
 * Trustpilot: las opiniones sobre Teqo en un sitio independiente, donde Teqo no elige qué se publica. Solo enlaces: la
 * tienda no carga nada de Trustpilot ni le pasa datos de nadie. Se ofrece a todos por igual, sin mirar las estrellas que
 * pusieron en la tienda: Trustpilot no permite pedirle la opinión solo a quien está conforme.
 */

/** El dominio con que está la cuenta de empresa de Teqo en Trustpilot. */
export const DOMINIO_EN_TRUSTPILOT = "teqo.com.ar";

/** La página de Teqo en Trustpilot, con todas las opiniones. */
export const PERFIL_EN_TRUSTPILOT = `https://www.trustpilot.com/review/${DOMINIO_EN_TRUSTPILOT}`;

/** El formulario de Trustpilot para opinar sobre Teqo. */
export const OPINAR_EN_TRUSTPILOT = `https://www.trustpilot.com/evaluate/${DOMINIO_EN_TRUSTPILOT}`;

/**
 * El widget (TrustBox) que muestra las opiniones de Trustpilot dentro de la web. Los datos salen del código que da el
 * panel de empresa de Trustpilot (Integraciones › TrustBox): `negocio` es data-businessunit-id, `plantilla` es
 * data-template-id y `alto` es data-style-height. Mientras falte alguno, la web muestra el enlace en lugar del widget.
 */
export interface ConfiguracionDelTrustBox {
  negocio: string | null;
  plantilla: string | null;
  alto: string;
}

export const TRUSTBOX: ConfiguracionDelTrustBox = { negocio: null, plantilla: null, alto: "240px" };

export const SCRIPT_DE_TRUSTPILOT = "https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js";

/** Si el widget tiene lo que necesita para dibujarse. */
export const trustBoxListo = (configuracion: ConfiguracionDelTrustBox = TRUSTBOX): boolean =>
  Boolean(configuracion.negocio?.trim() && configuracion.plantilla?.trim());
