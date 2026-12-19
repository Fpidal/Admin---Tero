// /api/facturas-gajo — trae a Admin las facturas y notas de crédito que se cargan en Gajo.
//
// Gajo es SOLO Tero: se lee únicamente el restaurante Tero (por su id), nunca otro.
// El proveedor se identifica por su CÓDIGO (PROV-XXXX), igual en los dos sistemas.
// Cada comprobante traído guarda en Admin el id de Gajo (gajo_id) para no duplicarlo.
//
// Reglas (Francisco, 19/12/26):
//   - total de Gajo = total final (IVA y percepciones incluidas): es el monto de la factura
//   - notas de crédito (tipo nota_credito, total negativo) → notas_credito con monto positivo
//   - anulada en Gajo (activo = false) → se anula en Admin. Si ya tiene pagos o NC, no se
//     borra: se marca para revisar
//   - corregida en Gajo (número, fecha, total) → se actualiza la MISMA factura
//   - total $0 (sin cargo) → no se crea
//   - las NOTAS DE CRÉDITO de Gajo NO entran solas: en Gajo se usan también para ajustes de costo
//     que no son una NC real del proveedor (ej. Frigolar "se vendió a otra persona"). Admin refleja
//     lo que se le debe y se le paga a cada proveedor, así que quedan en "Para revisar" y se
//     importan a mano solo si el proveedor emitió la NC (Francisco, 19/12/26)
//
// Lo que ya estaba cargado en los dos sistemas antes de conectar no se toca: solo se vincula.
//
// Acción SIN sesión (la llama el trigger de Gajo con pg_net):
//   desde_gajo { id, op, campos } → relee el comprobante en Gajo y lo aplica. Para que nadie
//   pueda usarla con un id viejo, solo actúa sobre comprobantes creados (alta) o modificados
//   (cambio) en los últimos minutos.
// Acciones con sesión (super admin y administrador):
//   pendientes                      → comprobantes de Gajo sin vincular para revisar
//   importar { gajo_id }            → lo crea en Admin (o lo vincula si ya estaba cargado)
//   vincular { gajo_id, admin_id }  → lo une con un comprobante que ya está en Admin
//   diferencias                     → ya unidas cuyo monto difiere más de $10 (sin conciliar)
//   conciliar { admin_id, tabla, usar: 'gajo'|'admin' } → iguala a Gajo o deja el de Admin
//   sincronizar                     → respaldo del aviso automático: importa lo nuevo que no
//                                     llegó, aplica correcciones y anulaciones
import { createClient } from '@supabase/supabase-js';

const ADMIN_URL = process.env.SUPABASE_URL || 'https://kvdnbnfcfhxxznxngxre.supabase.co';
const ADMIN_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GAJO_URL = process.env.GAJO_SUPABASE_URL || 'https://duwxclppeqqqiovalnjn.supabase.co';
const GAJO_KEY = process.env.GAJO_SERVICE_ROLE_KEY;
const TERO_ID = '6a36ee05-063b-4e42-973a-c05a8b003431';
// Desde cuándo entra todo solo. Lo cargado en Gajo antes de esta hora se revisa a mano.
const AUTO_DESDE = '2026-12-20T03:00:00Z'; // 20/12/26 00:00 hora Argentina
// Comprobantes de Gajo con fecha desde acá que no están en Admin aparecen para revisar
// Francisco 19/12/26: lo anterior a noviembre queda como está (los sistemas se estaban armando)
const REVISAR_DESDE = '2026-11-01';
// Diferencia de monto que se toma como redondeo: hasta acá la factura queda conciliada sola
const TOLERANCIA = 10;
const VENTANA_AVISO_MIN = 15;

