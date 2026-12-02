-- =============================================================================
-- 152 · Seguimiento de Andreani
-- Los envíos que se despachan directo con Andreani y se cargan a mano en el panel se consultan en la API de Andreani
-- (api/_tienda/andreani.ts): unas veces por día con los crons de Vercel, con el botón "Consultar ahora" del panel y,
-- si Andreani lo activa, con sus avisos. Cuando Andreani entrega el envío al comprador, la compra pasa sola a
-- entregada (mail de entrega, cupón y puntos, como desde el panel).
-- Decisión de Nico del 2/12/2026: «vinculá Andreani a la página».
-- =============================================================================

-- Lo último que se supo del envío. Lo escribe solo el servidor; no sale en ninguna función pública.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS envio_estado         text,
  ADD COLUMN IF NOT EXISTS envio_estado_en      timestamptz,
  ADD COLUMN IF NOT EXISTS envio_movimientos    jsonb,
  ADD COLUMN IF NOT EXISTS envio_consultado_en  timestamptz,
  ADD COLUMN IF NOT EXISTS envio_consulta_error text;

COMMENT ON COLUMN public.orders.envio_estado IS 'Último movimiento del envío según el transporte (hoy, Andreani), en palabras.';
COMMENT ON COLUMN public.orders.envio_estado_en IS 'Cuándo pasó el último movimiento del envío.';
COMMENT ON COLUMN public.orders.envio_movimientos IS 'Movimientos del envío, del más viejo al más nuevo (hasta 40): fecha, ciclo, evento, estado, motivo, submotivo, sucursal, comentario y texto.';
COMMENT ON COLUMN public.orders.envio_consultado_en IS 'Última consulta del envío al transporte.';
COMMENT ON COLUMN public.orders.envio_consulta_error IS 'Qué falló en la última consulta, o el aviso de que el envío vuelve al remitente. Vacío si salió bien.';

-- Los envíos de Andreani ya cargados con el link de la página de Andreani: queda el número, y el link pasa a
-- envio_seguimiento_url (el botón "Seguir el envío" de los mails y de la página de la compra).
UPDATE public.orders
SET envio_seguimiento_url = 'https://www.andreani.com/envio/' || upper(substring(tracking_number FROM '(?i)andreani\.com/(?:\S*/)?envio/([A-Za-z0-9]+)')),
    tracking_number       = upper(substring(tracking_number FROM '(?i)andreani\.com/(?:\S*/)?envio/([A-Za-z0-9]+)'))
WHERE shipping_provider = 'andreani'
  AND tracking_number ~* 'andreani\.com/(\S*/)?envio/[A-Za-z0-9]+';

UPDATE public.orders
SET envio_seguimiento_url = 'https://www.andreani.com/envio/' || tracking_number
WHERE shipping_provider = 'andreani'
  AND envio_seguimiento_url IS NULL
  AND tracking_number ~ '^[A-Za-z]?[0-9]{8,20}$';

-- El transporte que ve el comprador en su compra es el que se despachó, no el de la cotización.
UPDATE public.orders
SET shipping_transport = 'Andreani'
WHERE origen = 'tienda'
  AND shipping_provider = 'andreani'
  AND shipping_transport IS DISTINCT FROM 'Andreani';

-- La última corrida del seguimiento, para el panel (Configuración › Envíos).
INSERT INTO public.tienda_configuracion (clave, valor, descripcion)
VALUES ('andreani_seguimiento', '{}'::jsonb, 'Última consulta automática de los envíos de Andreani. La escribe /api/tienda?modulo=andreani.')
ON CONFLICT (clave) DO NOTHING;
