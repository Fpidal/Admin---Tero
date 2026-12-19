// /api/proveedores-gajo — mantiene iguales los proveedores de Admin Tero y de Gajo.
//
// La clave común es el CÓDIGO (PROV-0001…). Admin es el que manda: Gajo tomó sus códigos
// el 19/12/26. Gajo es SOLO Tero: acá se lee y se escribe únicamente el restaurante "Tero"
// de Gajo (Canta el Gallo es otro restaurante y nunca se toca).
//
// Acciones (POST { accion, ... }), solo para super admin y administrador activos:
//   siguiente_codigo        → el próximo código libre mirando los DOS sistemas
//   enviar { id }           → copia a Gajo un proveedor recién creado en Admin
//   actualizar { id, campos } → copia a Gajo los campos que se modificaron en Admin
//   sincronizar             → crea en cada lado los que faltan (por código) y completa
//                             datos vacíos con los del otro lado (no pisa datos cargados)
//
// Acción SIN sesión, la llama la base de Gajo (trigger con pg_net) cuando se crea o
// modifica un proveedor de Tero:
//   desde_gajo { id, op, campos } → Admin vuelve a LEER ese proveedor en Gajo y aplica
//                             solo los campos que cambiaron. No confía en datos del aviso:
//                             solo usa el id, así que no se pueden inyectar datos falsos.
//
// Nunca borra proveedores en ninguno de los dos lados.
// Usa SUPABASE_SERVICE_ROLE_KEY (Admin) y GAJO_SERVICE_ROLE_KEY (Gajo), solo en Vercel.

import { createClient } from '@supabase/supabase-js';

const ADMIN_URL = process.env.SUPABASE_URL || 'https://kvdnbnfcfhxxznxngxre.supabase.co';
const ADMIN_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GAJO_URL = process.env.GAJO_SUPABASE_URL || 'https://duwxclppeqqqiovalnjn.supabase.co';
const GAJO_KEY = process.env.GAJO_SERVICE_ROLE_KEY;
// Gajo es SOLO Tero. Se filtra por el id del restaurante (no por el nombre, que se puede editar)
const TERO_ID = '6a36ee05-063b-4e42-973a-c05a8b003431';
const RESTAURANTE = 'Tero';
// Al sincronizar se envían a Gajo TODOS los proveedores de Admin que falten allá (decisión de
// Francisco 19/12/26: las dos listas iguales, aunque algunos hoy no se usen en Tero).
// Para limitar a los creados desde una fecha, poner una fecha ISO acá.
const ENVIAR_DESDE = null;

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
// Campos que se mantienen iguales en los dos sistemas
const CAMPOS = ['nombre', 'contacto', 'celular', 'telefono', 'email', 'cuit', 'banco', 'cbu', 'categoria', 'condicion_pago', 'forma_pago', 'situacion_iva'];
// Valor de un campo de Admin expresado como lo guarda Gajo (para comparar y copiar)
const valorGajo = (pAdmin, campo) => aGajo(pAdmin, null)[campo] ?? null;
const igualEnGajo = (pAdmin, pGajo, campo) => (valorGajo(pAdmin, campo) ?? null) === (limpio(pGajo[campo]) ?? null);