const json = (res, status, body) => res.status(status).json(body);
const opciones = { auth: { persistSession: false, autoRefreshToken: false } };
const esUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Mismo formato de número que usa Admin al cargar a mano ("A 0001-00012345")
const normalizarNumero = (valor) => {
  if (!valor) return '';
  const limpio = String(valor).trim().toUpperCase();
  const m = limpio.match(/^(ND|NC|[ABCMET])[\s-]*([0-9OIL]+)[\s-]+([0-9OIL]+)$/);
  if (!m) return limpio;
  const aDigitos = s => s.replace(/O/g, '0').replace(/[IL]/g, '1');
  return `${m[1]} ${aDigitos(m[2]).padStart(4, '0')}-${aDigitos(m[3]).padStart(8, '0')}`;
};
// Punto de venta y número, sin letras ni ceros: "A 0001-00012345" y "1-12345" son el mismo
const clave = (n) => {
  const ds = String(n || '').match(/\d+/g) || [];
  if (!ds.length) return null;
  return { pv: ds.length >= 2 ? parseInt(ds[ds.length - 2], 10) : null, nro: parseInt(ds[ds.length - 1], 10) };
};
const mismoNumero = (a, b) => {
  const x = clave(a), y = clave(b);
  return !!(x && y && x.nro > 0 && x.nro === y.nro && (x.pv === y.pv || x.pv === null || y.pv === null));
};
const sumarDias = (fecha, dias) => {
  const d = new Date(fecha + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + (parseInt(dias, 10) || 0));
  return d.toISOString().slice(0, 10);
};
const esNC = (gf) => gf.tipo === 'nota_credito';
const etiqueta = (gf) => `${gf.proveedores?.nombre?.trim() || '?'} ${gf.numero_factura} ($${r2(Math.abs(gf.total)).toLocaleString('es-AR')})`;

const SELECT_GAJO = 'id, numero_factura, fecha, total, tipo, activo, factura_origen_id, notas, percepciones, created_at, updated_at, proveedores(codigo, nombre)';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  if (!ADMIN_KEY) return json(res, 500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de Vercel' });
  if (!GAJO_KEY) return json(res, 503, { error: 'Falta GAJO_SERVICE_ROLE_KEY en las variables de Vercel' });

  const admin = createClient(ADMIN_URL, ADMIN_KEY, opciones);
  const gajo = createClient(GAJO_URL, GAJO_KEY, opciones);
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch { return json(res, 400, { error: 'Pedido inválido' }); }
  const ctx = { admin, gajo };

  if (body.accion === 'desde_gajo') {
    try { return json(res, 200, await desdeGajo(ctx, body)); }
    catch (e) { return json(res, 502, { error: `No se pudo aplicar la factura de Gajo: ${e.message || e}` }); }
  }

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(res, 401, { error: 'Sin sesión' });
  const { data: quien, error: errUser } = await admin.auth.getUser(token);
  if (errUser || !quien?.user) return json(res, 401, { error: 'Sesión inválida o vencida' });
  const { data: yo } = await admin.from('perfiles').select('rol, activo').eq('user_id', quien.user.id).maybeSingle();
  if (!yo?.activo || !['superadmin', 'administrador'].includes(yo.rol)) return json(res, 403, { error: 'Solo administradores' });

  try {
    switch (body.accion) {
      case 'pendientes': return json(res, 200, await pendientes(ctx));
      case 'importar': {
        if (!esUuid(body.gajo_id)) return json(res, 400, { error: 'Falta el comprobante' });
        const gf = await leerGajo(ctx, body.gajo_id);
        if (!gf) return json(res, 404, { error: 'No está en Gajo (Tero)' });
        if (await vinculado(ctx, gf.id)) return json(res, 200, { yaEstaba: true });
        if (gf.fecha < REVISAR_DESDE) return json(res, 400, { error: 'Es anterior a noviembre 2026: no se carga en Admin' });
        return json(res, 200, await importar(ctx, gf, { manual: true }));
      }
      case 'vincular': return json(res, 200, await vincular(ctx, body));
      case 'diferencias': return json(res, 200, await diferencias(ctx));
      case 'conciliar': return json(res, 200, await conciliar(ctx, body));
      case 'sincronizar': return json(res, 200, await sincronizar(ctx));
      default: return json(res, 400, { error: 'Acción desconocida' });
    }
  } catch (e) {
    return json(res, 502, { error: `Gajo: ${e.message || e}` });
  }
}

