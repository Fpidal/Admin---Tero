-- ============================================================
-- Vincular los 7 pagos que quedaron sin factura_id (paso 3 de 3)
-- ============================================================
-- Se cargaron el 12 y 13/08/2026, entre el backfill de la migración
-- 20260812_pagos_factura_id y la subida de la app que ya guarda
-- factura_id. Sus facturas ya figuran "pagadas": en pantalla no cambia
-- nada, solo queda el vínculo interno prolijo para los informes.
--
-- Correspondencia verificada el 18/12/2026 (monto del pago = monto de
-- la factura, salvo la 871 que además tiene una NC de $37.803):
--
--   pago 2351  CALECTRIC       A 00001-00002692  → factura 997
--   pago 2354  Blancaluna      A 0015-00536392   → factura 896
--   pago 2355  Blancaluna      A 0015-00536391   → factura 895
--   pago 2356  Blancaluna      A 0015-00533578   → factura 871  (170.474 + NC 37.803 = 208.277)
--   pago 2357  Blancaluna      A 0015-00535737   → factura 917
--   pago 2358  Horacio Castro  A 00003-00031329  → factura 881
--   pago 2359  Horacio Castro  A 00003-00031380  → factura 835
--
-- Solo toca filas que siguen sin vincular (factura_id is null) y cuyo
-- proveedor coincide: si alguien las cambió mientras tanto, no las pisa.
-- ============================================================

update public.pagos p
set factura_id = v.factura_id
from (values
  (2351, 997), (2354, 896), (2355, 895), (2356, 871),
  (2357, 917), (2358, 881), (2359, 835)
) as v(pago_id, factura_id)
join public.facturas f on f.id = v.factura_id
where p.id = v.pago_id
  and p.factura_id is null
  and p.tipo = 'factura'
  and p.referencia_id = f.proveedor_id;

-- Verificación: tiene que dar 0
select count(*) as pagos_factura_sin_vincular
from public.pagos
where tipo = 'factura' and factura_id is null;
