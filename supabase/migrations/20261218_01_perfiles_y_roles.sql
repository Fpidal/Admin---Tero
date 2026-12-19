-- ============================================================
-- Usuarios y roles (paso 1 de 3 del cambio de login)
-- ============================================================
-- Reemplaza la contraseña única escrita en el código ("admin1234")
-- por usuarios de Supabase Auth, cada uno con su rol:
--
--   superadmin    → Francisco. Todo, incluida la pantalla Usuarios.
--   administrador → todas las secciones; carga, edita y borra.
--   control       → solo las secciones que elige el superadmin, y
--                   SOLO CONSULTA: la base rechaza cualquier escritura.
--
-- Es inofensivo aplicarlo antes de subir la app nueva: solo crea la
-- tabla y las funciones. La base sigue abierta hasta el paso 2
-- (20261218_02_cerrar_base_anon.sql).
--
-- Las altas, bajas y cambios de rol los hace /api/usuarios (Vercel)
-- con la clave de servicio, que no pasa por RLS. Desde el navegador
-- un usuario solo puede LEER su propio perfil (y el superadmin, todos).
-- ============================================================

create table if not exists public.perfiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  nombre     text,
  rol        text not null check (rol in ('superadmin', 'administrador', 'control')),
  -- Secciones habilitadas para el rol control (ids de pestaña: 'facturas', 'informes'...).
  -- Para superadmin y administrador no se usa: ven todo.
  secciones  text[] not null default '{}',
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.perfiles is
  'Usuarios de Admin Tero: rol y secciones. Lo administra /api/usuarios con service_role.';

-- ------------------------------------------------------------
-- Funciones que usan las policies. security definer para poder
-- leer perfiles sin depender de la RLS de esa misma tabla.
-- (select auth.uid()) en vez de auth.uid(): se evalúa una vez por
-- consulta y no una vez por fila.
-- ------------------------------------------------------------
create or replace function public.usuario_activo()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles
    where user_id = (select auth.uid()) and activo
  );
$$;

create or replace function public.puede_editar()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles
    where user_id = (select auth.uid()) and activo
      and rol in ('superadmin', 'administrador')
  );
$$;

create or replace function public.es_superadmin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles
    where user_id = (select auth.uid()) and activo and rol = 'superadmin'
  );
$$;

revoke all on function public.usuario_activo() from public, anon;
revoke all on function public.puede_editar()   from public, anon;
revoke all on function public.es_superadmin()  from public, anon;
grant execute on function public.usuario_activo() to authenticated;
grant execute on function public.puede_editar()   to authenticated;
grant execute on function public.es_superadmin()  to authenticated;

-- ------------------------------------------------------------
-- perfiles: GRANT + RLS + policy
-- ⚠️ anon no recibe nada.
-- ------------------------------------------------------------
-- Los default privileges de Supabase le dan TODO a authenticated al crear la tabla
-- (incluido TRUNCATE, que no pasa por RLS): se revoca y se deja solo SELECT.
revoke all on public.perfiles from anon;
revoke all on public.perfiles from authenticated;
grant select on public.perfiles to authenticated;
grant select, insert, update, delete on public.perfiles to service_role;

alter table public.perfiles enable row level security;

drop policy if exists "leer propio perfil o superadmin" on public.perfiles;
create policy "leer propio perfil o superadmin"
  on public.perfiles for select
  to authenticated
  using (user_id = (select auth.uid()) or public.es_superadmin());

-- ------------------------------------------------------------
-- Primer superadmin (se corre A MANO, una sola vez, el día del cambio):
-- 1. Supabase → Authentication → Users → "Add user" / "Invite" con el mail de Francisco.
-- 2. Correr, con el mail real:
--
--   insert into public.perfiles (user_id, email, nombre, rol)
--   select id, email, 'Francisco', 'superadmin' from auth.users
--   where email = '<mail de Francisco>';
--
-- Desde ahí, el resto de los usuarios se invitan desde la pantalla Usuarios.
-- ------------------------------------------------------------
