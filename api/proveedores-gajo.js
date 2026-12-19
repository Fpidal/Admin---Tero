// /api/proveedores-gajo — mantiene iguales los proveedores de Admin Tero y de Gajo.
//
// La clave común es el CÓDIGO (PROV-0001…). Admin es el que manda: Gajo tomó sus códigos
// el 19/12/26. Gajo es SOLO Tero: acá se lee y se escribe únicamente el restaurante "Tero"
// de Gajo (Canta el Gallo es otro restaurante y nunca se toca).
//
// Acciones (POST { accion, ... }), solo para super admin y administrador activos:
//   siguiente_codigo → el próximo código libre mirando los DOS sistemas
//   enviar { id }    → copia a Gajo un proveedor recién creado en Admin
//   sincronizar      → crea en Admin los proveedores de Gajo que faltan (por código)
//                      y en Gajo los de Admin que faltan (ver ENVIAR_DESDE)
//
// Solo da de alta. No modifica ni borra proveedores existentes en ninguno de los dos lados.
// Usa SUPABASE_SERVICE_ROLE_KEY (Admin) y GAJO_SERVICE_ROLE_KEY (Gajo), solo en Vercel.

import { createClient } from '@supabase/supabase-js';

const ADMIN_URL = process.env.SUPABASE_URL || 'https://kvdnbnfcfhxxznxngxre.supabase.co';
const ADMIN_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GAJO_URL = process.env.GAJO_SUPABASE_URL || 'https://duwxclppeqqqiovalnjn.supabase.co';
const GAJO_KEY = process.env.GAJO_SERVICE_ROLE_KEY;
const RESTAURANTE = 'Tero';
// Al sincronizar, se envían a Gajo los proveedores de Admin creados desde esta fecha.
// Los que ya existían en Admin y no en Gajo (contadora, DJ, etc.) no se mandan solos.
const ENVIAR_DESDE = '2026-12-19T00:00:00Z';

const json = (res, status, body) => res.status(status).json(body);
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

// ---- Equivalencias entre los dos sistemas ----
const CAT_A_GAJO = {
  almacen: 'Almacén', alquiler: 'Alquiler', arreglos: 'Arreglos', bebidas: 'Bebidas', bodega: 'Bodega',
  carnes: 'Carnes', impuestos_municipales: 'Impuestos Municipales', iva: 'IVA', limpieza: 'Limpieza',
  panaderia: 'Panadería', pescaderia: 'Pescadería', mariscos: 'Pescadería', planes_afip_arba: 'Planes AFIP/ARBA',
  pollo: 'Pollo', quesos_fiambres: 'Quesos y Fiambres', servicio_gas: 'Servicio Gas', servicio_luz: 'Servicio Luz',
  verduras: 'Verduras',
};
const CAT_A_ADMIN = {
  'Almacén': 'almacen', 'Alquiler': 'alquiler', 'Arreglos': 'arreglos', 'Bebidas': 'bebidas', 'Bodega': 'bodega',
  'Carnes': 'carnes', 'Impuestos Municipales': 'impuestos_municipales', 'IVA': 'iva', 'Limpieza': 'limpieza',
  'Panadería': 'panaderia', 'Pescadería': 'pescaderia', 'Planes AFIP/ARBA': 'planes_afip_arba', 'Pollo': 'pollo',
  'Quesos y Fiambres': 'quesos_fiambres', 'Servicio Gas': 'servicio_gas', 'Servicio Luz': 'servicio_luz', 'Verduras': 'verduras',
};
const FORMA_A_GAJO = { transferencia: 'Transferencia', efectivo: 'Efectivo', echeq: 'Cheque' };
const FORMA_A_ADMIN = { Transferencia: 'transferencia', Efectivo: 'efectivo', Cheque: 'echeq' };
const limpio = (v) => (typeof v === 'string' ? v.trim() || null : v ?? null);