// ---------- Lectura ----------
async function leerGajo({ gajo }, id) {
  const { data, error } = await gajo.from('facturas_proveedor').select(SELECT_GAJO)
    .eq('id', id).eq('restaurante_id', TERO_ID).maybeSingle();
  if (error) throw error;
  return data;
}
async function vinculado({ admin }, gajoId) {
  const { data: f, error } = await admin.from('facturas').select('*').eq('gajo_id', gajoId).maybeSingle();
  if (error) throw error;
  if (f) return { tabla: 'facturas', fila: f };
  const { data: n, error: e2 } = await admin.from('notas_credito').select('*').eq('gajo_id', gajoId).maybeSingle();
  if (e2) throw e2;
  return n ? { tabla: 'notas_credito', fila: n } : null;
}
async function proveedorAdmin({ admin }, codigo) {
  if (!codigo) return null;
  const { data, error } = await admin.from('proveedores').select('id, nombre, codigo, condicion_pago').eq('codigo', codigo).maybeSingle();
  if (error) throw error;
  return data;
}

// ---------- Desglose (subtotal, IVA y percepciones) ----------
// Gajo guarda el neto por ítem con su % de IVA y las percepciones aparte; Admin tiene
// bruto + IVA, un segundo bruto + IVA y "otras retenciones". Solo se completa si el
// desglose da exactamente el total de Gajo (±$1); si no, queda solo el total, como antes.
const IVAS_ADMIN = [0, 10.5, 21];
async function desgloseGajo({ gajo }, gf) {
  const { data: items, error } = await gajo.from('factura_items').select('subtotal, iva_porcentaje, no_llego')
    .eq('factura_id', gf.id).eq('restaurante_id', TERO_ID);
  if (error || !items?.length) return null;
  const porIva = {};
  for (const it of items) {
    if (it.no_llego) continue;
    const iva = it.iva_porcentaje == null ? 21 : Number(it.iva_porcentaje);
    porIva[iva] = (porIva[iva] || 0) + (Number(it.subtotal) || 0);
  }
  const tasas = Object.keys(porIva).map(Number).filter(t => r2(porIva[t]) !== 0).sort((a, b) => porIva[b] - porIva[a]);
  if (!tasas.length || tasas.length > 2 || tasas.some(t => !IVAS_ADMIN.includes(t))) return null;
  const percepciones = r2((Array.isArray(gf.percepciones) ? gf.percepciones : []).reduce((s, p) => s + (Number(p?.valor) || 0), 0));
  const d = {
    bruto: r2(porIva[tasas[0]]), iva_porcentaje: tasas[0],
    bruto2: tasas[1] !== undefined ? r2(porIva[tasas[1]]) : 0, iva_porcentaje2: tasas[1] !== undefined ? tasas[1] : 10.5,
    otras_retenciones: percepciones,
  };
  const total = d.bruto * (1 + d.iva_porcentaje / 100) + d.bruto2 * (1 + d.iva_porcentaje2 / 100) + d.otras_retenciones;
  return Math.abs(total - Math.abs(Number(gf.total))) <= 1 ? d : null;
}

