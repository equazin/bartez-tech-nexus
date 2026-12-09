-- Entregar como transporte que se carga a mano en el panel (Logística y envío de cada compra).
-- Misma lista que en 136, con 'entregar' sumado: con un valor fuera de la lista, guardar falla.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_shipping_provider_check;
ALTER TABLE orders ADD CONSTRAINT orders_shipping_provider_check
  CHECK (shipping_provider = ANY (ARRAY['andreani', 'oca', 'entregar', 'propio', 'otro', 'zipnova']));
