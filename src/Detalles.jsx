// Paneles de detalle (diseño D): se abren a la derecha al tocar una fila.
// Panel anclado: misma tarjeta que la tabla, alto de pantalla, cabecera fija y pestañas.
// En pantallas chicas ocupan toda la pantalla.
// Leen datos que ya están en memoria (y el historial de sueldos). Para cambiar algo
// usan los formularios de siempre, salvo "Pagar seleccionadas", que llama a la App.
import { useEffect, useMemo, useState } from 'react';
import { X, Edit3, DollarSign, TrendingUp, Copy, Check } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, ComposedChart, Line, CartesianGrid } from 'recharts';
import { supabase } from './supabase';

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const C = { tinta: '#33302e', gris: '#9c8e83', linea: '#e3d3c5', oxford: '#0f5499', petroleo: '#0d7680', bordo: '#990f3d', mandarina: '#b86b1c' };
const fechaLocal = (f) => new Date(f + 'T12:00:00');
const clave = (d) => `${d.getFullYear()}-${d.getMonth()}`;
// Últimos n meses, del más viejo al actual
const ultimosMeses = (n) => {
  const hoy = new Date();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - (n - 1 - i), 1);
    return { clave: clave(d), etiqueta: MESES_CORTOS[d.getMonth()] };
  });
};
export const compacto = (n) => {
  const v = Math.abs(n);
  if (v >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} M`;
  if (v >= 1e3) return `${Math.round(n / 1e3)} k`;
  return String(Math.round(n));
};
export const tooltipEstilo = { contentStyle: { background: '#fff9f3', border: '1px solid #e3d3c5', borderRadius: 6, fontSize: 12 }, labelStyle: { color: '#33302e' } };

// ---------- Piezas comunes ----------
export function PanelDetalle({ titulo, subtitulo, onCerrar, acciones, pestanas, pestana, onPestana, children }) {
  // Escape cierra el panel, salvo que haya un formulario abierto encima
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-abierto, .fixed.inset-0.bg-black\\/50, .fixed.inset-0.bg-black\\/40, .fixed.inset-0.bg-black\\/60')) onCerrar(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onCerrar]);

  return (
    <aside className="panel-detalle fixed inset-0 z-50 bg-papel p-3 lg:p-0 lg:z-auto lg:bg-transparent lg:ml-5 lg:sticky lg:top-14 lg:inset-auto">
      <div className="panel-cuerpo h-full lg:h-[calc(100vh-5rem)] flex flex-col bg-tarjeta border border-slate-200 rounded-xl overflow-hidden text-[13px]">
        {/* Cabecera fija */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-semibold text-slate-800 leading-snug truncate">{titulo}</h2>
              {subtitulo && <p className="text-xs text-slate-500 mt-0.5 truncate">{subtitulo}</p>}
            </div>
            <button onClick={onCerrar} className="p-1 -mr-1 text-slate-400 hover:text-slate-900 shrink-0" title="Cerrar (Esc)">
              <X className="w-5 h-5" />
            </button>
          </div>
          {acciones && <div className="flex flex-wrap gap-2 mt-3">{acciones}</div>}
        </div>
        {/* Pestañas */}
        {pestanas && (
          <div className="flex gap-5 px-5 border-b border-slate-200">
            {pestanas.map(p => (
              <button
                key={p.id}
                onClick={() => onPestana(p.id)}
                className={`py-2 text-[13px] transition-colors ${pestana === p.id ? 'font-semibold text-slate-900 shadow-[inset_0_-2px_0_#990f3d]' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {p.label}{p.contador != null && <span className="ml-1 text-xs text-slate-400">{p.contador}</span>}
              </button>
            ))}
          </div>
        )}
        {/* Cuerpo con su propio desplazamiento */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">{children}</div>
      </div>
    </aside>
  );
}

export function Dato({ etiqueta, children, mono }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-slate-200">
      <span className="text-slate-500 shrink-0">{etiqueta}</span>
      <span className={`text-right text-slate-800 min-w-0 break-words ${mono ? 'mono' : ''}`}>{children ?? '—'}</span>
    </div>
  );
}

function Bloque({ titulo, children, extra }) {
  return (
    <section>
      <div className="flex items-baseline justify-between mb-1 pb-1 border-b border-slate-800">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{titulo}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
}

// Fila de cifras: celdas separadas por líneas, como la franja del Dashboard
function Cifras({ items }) {
  return (
    <div className="grid gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <div key={i} className="bg-tarjeta px-3 py-2.5 min-w-0">
          <p className="text-[11px] text-slate-500 truncate">{it.etiqueta}</p>
          <p className={`mono text-[15px] font-semibold truncate ${it.clase || 'text-slate-800'}`}>{it.valor}</p>
          {it.nota && <p className={`text-[11px] truncate ${it.claseNota || 'text-slate-500'}`} title={it.nota}>{it.nota}</p>}
        </div>
      ))}
    </div>
  );
}

