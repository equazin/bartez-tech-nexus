-- =============================================================================
-- Teqo · Transferencia 10 % más barata y 6 cuotas sin interés en lugar de 3
--
-- Decisión de Nico del 15/12/2026:
--   - transferencia      → margen 12 % sobre el costo.
--   - mercadopago        → 24,55 %: la transferencia sale 10 % menos que Mercado Pago en 1 pago en todos los
--                          productos (entre 10,04 % y 10,13 % con el redondeo a $ 10; la tienda muestra "10 %").
--   - mercadopago_cuotas → 6 cuotas sin interés en lugar de 3, con margen 61 %. En las ventas online Mercado Pago cobra
--                          6,42 % + IVA por cobrar (lo confirma el pago de prueba del 12/11/2026: 20,47 % en 3 cuotas)
--                          y 18,69 % + IVA por ofrecer hasta 6 cuotas sin interés: con 61 % deja lo mismo que la
--                          transferencia, unos 12 % netos. American Express no tiene cuotas sin interés en Mercado Pago.
-- Las 6 cuotas sin interés tienen que estar activadas en la cuenta de Mercado Pago (Costos y cuotas); si no, el
-- cliente paga interés. La cantidad de cuotas sale de CUOTAS_SIN_INTERES (src/lib/tienda/precios.ts y
-- api/_shared/medios.ts). Los términos nombran la cantidad: se actualiza esa oración y la fecha.
-- Idempotente.
-- =============================================================================

UPDATE medios_de_pago SET margen_porcentaje = 12, actualizado_en = now()
WHERE id = 'transferencia' AND margen_porcentaje <> 12;

UPDATE medios_de_pago SET margen_porcentaje = 24.55, actualizado_en = now()
WHERE id = 'mercadopago' AND margen_porcentaje <> 24.55;

UPDATE medios_de_pago
SET nombre = '6 cuotas sin interés',
    detalle = 'Con tarjeta de crédito, salvo American Express, por Mercado Pago: el total en 6 cuotas sin interés. Pagás en Mercado Pago y volvés a la tienda.',
    margen_porcentaje = 61,
    actualizado_en = now()
WHERE id = 'mercadopago_cuotas'
  AND (nombre <> '6 cuotas sin interés' OR margen_porcentaje <> 61 OR detalle NOT LIKE '%salvo American Express%');

UPDATE tienda_configuracion
SET valor = to_jsonb(
      replace(
        replace(
          valor #>> '{}',
          '3 cuotas sin interés: con tarjeta de crédito por Mercado Pago. Pagás el precio de ese medio en 3 cuotas iguales',
          '6 cuotas sin interés: con tarjeta de crédito por Mercado Pago, salvo American Express. Pagás el precio de ese medio en 6 cuotas iguales'
        ),
        'Última actualización: 19 de noviembre de 2026',
        'Última actualización: 15 de diciembre de 2026'
      )
    ),
    actualizado_en = now()
WHERE clave = 'texto_terminos'
  AND valor #>> '{}' LIKE '%Pagás el precio de ese medio en 3 cuotas iguales%';
