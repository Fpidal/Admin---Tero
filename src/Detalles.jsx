// Paneles de detalle (diseño D): se abren a la derecha al tocar una fila.
// En pantallas chicas ocupan toda la pantalla. Solo LEEN datos que ya están en memoria
// (y el historial de sueldos); para cambiar algo abren los formularios de siempre.
import { useEffect, useState } from 'react';
import { X, Edit3, DollarSign, TrendingUp } from 'lucide-react';
import { supabase } from './supabase';

// ---------- Piezas comunes ----------
export function PanelDetalle({ titulo, subtitulo, onCerrar, acciones, children }) {
  // Escape cierra el panel
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onCerrar]);

  return (
    <aside className="panel-detalle fixed inset-0 z-50 overflow-y-auto bg-papel p-4 lg:p-0 lg:static lg:z-auto lg:overflow-visible lg:bg-transparent">
      <div className="panel-cuerpo text-[13px] lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto lg:ml-6 lg:pl-6 lg:pr-4 lg:border-l border-slate-200">
        <div className="flex items-start justify-between gap-3 pb-3 border-b-2 border-slate-800">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-semibold text-slate-800 leading-snug">{titulo}</h2>
            {subtitulo && <p className="text-xs text-slate-500 mt-0.5">{subtitulo}</p>}
          </div>
          <button onClick={onCerrar} className="p-1.5 text-slate-500 hover:text-slate-900 shrink-0" title="Cerrar (Esc)">
            <X className="w-5 h-5" />
          </button>
        </div>
        {acciones && <div className="flex flex-wrap gap-2 py-3 border-b border-slate-200">{acciones}</div>}
        <div className="py-4 space-y-6">{children}</div>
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

const Boton = ({ onClick, children, principal, escritura }) => (
  <button
    {...(escritura ? { 'data-escritura': true } : {})}
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
      principal ? 'bg-blue-500 text-white hover:bg-blue-600' : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
    }`}
  >
    {children}
  </button>
);

// ---------- Factura de proveedor ----------
export function DetalleFactura({ factura: f, proveedor, pagos, notasCredito, ordenesPago, pagoEsDeFactura, formatCurrency, formatDate, onCerrar, onEditar, onPagar, onVerProveedor }) {
  const pagosFactura = pagos
    .filter(p => p.tipo === 'factura' && pagoEsDeFactura(p, f))
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const ncFactura = notasCredito.filter(nc => nc.factura_id === f.id);
  const numeroOrden = (id) => ordenesPago.find(o => o.id === id)?.numero;

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const venc = new Date(f.vencimiento + 'T12:00:00');
  const dias = Math.round((venc - hoy) / 86400000);
  const textoVenc = f.saldo <= 0.005 || f.estado === 'pagada' ? null
    : dias < 0 ? `vencida hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`
    : dias === 0 ? 'vence hoy'
    : `vence en ${dias} ${dias === 1 ? 'día' : 'días'}`;

  // Desglose de importes (si la factura se cargó con subtotal e IVA)
  const tieneDesglose = parseFloat(f.bruto) > 0;
  const iva1 = tieneDesglose ? (parseFloat(f.bruto) || 0) * (parseFloat(f.iva_porcentaje) || 0) / 100 : 0;
  const iva2 = (parseFloat(f.bruto2) || 0) * (parseFloat(f.iva_porcentaje2) || 0) / 100;

  // Historial del proveedor: cuánto se le debe en total
  const condicion = proveedor?.condicion_pago ? `${proveedor.condicion_pago} días` : 'Contado';

  return (
    <PanelDetalle
      titulo={f.proveedor}
      subtitulo={`Factura ${f.numero}`}
      onCerrar={onCerrar}
      acciones={<>
        {f.saldo > 0.005 && <Boton principal escritura onClick={() => onPagar(f)}><DollarSign className="w-3.5 h-3.5" />Registrar pago</Boton>}
        <Boton escritura onClick={() => onEditar(f)}><Edit3 className="w-3.5 h-3.5" />Editar</Boton>
        {proveedor && <Boton onClick={() => onVerProveedor(proveedor)}>Todas sus facturas</Boton>}
      </>}
    >
      {/* Saldo grande arriba: es lo primero que se busca */}
      <div className="grid grid-cols-2 gap-px bg-slate-200 border border-slate-200">
        <div className="bg-tarjeta px-3 py-2.5">
          <p className="text-[11px] text-slate-500">Saldo</p>
          <p className={`mono text-base font-semibold ${f.saldo > 0.005 ? (dias < 0 ? 'text-red-500' : 'text-amber-600') : 'text-emerald-600'}`}>{formatCurrency(f.saldo)}</p>
          {textoVenc && <p className={`text-xs ${dias < 0 ? 'text-red-500' : 'text-slate-500'}`}>{textoVenc}</p>}
        </div>
        <div className="bg-tarjeta px-3 py-2.5">
          <p className="text-[11px] text-slate-500">Total factura</p>
          <p className="mono text-base font-semibold text-slate-800">{formatCurrency(f.monto)}</p>
          <p className="text-xs"><span className={`px-1.5 py-0.5 rounded-full badge-${f.estadoDisplay}`}>{f.estadoDisplay.charAt(0).toUpperCase() + f.estadoDisplay.slice(1)}</span></p>
        </div>
      </div>

      <Bloque titulo="Datos">
        <Dato etiqueta="Fecha">{formatDate(f.fecha)}</Dato>
        <Dato etiqueta="Vencimiento">{formatDate(f.vencimiento)}</Dato>
        <Dato etiqueta="Condición del proveedor">{condicion}</Dato>
        {f.concepto && <Dato etiqueta="Observaciones">{f.concepto}</Dato>}
      </Bloque>

      {tieneDesglose && (
        <Bloque titulo="Importes">
          <Dato etiqueta="Subtotal" mono>{formatCurrency(f.bruto)}</Dato>
          <Dato etiqueta={`IVA ${f.iva_porcentaje || 0}%`} mono>{formatCurrency(iva1)}</Dato>
          {parseFloat(f.bruto2) > 0 && <>
            <Dato etiqueta="Subtotal 2" mono>{formatCurrency(f.bruto2)}</Dato>
            <Dato etiqueta={`IVA ${f.iva_porcentaje2 || 0}%`} mono>{formatCurrency(iva2)}</Dato>
          </>}
          {parseFloat(f.otras_retenciones) > 0 && <Dato etiqueta="Retenciones" mono>{formatCurrency(f.otras_retenciones)}</Dato>}
          <Dato etiqueta="Total" mono><b>{formatCurrency(f.monto)}</b></Dato>
        </Bloque>
      )}

      <Bloque titulo="Pagos" extra={<span className="text-xs text-slate-500">{pagosFactura.length}</span>}>
        {pagosFactura.length === 0 ? <p className="text-slate-500 py-1">Sin pagos todavía</p> : pagosFactura.map(p => (
          <div key={p.id} className="flex justify-between gap-4 py-2 border-b border-slate-200">
            <div className="min-w-0">
              <p className="text-slate-800">{formatDate(p.fecha)} · {p.metodo || '—'}</p>
              <p className="text-[11px] text-slate-500">
                {p.estado_pago === 'pendiente' ? 'En orden sin confirmar' : 'Confirmado'}
                {p.orden_pago_id && numeroOrden(p.orden_pago_id) ? ` · Orden N° ${numeroOrden(p.orden_pago_id)}` : ''}
              </p>
            </div>
            <span className={`mono shrink-0 ${p.estado_pago === 'pendiente' ? 'text-amber-600' : 'text-emerald-600'}`}>{formatCurrency(p.monto)}</span>
          </div>
        ))}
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

      {proveedor && (proveedor.cbu || proveedor.banco || proveedor.cuit) && (
        <Bloque titulo="Para transferir">
          {proveedor.cuit && <Dato etiqueta="CUIT" mono>{proveedor.cuit}</Dato>}
          {proveedor.banco && <Dato etiqueta="Banco">{proveedor.banco}</Dato>}
          {proveedor.cbu && <Dato etiqueta="CBU / Alias" mono>{proveedor.cbu}</Dato>}
        </Bloque>
      )}
    </PanelDetalle>
  );
}

// ---------- Empleado ----------
export function DetalleEmpleado({ empleado: e, pagos, formatCurrency, formatDate, onCerrar, onEditar, onVerEstadisticas, onEditarInforme, onReactivar }) {
  const [historial, setHistorial] = useState(null);
  useEffect(() => {
    let vigente = true;
    setHistorial(null);
    supabase.from('historial_sueldos').select('*').eq('empleado_id', e.id).order('fecha', { ascending: false }).limit(12)
      .then(({ data }) => { if (vigente) setHistorial(data || []); });
    return () => { vigente = false; };
  }, [e.id]);

  const pagosEmpleado = pagos
    .filter(p => p.tipo === 'sueldo' && parseInt(p.referencia_id) === e.id && p.estado_pago === 'confirmado')
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  // Totales del año en curso y del mes
  const hoy = new Date();
  const enAnio = pagosEmpleado.filter(p => new Date(p.fecha + 'T12:00:00').getFullYear() === hoy.getFullYear());
  const enMes = enAnio.filter(p => new Date(p.fecha + 'T12:00:00').getMonth() === hoy.getMonth());
  const suma = (xs) => xs.reduce((s, p) => s + (parseFloat(p.monto) || 0), 0);

  // Antigüedad
  let antiguedad = null;
  if (e.fecha_ingreso) {
    const ini = new Date(e.fecha_ingreso + 'T12:00:00');
    const fin = e.fecha_baja ? new Date(e.fecha_baja + 'T12:00:00') : hoy;
    let meses = (fin.getFullYear() - ini.getFullYear()) * 12 + (fin.getMonth() - ini.getMonth());
    if (fin.getDate() < ini.getDate()) meses--;
    const a = Math.floor(meses / 12), m = meses % 12;
    antiguedad = [a ? `${a} ${a === 1 ? 'año' : 'años'}` : null, m ? `${m} ${m === 1 ? 'mes' : 'meses'}` : null].filter(Boolean).join(' y ') || 'menos de un mes';
  }

  const iniciales = (e.nombre || '').split(' ').map(n => n[0]).join('').slice(0, 2);

  return (
    <PanelDetalle
      titulo={e.nombre}
      subtitulo={[e.puesto, e.activo === false ? 'Ex empleado' : null].filter(Boolean).join(' · ')}
      onCerrar={onCerrar}
      acciones={<>
        <Boton escritura onClick={() => onEditar(e)}><Edit3 className="w-3.5 h-3.5" />Editar</Boton>
        <Boton onClick={() => onVerEstadisticas(e)}><TrendingUp className="w-3.5 h-3.5" />Estadísticas de pagos</Boton>
        {e.activo === false && onEditarInforme && <Boton escritura onClick={() => onEditarInforme(e)}>Informe de baja</Boton>}
        {e.activo === false && onReactivar && <Boton escritura onClick={() => onReactivar(e)}>Reactivar</Boton>}
      </>}
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 shrink-0 rounded-full border border-slate-300 flex items-center justify-center font-serif text-sm text-slate-600">{iniciales}</div>
        <div className="grid grid-cols-2 gap-px bg-slate-200 border border-slate-200 flex-1">
          <div className="bg-tarjeta p-2.5">
            <p className="text-[11px] text-slate-500">Pagado este mes</p>
            <p className="mono text-sm font-semibold text-emerald-600">{formatCurrency(suma(enMes), false)}</p>
          </div>
          <div className="bg-tarjeta p-2.5">
            <p className="text-[11px] text-slate-500">Pagado en {hoy.getFullYear()}</p>
            <p className="mono text-sm font-semibold text-slate-800">{formatCurrency(suma(enAnio), false)}</p>
          </div>
        </div>
      </div>

      <Bloque titulo="Sueldo">
        {e.tipo_cobro && <Dato etiqueta="Cobra">{e.tipo_cobro}</Dato>}
        {parseFloat(e.sueldo_mensual) > 0 && <Dato etiqueta="Mensual" mono>{formatCurrency(e.sueldo_mensual, false)}</Dato>}
        {parseFloat(e.sueldo_semanal) > 0 && <Dato etiqueta="Semanal" mono>{formatCurrency(e.sueldo_semanal, false)}</Dato>}
        {parseFloat(e.plus) > 0 && <Dato etiqueta="Plus" mono>{formatCurrency(e.plus, false)}</Dato>}
        {parseFloat(e.pago_evento) > 0 && <Dato etiqueta="Por evento" mono>{formatCurrency(e.pago_evento, false)}</Dato>}
        {e.cantidad_turnos ? <Dato etiqueta="Turnos">{e.cantidad_turnos}</Dato> : null}
        <Dato etiqueta="Total referencia" mono><b>{formatCurrency(e.sueldo, false)}</b></Dato>
      </Bloque>

      <Bloque titulo="Datos">
        <Dato etiqueta="Documento" mono>{e.documento}</Dato>
        <Dato etiqueta="Ingreso">{e.fecha_ingreso ? formatDate(e.fecha_ingreso) : null}</Dato>
        {antiguedad && <Dato etiqueta="Antigüedad">{antiguedad}</Dato>}
        {e.fecha_baja && <Dato etiqueta="Baja">{formatDate(e.fecha_baja)}</Dato>}
        <Dato etiqueta="Banco">{e.banco}</Dato>
        <Dato etiqueta="CBU / Alias" mono>{e.cbu}</Dato>
        {e.informe_baja && <Dato etiqueta="Informe de baja">{e.informe_baja}</Dato>}
      </Bloque>

      <Bloque titulo="Últimos pagos" extra={<span className="text-xs text-slate-500">{pagosEmpleado.length} en total</span>}>
        {pagosEmpleado.length === 0 ? <p className="text-slate-500 py-1">Sin pagos registrados</p> : pagosEmpleado.slice(0, 8).map(p => (
          <div key={p.id} className="flex justify-between gap-4 py-2 border-b border-slate-200">
            <div className="min-w-0">
              <p className="text-slate-800">{formatDate(p.fecha)} · {p.metodo || '—'}</p>
              {p.descripcion && <p className="text-xs text-slate-500 truncate">{p.descripcion}</p>}
            </div>
            <span className="mono text-slate-800 shrink-0">{formatCurrency(p.monto, false)}</span>
          </div>
        ))}
      </Bloque>

      <Bloque titulo="Historial de sueldo">
        {historial === null ? <p className="text-slate-500 py-1">Cargando…</p>
          : historial.length === 0 ? <p className="text-slate-500 py-1">Sin cambios registrados</p>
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
    </PanelDetalle>
  );
}
