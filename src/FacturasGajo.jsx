// Panel de Facturas: lo que llega de Gajo (Tero).
// - Avisa qué facturas entraron solas desde Gajo en los últimos días
// - Lista los comprobantes de Gajo que no están en Admin, para importarlos o vincularlos
//   con uno ya cargado (no se importan solos los anteriores a la conexión: podrían estar pagados)
// - Diferencias: facturas ya unidas cuyo monto difiere más de $10 (redondeo). Se resuelven
//   igualando al monto de Gajo o dejando el de Admin; las demás quedan conciliadas
// - Botón "Traer de Gajo": respaldo del aviso automático
import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Download, Link2, ChevronDown, ChevronUp, X } from 'lucide-react';

// El respaldo automático corre una vez por sesión, no cada vez que se entra a Facturas
let yaSincronizado = false;

export default function FacturasGajo({ llamar, facturas, formatCurrency, formatDate, onCambios }) {
  const [pendientes, setPendientes] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [trabajando, setTrabajando] = useState(null); // gajo_id en curso o 'sync'
  const [mensaje, setMensaje] = useState('');
  const [verRevisar, setVerRevisar] = useState(false);
  const [verLlegadas, setVerLlegadas] = useState(false);
  const [elegida, setElegida] = useState({}); // gajo_id → id de Admin para vincular
  const [difs, setDifs] = useState(null);
  const [verDifs, setVerDifs] = useState(false);

  const llegadas = useMemo(() => {
    const desde = Date.now() - 7 * 86400000;
    return facturas
      .filter(f => f.gajo_id && (f.concepto || '').includes('Cargada en Gajo') && new Date(f.created_at).getTime() >= desde)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [facturas]);
  const aRevisar = useMemo(() => facturas.filter(f => f.gajo_id && (f.concepto || '').includes('⚠ Revisar')), [facturas]);

  const cargarPendientes = async () => {
    setCargando(true);
    const [r, d] = await Promise.all([llamar('pendientes'), llamar('diferencias')]);
    setCargando(false);
    if (r.error) { setMensaje(r.error); return; }
    setPendientes(r.pendientes || []);
    if (!d.error) setDifs(d.diferencias || []);
  };
  const conciliar = async (d, usar) => {
    setTrabajando(`d${d.admin_id}`);
    const r = await llamar('conciliar', { admin_id: d.admin_id, tabla: d.tabla, usar });
    setTrabajando(null);
    if (r.error) { setMensaje(r.error); return; }
    setMensaje(usar === 'gajo'
      ? `${d.proveedor} ${d.numero}: monto cambiado de ${formatCurrency(r.anterior)} a ${formatCurrency(r.monto)} (queda en Modificaciones)`
      : `${d.proveedor} ${d.numero}: queda con el monto de Admin, ${formatCurrency(r.monto)}`);
    setDifs(ds => ds.filter(x => !(x.admin_id === d.admin_id && x.tabla === d.tabla)));
    if (usar === 'gajo') await onCambios();
  };

  const sincronizar = async (silencioso = false) => {
    setTrabajando('sync');
    const r = await llamar('sincronizar');
    setTrabajando(null);
    if (r.error) { if (!silencioso) setMensaje(`No se pudo traer de Gajo: ${r.error}`); return; }
    const partes = [
      r.creadas?.length && `Nuevas (${r.creadas.length}): ${r.creadas.join(', ')}`,
      r.vinculadas?.length && `Ya estaban cargadas, quedaron unidas (${r.vinculadas.length}): ${r.vinculadas.join(', ')}`,
      r.actualizadas?.length && `Corregidas (${r.actualizadas.length}): ${r.actualizadas.join('; ')}`,
      r.anuladas?.length && `Anuladas (${r.anuladas.length}): ${r.anuladas.join(', ')}`,
      r.revisar?.length && `Para revisar (${r.revisar.length}): ${r.revisar.join('; ')}`,
      r.ncRevisar?.length && `Notas de crédito de Gajo para revisar (${r.ncRevisar.length}): ${r.ncRevisar.join(', ')}`,
      r.sinProveedor?.length && `Sin proveedor en Admin (${r.sinProveedor.length}): ${r.sinProveedor.join('; ')}`,
    ].filter(Boolean);
    if (partes.length) { await onCambios(); setMensaje(partes.join(' · ')); }
    else if (!silencioso) setMensaje('Admin ya tiene todo lo nuevo de Gajo');
    await cargarPendientes();
  };

  // Al entrar: respaldo del aviso automático (una vez)
  useEffect(() => {
    if (yaSincronizado) { cargarPendientes(); return; }
    yaSincronizado = true;
    sincronizar(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const importar = async (p) => {
    setTrabajando(p.gajo_id);
    const r = await llamar('importar', { gajo_id: p.gajo_id });
    setTrabajando(null);
    if (r.error) { setMensaje(r.error); return; }
    setMensaje(r.creada ? `Importada: ${r.creada}` : r.vinculada ? `Ya estaba cargada, quedó unida: ${r.vinculada}`
      : r.pendiente || r.ignorado || 'Listo');
    await onCambios();
    await cargarPendientes();
  };
  const vincular = async (p) => {
    const adminId = elegida[p.gajo_id];
    if (!adminId) return;
    setTrabajando(p.gajo_id);
    const r = await llamar('vincular', { gajo_id: p.gajo_id, admin_id: Number(adminId) });
    setTrabajando(null);
    if (r.error) { setMensaje(r.error); return; }
    setMensaje(`Unida con la que ya estaba en Admin: ${r.vinculada}`);
    await onCambios();
    await cargarPendientes();
  };

  const nPend = pendientes?.length || 0;

  return (
    <div className="glass rounded-2xl p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-700">Gajo</span>
        <button onClick={() => setVerLlegadas(v => !v)} disabled={!llegadas.length}
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 disabled:opacity-60">
          Llegaron en 7 días: <b>{llegadas.length}</b>
          {llegadas.length > 0 && (verLlegadas ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
        </button>
        <button onClick={() => setVerRevisar(v => !v)} disabled={!nPend}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg ${nPend ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-slate-500'}`}>
          {cargando && pendientes === null ? 'Revisando…' : <>Para revisar: <b>{nPend}</b></>}
          {nPend > 0 && (verRevisar ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
        </button>
        <button onClick={() => setVerDifs(v => !v)} disabled={!difs?.length}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg ${difs?.length ? 'bg-orange-50 text-orange-700' : 'bg-slate-50 text-slate-500'}`}
          title="Facturas cargadas en los dos sistemas con montos distintos (más de $10)">
          Diferencias: <b>{difs === null ? '…' : difs.length}</b>
          {difs?.length > 0 && (verDifs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
        </button>
        {aRevisar.length > 0 && (
          <span className="px-2 py-1 rounded-lg bg-red-50 text-red-700" title="Buscalas con '⚠ Revisar' en el buscador">
            Con aviso de Gajo: <b>{aRevisar.length}</b>
          </span>
        )}
        <div className="flex-1" />
        <button data-escritura onClick={() => sincronizar(false)} disabled={trabajando === 'sync'}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm whitespace-nowrap"
          title="Trae lo nuevo de Gajo que no llegó solo, correcciones y anulaciones">
          <RefreshCw className={`w-4 h-4 ${trabajando === 'sync' ? 'animate-spin' : ''}`} />
          Traer de Gajo
        </button>
      </div>

      {mensaje && (
        <div className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2">
          <span className="flex-1">{mensaje}</span>
          <button onClick={() => setMensaje('')} className="text-slate-400 hover:text-slate-600"><X className="w-3 h-3" /></button>
        </div>
      )}

      {verLlegadas && llegadas.length > 0 && (
        <div className="text-xs divide-y divide-slate-100 bg-white rounded-lg border border-slate-100">
          {llegadas.map(f => (
            <div key={f.id} className="flex flex-wrap gap-x-3 px-3 py-1.5">
              <span className="text-slate-500 w-20">{formatDate(f.fecha)}</span>
              <span className="font-medium text-slate-700 flex-1 min-w-[8rem]">{f.proveedor}</span>
              <span className="mono text-slate-500">{f.numero}</span>
              <span className="mono font-semibold text-slate-800 w-28 text-right">{formatCurrency(f.monto)}</span>
            </div>
          ))}
        </div>
      )}

      {verDifs && difs?.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-slate-500">
            Cargadas en los dos sistemas con montos distintos. <b>Usar Gajo</b> cambia el monto en Admin (queda registrado en
            Modificaciones y el saldo se recalcula); <b>Dejar Admin</b> la da por conciliada como está.
            Total de diferencias: {formatCurrency(difs.reduce((s, d) => s + d.dif, 0))}
          </p>
          <div className="max-h-96 overflow-y-auto space-y-1">
            {difs.map(d => (
              <div key={`${d.tabla}${d.admin_id}`} className="bg-white rounded-lg border border-slate-100 px-3 py-1.5 text-xs flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-slate-500 w-20">{formatDate(d.fecha)}</span>
                <span className="font-medium text-slate-700 flex-1 min-w-[8rem]">
                  {d.proveedor}{d.tabla === 'notas_credito' && <span className="ml-1 px-1.5 rounded bg-violet-50 text-violet-700">NC</span>}
                </span>
                <span className="mono text-slate-500" title={`En Gajo: ${d.numeroGajo}`}>{d.numero}</span>
                <span className="mono w-32 text-right whitespace-nowrap" title="Monto en Admin">A {formatCurrency(d.montoAdmin)}</span>
                <span className="mono w-32 text-right whitespace-nowrap" title="Monto en Gajo">G {formatCurrency(d.montoGajo)}</span>
                <span className={`mono w-28 text-right whitespace-nowrap font-semibold ${d.dif > 0 ? 'text-red-600' : 'text-emerald-700'}`} title="Admin menos Gajo">{formatCurrency(d.dif)}</span>
                {d.tienePagos && <span className="px-1.5 rounded bg-slate-100 text-slate-500" title="Tiene pagos cargados en Admin">con pagos</span>}
                <button data-escritura onClick={() => conciliar(d, 'admin')} disabled={trabajando === `d${d.admin_id}`}
                  className="px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">Dejar Admin</button>
                <button data-escritura onClick={() => conciliar(d, 'gajo')} disabled={trabajando === `d${d.admin_id}`}
                  className="px-2 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">Usar Gajo</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {verRevisar && nPend > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">
            Cargados en Gajo desde noviembre, antes de conectar los dos sistemas, y que no están en Admin. Lo anterior a noviembre queda como estaba. Si ya la cargaste con otro número,
            elegila y tocá <b>Unir</b>; si falta, <b>Importar</b> la crea como pendiente de pago.
          </p>
          <div className="max-h-96 overflow-y-auto space-y-2">
          {pendientes.map(p => (
            <div key={p.gajo_id} className="bg-white rounded-lg border border-slate-100 px-3 py-2 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-slate-500 w-20">{formatDate(p.fecha)}</span>
                <span className="font-medium text-slate-700 flex-1 min-w-[8rem]">
                  {p.proveedor?.nombre || <span className="text-red-600">{p.proveedorGajo} (sin código en Admin)</span>}
                  {p.tipo === 'nota_credito' && <span className="ml-1 px-1.5 rounded bg-violet-50 text-violet-700" title="En Gajo las NC también se usan para ajustes de costo. Importala solo si el proveedor la emitió">NC · importar solo si la emitió el proveedor</span>}
                </span>
                <span className="mono text-slate-500">{p.numero}</span>
                <span className="mono font-semibold text-slate-800 w-28 text-right">{formatCurrency(p.monto)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {p.sugerencias.length > 0 && (
                  <>
                    <select value={elegida[p.gajo_id] || ''} onChange={e => setElegida(s => ({ ...s, [p.gajo_id]: e.target.value }))}
                      className="px-2 py-1 rounded border border-slate-200 bg-white max-w-full">
                      <option value="">¿Es una de estas de Admin?</option>
                      {p.sugerencias.map(s => (
                        <option key={s.id} value={s.id}>
                          {formatDate(s.fecha)} · {s.numero} · {formatCurrency(s.monto)}
                          {s.mismoNumero ? ' · mismo número' : ''}{s.difMonto ? ` · dif. ${formatCurrency(s.difMonto)}` : ''}
                        </option>
                      ))}
                    </select>
                    <button data-escritura onClick={() => vincular(p)} disabled={!elegida[p.gajo_id] || trabajando === p.gajo_id}
                      className="flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                      <Link2 className="w-3 h-3" /> Unir
                    </button>
                  </>
                )}
                <button data-escritura onClick={() => importar(p)} disabled={!p.proveedor || trabajando === p.gajo_id}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
                  <Download className="w-3 h-3" /> Importar
                </button>
              </div>
            </div>
          ))}
          </div>
        </div>
      )}
    </div>
  );
}
