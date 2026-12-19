-- ============================================================
-- Cerrar la base al visitante sin login (paso 2 de 3 del cambio de login)
-- ============================================================
-- Hasta hoy las 13 tablas le daban a `anon` (el visitante SIN LOGIN,
-- cuya clave viaja en el JavaScript público) SELECT, INSERT, UPDATE,
-- DELETE y hasta TRUNCATE, con policies "using (true)". Cualquiera con
-- la clave del bundle podía leer o borrar facturas, pagos, sueldos,
-- CBU y CUIT. Es el mismo caso que tuvo recetas-tero.
--
-- ORDEN EL DÍA DEL CAMBIO (para que la administración no se quede afuera):
--   1. Respaldo de las 13 tablas.
--   2. Paso 1 (20261218_01) + crear el superadmin.
--   3. Subir la app nueva (login con usuario) y que cada uno entre con su usuario.
--   4. Recién ahí, este paso 2. La app vieja (contraseña fija) deja de funcionar acá.
--
-- Después de aplicarlo, verificar con la clave ANÓNIMA:
--   curl -s "$URL/rest/v1/facturas?select=id&limit=1" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
--   → tiene que dar {"code":"42501"...}
-- ============================================================

do $$
declare
  t text;
  pol record;
  tablas text[] := array[
    'anulaciones', 'clientes', 'cobros', 'empleados', 'facturas', 'facturas_venta',
    'historial_sueldos', 'modificaciones', 'notas_credito', 'notas_credito_venta',
    'ordenes_pago', 'pagos', 'proveedores'
  ];
begin
  foreach t in array tablas loop
    -- 1. Permisos de API: anon NADA; authenticated solo lo necesario (sin TRUNCATE/TRIGGER/REFERENCES)
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);

    -- La secuencia del id: anon tampoco
    execute format('revoke all on sequence public.%I from anon', t || '_id_seq');
    execute format('grant usage, select on sequence public.%I to authenticated', t || '_id_seq');

    -- 2. RLS
    execute format('alter table public.%I enable row level security', t);

    -- 3. Policies: se borran TODAS las viejas ("Acceso público ...", "Permitir todo ...",
    --    duplicadas y contradictorias) y quedan dos:
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;

    -- Leer: cualquier usuario activo (administrador, control o superadmin).
    -- Las secciones del rol control se recortan en la app (como en Gajo: el corte es por pantalla).
    execute format(
      'create policy "leer usuarios activos" on public.%I for select to authenticated using (public.usuario_activo())', t);

    -- Escribir: solo superadmin y administrador. El rol control es SOLO CONSULTA y acá lo garantiza la base.
    execute format(
      'create policy "escribir administradores" on public.%I for all to authenticated using (public.puede_editar()) with check (public.puede_editar())', t);
  end loop;
end $$;

-- Verificación: anon no debe tener ningún permiso sobre tablas de public
select table_name, string_agg(privilege_type, ',') as permisos_anon
from information_schema.role_table_grants
where table_schema = 'public' and grantee = 'anon'
group by table_name;
-- Resultado esperado: 0 filas.