const aGajo = (p, restauranteId) => ({
  restaurante_id: restauranteId,
  codigo: p.codigo,
  nombre: p.nombre.trim(),
  categoria: CAT_A_GAJO[p.categoria] || 'Otros',
  condicion_pago: p.condicion_pago === '0' ? 'Contado' : p.condicion_pago ? `${p.condicion_pago} días` : null,
  forma_pago: FORMA_A_GAJO[p.forma_pago] || null,
  situacion_iva: Number(p.situacion_iva) === 0 ? 'Exento' : 'Responsable Inscripto',
  cuit: limpio(p.cuit), telefono: limpio(p.telefono), email: limpio(p.email), banco: limpio(p.banco),
  cbu: limpio(p.cbu), contacto: limpio(p.contacto), celular: limpio(p.celular),
  activo: true,
});
const aAdmin = (p) => {
  const dias = String(p.condicion_pago || '').match(/^(\d+)/);
  return {
    codigo: p.codigo,
    nombre: p.nombre.trim(),
    categoria: CAT_A_ADMIN[p.categoria] || 'otros',
    condicion_pago: p.condicion_pago === 'Contado' ? '0' : dias ? dias[1] : null,
    forma_pago: FORMA_A_ADMIN[p.forma_pago] || null,
    situacion_iva: p.situacion_iva === 'Exento' ? 0 : 21,
    cuit: limpio(p.cuit), telefono: limpio(p.telefono), email: limpio(p.email), banco: limpio(p.banco),
    cbu: limpio(p.cbu), contacto: limpio(p.contacto), celular: limpio(p.celular),
  };
};
const numero = (codigo) => { const m = /^PROV-(\d+)$/.exec(codigo || ''); return m ? parseInt(m[1], 10) : 0; };

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  if (!ADMIN_KEY) return json(res, 500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de Vercel' });
  if (!GAJO_KEY) return json(res, 503, { error: 'Falta conectar Gajo: cargar GAJO_SERVICE_ROLE_KEY en las variables de Vercel' });

  const admin = createClient(ADMIN_URL, ADMIN_KEY, opciones);
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Sin sesión' });
  const { data: quien, error: errUser } = await admin.auth.getUser(token);
  if (errUser || !quien?.user) return json(res, 401, { error: 'Sesión inválida o vencida' });
  const { data: yo } = await admin.from('perfiles').select('rol, activo').eq('user_id', quien.user.id).maybeSingle();
  if (!yo?.activo || !['superadmin', 'administrador'].includes(yo.rol)) return json(res, 403, { error: 'Solo administradores' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  try {
    const gajo = createClient(GAJO_URL, GAJO_KEY, opciones);
    const { data: rest, error: errRest } = await gajo.from('restaurantes').select('id').eq('nombre_fantasia', RESTAURANTE).maybeSingle();
    if (errRest) throw errRest;
    if (!rest) return json(res, 404, { error: `No se encontró el restaurante ${RESTAURANTE} en Gajo` });

    const provGajo = async () => {
      const { data, error } = await gajo.from('proveedores').select('*').eq('restaurante_id', rest.id).range(0, 4999);
      if (error) throw error;
      return data;
    };
    const provAdmin = async () => {
      const { data, error } = await admin.from('proveedores').select('*').range(0, 4999);
      if (error) throw error;
      return data;
    };

    switch (body.accion) {
      case 'siguiente_codigo': {
        const [g, a] = await Promise.all([provGajo(), provAdmin()]);
        const max = Math.max(0, ...g.map(p => numero(p.codigo)), ...a.map(p => numero(p.codigo)));
        return json(res, 200, { codigo: `PROV-${String(max + 1).padStart(4, '0')}` });
      }

      case 'enviar': {
        const { data: p, error } = await admin.from('proveedores').select('*').eq('id', body.id).maybeSingle();
        if (error) throw error;
        if (!p?.codigo) return json(res, 400, { error: 'Proveedor sin código' });
        const g = await provGajo();
        if (g.some(x => x.codigo === p.codigo)) return json(res, 200, { creado: false, motivo: 'Ya estaba en Gajo' });
        const { error: errIns } = await gajo.from('proveedores').insert(aGajo(p, rest.id));
        if (errIns) throw errIns;
        return json(res, 200, { creado: true });
      }

      case 'sincronizar': {
        const [g, a] = await Promise.all([provGajo(), provAdmin()]);
        const codAdmin = new Set(a.map(p => p.codigo).filter(Boolean));
        const codGajo = new Set(g.map(p => p.codigo).filter(Boolean));

        // Gajo → Admin: proveedores activos de Gajo con código que Admin no tiene
        const traer = g.filter(p => p.activo !== false && p.codigo && !codAdmin.has(p.codigo));
        let creadosAdmin = [];
        if (traer.length) {
          const { data, error } = await admin.from('proveedores').insert(traer.map(aAdmin)).select('codigo, nombre');
          if (error) throw error;
          creadosAdmin = data;
        }
        // Admin → Gajo: proveedores nuevos de Admin que Gajo no tiene
        const enviar = a.filter(p => p.codigo && !codGajo.has(p.codigo) && (!ENVIAR_DESDE || p.created_at >= ENVIAR_DESDE));
        let creadosGajo = [];
        if (enviar.length) {
          const { data, error } = await gajo.from('proveedores').insert(enviar.map(p => aGajo(p, rest.id))).select('codigo, nombre');
          if (error) throw error;
          creadosGajo = data;
        }
        return json(res, 200, { creadosAdmin, creadosGajo });
      }

      default:
        return json(res, 400, { error: 'Acción desconocida' });
    }
  } catch (e) {
    return json(res, 502, { error: `No se pudo sincronizar con Gajo: ${e.message || e}` });
  }
}