// ---------- Alta ----------
async function importar(ctx, gf, { manual = false } = {}) {
  const { admin } = ctx;
  if (gf.activo === false) return { ignorado: 'anulada en Gajo' };
  if (r2(gf.total) === 0) return { ignorado: 'sin cargo ($0)' };
  if (esNC(gf) && !manual) return { ncRevisar: etiqueta(gf) };
  const prov = await proveedorAdmin(ctx, gf.proveedores?.codigo);
  if (!prov) return { pendiente: `El proveedor ${gf.proveedores?.nombre || ''} no tiene código o no está en Admin` };

  const tabla = esNC(gf) ? 'notas_credito' : 'facturas';
  // ¿Ya la cargaron a mano en Admin? Mismo proveedor y mismo número → se vincula, no se duplica
  const { data: candidatas, error } = await admin.from(tabla).select('id, numero, monto, fecha')
    .eq('proveedor_id', prov.id).is('gajo_id', null).range(0, 4999);
  if (error) throw error;
  const igual = candidatas.find(c => mismoNumero(c.numero, gf.numero_factura));
  if (igual) {
    const conciliada = Math.abs(r2(igual.monto) - r2(Math.abs(gf.total))) <= TOLERANCIA;
    const { error: e } = await admin.from(tabla).update({ gajo_id: gf.id, gajo_conciliada: conciliada }).eq('id', igual.id).is('gajo_id', null);
    if (e) throw e;
    return { vinculada: etiqueta(gf), admin_id: igual.id, tabla };
  }

  const monto = r2(Math.abs(gf.total));
  if (tabla === 'facturas') {
    const { data, error: e } = await admin.from('facturas').insert({
      proveedor_id: prov.id, numero: normalizarNumero(gf.numero_factura), monto, fecha: gf.fecha,
      vencimiento: sumarDias(gf.fecha, prov.condicion_pago), estado: 'pendiente',
      concepto: 'Cargada en Gajo', gajo_id: gf.id, gajo_conciliada: true,
      ...(await desgloseGajo(ctx, gf) || {}),
    }).select('id').single();
    if (e?.code === '23505') return yaCreada(ctx, gf);
    if (e) throw e;
    return { creada: etiqueta(gf), admin_id: data.id, tabla };
  }
  let facturaId = null;
  if (gf.factura_origen_id) {
    const { data: fo } = await admin.from('facturas').select('id').eq('gajo_id', gf.factura_origen_id).maybeSingle();
    facturaId = fo?.id || null;
  }
  const { data, error: e } = await admin.from('notas_credito').insert({
    proveedor_id: prov.id, numero: normalizarNumero(gf.numero_factura), monto, fecha: gf.fecha,
    factura_id: facturaId, concepto: 'Cargada en Gajo', gajo_id: gf.id, gajo_conciliada: true,
  }).select('id').single();
  if (e?.code === '23505') return yaCreada(ctx, gf);
  if (e) throw e;
  return { creada: etiqueta(gf), admin_id: data.id, tabla };
}
// Otro aviso la creó un instante antes: se le aplican los datos actuales de Gajo
async function yaCreada(ctx, gf) {
  const v = await vinculado(ctx, gf.id);
  return v ? aplicarCambios(ctx, v, gf, ['numero_factura', 'fecha', 'total', 'proveedor_id']) : { ignorado: 'carrera sin resolver' };
}

