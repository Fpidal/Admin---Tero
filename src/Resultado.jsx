// Informe "Resultado mensual": ventas (de Gajo) menos gastos, separados en
// Variables (food cost) · Personal · Gastos fijos · Impuestos · Otros gastos.
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { C, compacto, tooltipEstilo, conceptoDePago } from './Detalles';
import { supabase } from './supabase';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ES_DEMO = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === 'true';

// Qué categoría de proveedor va en cada grupo. Los rubros del food cost son los mismos de Gajo
// (Carnes, Pescados y mariscos, Lácteos y fiambres, Verduras y frutas, Almacén, Bebidas, Vinos).
// Para mover una categoría de grupo alcanza con cambiarla acá.
export const GRUPOS_GASTO = [
  {
    id: 'variables', label: 'Variables (food cost)', color: C.bordo,
    rubros: [
      { label: 'Carnes', categorias: ['carnes', 'pollo'] },
      { label: 'Pescados y mariscos', categorias: ['pescaderia', 'mariscos'] },
      { label: 'Lácteos y fiambres', categorias: ['quesos_fiambres'] },
      { label: 'Verduras y frutas', categorias: ['verduras'] },
      { label: 'Almacén', categorias: ['almacen', 'panaderia'] },
      { label: 'Bebidas', categorias: ['bebidas'] },
      { label: 'Vinos', categorias: ['bodega'] },
    ],
  },
  { id: 'personal', label: 'Personal', color: C.oxford, rubros: [] }, // sale de Pago Empleados (+ ART)
  {
    id: 'fijos', label: 'Gastos fijos', color: C.petroleo,
    rubros: [
      { label: 'Alquiler', categorias: ['alquiler'] },
      { label: 'Luz', categorias: ['servicio_luz'] },
      { label: 'Gas', categorias: ['servicio_gas'] },
      { label: 'Contabilidad', categorias: ['contabilidad'] },
      { label: 'Gastos bancarios', categorias: ['gastos_bancarios'] },
    ],
  },
  {
    id: 'impuestos', label: 'Impuestos', color: C.mandarina,
    rubros: [
      { label: 'IVA', categorias: ['iva'] },
      { label: 'Planes AFIP / ARBA', categorias: ['planes_afip_arba'] },
      { label: 'Impuestos municipales', categorias: ['impuestos_municipales'] },
    ],
  },
  {
    id: 'otros', label: 'Otros gastos', color: C.gris,
    rubros: [
      { label: 'Arreglos y mantenimiento', categorias: ['arreglos'] },
      { label: 'Limpieza', categorias: ['limpieza'] },
      { label: 'Técnica eventos', categorias: ['tecnica_eventos'] },
      { label: 'DJ eventos', categorias: ['dj_eventos'] },
      { label: 'Varios', categorias: ['otros'] },
    ],
  },
];
const RUBROS_VENTA = [
  { id: 'mediodia', label: 'Mediodía' },
  { id: 'noche', label: 'Noche' },
  { id: 'eventos', label: 'Eventos' },
];
// La ART es un costo del personal aunque el proveedor esté cargado en Contabilidad
const esART = (nombre = '') => /^\s*ART\b/i.test(nombre);

const claveMes = (fecha) => fecha ? fecha.slice(0, 7) : ''; // 'YYYY-MM'
export const claveDe = (anio, mes) => `${anio}-${String(mes + 1).padStart(2, '0')}`;

// Gastos por mes, grupo y rubro: m['YYYY-MM'][grupo][rubro] = monto. La usan el informe y el Dashboard.
export function calcularGastos(facturas, notasCredito, pagos, proveedores) {
  // categoría -> [grupo, rubro]
  const destino = {};
  GRUPOS_GASTO.forEach(g => g.rubros.forEach(r => r.categorias.forEach(c => { destino[c] = [g.id, r.label]; })));
  const provs = Object.fromEntries(proveedores.map(p => [p.id, p]));
  const ubicar = (proveedorId) => {
    const p = provs[proveedorId];
    if (p && esART(p.nombre)) return ['personal', 'ART'];
    return destino[p?.categoria] || ['otros', 'Sin categoría'];
  };

  // m[clave][grupo][rubro] = monto
  const m = {};
  const sumar = (clave, grupo, rubro, monto) => {
    if (!clave || !monto) return;
    const g = ((m[clave] ??= {})[grupo] ??= {});
    g[rubro] = (g[rubro] || 0) + monto;
  };
  // Proveedores: por fecha de factura (lo comprado en el mes), menos las NC del mes
  facturas.forEach(f => { const [g, r] = ubicar(f.proveedor_id); sumar(claveMes(f.fecha), g, r, parseFloat(f.monto) || 0); });
  notasCredito.forEach(n => { const [g, r] = ubicar(n.proveedor_id); sumar(claveMes(n.fecha), g, r, -(parseFloat(n.monto) || 0)); });
  // Personal: lo pagado a empleados en el mes, por concepto
  pagos.filter(p => p.tipo === 'sueldo').forEach(p => {
    const c = conceptoDePago(p.descripcion);
    sumar(claveMes(p.fecha), 'personal', c === 'Eventos' ? 'Extras eventos' : c, parseFloat(p.monto) || 0);
  });
  return m;
}
export const totalGrupoMes = (datos, clave, grupo) => Object.values(datos[clave]?.[grupo] || {}).reduce((s, v) => s + v, 0);
export const totalGastosMes = (datos, clave) => GRUPOS_GASTO.reduce((s, g) => s + totalGrupoMes(datos, clave, g.id), 0);
export const totalVentasMes = (ventas, clave) => ['mediodia', 'noche', 'eventos'].reduce((s, r) => s + (ventas.meses[clave]?.[r] || 0), 0);

