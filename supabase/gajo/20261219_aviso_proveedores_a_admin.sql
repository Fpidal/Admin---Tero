-- Se aplica en el proyecto Supabase GAJO (duwxclppeqqqiovalnjn), NO en admin-tero.
--
-- Cuando en Gajo se crea o modifica un proveedor del restaurante TERO, avisa a Admin Tero
-- (POST /api/proveedores-gajo { accion: 'desde_gajo', id, op, campos }).
-- El aviso solo lleva el id y la lista de campos que cambiaron: Admin vuelve a leer el
-- proveedor en Gajo con su propia clave. Canta el Gallo nunca dispara el aviso.
-- pg_net manda el aviso en segundo plano: si Admin no responde, el guardado en Gajo
-- no se frena ni falla (el botón "Sincronizar con Gajo" de Admin recupera lo que falte).

create extension if not exists pg_net;

create or replace function public.avisar_admin_proveedor()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  tero constant uuid := '6a36ee05-063b-4e42-973a-c05a8b003431';
  campos text[] := '{}';
begin
  if NEW.restaurante_id is distinct from tero then
    return NEW;
  end if;

  if TG_OP = 'UPDATE' then
    if NEW.nombre         is distinct from OLD.nombre         then campos := array_append(campos, 'nombre'::text); end if;
    if NEW.contacto       is distinct from OLD.contacto       then campos := array_append(campos, 'contacto'::text); end if;
    if NEW.celular        is distinct from OLD.celular        then campos := array_append(campos, 'celular'::text); end if;
    if NEW.telefono       is distinct from OLD.telefono       then campos := array_append(campos, 'telefono'::text); end if;
    if NEW.email          is distinct from OLD.email          then campos := array_append(campos, 'email'::text); end if;
    if NEW.cuit           is distinct from OLD.cuit           then campos := array_append(campos, 'cuit'::text); end if;
    if NEW.banco          is distinct from OLD.banco          then campos := array_append(campos, 'banco'::text); end if;
    if NEW.cbu            is distinct from OLD.cbu            then campos := array_append(campos, 'cbu'::text); end if;
    if NEW.categoria      is distinct from OLD.categoria      then campos := array_append(campos, 'categoria'::text); end if;
    if NEW.condicion_pago is distinct from OLD.condicion_pago then campos := array_append(campos, 'condicion_pago'::text); end if;
    if NEW.forma_pago     is distinct from OLD.forma_pago     then campos := array_append(campos, 'forma_pago'::text); end if;
    if NEW.situacion_iva  is distinct from OLD.situacion_iva  then campos := array_append(campos, 'situacion_iva'::text); end if;
    -- Cambió el código (o se lo pusieron): tratarlo como alta
    if NEW.codigo is distinct from OLD.codigo and NEW.codigo is not null then
      perform net.http_post(
        url := 'https://admin-tero.vercel.app/api/proveedores-gajo',
        body := jsonb_build_object('accion', 'desde_gajo', 'id', NEW.id, 'op', 'INSERT', 'campos', '[]'::jsonb),
        headers := '{"Content-Type": "application/json"}'::jsonb
      );
      return NEW;
    end if;
    if array_length(campos, 1) is null then
      return NEW;
    end if;
  end if;

  perform net.http_post(
    url := 'https://admin-tero.vercel.app/api/proveedores-gajo',
    body := jsonb_build_object('accion', 'desde_gajo', 'id', NEW.id, 'op', TG_OP, 'campos', to_jsonb(campos)),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return NEW;
end;
$$;

-- Es una función de trigger: nadie tiene que poder llamarla por la API
revoke all on function public.avisar_admin_proveedor() from public, anon, authenticated;

drop trigger if exists avisar_admin_proveedor on public.proveedores;
create trigger avisar_admin_proveedor
  after insert or update on public.proveedores
  for each row execute function public.avisar_admin_proveedor();
