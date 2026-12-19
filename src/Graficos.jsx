// Gráficos del Dashboard (diseño D)
import { useMemo } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from 'recharts';
import { C, compacto, tooltipEstilo } from './Detalles';

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Lunes de la semana de una fecha (semanas de lunes a domingo)
const lunesDe = (d) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // 0 = lunes
  x.setDate(x.getDate() - dow);
  return x;
};
const claveDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/**
 * Pagos confirmados por semana (últimas `semanas`), separados en proveedores, empleados y otros.
 * Arriba: esta semana, la anterior y el promedio, con la variación.
 */
export function PagosSemanales({ pagos, formatCurrency, semanas = 8 }) {
  const datos = useMemo(() => {
    const hoy = new Date();
    const lunesActual = lunesDe(hoy);
    const lista = Array.from({ length: semanas }, (_, i) => {
      const l = new Date(lunesActual); l.setDate(l.getDate() - 7 * (semanas - 1 - i));
      return { lunes: l, clave: claveDia(l), proveedores: 0, empleados: 0, otros: 0 };
    });
    const porClave = Object.fromEntries(lista.map(s => [s.clave, s]));
    pagos.forEach(p => {
      if (p.estado_pago !== 'confirmado' || !p.fecha) return;
      const s = porClave[claveDia(lunesDe(new Date(p.fecha + 'T12:00:00')))];
      if (!s) return;
      const m = parseFloat(p.monto) || 0;
      if (p.tipo === 'factura') s.proveedores += m;
      else if (p.tipo === 'sueldo') s.empleados += m;
      else s.otros += m;
    });
    const filas = lista.map((s, i) => ({
      semana: i === lista.length - 1 ? 'Esta' : `${s.lunes.getDate()} ${MESES_CORTOS[s.lunes.getMonth()]}`,
      proveedores: Math.round(s.proveedores),
      empleados: Math.round(s.empleados),
      otros: Math.round(s.otros),
      total: Math.round(s.proveedores + s.empleados + s.otros),
    }));
    const actual = filas[filas.length - 1];
    const anterior = filas[filas.length - 2];
    const completas = filas.slice(0, -1); // el promedio no cuenta la semana en curso
    const promedio = completas.length ? completas.reduce((a, s) => a + s.total, 0) / completas.length : 0;
    return { filas, actual, anterior, promedio };
  }, [pagos, semanas]);

  const variacion = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  const vAnt = variacion(datos.anterior.total, datos.promedio);
  const diaSemana = (new Date().getDay() + 6) % 7 + 1; // 1 = lunes … 7 = domingo

  const Celda = ({ etiqueta, valor, nota, claseNota }) => (
    <div className="px-3 py-2 min-w-0">
      <p className="text-[11px] text-slate-500 truncate">{etiqueta}</p>
      <p className="mono text-sm font-semibold text-slate-800 truncate">{formatCurrency(valor, false)}</p>
      {nota && <p className={`text-[10px] truncate ${claseNota || 'text-slate-500'}`}>{nota}</p>}
    </div>
  );

  return (
    <div>
      <div className="grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 mb-3">
        <Celda etiqueta="Esta semana" valor={datos.actual.total} nota={`van ${diaSemana} de 7 días`} />
        <Celda
          etiqueta="Semana pasada" valor={datos.anterior.total}
          nota={vAnt != null ? `${vAnt > 0 ? '+' : ''}${vAnt}% vs. promedio` : undefined}
          claseNota={vAnt > 10 ? 'text-red-500' : vAnt < -10 ? 'text-emerald-600' : undefined}
        />
        <Celda etiqueta={`Promedio ${semanas - 1} semanas`} valor={datos.promedio} nota="semanas completas" />
      </div>
      <div className="h-44 -ml-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos.filas} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={C.linea} />
            <XAxis dataKey="semana" tick={{ fontSize: 10, fill: C.gris }} axisLine={{ stroke: C.linea }} tickLine={false} interval={0} />
            <YAxis tickFormatter={compacto} tick={{ fontSize: 10, fill: C.gris }} axisLine={false} tickLine={false} width={48} />
            <Tooltip
              formatter={(v, n) => [formatCurrency(v, false), { proveedores: 'Proveedores', empleados: 'Empleados', otros: 'Otros' }[n] || n]}
              labelFormatter={(l) => (l === 'Esta' ? 'Esta semana' : `Semana del ${l}`)}
              cursor={{ fill: '#f4e7da' }} {...tooltipEstilo}
            />
            <ReferenceLine y={datos.promedio} stroke={C.bordo} strokeDasharray="4 3" />
            <Bar dataKey="proveedores" stackId="a" fill={C.oxford} maxBarSize={30} />
            <Bar dataKey="empleados" stackId="a" fill={C.petroleo} maxBarSize={30} />
            <Bar dataKey="otros" stackId="a" fill={C.gris} maxBarSize={30} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 mt-1">
        <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.oxford }} />Proveedores</span>
        <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.petroleo }} />Empleados</span>
        <span><i className="inline-block w-2.5 h-2.5 align-middle mr-1" style={{ background: C.gris }} />Otros</span>
        <span><i className="inline-block w-3 border-t-2 border-dashed align-middle mr-1" style={{ borderColor: C.bordo }} />Promedio</span>
      </div>
    </div>
  );
}
