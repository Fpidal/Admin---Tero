// /api/usuarios — función de Vercel para administrar usuarios de Admin Tero.
//
// Corre en el SERVIDOR porque necesita la clave de servicio de Supabase
// (SUPABASE_SERVICE_ROLE_KEY, cargada en Vercel → Settings → Environment Variables).
// Esa clave nunca va al navegador: con ella se crean y bloquean usuarios.
//
// Solo atiende a un usuario logueado con rol superadmin y activo. Lo verifica acá,
// con el token de la sesión que manda la app (Authorization: Bearer <access_token>).
//
// Acciones (POST { accion, ... }):
//   listar                                  → perfiles + estado de cada usuario
//   invitar     { email, nombre, rol, secciones }
//   actualizar  { user_id, nombre, rol, secciones, activo }
//   reenviar    { user_id }                 → reenvía invitación o mail para elegir contraseña
//
// Dar de baja = activo:false. Eso hace dos cosas: la base deja de mostrarle datos al
// instante (las policies piden perfil activo) y el usuario queda bloqueado en Auth, así
// no puede renovar la sesión. (Lección de Gajo: cambiar la clave no cierra las sesiones abiertas.)

import { createClient } from '@supabase/supabase-js';
import { IDS_SECCIONES } from '../src/secciones.js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://kvdnbnfcfhxxznxngxre.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ROLES_ASIGNABLES = ['administrador', 'control']; // superadmin no se asigna desde la app
const BLOQUEO = '876000h'; // ~100 años

const json = (res, status, body) => res.status(status).json(body);
const limpiarSecciones = (s) => (Array.isArray(s) ? s.filter(x => IDS_SECCIONES.includes(x)) : []);
const emailValido = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  if (!SERVICE_KEY) return json(res, 500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de Vercel' });

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  // ¿Quién llama?
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Sin sesión' });
  const { data: quien, error: errUser } = await admin.auth.getUser(token);
  if (errUser || !quien?.user) return json(res, 401, { error: 'Sesión inválida o vencida' });
  const { data: yo } = await admin.from('perfiles').select('*').eq('user_id', quien.user.id).maybeSingle();
  if (!yo || !yo.activo || yo.rol !== 'superadmin') return json(res, 403, { error: 'Solo el super admin administra usuarios' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const origen = req.headers.origin || `https://${req.headers.host}`;
  const redirectTo = `${origen}/?bienvenida=1`;

  try {
    switch (body.accion) {
      case 'listar': {
        const { data: perfiles, error } = await admin.from('perfiles').select('*').order('created_at');
        if (error) throw error;
        // Estado de cada usuario en Auth (si ya aceptó la invitación y cuándo entró por última vez)
        const usuarios = await Promise.all(perfiles.map(async (p) => {
          const { data } = await admin.auth.admin.getUserById(p.user_id);
          const u = data?.user;
          return {
            ...p,
            confirmado: !!(u?.email_confirmed_at || u?.confirmed_at),
            ultimo_ingreso: u?.last_sign_in_at || null,
          };
        }));
        return json(res, 200, { usuarios });
      }

      case 'invitar': {
        const email = String(body.email || '').trim().toLowerCase();
        if (!emailValido(email)) return json(res, 400, { error: 'Mail inválido' });
        if (!ROLES_ASIGNABLES.includes(body.rol)) return json(res, 400, { error: 'Rol inválido' });
        const secciones = body.rol === 'control' ? limpiarSecciones(body.secciones) : [];
        if (body.rol === 'control' && secciones.length === 0) return json(res, 400, { error: 'Elegí al menos una sección para el rol Control' });

        const { data: inv, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { nombre: body.nombre || '' } });
        if (error) {
          if (/already|registered|exists/i.test(error.message)) return json(res, 409, { error: 'Ese mail ya tiene usuario. Si no aparece en la lista, avisale a quien administra Supabase.' });
          throw error;
        }
        const { error: e2 } = await admin.from('perfiles').insert([{
          user_id: inv.user.id, email, nombre: body.nombre || null, rol: body.rol, secciones, activo: true,
        }]);
        if (e2) {
          // Sin perfil el usuario no sirve: se deshace la invitación para no dejar un usuario suelto
          await admin.auth.admin.deleteUser(inv.user.id);
          throw e2;
        }
        return json(res, 200, { ok: true });
      }

      case 'actualizar': {
        const { user_id } = body;
        const { data: actual } = await admin.from('perfiles').select('*').eq('user_id', user_id).maybeSingle();
        if (!actual) return json(res, 404, { error: 'Usuario no encontrado' });
        // El super admin no se puede cambiar el rol ni darse de baja a sí mismo (quedaría afuera)
        if (actual.rol === 'superadmin') return json(res, 400, { error: 'El super admin no se modifica desde acá' });
        if (!ROLES_ASIGNABLES.includes(body.rol)) return json(res, 400, { error: 'Rol inválido' });
        const secciones = body.rol === 'control' ? limpiarSecciones(body.secciones) : [];
        if (body.rol === 'control' && secciones.length === 0) return json(res, 400, { error: 'Elegí al menos una sección para el rol Control' });
        const activo = body.activo !== false;

        const { error } = await admin.from('perfiles')
          .update({ nombre: body.nombre ?? actual.nombre, rol: body.rol, secciones, activo })
          .eq('user_id', user_id);
        if (error) throw error;
        if (activo !== actual.activo) {
          const { error: e2 } = await admin.auth.admin.updateUserById(user_id, { ban_duration: activo ? 'none' : BLOQUEO });
          if (e2) throw e2;
        }
        return json(res, 200, { ok: true });
      }

      case 'reenviar': {
        const { data } = await admin.auth.admin.getUserById(body.user_id);
        const u = data?.user;
        if (!u) return json(res, 404, { error: 'Usuario no encontrado' });
        const { error } = (u.email_confirmed_at || u.confirmed_at)
          ? await admin.auth.resetPasswordForEmail(u.email, { redirectTo })
          : await admin.auth.admin.inviteUserByEmail(u.email, { redirectTo });
        if (error) throw error;
        return json(res, 200, { ok: true });
      }

      default:
        return json(res, 400, { error: 'Acción desconocida' });
    }
  } catch (e) {
    console.error('api/usuarios', body.accion, e);
    return json(res, 500, { error: e.message || 'Error inesperado' });
  }
}