const numero = (codigo) => { const m = /^PROV-(\d+)$/.exec(codigo || ''); return m ? parseInt(m[1], 10) : 0; };

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  if (!ADMIN_KEY) return json(res, 500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de Vercel' });
  if (!GAJO_KEY) return json(res, 503, { error: 'Falta conectar Gajo: cargar GAJO_SERVICE_ROLE_KEY en las variables de Vercel' });

  const admin = createClient(ADMIN_URL, ADMIN_KEY, opciones);
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  // Aviso desde la base de Gajo (sin sesión): ver comentario de arriba
  if (body.accion === 'desde_gajo') {
    try {
      const r = await desdeGajo(admin, body);
      return json(res, 200, r);
    } catch (e) {
      return json(res, 502, { error: `No se pudo aplicar el cambio de Gajo: ${e.message || e}` });
    }
  }

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Sin sesión' });
  const { data: quien, error: errUser } = await admin.auth.getUser(token);
  if (errUser || !quien?.user) return json(res, 401, { error: 'Sesión inválida o vencida' });
  const { data: yo } = await admin.from('perfiles').select('rol, activo').eq('user_id', quien.user.id).maybeSingle();
  if (!yo?.activo || !['superadmin', 'administrador'].includes(yo.rol)) return json(res, 403, { error: 'Solo administradores' });

  try {
    const gajo = createClient(GAJO_URL, GAJO_KEY, opciones);
    const { data: rest, error: errRest } = await gajo.from('restaurantes').select('id').eq('id', TERO_ID).maybeSingle();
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

      case 'actualizar': {
        const { data: p, error } = await admin.from('proveedores').select('*').eq('id', body.id).maybeSingle();
        if (error) throw error;
        if (!p?.codigo) return json(res, 400, { error: 'Proveedor sin código' });
        const campos = (Array.isArray(body.campos) ? body.campos : CAMPOS).filter(c => CAMPOS.includes(c));
        if (!campos.length) return json(res, 200, { actualizado: false });
        const { data: g, error: errG } = await gajo.from('proveedores').select('*').eq('restaurante_id', rest.id).eq('codigo', p.codigo).maybeSingle();
        if (errG) throw errG;
        if (!g) { // no estaba en Gajo: crearlo
          const { error: errIns } = await gajo.from('proveedores').insert(aGajo(p, rest.id));
          if (errIns) throw errIns;
          return json(res, 200, { creado: true });
        }
        const cambios = {};
        campos.forEach(c => { if (!igualEnGajo(p, g, c)) cambios[c] = valorGajo(p, c); });
        if (!Object.keys(cambios).length) return json(res, 200, { actualizado: false });
        const { error: errUpd } = await gajo.from('proveedores').update(cambios).eq('id', g.id).eq('restaurante_id', rest.id);
        if (errUpd) throw errUpd;
        return json(res, 200, { actualizado: true, campos: Object.keys(cambios) });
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
        // Datos vacíos de un lado que el otro sí tiene: se completan (nunca se pisa un dato cargado)
        const completados = [];
        const porCodigoGajo = Object.fromEntries(g.filter(p => p.codigo).map(p => [p.codigo, p]));
        for (const pa of a) {
          const pg = porCodigoGajo[pa.codigo];
          if (!pg) continue;
          const enAdmin = {}, enGajo = {};
          for (const c of ['contacto', 'celular', 'telefono', 'email', 'cuit', 'banco', 'cbu']) {
            const va = limpio(pa[c]), vg = limpio(pg[c]);
            if (!va && vg) enAdmin[c] = vg;
            if (va && !vg) enGajo[c] = va;
          }
          if (Object.keys(enAdmin).length) {
            const { error } = await admin.from('proveedores').update(enAdmin).eq('id', pa.id);
            if (error) throw error;
          }
          if (Object.keys(enGajo).length) {
            const { error } = await gajo.from('proveedores').update(enGajo).eq('id', pg.id).eq('restaurante_id', rest.id);
            if (error) throw error;
          }
          if (Object.keys(enAdmin).length || Object.keys(enGajo).length) {
            completados.push({ codigo: pa.codigo, nombre: pa.nombre, enAdmin: Object.keys(enAdmin), enGajo: Object.keys(enGajo) });
          }
        }
        return json(res, 200, { creadosAdmin, creadosGajo, completados });
      }

      default:
        return json(res, 400, { error: 'Acción desconocida' });
    }
  } catch (e) {
    return json(res, 502, { error: `No se pudo sincronizar con Gajo: ${e.message || e}` });
  }
}

// Aplica en Admin un alta o modificación hecha en Gajo. Solo confía en el id: relee el proveedor en Gajo.
async function desdeGajo(admin, body) {
  if (!GAJO_KEY) throw new Error('Falta GAJO_SERVICE_ROLE_KEY');
  if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id)) return { ignorado: 'id inválido' };
  const gajo = createClient(GAJO_URL, GAJO_KEY, opciones);
  const { data: rest } = await gajo.from('restaurantes').select('id').eq('id', TERO_ID).maybeSingle();
  if (!rest) throw new Error(`No se encontró ${RESTAURANTE} en Gajo`);
  const { data: pg, error } = await gajo.from('proveedores').select('*').eq('id', body.id).eq('restaurante_id', rest.id).maybeSingle();
  if (error) throw error;
  if (!pg || !pg.codigo) return { ignorado: 'no es un proveedor de Tero con código' };

  const { data: pa, error: errA } = await admin.from('proveedores').select('*').eq('codigo', pg.codigo).maybeSingle();
  if (errA) throw errA;
  if (!pa) {
    if (pg.activo === false) return { ignorado: 'inactivo' };
    const { error: errIns } = await admin.from('proveedores').insert(aAdmin(pg));
    if (errIns) throw errIns;
    return { creado: pg.codigo };
  }
  // Solo los campos que cambiaron en Gajo (el trigger los manda); si no vienen, ninguno
  const campos = (Array.isArray(body.campos) ? body.campos : []).filter(c => CAMPOS.includes(c));
  const nuevo = aAdmin(pg), cambios = {};
  campos.forEach(c => { if (!igualEnGajo(pa, pg, c)) cambios[c] = nuevo[c]; });
  if (!Object.keys(cambios).length) return { actualizado: false };
  const { error: errUpd } = await admin.from('proveedores').update(cambios).eq('id', pa.id);
  if (errUpd) throw errUpd;
  return { actualizado: pg.codigo, campos: Object.keys(cambios) };
}