const Boton = ({ onClick, children, principal, escritura, disabled, title }) => (
  <button
    {...(escritura ? { 'data-escritura': true } : {})}
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 ${
      principal ? 'bg-blue-500 text-white hover:bg-blue-600' : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
    }`}
  >
    {children}
  </button>
);

function Copiar({ texto }) {
  const [ok, setOk] = useState(false);
  if (!texto) return null;
  return (
    <button
      onClick={async () => { try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* sin permiso de portapapeles */ } }}
      className="ml-2 inline-flex text-slate-400 hover:text-slate-800 align-middle" title="Copiar"
    >
      {ok ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

function FilaPago({ p, formatCurrency, formatDate, linea2, clase }) {
  return (
    <div className="flex justify-between gap-4 py-2 border-b border-slate-200">
      <div className="min-w-0">
        <p className="text-slate-800">{formatDate(p.fecha)} · {p.metodo || '—'}</p>
        {linea2 && <p className="text-[11px] text-slate-500 truncate">{linea2}</p>}
      </div>
      <span className={`mono shrink-0 ${clase || 'text-slate-800'}`}>{formatCurrency(p.monto)}</span>
    </div>
  );
}

// ---------- Factura de proveedor ----------
export function DetalleFactura({
  factura: f, proveedor, facturas, pagos, notasCredito, ordenesPago,
  pagoEsDeFactura, calcularSaldoFactura, formatCurrency, formatDate, hoyISO,
  onCerrar, onEditar, onPagar, onPagarVarias, onAbrirFactura, onVerFacturasProveedor,
}) {
  const [pestana, setPestana] = useState('factura');
  const [marcadas, setMarcadas] = useState([]);
  const [metodo, setMetodo] = useState('Transferencia');
  const [fechaPago, setFechaPago] = useState(hoyISO());
  const [pagando, setPagando] = useState(false);
  const [mensaje, setMensaje] = useState(null);

  // Al cambiar de proveedor se limpia la selección
  useEffect(() => { setMarcadas([]); setMensaje(null); }, [f.proveedor_id]);

  const numeroOrden = (id) => ordenesPago.find(o => o.id === id)?.numero;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const diasA = (fecha) => Math.round((fechaLocal(fecha) - hoy) / 86400000);
  const textoDias = (d) => d < 0 ? `vencida hace ${-d} ${-d === 1 ? 'día' : 'días'}` : d === 0 ? 'vence hoy' : `vence en ${d} ${d === 1 ? 'día' : 'días'}`;

  // --- Esta factura ---
  const pagosFactura = pagos.filter(p => p.tipo === 'factura' && pagoEsDeFactura(p, f)).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const ncFactura = notasCredito.filter(nc => nc.factura_id === f.id);
  const dias = diasA(f.vencimiento);
  const conSaldo = f.saldo > 0.005 && f.estado !== 'pagada';
  const tieneDesglose = parseFloat(f.bruto) > 0;
  const iva1 = tieneDesglose ? (parseFloat(f.bruto) || 0) * (parseFloat(f.iva_porcentaje) || 0) / 100 : 0;
  const iva2 = (parseFloat(f.bruto2) || 0) * (parseFloat(f.iva_porcentaje2) || 0) / 100;

  // --- Este proveedor ---
  const prov = useMemo(() => {
    const suyas = facturas.filter(x => x.proveedor_id === f.proveedor_id);
    // Pendientes con saldo real (descuenta confirmados, pagos en orden sin confirmar y NC)
    const pendientes = suyas
      .filter(x => x.estado !== 'pagada')
      .map(x => ({ ...x, ...calcularSaldoFactura(x, pagos, notasCredito) }))
      .filter(x => x.saldo > 0.005)
      .sort((a, b) => (a.vencimiento || '').localeCompare(b.vencimiento || ''));
    const deuda = pendientes.reduce((s, x) => s + x.saldo, 0);
    const vencido = pendientes.filter(x => diasA(x.vencimiento) < 0).reduce((s, x) => s + x.saldo, 0);

    // Cuántos días tardamos en pagarle: fecha del último pago confirmado − fecha de la factura,
    // sobre las facturas pagadas de los últimos 12 meses
    const haceUnAnio = new Date(hoy); haceUnAnio.setFullYear(haceUnAnio.getFullYear() - 1);
    const confirmadosProv = pagos.filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado' && parseInt(p.referencia_id) === f.proveedor_id);
    const demoras = suyas
      .filter(x => x.estado === 'pagada' && fechaLocal(x.fecha) >= haceUnAnio)
      .map(x => {
        const ps = confirmadosProv.filter(p => pagoEsDeFactura(p, x));
        if (!ps.length) return null;
        const ultimo = ps.reduce((m, p) => (p.fecha > m ? p.fecha : m), ps[0].fecha);
        return Math.max(0, Math.round((fechaLocal(ultimo) - fechaLocal(x.fecha)) / 86400000));
      })
      .filter(d => d != null);
    const promedioDias = demoras.length ? Math.round(demoras.reduce((s, d) => s + d, 0) / demoras.length) : null;

    // Compras de los últimos 6 meses
    const meses = ultimosMeses(6);
    const porMes = Object.fromEntries(meses.map(m => [m.clave, 0]));
    suyas.forEach(x => { const k = clave(fechaLocal(x.fecha)); if (k in porMes) porMes[k] += parseFloat(x.monto) || 0; });
    const compras = meses.map(m => ({ mes: m.etiqueta, total: Math.round(porMes[m.clave]) }));

    const ultimosPagos = confirmadosProv.slice().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '')).slice(0, 8);
    return { pendientes, deuda, vencido, promedioDias, compras, ultimosPagos };
  }, [facturas, pagos, notasCredito, f.proveedor_id]);

  const seleccion = prov.pendientes.filter(x => marcadas.includes(x.id));
  const totalSeleccion = seleccion.reduce((s, x) => s + x.saldo, 0);
  const alternar = (id) => setMarcadas(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id]));
  const todas = prov.pendientes.length > 0 && marcadas.length === prov.pendientes.length;

  const pagarSeleccion = async () => {
    if (!seleccion.length) return;
    if (!confirm(`¿Agregar ${seleccion.length} ${seleccion.length === 1 ? 'pago' : 'pagos'} por ${formatCurrency(totalSeleccion)} a la orden de pago pendiente (${metodo}, ${formatDate(fechaPago)})?`)) return;
    setPagando(true); setMensaje(null);
    const r = await onPagarVarias(seleccion, { metodo, fecha: fechaPago });
    setPagando(false);
    if (r?.error) setMensaje({ tipo: 'error', texto: r.error.message || 'No se pudo registrar' });
    else { setMensaje({ tipo: 'ok', texto: `Listo: ${seleccion.length} ${seleccion.length === 1 ? 'pago agregado' : 'pagos agregados'} a la orden pendiente` }); setMarcadas([]); }
  };

  const condicion = proveedor?.condicion_pago ? `${proveedor.condicion_pago} días` : 'contado';

  return (
    <PanelDetalle
      titulo={f.proveedor}
      subtitulo={`Factura ${f.numero} · ${formatDate(f.fecha)}`}
      onCerrar={onCerrar}
      pestanas={[
        { id: 'factura', label: 'Factura' },
        { id: 'proveedor', label: 'Proveedor', contador: prov.pendientes.length || null },
        { id: 'pagos', label: 'Pagos', contador: pagosFactura.length || null },
      ]}
      pestana={pestana}
      onPestana={setPestana}
      acciones={<>
        {conSaldo && <Boton principal escritura onClick={() => onPagar(f)}><DollarSign className="w-3.5 h-3.5" />Registrar pago</Boton>}
        <Boton escritura onClick={() => onEditar(f)}><Edit3 className="w-3.5 h-3.5" />Editar</Boton>
      </>}
    >
      {pestana === 'factura' && <>
        <Cifras items={[
          {
            etiqueta: 'Saldo', valor: formatCurrency(f.saldo),
            clase: conSaldo ? (dias < 0 ? 'text-red-500' : 'text-amber-600') : 'text-emerald-600',
            nota: conSaldo ? textoDias(dias) : 'sin saldo', claseNota: conSaldo && dias < 0 ? 'text-red-500' : undefined,
          },
          { etiqueta: 'Total factura', valor: formatCurrency(f.monto), nota: f.estadoDisplay ? f.estadoDisplay.charAt(0).toUpperCase() + f.estadoDisplay.slice(1) : '' },
        ]} />

        <Bloque titulo="Datos">
          <Dato etiqueta="Fecha">{formatDate(f.fecha)}</Dato>
          <Dato etiqueta="Vencimiento">{formatDate(f.vencimiento)}</Dato>
          <Dato etiqueta="Condición del proveedor">{condicion}</Dato>
          {f.concepto && <Dato etiqueta="Observaciones">{f.concepto}</Dato>}
        </Bloque>

        <Bloque titulo="Importes">
          {tieneDesglose && <>
            <Dato etiqueta="Subtotal" mono>{formatCurrency(f.bruto)}</Dato>
            <Dato etiqueta={`IVA ${f.iva_porcentaje || 0}%`} mono>{formatCurrency(iva1)}</Dato>
            {parseFloat(f.bruto2) > 0 && <>
              <Dato etiqueta="Subtotal 2" mono>{formatCurrency(f.bruto2)}</Dato>
              <Dato etiqueta={`IVA ${f.iva_porcentaje2 || 0}%`} mono>{formatCurrency(iva2)}</Dato>
            </>}
            {parseFloat(f.otras_retenciones) > 0 && <Dato etiqueta="Retenciones" mono>{formatCurrency(f.otras_retenciones)}</Dato>}
          </>}
          <Dato etiqueta="Total" mono>{formatCurrency(f.monto)}</Dato>
          {f.pagado > 0 && <Dato etiqueta="Pagado" mono><span className="text-emerald-600">− {formatCurrency(f.pagado)}</span></Dato>}
          {f.pendiente > 0 && <Dato etiqueta="En orden sin confirmar" mono><span className="text-amber-600">{formatCurrency(f.pendiente)}</span></Dato>}
          {f.nc > 0 && <Dato etiqueta="Notas de crédito" mono><span className="text-purple-600">− {formatCurrency(f.nc)}</span></Dato>}
          <Dato etiqueta="Saldo" mono><b>{formatCurrency(f.saldo)}</b></Dato>
        </Bloque>

        {ncFactura.length > 0 && (
          <Bloque titulo="Notas de crédito">
            {ncFactura.map(nc => (
              <div key={nc.id} className="flex justify-between gap-4 py-2 border-b border-slate-200">
                <div className="min-w-0">
                  <p className="text-slate-800">{nc.numero} · {formatDate(nc.fecha)}</p>
                  {nc.concepto && <p className="text-[11px] text-slate-500">{nc.concepto}</p>}
                </div>
                <span className="mono text-purple-600 shrink-0">{formatCurrency(nc.monto)}</span>
              </div>
            ))}
          </Bloque>
        )}

        {prov.pendientes.length > 1 && (
          <button onClick={() => setPestana('proveedor')} className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-slate-400 transition-colors">
            <p className="text-slate-800">Este proveedor tiene <b>{prov.pendientes.length} facturas</b> con saldo por <span className="mono">{formatCurrency(prov.deuda, false)}</span></p>
            <p className="text-[11px] text-blue-600 mt-0.5">Ver y pagar varias juntas →</p>
          </button>
        )}
      </>}

      {pestana === 'proveedor' && <>
        <Cifras items={[
          { etiqueta: 'Le debemos', valor: formatCurrency(prov.deuda, false), clase: prov.deuda > 0 ? 'text-amber-600' : 'text-emerald-600', nota: `${prov.pendientes.length} ${prov.pendientes.length === 1 ? 'factura' : 'facturas'}` },
          { etiqueta: 'Vencido', valor: formatCurrency(prov.vencido, false), clase: prov.vencido > 0 ? 'text-red-500' : 'text-slate-400' },
          {
            etiqueta: 'Le pagamos a', valor: prov.promedioDias != null ? `${prov.promedioDias} días` : '—',
            clase: prov.promedioDias != null && proveedor?.condicion_pago && prov.promedioDias > parseInt(proveedor.condicion_pago) + 2 ? 'text-red-500' : 'text-slate-800',
            nota: `condición ${condicion}`,
          },
        ]} />

        <Bloque
          titulo="Facturas pendientes"
          extra={prov.pendientes.length > 1 && (
            <button data-escritura onClick={() => setMarcadas(todas ? [] : prov.pendientes.map(x => x.id))} className="text-xs text-blue-600 hover:underline">
              {todas ? 'Desmarcar' : 'Marcar todas'}
            </button>
          )}
        >
          {prov.pendientes.length === 0 ? <p className="text-slate-500 py-2">No le debemos nada</p> : prov.pendientes.map(x => {
            const d = diasA(x.vencimiento);
            return (
              <div key={x.id} className={`flex items-center gap-3 py-2 border-b border-slate-200 ${x.id === f.id ? 'bg-slate-100 -mx-2 px-2' : ''}`}>
                <input
                  data-escritura type="checkbox" checked={marcadas.includes(x.id)} onChange={() => alternar(x.id)}
                  className="shrink-0 accent-[#0f5499]" title="Marcar para pagar"
                />
                <button onClick={() => onAbrirFactura(x.id)} className="flex-1 min-w-0 text-left" title="Abrir esta factura">
                  <p className="text-slate-800 truncate">{x.numero}</p>
                  <p className={`text-[11px] ${d < 0 ? 'text-red-500' : d <= 7 ? 'text-amber-600' : 'text-slate-500'}`}>
                    {formatDate(x.vencimiento)} · {textoDias(d)}{x.enOrden > 0 ? ' · parte en orden' : ''}
                  </p>
                </button>
                <span className="mono text-slate-800 shrink-0">{formatCurrency(x.saldo)}</span>
              </div>
            );
          })}

          {/* Pagar lo marcado: todo va a la orden de pago pendiente, como un pago normal */}
          {seleccion.length > 0 && (
            <div data-escritura className="mt-3 p-3 rounded-lg border border-blue-200 bg-blue-50/60 space-y-2">
              <div className="flex justify-between items-baseline">
                <span className="text-slate-600">{seleccion.length} {seleccion.length === 1 ? 'factura marcada' : 'facturas marcadas'}</span>
                <span className="mono font-semibold text-slate-900">{formatCurrency(totalSeleccion)}</span>
              </div>
              <div className="flex gap-2">
                <select value={metodo} onChange={e => setMetodo(e.target.value)} className="flex-1 px-2 py-1 rounded-md border border-slate-300 bg-white text-xs">
                  <option>Transferencia</option><option>Efectivo</option><option>Mercado Pago</option><option>E-Cheq</option>
                </select>
                <input type="date" value={fechaPago} onChange={e => setFechaPago(e.target.value)} className="px-2 py-1 rounded-md border border-slate-300 bg-white text-xs" />
              </div>
              <Boton principal escritura onClick={pagarSeleccion} disabled={pagando}>
                <DollarSign className="w-3.5 h-3.5" />{pagando ? 'Registrando…' : 'Pagar seleccionadas'}
              </Boton>
              <p className="text-[11px] text-slate-500">Van a la orden de pago pendiente, igual que un pago normal. Se descuentan del saldo al confirmar la orden.</p>
            </div>
          )}
          {mensaje && <p className={`mt-2 text-xs ${mensaje.tipo === 'error' ? 'text-red-600' : 'text-emerald-700'}`}>{mensaje.texto}</p>}
          <button onClick={onVerFacturasProveedor} className="mt-2 text-xs text-blue-600 hover:underline">Ver todas sus facturas en la lista →</button>
        </Bloque>

        <Bloque titulo="Compras · últimos 6 meses">
          <div className="h-32 -ml-2 mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={prov.compras} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: C.gris }} axisLine={{ stroke: C.linea }} tickLine={false} />
                <YAxis tickFormatter={compacto} tick={{ fontSize: 10, fill: C.gris }} axisLine={false} tickLine={false} width={48} />
                <Tooltip formatter={(v) => [formatCurrency(v, false), 'Compras']} cursor={{ fill: '#f4e7da' }} {...tooltipEstilo} />
                <Bar dataKey="total" fill={C.oxford} radius={[2, 2, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Bloque>

        {proveedor && (
          <Bloque titulo="Para transferir">
            {proveedor.cuit && <Dato etiqueta="CUIT" mono>{proveedor.cuit}<Copiar texto={proveedor.cuit} /></Dato>}
            {proveedor.banco && <Dato etiqueta="Banco">{proveedor.banco}</Dato>}
            <Dato etiqueta="CBU / Alias" mono>{proveedor.cbu ? <>{proveedor.cbu}<Copiar texto={proveedor.cbu} /></> : null}</Dato>
            {(proveedor.contacto || proveedor.celular || proveedor.telefono) && (
              <Dato etiqueta="Contacto">{[proveedor.contacto, proveedor.celular || proveedor.telefono].filter(Boolean).join(' · ')}</Dato>
            )}
          </Bloque>
        )}
      </>}

      {pestana === 'pagos' && <>
        <Bloque titulo="Pagos de esta factura">
          {pagosFactura.length === 0 ? <p className="text-slate-500 py-2">Sin pagos todavía</p> : pagosFactura.map(p => (
            <FilaPago key={p.id} p={p} formatCurrency={formatCurrency} formatDate={formatDate}
              clase={p.estado_pago === 'pendiente' ? 'text-amber-600' : 'text-emerald-600'}
              linea2={`${p.estado_pago === 'pendiente' ? 'En orden sin confirmar' : 'Confirmado'}${p.orden_pago_id && numeroOrden(p.orden_pago_id) ? ` · Orden N° ${numeroOrden(p.orden_pago_id)}` : ''}`} />
          ))}
        </Bloque>
        <Bloque titulo="Últimos pagos al proveedor">
          {prov.ultimosPagos.length === 0 ? <p className="text-slate-500 py-2">Sin pagos confirmados</p> : prov.ultimosPagos.map(p => (
            <FilaPago key={p.id} p={p} formatCurrency={formatCurrency} formatDate={formatDate} linea2={p.descripcion} />
          ))}
        </Bloque>
      </>}
    </PanelDetalle>
  );
}

// ---------- Empleado ----------
// El concepto viaja en la descripción: "Sueldo - Nombre", "Anticipo - Nombre", "Evento Completo - Nombre"...
export const conceptoDePago = (descripcion = '') => {
  const c = (String(descripcion).split(' - ')[0] || '').trim().toLowerCase();
  if (c.startsWith('sueldo')) return 'Sueldo';
  if (c.startsWith('anticipo') || c.startsWith('adelanto')) return 'Anticipo';
  if (c.startsWith('evento')) return 'Eventos';
  if (c.startsWith('aguinaldo')) return 'Aguinaldo';
  if (c.startsWith('vacaciones')) return 'Vacaciones';
  return 'Otros';
};
// Lo que cuenta contra el sueldo pactado del mes: sueldo y anticipos
export const cuentaParaSueldo = (concepto) => concepto === 'Sueldo' || concepto === 'Anticipo';

export function DetalleEmpleado({ empleado: e, pagos, formatCurrency, formatDate, onCerrar, onEditar, onVerEstadisticas, onEditarInforme, onReactivar }) {
  const [pestana, setPestana] = useState('resumen');
  const [historial, setHistorial] = useState(null);
  useEffect(() => {
    let vigente = true;
    setHistorial(null);
    supabase.from('historial_sueldos').select('*').eq('empleado_id', e.id).order('fecha', { ascending: false }).limit(12)
      .then(({ data }) => { if (vigente) setHistorial(data || []); });
    return () => { vigente = false; };
  }, [e.id]);

  const pactado = parseFloat(e.sueldo) || 0; // sueldo mensual de referencia (mensual + plus)
  const hoy = new Date();

  const datos = useMemo(() => {
    const suyos = pagos
      .filter(p => p.tipo === 'sueldo' && parseInt(p.referencia_id) === e.id && p.estado_pago === 'confirmado')
      .map(p => ({ ...p, concepto: conceptoDePago(p.descripcion) }))
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const meses = ultimosMeses(6);
    const porMes = Object.fromEntries(meses.map(m => [m.clave, { sueldo: 0, eventos: 0, otros: 0 }]));
    suyos.forEach(p => {
      const k = clave(fechaLocal(p.fecha));
      if (!(k in porMes)) return;
      const m = parseFloat(p.monto) || 0;
      if (cuentaParaSueldo(p.concepto)) porMes[k].sueldo += m;
      else if (p.concepto === 'Eventos') porMes[k].eventos += m;
      else porMes[k].otros += m;
    });
    const grafico = meses.map(m => ({ mes: m.etiqueta, sueldo: Math.round(porMes[m.clave].sueldo), eventos: Math.round(porMes[m.clave].eventos), otros: Math.round(porMes[m.clave].otros), pactado: Math.round(pactado) }));
    const mesActual = porMes[clave(hoy)];
    const delAnio = suyos.filter(p => fechaLocal(p.fecha).getFullYear() === hoy.getFullYear());
    const porConcepto = {};
    delAnio.forEach(p => { porConcepto[p.concepto] = (porConcepto[p.concepto] || 0) + (parseFloat(p.monto) || 0); });
    const anticiposMes = suyos.filter(p => p.concepto === 'Anticipo' && clave(fechaLocal(p.fecha)) === clave(hoy)).reduce((s, p) => s + (parseFloat(p.monto) || 0), 0);
    return { suyos, grafico, mesActual, porConcepto, totalAnio: delAnio.reduce((s, p) => s + (parseFloat(p.monto) || 0), 0), anticiposMes };
  }, [pagos, e.id, pactado]);

  const pagadoMes = datos.mesActual?.sueldo || 0;
  const diferencia = pactado - pagadoMes;

  // Antigüedad
  let antiguedad = null;
  if (e.fecha_ingreso) {
    const ini = fechaLocal(e.fecha_ingreso);
    const fin = e.fecha_baja ? fechaLocal(e.fecha_baja) : hoy;
    let meses = (fin.getFullYear() - ini.getFullYear()) * 12 + (fin.getMonth() - ini.getMonth());
    if (fin.getDate() < ini.getDate()) meses--;
    const a = Math.floor(meses / 12), m = meses % 12;
    antiguedad = [a ? `${a} ${a === 1 ? 'año' : 'años'}` : null, m ? `${m} ${m === 1 ? 'mes' : 'meses'}` : null].filter(Boolean).join(' y ') || 'menos de un mes';
  }

  const ORDEN_CONCEPTOS = ['Sueldo', 'Anticipo', 'Eventos', 'Aguinaldo', 'Vacaciones', 'Otros'];

  return (
    <PanelDetalle
      titulo={e.nombre}
      subtitulo={[e.puesto, e.tipo_cobro ? `cobra ${e.tipo_cobro}` : null, antiguedad, e.activo === false ? 'ex empleado' : null].filter(Boolean).join(' · ')}
      onCerrar={onCerrar}
      pestanas={[{ id: 'resumen', label: 'Resumen' }, { id: 'pagos', label: 'Pagos', contador: datos.suyos.length || null }, { id: 'datos', label: 'Datos' }]}
      pestana={pestana}
      onPestana={setPestana}
      acciones={<>
        <Boton escritura onClick={() => onEditar(e)}><Edit3 className="w-3.5 h-3.5" />Editar</Boton>
        <Boton onClick={() => onVerEstadisticas(e)}><TrendingUp className="w-3.5 h-3.5" />Estadísticas</Boton>
        {e.activo === false && onEditarInforme && <Boton escritura onClick={() => onEditarInforme(e)}>Informe de baja</Boton>}
        {e.activo === false && onReactivar && <Boton escritura onClick={() => onReactivar(e)}>Reactivar</Boton>}
      </>}
    >
      {pestana === 'resumen' && <>
        <Bloque titulo={`${MESES_LARGOS[hoy.getMonth()]} · sueldo y anticipos`}>
          <div className="mt-2">
            <Cifras items={[
              { etiqueta: 'Pactado', valor: formatCurrency(pactado, false), nota: 'mensual de referencia' },
              { etiqueta: 'Pagado', valor: formatCurrency(pagadoMes, false), clase: 'text-emerald-600', nota: datos.anticiposMes > 0 ? `${formatCurrency(datos.anticiposMes, false)} en anticipos` : undefined },
              pactado > 0
                ? (Math.abs(diferencia) <= 1
                  ? { etiqueta: 'Diferencia', valor: 'Al día', clase: 'text-emerald-600' }
                  : { etiqueta: diferencia > 0 ? 'Resta pagar' : 'Pagado de más', valor: formatCurrency(Math.abs(diferencia), false), clase: diferencia > 0 ? 'text-red-500' : 'text-amber-600' })
                : { etiqueta: 'Diferencia', valor: '—', nota: 'sin sueldo fijo' },
            ]} />
            {pactado > 0 && (
              <div className="mt-2 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, (pagadoMes / pactado) * 100)}%` }} />
              </div>
            )}
            {(datos.mesActual?.eventos || 0) > 0 && <p className="text-[11px] text-slate-500 mt-1.5">Aparte, eventos del mes: <span className="mono">{formatCurrency(datos.mesActual.eventos, false)}</span></p>}
          </div>
        </Bloque>

        <Bloque titulo="Pactado contra pagado · 6 meses">
          <div className="h-44 -ml-2 mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={datos.grafico} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={C.linea} />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: C.gris }} axisLine={{ stroke: C.linea }} tickLine={false} />
                <YAxis tickFormatter={compacto} tick={{ fontSize: 10, fill: C.gris }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v, n) => [formatCurrency(v, false), { sueldo: 'Sueldo y anticipos', eventos: 'Eventos', otros: 'Aguinaldo, vacaciones y otros', pactado: 'Pactado' }[n] || n]}
                  cursor={{ fill: '#f4e7da' }} {...tooltipEstilo}
                />
                <Bar dataKey="sueldo" stackId="a" fill={C.oxford} maxBarSize={26} />
                <Bar dataKey="eventos" stackId="a" fill={C.petroleo} maxBarSize={26} />
                <Bar dataKey="otros" stackId="a" fill={C.gris} maxBarSize={26} radius={[2, 2, 0, 0]} />
                {pactado > 0 && <Line dataKey="pactado" stroke={C.bordo} strokeWidth={1.5} strokeDasharray="4 3" dot={false} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 mt-1">
            <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.oxford }} />Sueldo y anticipos</span>
            <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.petroleo }} />Eventos</span>
            <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.gris }} />Otros</span>
            {pactado > 0 && <span><i className="inline-block w-3 border-t-2 border-dashed align-middle mr-1" style={{ borderColor: C.bordo }} />Pactado</span>}
          </div>
          {e.tipo_cobro === 'semanal' && <p className="text-[11px] text-slate-400 mt-1">Cobra por semana: los meses con 5 pagos quedan por encima del pactado, y es normal.</p>}
        </Bloque>

        <Bloque titulo={`En ${hoy.getFullYear()} por concepto`} extra={<span className="mono text-xs text-slate-600">{formatCurrency(datos.totalAnio, false)}</span>}>
          {Object.keys(datos.porConcepto).length === 0 ? <p className="text-slate-500 py-2">Sin pagos este año</p>
            : ORDEN_CONCEPTOS.filter(c => datos.porConcepto[c]).map(c => (
              <Dato key={c} etiqueta={c} mono>{formatCurrency(datos.porConcepto[c], false)}</Dato>
            ))}
        </Bloque>
      </>}

      {pestana === 'pagos' && (
        <Bloque titulo="Pagos confirmados" extra={<span className="text-xs text-slate-500">últimos 30</span>}>
          {datos.suyos.length === 0 ? <p className="text-slate-500 py-2">Sin pagos registrados</p> : datos.suyos.slice(0, 30).map(p => (
            <div key={p.id} className="flex justify-between gap-4 py-2 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-slate-800">{formatDate(p.fecha)} · <span className="text-slate-600">{p.concepto}</span></p>
                <p className="text-[11px] text-slate-500">{p.metodo || '—'}</p>
              </div>
              <span className="mono text-slate-800 shrink-0">{formatCurrency(p.monto, false)}</span>
            </div>
          ))}
        </Bloque>
      )}

      {pestana === 'datos' && <>
        <Bloque titulo="Sueldo">
          {e.tipo_cobro && <Dato etiqueta="Cobra">{e.tipo_cobro}</Dato>}
          {parseFloat(e.sueldo_semanal) > 0 && <Dato etiqueta="Semanal" mono>{formatCurrency(e.sueldo_semanal, false)}</Dato>}
          {parseFloat(e.sueldo_mensual) > 0 && <Dato etiqueta="Mensual" mono>{formatCurrency(e.sueldo_mensual, false)}</Dato>}
          {parseFloat(e.plus) > 0 && <Dato etiqueta="Plus" mono>{formatCurrency(e.plus, false)}</Dato>}
          <Dato etiqueta="Total mensual" mono><b>{formatCurrency(e.sueldo, false)}</b></Dato>
          {parseFloat(e.pago_evento) > 0 && <Dato etiqueta="Por evento" mono>{formatCurrency(e.pago_evento, false)}</Dato>}
          {e.cantidad_turnos ? <Dato etiqueta="Turnos">{e.cantidad_turnos}</Dato> : null}
        </Bloque>

        <Bloque titulo="Personales">
          <Dato etiqueta="Documento" mono>{e.documento}</Dato>
          <Dato etiqueta="Ingreso">{e.fecha_ingreso ? formatDate(e.fecha_ingreso) : null}</Dato>
          {antiguedad && <Dato etiqueta="Antigüedad">{antiguedad}</Dato>}
          {e.fecha_baja && <Dato etiqueta="Baja">{formatDate(e.fecha_baja)}</Dato>}
          <Dato etiqueta="Banco">{e.banco}</Dato>
          <Dato etiqueta="CBU / Alias" mono>{e.cbu ? <>{e.cbu}<Copiar texto={e.cbu} /></> : null}</Dato>
          {e.informe_baja && <Dato etiqueta="Informe de baja">{e.informe_baja}</Dato>}
        </Bloque>

        <Bloque titulo="Historial de sueldo">
          {historial === null ? <p className="text-slate-500 py-2">Cargando…</p>
            : historial.length === 0 ? <p className="text-slate-500 py-2">Sin cambios registrados</p>
            : historial.map(h => (
              <div key={h.id} className="flex justify-between gap-4 py-2 border-b border-slate-200">
                <span className="text-slate-600">{formatDate(h.fecha)}</span>
                <span className="mono text-slate-800">
                  {formatCurrency(h.sueldo_total, false)}
                  {h.variacion_porcentaje != null && parseFloat(h.variacion_porcentaje) !== 0 && (
                    <span className={`ml-2 text-xs ${parseFloat(h.variacion_porcentaje) > 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                      {parseFloat(h.variacion_porcentaje) > 0 ? '+' : ''}{parseFloat(h.variacion_porcentaje).toFixed(1).replace('.', ',')}%
                    </span>
                  )}
                </span>
              </div>
            ))}
        </Bloque>
      </>}
    </PanelDetalle>
  );
}