// Ventas ficticias para el modo demo
const ventasDemo = () => {
  const hoy = new Date(); const meses = {};
  for (let i = 0; i < 13; i++) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    const f = 1 + ((i * 7) % 5) / 10;
    meses[claveDe(d.getFullYear(), d.getMonth())] = { mediodia: 2400000 * f, noche: 900000 * f, eventos: i % 3 ? 1200000 : 0, cubiertos: 900, dias: 26 };
  }
  return { meses, ultima: null };
};

// Trae las ventas de Tero desde Gajo (vía /api/ventas, que corre en el servidor)
export function useVentasGajo() {
  const [estado, setEstado] = useState({ cargando: true, meses: {}, ultima: null, error: null });
  useEffect(() => {
    let vivo = true;
    (async () => {
      if (ES_DEMO) { setEstado({ cargando: false, ...ventasDemo(), error: null }); return; }
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch('/api/ventas', { headers: { Authorization: `Bearer ${session?.access_token || ''}` } });
        const texto = await res.text();
        let cuerpo = null;
        try { cuerpo = JSON.parse(texto); } catch { /* no es JSON */ }
        if (!cuerpo) throw new Error('Las ventas de Gajo se ven en el sistema publicado, no en la copia local');
        if (!res.ok) throw new Error(cuerpo.error || `Error ${res.status}`);
        if (vivo) setEstado({ cargando: false, meses: cuerpo.meses || {}, ultima: cuerpo.ultima, error: null });
      } catch (e) {
        if (vivo) setEstado({ cargando: false, meses: {}, ultima: null, error: e.message || 'No se pudieron traer las ventas' });
      }
    })();
    return () => { vivo = false; };
  }, []);
  return estado;
}

