-- Se aplica en el proyecto Supabase GAJO (duwxclppeqqqiovalnjn), NO en admin-tero.
--
-- Cuando en Gajo se carga, corrige o anula una factura o nota de crédito del restaurante TERO,
-- avisa a Admin Tero (POST /api/facturas-gajo { accion: 'desde_gajo', id, op, campos }).
-- El aviso solo lleva el id y qué campos cambiaron: Admin relee el comprobante en Gajo.
-- Otros restaurantes nunca disparan el aviso. pg_net lo manda en segundo plano: si Admin no
-- responde, la carga en Gajo sigue igual (el botón "Traer de Gajo" recupera lo que falte).

create or replace function public.avisar_admin_factura()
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
    if NEW.numero_factura is distinct from OLD.numero_factura then campos := array_append(campos, 'numero_factura'::text); end if;
    if NEW.fecha          is distinct from OLD.fecha          then campos := array_append(campos, 'fecha'::text); end if;
    if NEW.total          is distinct from OLD.total          then campos := array_append(campos, 'total'::text); end if;
    if NEW.activo         is distinct from OLD.activo         then campos := array_append(campos, 'activo'::text); end if;
    if NEW.proveedor_id   is distinct from OLD.proveedor_id   then campos := array_append(campos, 'proveedor_id'::text); end if;
    if array_length(campos, 1) is null then
      return NEW;
    end if;
  end if;

  perform net.http_post(
    url := 'https://admin-tero.vercel.app/api/facturas-gajo',
    body := jsonb_build_object('accion', 'desde_gajo', 'id', NEW.id, 'op', TG_OP, 'campos', to_jsonb(campos)),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return NEW;
end;
$$;

revoke all on function public.avisar_admin_factura() from public, anon, authenticated;

drop trigger if exists avisar_admin_factura on public.facturas_proveedor;
create trigger avisar_admin_factura
  after insert or update on public.facturas_proveedor
  for each row execute function public.avisar_admin_factura();