// ---------- Cambios y anulación ----------
async function tienePagosONC({ admin }, facturaId) {
  const [{ count: p }, { count: n }] = await Promise.all([
    admin.from('pagos').select('id', { count: 'exact', head: true }).eq('factura_id', facturaId),
    admin.from('notas_credito').select('id', { count: 'exact', head: true }).eq('factura_id', facturaId),
  ]);
  return (p || 0) + (n || 0) > 0;
}
async function marcarParaRevisar({ admin }, tabla, fila, motivo) {
  const aviso = `⚠ Revisar: ${motivo}`;
  if ((fila.concepto || '').includes(aviso)) return;
  const { error } = await admin.from(tabla).update({ concepto: fila.concepto ? `${aviso} · ${fila.concepto}` : aviso }).eq('id', fila.id);
  if (error) throw error;
}
async function anular(ctx, { tabla, fila }, gf) {
  const { admin } = ctx;
  if (tabla === 'facturas') {
    if (await tienePagosONC(ctx, fila.id)) {
      await marcarParaRevisar(ctx, tabla, fila, 'anulada en Gajo pero tiene pagos o notas de crédito');
      return { revisar: etiqueta(gf), motivo: 'anulada en Gajo con pagos' };
    }
    const { error: e1 } = await admin.from('anulaciones').insert({ tipo: 'factura', datos_originales: fila, motivo: 'Anulada en Gajo' });
    if (e1) throw e1;
  }
  const { error } = await admin.from(tabla).delete().eq('id', fila.id);
  if (error) throw error;
  if (tabla === 'notas_credito' && fila.factura_id) await recalcularEstado(ctx, fila.factura_id);
  return { anulada: etiqueta(gf) };
}
async function recalcularEstado({ admin }, facturaId) {
  const { data: f } = await admin.from('facturas').select('id, monto, estado').eq('id', facturaId).maybeSingle();
  if (!f) return;
  const [{ data: pagos }, { data: ncs }] = await Promise.all([
    admin.from('pagos').select('monto').eq('factura_id', facturaId).eq('tipo', 'factura').eq('estado_pago', 'confirmado'),
    admin.from('notas_credito').select('monto').eq('factura_id', facturaId),
  ]);
  const saldo = r2(f.monto - (pagos || []).reduce((s, p) => s + Number(p.monto), 0) - (ncs || []).reduce((s, n) => s + Number(n.monto), 0));
  const estado = saldo <= 0 ? 'pagada' : 'pendiente';
  if (estado !== f.estado) await admin.from('facturas').update({ estado }).eq('id', facturaId);
}
// Aplica los campos que cambiaron en Gajo sobre el comprobante vinculado de Admin
async function aplicarCambios(ctx, vinc, gf, campos) {
  const { admin } = ctx;
  const { tabla, fila } = vinc;
  if (campos.includes('activo') && gf.activo === false) return anular(ctx, vinc, gf);

  const cambios = {};
  const monto = r2(Math.abs(gf.total));
  if (campos.includes('numero_factura') && !mismoNumero(fila.numero, gf.numero_factura)) cambios.numero = normalizarNumero(gf.numero_factura);
  if (campos.includes('fecha') && fila.fecha !== gf.fecha) {
    cambios.fecha = gf.fecha;
    if (tabla === 'facturas') {
      const prov = await proveedorAdmin(ctx, gf.proveedores?.codigo);
      cambios.vencimiento = sumarDias(gf.fecha, prov?.condicion_pago);
    }
  }
  if (campos.includes('total') && r2(fila.monto) !== monto) {
    if (monto === 0) {
      await marcarParaRevisar(ctx, tabla, fila, 'en Gajo quedó en $0');
      return { revisar: etiqueta(gf), motivo: 'total $0 en Gajo' };
    }
    cambios.monto = monto;
    cambios.gajo_conciliada = true;
  }
  if (campos.includes('proveedor_id')) {
    const prov = await proveedorAdmin(ctx, gf.proveedores?.codigo);
    if (prov && prov.id !== fila.proveedor_id) {
      if (tabla === 'facturas' && await tienePagosONC(ctx, fila.id)) {
        await marcarParaRevisar(ctx, tabla, fila, `en Gajo se pasó a ${prov.nombre}, pero tiene pagos`);
      } else cambios.proveedor_id = prov.id;
    }
  }
  if (tabla === 'facturas') {
    const d = await desgloseGajo(ctx, gf);
    if (d && Object.keys(d).some(k => r2(fila[k] ?? 0) !== r2(d[k]))) Object.assign(cambios, d);
  }
  if (!Object.keys(cambios).length) return { sinCambios: true };

  if (cambios.monto !== undefined && tabla === 'facturas') {
    await admin.from('modificaciones').insert({
      tipo: 'factura', referencia_id: fila.id, datos_originales: fila, campo_modificado: 'monto',
      valor_anterior: fila.monto, valor_nuevo: cambios.monto, motivo: 'Corregida en Gajo',
      fecha_modificacion: new Date().toISOString(),
    });
  }
  const { error } = await admin.from(tabla).update(cambios).eq('id', fila.id);
  if (error) throw error;
  if (cambios.monto !== undefined) await recalcularEstado(ctx, tabla === 'facturas' ? fila.id : fila.factura_id);
  return { actualizada: etiqueta(gf), campos: Object.keys(cambios).filter(c => c !== 'gajo_conciliada') };
}

// Lo cargado ANTES de conectar los sistemas manda Admin: nunca se cambia ni se anula desde Gajo
// (si no, aparecen deudas o saldos a favor con proveedores que no son reales). Francisco, 19/12/26.
// Solo se corrige con Gajo lo que entró a Admin desde Gajo.
function vinoDeGajo(v, gf) {
  return gf.created_at >= AUTO_DESDE || (v.fila.concepto || '').includes('Cargada en Gajo');
}