export function GastosPorTipo({ facturas, notasCredito, pagos, proveedores, formatCurrency, formatDate, mesInicial }) {
  const hoy = new Date();
  // mesInicial: { anio, mes } — desde el Dashboard abre en el último mes cerrado
  const [fin, setFin] = useState(mesInicial || { anio: hoy.getFullYear(), mes: hoy.getMonth() });
  const [abiertos, setAbiertos] = useState({});
  const ventas = useVentasGajo();
  const hayVentas = !ventas.cargando && !ventas.error;

  // 6 meses que terminan en el elegido
  const meses = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const d = new Date(fin.anio, fin.mes - 5 + i, 1);
    return { clave: claveDe(d.getFullYear(), d.getMonth()), corto: MESES_CORTOS[d.getMonth()], anio: d.getFullYear(), mes: d.getMonth() };
  }), [fin]);

  const datos = useMemo(() => calcularGastos(facturas, notasCredito, pagos, proveedores), [facturas, notasCredito, pagos, proveedores]);

  const totalGrupo = (clave, grupo) => Object.values(datos[clave]?.[grupo] || {}).reduce((s, v) => s + v, 0);
  const totalGastos = (clave) => GRUPOS_GASTO.reduce((s, g) => s + totalGrupo(clave, g.id), 0);
  const venta = (clave, rubro) => ventas.meses[clave]?.[rubro] || 0;
  const totalVentas = (clave) => RUBROS_VENTA.reduce((s, r) => s + venta(clave, r.id), 0);

  // Rubros que tuvieron movimiento en alguno de los 6 meses, ordenados por lo gastado
  const rubrosDe = (grupo) => {
    const tot = {};
    meses.forEach(({ clave }) => Object.entries(datos[clave]?.[grupo] || {}).forEach(([r, v]) => { tot[r] = (tot[r] || 0) + v; }));
    return Object.keys(tot).filter(r => Math.abs(tot[r]) > 0.5).sort((a, b) => tot[b] - tot[a]);
  };

  const actual = meses[5].clave;
  const gastosActual = totalGastos(actual);
  const ventasActual = totalVentas(actual);
  const resultadoActual = ventasActual - gastosActual;
  // % sobre ventas cuando hay ventas cargadas ese mes; si no, % del gasto
  const base = hayVentas && ventasActual > 0 ? ventasActual : gastosActual;
  const sobreVentas = hayVentas && ventasActual > 0;

  const esMesEnCurso = fin.anio === hoy.getFullYear() && fin.mes === hoy.getMonth();
  const mover = (delta) => setFin(({ anio, mes }) => { const d = new Date(anio, mes + delta, 1); return { anio: d.getFullYear(), mes: d.getMonth() }; });

  const grafico = meses.map(({ clave, corto }) => ({
    mes: corto,
    ...Object.fromEntries(GRUPOS_GASTO.map(g => [g.id, Math.round(totalGrupo(clave, g.id))])),
    ventas: hayVentas ? Math.round(totalVentas(clave)) || null : null,
  }));
  const pct = (v, t) => t > 0 ? `${((v / t) * 100).toFixed(1).replace('.', ',')}%` : '—';
  const fmt = (v) => Math.abs(v) < 0.5 ? '—' : formatCurrency(v, false);
  const alternar = (id) => setAbiertos(a => ({ ...a, [id]: !a[id] }));

  const FilaGrupo = ({ id, label, color, valor, abierto, conDetalle = true, fuerte }) => (
    <tr onClick={conDetalle ? () => alternar(id) : undefined} className={`border-b border-slate-200 ${conDetalle ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
      <td className={`px-4 py-2.5 whitespace-nowrap ${fuerte ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
        <span className="inline-flex items-center gap-1.5">
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${abierto ? '' : '-rotate-90'} ${conDetalle ? '' : 'invisible'}`} />
          {color && <span className="inline-block w-2 h-2 rounded-full" style={{ background: color }} />}
          {label}
        </span>
      </td>
      {meses.map((m, i) => <td key={m.clave} className={`px-3 py-2.5 text-right mono font-semibold ${i === 5 ? 'text-slate-900' : 'text-slate-700'}`}>{fmt(valor(m.clave))}</td>)}
      <td className="px-3 py-2.5 text-right text-xs font-semibold text-slate-700">{pct(valor(actual), base)}</td>
    </tr>
  );
  const FilaDetalle = ({ label, valor }) => (
    <tr className="border-b border-slate-100 text-slate-600">
      <td className="pl-11 pr-4 py-1.5 whitespace-nowrap">{label}</td>
      {meses.map(m => <td key={m.clave} className="px-3 py-1.5 text-right mono">{fmt(valor(m.clave))}</td>)}
      <td className="px-3 py-1.5 text-right text-xs text-slate-500">{pct(valor(actual), base)}</td>
    </tr>
  );

  return (
    <div className="space-y-4">
      {/* Mes elegido */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1">
          <button onClick={() => mover(-1)} className="p-1.5 text-slate-500 hover:text-slate-900" title="Mes anterior"><ChevronLeft className="w-4 h-4" /></button>
          <h3 className="font-serif text-lg font-semibold text-slate-800 min-w-[11rem] text-center">{MESES[fin.mes]} {fin.anio}</h3>
          <button onClick={() => !esMesEnCurso && mover(1)} disabled={esMesEnCurso} className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30" title="Mes siguiente"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-slate-500">
          {esMesEnCurso && <>Mes en curso: van {hoy.getDate()} días · </>}
          {ventas.cargando ? 'Trayendo ventas de Gajo…' : ventas.error ? '' : ventas.ultima ? `Ventas de Gajo cargadas hasta el ${formatDate ? formatDate(ventas.ultima) : ventas.ultima}` : 'Ventas de Gajo'}
        </p>
      </div>

      {ventas.error && (
        <p className="text-xs text-slate-600 border border-slate-200 rounded-lg px-3 py-2 bg-tarjeta">
          <b>Ventas:</b> {ventas.error}. Se muestran solo los gastos.
        </p>
      )}

      {/* Cifras del mes */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-tarjeta p-3">
          <p className="text-xs text-slate-500">Ventas</p>
          <p className="text-lg font-semibold mono text-slate-800">{hayVentas ? formatCurrency(ventasActual, false) : '—'}</p>
          <p className="text-xs text-slate-500">{hayVentas && ventas.meses[actual] ? `${ventas.meses[actual].dias} días cargados` : 'de Gajo'}</p>
        </div>
        <div className="bg-tarjeta p-3">
          <p className="text-xs text-slate-500">Gastos</p>
          <p className="text-lg font-semibold mono text-slate-800">{formatCurrency(gastosActual, false)}</p>
          <p className="text-xs text-slate-500">{sobreVentas ? `${pct(gastosActual, ventasActual)} de las ventas` : 'facturas + personal'}</p>
        </div>
        <div className="bg-tarjeta p-3">
          <p className="text-xs text-slate-500">Resultado</p>
          <p className={`text-lg font-bold mono ${!sobreVentas ? 'text-slate-400' : resultadoActual < 0 ? 'text-red-600' : 'text-slate-900'}`}>{sobreVentas ? formatCurrency(resultadoActual, false) : '—'}</p>
          <p className="text-xs text-slate-500">{sobreVentas ? `margen ${pct(resultadoActual, ventasActual)}` : 'falta la venta del mes'}</p>
        </div>
        <div className="bg-tarjeta p-3">
          <p className="text-xs text-slate-500">Food cost</p>
          <p className="text-lg font-semibold mono text-slate-800">{sobreVentas ? pct(totalGrupo(actual, 'variables'), ventasActual) : '—'}</p>
          <p className="text-xs text-slate-500">{sobreVentas ? `personal ${pct(totalGrupo(actual, 'personal'), ventasActual)}` : 'compras / ventas'}</p>
        </div>
      </div>

      {/* Tabla: 6 meses */}
      <div className="bg-tarjeta border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 text-xs border-b border-slate-200">
                <th className="px-4 py-2.5 font-medium">Concepto</th>
                {meses.map((m, i) => (
                  <th key={m.clave} className={`px-3 py-2.5 font-medium text-right capitalize ${i === 5 ? 'text-slate-900' : ''}`}>{m.corto}{m.anio !== fin.anio ? ` ${String(m.anio).slice(2)}` : ''}</th>
                ))}
                <th className="px-3 py-2.5 font-medium text-right" title={sobreVentas ? 'Porcentaje sobre las ventas del mes' : 'Porcentaje sobre el total de gastos del mes'}>% {sobreVentas ? 'vtas' : 'gasto'}</th>
              </tr>
            </thead>
            <tbody>
              {hayVentas && <>
                <FilaGrupo id="ventas" label="Ventas" valor={totalVentas} abierto={!!abiertos.ventas} fuerte />
                {abiertos.ventas && RUBROS_VENTA.map(r => <FilaDetalle key={r.id} label={r.label} valor={(c) => venta(c, r.id)} />)}
              </>}
              {GRUPOS_GASTO.map(g => {
                const abierto = !!abiertos[g.id];
                return [
                  <FilaGrupo key={g.id} id={g.id} label={g.label} color={g.color} valor={(c) => totalGrupo(c, g.id)} abierto={abierto} />,
                  ...(abierto ? rubrosDe(g.id).map(r => <FilaDetalle key={`${g.id}-${r}`} label={r} valor={(c) => datos[c]?.[g.id]?.[r] || 0} />) : []),
                ];
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-bold text-slate-900">
                <td className="px-4 py-2.5 pl-9">Total gastos</td>
                {meses.map(m => <td key={m.clave} className="px-3 py-2.5 text-right mono">{fmt(totalGastos(m.clave))}</td>)}
                <td className="px-3 py-2.5 text-right text-xs">{pct(gastosActual, base)}</td>
              </tr>
              {hayVentas && (
                <tr className="border-t border-slate-300 font-bold">
                  <td className="px-4 py-2.5 pl-9 text-slate-900">Resultado</td>
                  {meses.map(m => {
                    const v = totalVentas(m.clave);
                    const r = v - totalGastos(m.clave);
                    return <td key={m.clave} className={`px-3 py-2.5 text-right mono ${v <= 0 ? 'text-slate-400' : r < 0 ? 'text-red-600' : 'text-slate-900'}`}>{v > 0 ? fmt(r) : '—'}</td>;
                  })}
                  <td className="px-3 py-2.5 text-right text-xs text-slate-900">{sobreVentas ? pct(resultadoActual, ventasActual) : '—'}</td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>
      </div>

      {/* Gráfico */}
      <div className="bg-tarjeta border border-slate-200 rounded-xl p-4">
        <p className="text-sm font-semibold text-slate-800 mb-2">Gastos por tipo{hayVentas ? ' y ventas' : ''}, últimos 6 meses</p>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={grafico} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.linea} vertical={false} />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: C.gris }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: C.gris }} axisLine={false} tickLine={false} width={48} />
              <Tooltip {...tooltipEstilo} formatter={(v, k) => [formatCurrency(v, false), k === 'ventas' ? 'Ventas' : GRUPOS_GASTO.find(g => g.id === k)?.label || k]} />
              {GRUPOS_GASTO.map(g => <Bar key={g.id} dataKey={g.id} stackId="a" fill={g.color} maxBarSize={44} />)}
              {hayVentas && <Line dataKey="ventas" stroke={C.tinta} strokeWidth={2} dot={{ r: 3 }} connectNulls />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
          {hayVentas && <span className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-0.5" style={{ background: C.tinta }} />Ventas</span>}
          {GRUPOS_GASTO.map(g => <span key={g.id} className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</span>)}
        </div>
      </div>

      <p className="text-xs text-slate-500 leading-relaxed">
        Ventas: las que se cargan en Gajo (mediodía, noche y eventos).
        Proveedores: por fecha de factura (lo comprado en el mes), con IVA, menos notas de crédito.
        Personal: lo pagado a empleados en el mes (sueldos, anticipos, extras de eventos, aguinaldo) más la ART.
        Los rubros del food cost son los mismos de Gajo.
      </p>
    </div>
  );
}

// Tarjeta del Dashboard: resultado del último mes cerrado y cómo va el mes en curso.
// Se muestra el mes cerrado porque las facturas de alquiler, servicios e impuestos llegan
// tarde: el mes en curso siempre parecería mejor de lo que es.
export function ResultadoResumen({ facturas, notasCredito, pagos, proveedores, formatCurrency, onVerDetalle }) {
  // onVerDetalle({ anio, mes }) recibe el mes cerrado que se está mostrando
  const ventas = useVentasGajo();
  const datos = useMemo(() => calcularGastos(facturas, notasCredito, pagos, proveedores), [facturas, notasCredito, pagos, proveedores]);
  const hoy = new Date();
  const ant = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const cerrado = claveDe(ant.getFullYear(), ant.getMonth());
  const enCurso = claveDe(hoy.getFullYear(), hoy.getMonth());

  const vC = totalVentasMes(ventas, cerrado);
  const gC = totalGastosMes(datos, cerrado);
  const rC = vC - gC;
  const pct = (v, t) => t > 0 ? `${((v / t) * 100).toFixed(1).replace('.', ',')}%` : '—';
  const hayVentas = !ventas.cargando && !ventas.error && vC > 0;
  const vA = totalVentasMes(ventas, enCurso);

  const Cifra = ({ label, valor, nota, clase = 'text-slate-800' }) => (
    <div className="min-w-0">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-base font-semibold mono truncate ${clase}`}>{valor}</p>
      {nota && <p className="text-[10px] text-slate-500 truncate">{nota}</p>}
    </div>
  );

  return (
    <div className="glass rounded-2xl p-4 glow">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-sm font-semibold">Resultado de {MESES[ant.getMonth()].toLowerCase()}</h3>
        <button onClick={() => onVerDetalle({ anio: ant.getFullYear(), mes: ant.getMonth() })} className="text-[11px] text-blue-600 hover:underline">Ver detalle →</button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Cifra label="Ventas" valor={ventas.cargando ? '…' : hayVentas ? formatCurrency(vC, false) : '—'} nota="de Gajo" />
        <Cifra label="Gastos" valor={formatCurrency(gC, false)} nota={hayVentas ? `${pct(gC, vC)} de las ventas` : null} />
        <Cifra label="Resultado" valor={hayVentas ? formatCurrency(rC, false) : '—'} nota={hayVentas ? `margen ${pct(rC, vC)}` : null}
          clase={hayVentas && rC < 0 ? 'text-red-600 font-bold' : 'text-slate-900 font-bold'} />
        <Cifra label="Food cost" valor={hayVentas ? pct(totalGrupoMes(datos, cerrado, 'variables'), vC) : '—'}
          nota={hayVentas ? `personal ${pct(totalGrupoMes(datos, cerrado, 'personal'), vC)}` : null} />
      </div>
      {ventas.error ? (
        <p className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-200">Ventas: {ventas.error}</p>
      ) : !ventas.cargando && vA > 0 && (
        <p className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-200">
          {MESES[hoy.getMonth()]} en curso ({hoy.getDate()} días): ventas {formatCurrency(vA, false)} · food cost {pct(totalGrupoMes(datos, enCurso, 'variables'), vA)}
        </p>
      )}
    </div>
  );
}
