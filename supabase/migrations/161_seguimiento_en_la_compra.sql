-- El seguimiento del envío en la página de la compra y en "Seguir mi compra".
--
-- tienda_pedido (y tienda_pedido_por_email, que la usa) suma:
-- - preparando_en y enviado_en: las fechas de los pasos que se cargan en el panel al cambiar el estado;
-- - envio: lo que se sabe de un envío de Andreani. Los movimientos van sin el comentario del repartidor, sin el ciclo y
--   sin los trámites internos (remito, rendición, constancia), del más nuevo al más viejo. "vuelve" dice que Andreani
--   informó que el envío vuelve al remitente. El error de la última consulta queda solo para el panel.

CREATE OR REPLACE FUNCTION public.tienda_pedido(p_id bigint, p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', o.id,
    'numero', o.order_number,
    'estado', o.status,
    'creado_en', o.created_at,
    'pagado_en', o.pagado_en,
    'preparando_en', o.preparando_en,
    'enviado_en', o.enviado_en,
    'entregado_en', o.entregado_en,
    'vence_en', CASE WHEN o.status = 'pendiente_pago' THEN public.tienda_vence_en(o.payment_method, o.created_at) END,
    'total', o.total,
    'subtotal', o.subtotal,
    'envio_costo', o.shipping_cost,
    'envio_demora_dias_min', o.envio_demora_dias_min,
    'envio_demora_dias_max', o.envio_demora_dias_max,
    'descuento', o.discount_amount,
    'medio_pago', o.payment_method,
    'seguimiento', o.tracking_number,
    'seguimiento_url', o.envio_seguimiento_url,
    'transporte', COALESCE(o.shipping_transport, CASE WHEN o.shipping_provider = 'zipnova' THEN NULL ELSE o.shipping_provider END),
    'envio_opcion', COALESCE(o.envio_detalle->>'opcion', 'domicilio'),
    'sucursal', o.envio_detalle->>'sucursal',
    'envio', CASE WHEN o.shipping_provider = 'andreani' THEN jsonb_build_object(
      'andreani', true,
      'consultado_en', o.envio_consultado_en,
      'vuelve', COALESCE(o.envio_estado ILIKE '%remitente%', false),
      'movimientos', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'fecha', t.m->>'fecha',
          'evento', t.m->>'evento',
          'texto', t.m->>'texto',
          'sucursal', t.m->>'sucursal'
        ) ORDER BY t.m->>'fecha' DESC NULLS LAST, t.n DESC)
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.envio_movimientos) = 'array' THEN o.envio_movimientos ELSE '[]'::jsonb END)
          WITH ORDINALITY AS t(m, n)
        WHERE lower(regexp_replace(COALESCE(t.m->>'evento', ''), '[^A-Za-z]', '', 'g')) <> ALL (ARRAY[
            'remitodigitalizado', 'constanciaelectronica', 'envioeninformederendicion', 'iniciocicloderendicion',
            'enviorendido', 'impresion', 'cierredeentidad'
          ])
          AND lower(COALESCE(t.m->>'ciclo', '')) NOT LIKE '%rendici%'
          AND COALESCE(t.m->>'texto', '') <> ''
      ), '[]'::jsonb)
    ) END,
    'factura', o.factura_path IS NOT NULL,
    'comprador', jsonb_build_object('nombre', o.comprador_nombre, 'email', o.comprador_email),
    'direccion', o.direccion_envio,
    'cupon', (
      SELECT jsonb_build_object(
        'codigo', c.code,
        'tipo', c.discount_type,
        'valor', c.discount_value,
        'minimo', c.min_purchase,
        'tope', c.max_discount,
        'vence_en', c.expires_at,
        'activado', c.client_id IS NOT NULL
      )
      FROM public.coupons c
      WHERE c.origen_order_id = o.id
    ),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'producto_id', i.product_id,
        'servicio_id', i.servicio_id,
        'nombre', i.name,
        'sku', i.sku,
        'cantidad', i.quantity,
        'precio_final', i.precio_final,
        'slug', p.slug,
        'categoria_slug', c.slug,
        'imagen', p.image
      ) ORDER BY i.id)
      FROM public.order_items i
      LEFT JOIN public.products p ON p.id = i.product_id
      LEFT JOIN public.categories c ON c.id = p.category_id
      WHERE i.order_id = o.id
    ), '[]'::jsonb)
  )
  FROM public.orders o
  WHERE o.id = p_id AND o.token_acceso IS NOT NULL AND o.token_acceso = p_token;
$function$;
