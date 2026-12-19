// /api/ventas — trae de Gajo las ventas de Tero, sumadas por mes, para el informe
// "Gastos por tipo" (resultado mensual).
//
// Las ventas diarias se cargan en Gajo (proyecto Supabase "Gajo", tabla ventas_diarias,
// restaurante "Tero"). Esa base es otra: para leerla hace falta su clave de servicio,
// que vive SOLO acá en el servidor (Vercel → Settings → Environment Variables →
// GAJO_SERVICE_ROLE_KEY). Nunca va al navegador.
//
// Devuelve únicamente totales por mes (mediodía, noche, eventos, cubiertos). Solo lee:
// no escribe nada en Gajo.
//
// Atiende a un usuario logueado de Admin Tero, activo, que tenga acceso a Informes.

import { createClient } from '@supabase/supabase-js';

const ADMIN_URL = process.env.SUPABASE_URL || 'https://kvdnbnfcfhxxznxngxre.supabase.co';
const ADMIN_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GAJO_URL = process.env.GAJO_SUPABASE_URL || 'https://duwxclppeqqqiovalnjn.supabase.co';
const GAJO_KEY = process.env.GAJO_SERVICE_ROLE_KEY;
// Gajo es SOLO Tero. Se filtra por el id del restaurante (no por el nombre, que se puede editar)
const TERO_ID = '6a36ee05-063b-4e42-973a-c05a8b003431';
const RESTAURANTE = 'Tero';

const json = (res, status, body) => res.status(status).json(body);
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Método no permitido' });
  if (!ADMIN_KEY) return json(res, 500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de Vercel' });
  if (!GAJO_KEY) return json(res, 503, { error: 'Falta conectar Gajo: cargar GAJO_SERVICE_ROLE_KEY en las variables de Vercel' });

  // ¿Quién llama?
  const admin = createClient(ADMIN_URL, ADMIN_KEY, opciones);
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Sin sesión' });
  const { data: quien, error: errUser } = await admin.auth.getUser(token);
  if (errUser || !quien?.user) return json(res, 401, { error: 'Sesión inválida o vencida' });
  const { data: yo } = await admin.from('perfiles').select('rol, secciones, activo').eq('user_id', quien.user.id).maybeSingle();
  const veInformes = yo?.activo && (yo.rol !== 'control' || (yo.secciones || []).includes('informes'));
  if (!veInformes) return json(res, 403, { error: 'Sin acceso a Informes' });

  // Desde cuándo (por defecto, 13 meses atrás)
  const hoy = new Date();
  const porDefecto = `${hoy.getFullYear() - 1}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`;
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(req.query?.desde || '') ? req.query.desde : porDefecto;

  try {
    const gajo = createClient(GAJO_URL, GAJO_KEY, opciones);
    const { data: rest, error: errRest } = await gajo.from('restaurantes').select('id').eq('id', TERO_ID).maybeSingle();
    if (errRest) throw errRest;
    if (!rest) return json(res, 404, { error: `No se encontró el restaurante ${RESTAURANTE} en Gajo` });

    const { data: filas, error } = await gajo
      .from('ventas_diarias')
      .select('fecha, venta_mediodia, venta_noche, venta_eventos, cubiertos_mediodia, cubiertos_noche, cubiertos_eventos')
      .eq('restaurante_id', rest.id)
      .gte('fecha', desde)
      .order('fecha')
      .range(0, 4999);
    if (error) throw error;

    const n = (v) => Number(v) || 0;
    const meses = {};
    let ultima = null;
    for (const f of filas) {
      const m = (meses[f.fecha.slice(0, 7)] ??= { mediodia: 0, noche: 0, eventos: 0, cubiertos: 0, dias: 0 });
      m.mediodia += n(f.venta_mediodia);
      m.noche += n(f.venta_noche);
      m.eventos += n(f.venta_eventos);
      m.cubiertos += n(f.cubiertos_mediodia) + n(f.cubiertos_noche) + n(f.cubiertos_eventos);
      m.dias += 1;
      ultima = f.fecha;
    }
    res.setHeader('Cache-Control', 'no-store');
    return json(res, 200, { meses, ultima, desde });
  } catch (e) {
    return json(res, 502, { error: `No se pudo leer Gajo: ${e.message || e}` });
  }
}
