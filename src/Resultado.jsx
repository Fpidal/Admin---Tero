// Informe "Gastos por tipo": separa lo gastado en el mes en
// Gastos variables (food cost) · Personal · Gastos fijos · Otros gastos.
// Pensado para sumarle después las ventas y armar un resultado mensual.
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { C, compacto, tooltipEstilo, conceptoDePago } from './Detalles';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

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
      { label: 'IVA', categorias: ['iva'] },
      { label: 'Varios', categorias: ['otros'] },
    ],
  },
];
// La ART es un costo del personal aunque el proveedor esté cargado en Contabilidad
const esART = (nombre = '') => /^\s*ART\b/i.test(nombre);

const claveMes = (fecha) => fecha ? fecha.slice(0, 7) : ''; // 'YYYY-MM'
const claveDe = (anio, mes) => `${anio}-${String(mes + 1).padStart(2, '0')}`;

export function GastosPorTipo({ facturas, notasCredito, pagos, proveedores, formatCurrency }) {
  const hoy = new Date();
  const [fin, setFin] = useState({ anio: hoy.getFullYear(), mes: hoy.getMonth() });
  const [abiertos, setAbiertos] = useState({ variables: true });

  // 6 meses que terminan en el elegido
  const meses = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const d = new Date(fin.anio, fin.mes - 5 + i, 1);
    return { clave: claveDe(d.getFullYear(), d.getMonth()), corto: MESES_CORTOS[d.getMonth()], anio: d.getFullYear(), mes: d.getMonth() };
  }), [fin]);

  const datos = useMemo(() => {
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
  }, [facturas, notasCredito, pagos, proveedores]);

  const totalGrupo = (clave, grupo) => Object.values(datos[clave]?.[grupo] || {}).reduce((s, v) => s + v, 0);
  const totalMes = (clave) => GRUPOS_GASTO.reduce((s, g) => s + totalGrupo(clave, g.id), 0);

  // Rubros que tuvieron movimiento en alguno de los 6 meses, ordenados por lo gastado
  const rubrosDe = (grupo) => {
    const tot = {};
    meses.forEach(({ clave }) => Object.entries(datos[clave]?.[grupo] || {}).forEach(([r, v]) => { tot[r] = (tot[r] || 0) + v; }));
    return Object.keys(tot).filter(r => Math.abs(tot[r]) > 0.5).sort((a, b) => tot[b] - tot[a]);
  };

  const actual = meses[5].clave;
  const totalActual = totalMes(actual);
  const esMesEnCurso = fin.anio === hoy.getFullYear() && fin.mes === hoy.getMonth();
  const mover = (delta) => setFin(({ anio, mes }) => { const d = new Date(anio, mes + delta, 1); return { anio: d.getFullYear(), mes: d.getMonth() }; });
  const puedeAvanzar = !esMesEnCurso;

  const grafico = meses.map(({ clave, corto }) => ({ mes: corto, ...Object.fromEntries(GRUPOS_GASTO.map(g => [g.id, Math.round(totalGrupo(clave, g.id))])) }));
  const pct = (v, t) => t > 0 ? `${((v / t) * 100).toFixed(1).replace('.', ',')}%` : '—';
  const fmt = (v) => Math.abs(v) < 0.5 ? '—' : formatCurrency(v, false);

  return (
    <div className="space-y-4">
      {/* Mes elegido */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1">
          <button onClick={() => mover(-1)} className="p-1.5 text-slate-500 hover:text-slate-900" title="Mes anterior"><ChevronLeft className="w-4 h-4" /></button>
          <h3 className="font-serif text-lg font-semibold text-slate-800 min-w-[11rem] text-center">{MESES[fin.mes]} {fin.anio}</h3>
          <button onClick={() => puedeAvanzar && mover(1)} disabled={!puedeAvanzar} className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30" title="Mes siguiente"><ChevronRight className="w-4 h-4" /></button>
        </div>
        {esMesEnCurso && <p className="text-xs text-slate-500">Mes en curso: van {hoy.getDate()} días</p>}
      </div>

      {/* Cifras del mes */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        {GRUPOS_GASTO.map(g => {
          const v = totalGrupo(actual, g.id);
          return (
            <div key={g.id} className="bg-tarjeta p-3">
              <p className="text-xs text-slate-500 flex items-center gap-1.5"><span className="inline-block w-2 h-2 rounded-full" style={{ background: g.color }} />{g.label}</p>
              <p className="text-lg font-semibold mono text-slate-800">{formatCurrency(v, false)}</p>
              <p className="text-xs text-slate-500">{pct(v, totalActual)} del gasto</p>
            </div>
          );
        })}
        <div className="bg-tarjeta p-3 col-span-2 lg:col-span-1">
          <p className="text-xs text-slate-500">Total gastos</p>
          <p className="text-lg font-bold mono text-slate-900">{formatCurrency(totalActual, false)}</p>
          <p className="text-xs text-slate-400">Ventas: próximamente</p>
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
                <th className="px-3 py-2.5 font-medium text-right">% {MESES_CORTOS[fin.mes]}</th>
              </tr>
            </thead>
            <tbody>
              {GRUPOS_GASTO.map(g => {
                const rubros = rubrosDe(g.id);
                const abierto = !!abiertos[g.id];
                return [
                  <tr key={g.id} onClick={() => setAbiertos(a => ({ ...a, [g.id]: !a[g.id] }))} className="border-b border-slate-200 cursor-pointer hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800">
                      <span className="inline-flex items-center gap-1.5">
                        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${abierto ? '' : '-rotate-90'}`} />
                        <span className="inline-block w-2 h-2 rounded-full" style={{ background: g.color }} />
                        {g.label}
                      </span>
                    </td>
                    {meses.map((m, i) => <td key={m.clave} className={`px-3 py-2.5 text-right mono font-semibold ${i === 5 ? 'text-slate-900' : 'text-slate-700'}`}>{fmt(totalGrupo(m.clave, g.id))}</td>)}
                    <td className="px-3 py-2.5 text-right text-xs font-semibold text-slate-700">{pct(totalGrupo(actual, g.id), totalActual)}</td>
                  </tr>,
                  ...(abierto ? rubros.map(r => (
                    <tr key={`${g.id}-${r}`} className="border-b border-slate-100 text-slate-600">
                      <td className="pl-11 pr-4 py-1.5">{r}</td>
                      {meses.map(m => <td key={m.clave} className="px-3 py-1.5 text-right mono">{fmt(datos[m.clave]?.[g.id]?.[r] || 0)}</td>)}
                      <td className="px-3 py-1.5 text-right text-xs text-slate-500">{pct(datos[actual]?.[g.id]?.[r] || 0, totalActual)}</td>
                    </tr>
                  )) : []),
                ];
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-bold text-slate-900">
                <td className="px-4 py-2.5">Total gastos</td>
                {meses.map(m => <td key={m.clave} className="px-3 py-2.5 text-right mono">{fmt(totalMes(m.clave))}</td>)}
                <td className="px-3 py-2.5 text-right text-xs">100%</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Gráfico */}
      <div className="bg-tarjeta border border-slate-200 rounded-xl p-4">
        <p className="text-sm font-semibold text-slate-800 mb-2">Gastos por tipo, últimos 6 meses</p>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={grafico} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={C.linea} vertical={false} />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: C.gris }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: C.gris }} axisLine={false} tickLine={false} width={48} />
              <Tooltip {...tooltipEstilo} formatter={(v, k) => [formatCurrency(v, false), GRUPOS_GASTO.find(g => g.id === k)?.label || k]} />
              {GRUPOS_GASTO.map(g => <Bar key={g.id} dataKey={g.id} stackId="a" fill={g.color} maxBarSize={44} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-slate-500">
          {GRUPOS_GASTO.map(g => <span key={g.id} className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</span>)}
        </div>
      </div>

      <p className="text-xs text-slate-500 leading-relaxed">
        Proveedores: por fecha de factura (lo comprado en el mes), con IVA, menos notas de crédito.
        Personal: lo pagado a empleados en el mes (sueldos, anticipos, extras de eventos, aguinaldo) más la ART.
        Los rubros del food cost son los mismos de Gajo.
      </p>
    </div>
  );
}
