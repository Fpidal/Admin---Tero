-- ============================================================
-- Conciliación Admin ↔ Gajo de los comprobantes ya cargados en los dos sistemas
-- ============================================================
-- gajo_conciliada = true: el monto de Admin y el de Gajo coinciden (diferencia de hasta $10,
-- redondeos) o alguien ya revisó la diferencia y decidió. false/NULL con gajo_id: diferencia
-- pendiente de revisar en el recuadro Gajo de Facturas.
-- Decisión de Francisco (19/12/26): lo que coincide al 100% o por centavos queda conciliado;
-- lo demás queda pendiente para ajustarlo a mano o dejarlo pasar.
-- No cambia permisos: las tablas ya tienen sus GRANT y RLS.
-- ============================================================
alter table public.facturas      add column if not exists gajo_conciliada boolean;
alter table public.notas_credito add column if not exists gajo_conciliada boolean;
-- Carga inicial: 654 facturas y 4 NC con diferencia <= $10 (calculado contra Gajo el 19/12/26)
