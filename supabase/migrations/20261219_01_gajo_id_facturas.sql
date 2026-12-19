-- ============================================================
-- Vínculo de facturas y notas de crédito con su comprobante en Gajo
-- ============================================================
-- Las facturas que se cargan en Gajo (sistema de recetas, restaurante Tero) pasan solas a
-- Admin. gajo_id guarda el id (uuid) de facturas_proveedor en Gajo, para:
--   - no crear dos veces el mismo comprobante
--   - actualizar la MISMA factura si en Gajo corrigen número, fecha o total
--   - anularla si en Gajo la anulan (activo = false)
-- NULL = cargada solo en Admin. No cambia permisos: las tablas ya tienen sus GRANT y RLS.
-- ============================================================

alter table public.facturas      add column if not exists gajo_id uuid;
alter table public.notas_credito add column if not exists gajo_id uuid;

create unique index if not exists facturas_gajo_id_unico      on public.facturas(gajo_id)      where gajo_id is not null;
create unique index if not exists notas_credito_gajo_id_unico on public.notas_credito(gajo_id) where gajo_id is not null;

comment on column public.facturas.gajo_id      is 'id de facturas_proveedor en Gajo (Tero). NULL = cargada solo en Admin.';
comment on column public.notas_credito.gajo_id is 'id de facturas_proveedor (tipo nota_credito) en Gajo (Tero). NULL = cargada solo en Admin.';