// ---------- Aviso automático desde Gajo ----------
async function desdeGajo(ctx, body) {
  if (!esUuid(body.id)) return { ignorado: 'id inválido' };
  const gf = await leerGajo(ctx, body.id);
  if (!gf) return { ignorado: 'no es un comprobante de Tero' };
  const minutos = (t) => (Date.now() - new Date(t).getTime()) / 60000;
  const vinc = await vinculado(ctx, gf.id);

  if (!vinc) {
    // Solo se da de alta lo recién creado en Gajo (o recién reactivado)
    const reciente = minutos(gf.created_at) <= VENTANA_AVISO_MIN
      || (Array.isArray(body.campos) && body.campos.includes('activo') && gf.activo && minutos(gf.updated_at) <= VENTANA_AVISO_MIN && gf.created_at >= AUTO_DESDE);
    if (!reciente) return { ignorado: 'sin vincular: queda para revisar en Admin' };
    return importar(ctx, gf);
  }
  if (!vinoDeGajo(vinc, gf)) return { ignorado: 'cargada antes de conectar: manda Admin' };
  if (minutos(gf.updated_at) > VENTANA_AVISO_MIN) return { ignorado: 'aviso viejo' };
  const campos = (Array.isArray(body.campos) ? body.campos : []).filter(c => ['numero_factura', 'fecha', 'total', 'activo', 'proveedor_id'].includes(c));
  return aplicarCambios(ctx, vinc, gf, campos);
}

// ---------- Revisión y respaldo ----------
async function todosGajo({ gajo }, desdeFecha) {
  const { data, error } = await gajo.from('facturas_proveedor').select(SELECT_GAJO)
    .eq('restaurante_id', TERO_ID).gte('fecha', desdeFecha).order('fecha').range(0, 4999);
  if (error) throw error;
  return data;
}
async function vinculadosAdmin({ admin }) {
  const [{ data: f, error: e1 }, { data: n, error: e2 }] = await Promise.all([
    admin.from('facturas').select('*').not('gajo_id', 'is', null).range(0, 9999),
    admin.from('notas_credito').select('*').not('gajo_id', 'is', null).range(0, 9999),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const m = new Map();
  f.forEach(x => m.set(x.gajo_id, { tabla: 'facturas', fila: x }));
  n.forEach(x => m.set(x.gajo_id, { tabla: 'notas_credito', fila: x }));
  return m;
}

async function pendientes(ctx) {
  const { admin } = ctx;
  const [g, vinc] = await Promise.all([todosGajo(ctx, REVISAR_DESDE), vinculadosAdmin(ctx)]);
  const lista = g.filter(x => x.activo !== false && r2(x.total) !== 0 && !vinc.has(x.id));
  if (!lista.length) return { pendientes: [] };

  const codigos = [...new Set(lista.map(x => x.proveedores?.codigo).filter(Boolean))];
  const { data: provs } = await admin.from('proveedores').select('id, codigo, nombre').in('codigo', codigos.length ? codigos : ['-']);
  const provPorCodigo = Object.fromEntries((provs || []).map(p => [p.codigo, p]));
  const ids = (provs || []).map(p => p.id);
  const desde = sumarDias(REVISAR_DESDE, -30);
  const [{ data: fs }, { data: ns }] = await Promise.all([
    admin.from('facturas').select('id, proveedor_id, numero, monto, fecha, estado').in('proveedor_id', ids.length ? ids : [-1]).is('gajo_id', null).gte('fecha', desde),
    admin.from('notas_credito').select('id, proveedor_id, numero, monto, fecha').in('proveedor_id', ids.length ? ids : [-1]).is('gajo_id', null).gte('fecha', desde),
  ]);
  const dias = (a, b) => Math.abs((new Date(a) - new Date(b)) / 86400000);

  return {
    pendientes: lista.map(x => {
      const prov = provPorCodigo[x.proveedores?.codigo];
      const pool = (esNC(x) ? ns : fs) || [];
      const monto = r2(Math.abs(x.total));
      const sugerencias = prov ? pool
        .filter(a => a.proveedor_id === prov.id && (mismoNumero(a.numero, x.numero_factura) || dias(a.fecha, x.fecha) <= 10))
        .map(a => ({ ...a, mismoNumero: mismoNumero(a.numero, x.numero_factura), difMonto: r2(Number(a.monto) - monto) }))
        .sort((a, b) => (b.mismoNumero - a.mismoNumero) || (Math.abs(a.difMonto) - Math.abs(b.difMonto)))
        .slice(0, 4) : [];
      return {
        gajo_id: x.id, tipo: esNC(x) ? 'nota_credito' : 'factura', numero: x.numero_factura, fecha: x.fecha, monto,
        proveedor: prov ? { id: prov.id, nombre: prov.nombre, codigo: prov.codigo } : null,
        proveedorGajo: x.proveedores?.nombre?.trim() || null, cargadaEnGajo: x.created_at, sugerencias,
      };
    }),
  };
}

async function vincular(ctx, body) {
  const { admin } = ctx;
  if (!esUuid(body.gajo_id) || !Number.isInteger(body.admin_id)) return { error: 'Faltan datos' };
  const gf = await leerGajo(ctx, body.gajo_id);
  if (!gf) return { error: 'No está en Gajo (Tero)' };
  if (await vinculado(ctx, gf.id)) return { error: 'Ese comprobante de Gajo ya está vinculado' };
  const tabla = esNC(gf) ? 'notas_credito' : 'facturas';
  const prov = await proveedorAdmin(ctx, gf.proveedores?.codigo);
  const { data: fila, error } = await admin.from(tabla).select('id, proveedor_id, gajo_id, monto').eq('id', body.admin_id).maybeSingle();
  if (error) throw error;
  if (!fila) return { error: 'No se encontró el comprobante en Admin' };
  if (fila.gajo_id) return { error: 'Ese comprobante de Admin ya está vinculado con otro de Gajo' };
  if (!prov || fila.proveedor_id !== prov.id) return { error: 'Son de proveedores distintos' };
  const conciliada = Math.abs(r2(fila.monto) - r2(Math.abs(gf.total))) <= TOLERANCIA;
  const { error: e } = await admin.from(tabla).update({ gajo_id: gf.id, gajo_conciliada: conciliada }).eq('id', fila.id).is('gajo_id', null);
  if (e) throw e;
  return { vinculada: etiqueta(gf), admin_id: fila.id, conciliada };
}

// Respaldo del aviso: lo nuevo que no llegó, correcciones y anulaciones de lo traído
async function sincronizar(ctx) {
  const [g, vinc] = await Promise.all([todosGajo(ctx, '2000-01-01'), vinculadosAdmin(ctx)]);
  const r = { creadas: [], vinculadas: [], actualizadas: [], anuladas: [], revisar: [], sinProveedor: [], ncRevisar: [] };
  for (const gf of g) {
    const v = vinc.get(gf.id);
    let out = null;
    if (!v) {
      if (gf.created_at < AUTO_DESDE) continue; // lo anterior se revisa a mano (pendientes)
      out = await importar(ctx, gf);
    } else if (!vinoDeGajo(v, gf)) {
      continue; // cargada antes de conectar: manda Admin, no se toca
    } else if (gf.activo === false) {
      out = await anular(ctx, v, gf);
    } else {
      // Solo lo que vino de Gajo se corrige con los datos de Gajo. Lo cargado antes en los
      // dos sistemas queda como está en Admin (ya tiene pagos y puede diferir por centavos).
      out = await aplicarCambios(ctx, v, gf, ['numero_factura', 'fecha', 'total', 'proveedor_id']);
    }
    if (!out) continue;
    if (out.creada) r.creadas.push(out.creada);
    else if (out.vinculada) r.vinculadas.push(out.vinculada);
    else if (out.actualizada) r.actualizadas.push(`${out.actualizada}: ${out.campos.join(', ')}`);
    else if (out.anulada) r.anuladas.push(out.anulada);
    else if (out.revisar) r.revisar.push(`${out.revisar} (${out.motivo})`);
    else if (out.ncRevisar) r.ncRevisar.push(out.ncRevisar);
    else if (out.pendiente) r.sinProveedor.push(`${etiqueta(gf)}: ${out.pendiente}`);
  }
  return r;
}

// ---------- Diferencias de monto en lo ya unido ----------
async function diferencias(ctx) {
  const { admin, gajo } = ctx;
  const [{ data: fs, error: e1 }, { data: ns, error: e2 }] = await Promise.all([
    admin.from('facturas').select('id, numero, monto, fecha, estado, proveedor_id, gajo_id, proveedores(nombre)').not('gajo_id', 'is', null).or('gajo_conciliada.is.null,gajo_conciliada.eq.false').range(0, 4999),
    admin.from('notas_credito').select('id, numero, monto, fecha, proveedor_id, gajo_id, proveedores(nombre)').not('gajo_id', 'is', null).or('gajo_conciliada.is.null,gajo_conciliada.eq.false').range(0, 4999),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const filas = [...fs.map(f => ({ ...f, tabla: 'facturas' })), ...ns.map(n => ({ ...n, tabla: 'notas_credito' }))];
  if (!filas.length) return { diferencias: [] };
  const ids = filas.map(f => f.gajo_id);
  const totales = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await gajo.from('facturas_proveedor').select('id, numero_factura, fecha, total')
      .eq('restaurante_id', TERO_ID).in('id', ids.slice(i, i + 200));
    if (error) throw error;
    data.forEach(g => { totales[g.id] = g; });
  }
  const pagadas = new Set();
  const facturaIds = fs.map(f => f.id);
  if (facturaIds.length) {
    const { data: ps } = await admin.from('pagos').select('factura_id').in('factura_id', facturaIds);
    (ps || []).forEach(p => pagadas.add(p.factura_id));
  }
  return {
    diferencias: filas.filter(f => totales[f.gajo_id]).map(f => {
      const g = totales[f.gajo_id];
      const montoGajo = r2(Math.abs(g.total));
      return {
        admin_id: f.id, tabla: f.tabla, proveedor: f.proveedores?.nombre || '?', numero: f.numero, numeroGajo: g.numero_factura,
        fecha: f.fecha, fechaGajo: g.fecha, montoAdmin: r2(f.monto), montoGajo, dif: r2(Number(f.monto) - montoGajo),
        estado: f.estado || null, tienePagos: pagadas.has(f.id),
      };
    }).sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif)),
  };
}

async function conciliar(ctx, body) {
  const { admin, gajo } = ctx;
  const tabla = body.tabla === 'notas_credito' ? 'notas_credito' : 'facturas';
  if (!Number.isInteger(body.admin_id) || !['gajo', 'admin'].includes(body.usar)) return { error: 'Faltan datos' };
  const { data: fila, error } = await admin.from(tabla).select('*').eq('id', body.admin_id).maybeSingle();
  if (error) throw error;
  if (!fila?.gajo_id) return { error: 'No está unida con Gajo' };
  if (body.usar === 'gajo' && fila.fecha < REVISAR_DESDE) return { error: 'Es anterior a noviembre 2026: queda como está en Admin' };
  if (body.usar === 'admin') {
    const { error: e } = await admin.from(tabla).update({ gajo_conciliada: true }).eq('id', fila.id);
    if (e) throw e;
    return { conciliada: true, monto: r2(fila.monto) };
  }
  const { data: g, error: eg } = await gajo.from('facturas_proveedor').select('total').eq('id', fila.gajo_id).eq('restaurante_id', TERO_ID).maybeSingle();
  if (eg) throw eg;
  if (!g) return { error: 'Ya no está en Gajo' };
  const monto = r2(Math.abs(g.total));
  if (tabla === 'facturas') {
    await admin.from('modificaciones').insert({
      tipo: 'factura', referencia_id: fila.id, datos_originales: fila, campo_modificado: 'monto',
      valor_anterior: fila.monto, valor_nuevo: monto, motivo: 'Conciliación con Gajo',
      fecha_modificacion: new Date().toISOString(),
    });
  }
  const { error: e } = await admin.from(tabla).update({ monto, gajo_conciliada: true }).eq('id', fila.id);
  if (e) throw e;
  await recalcularEstado(ctx, tabla === 'facturas' ? fila.id : fila.factura_id);
  return { conciliada: true, monto, anterior: r2(fila.monto) };
}
