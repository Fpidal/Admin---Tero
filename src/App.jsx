// Administración Tero - la versión vive en src/version.js
import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3, DollarSign, Users, FileText, AlertTriangle,
  Calendar, Plus, X, Search, ChevronDown, ChevronUp, ChevronRight,
  Building2, CreditCard, Clock, CheckCircle, AlertCircle,
  Truck, User, Edit3, Trash2, Filter, Download,
  TrendingUp, TrendingDown, Loader2, LogOut, Eye, Printer, RefreshCw, History
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { supabase, MODO_PRUEBA, TIPO_LINK_AUTH, setSoloConsulta } from './supabase';
import { LoginScreen, ElegirClave, SinAcceso, SeccionUsuarios } from './Acceso';
import { seccionesDePerfil, nombreRol } from './secciones';
import { DetalleFactura, DetalleEmpleado, conceptoDePago, cuentaParaSueldo } from './Detalles';
import { PagosSemanales } from './Graficos';
import { GastosPorTipo, ResultadoResumen } from './Resultado';
import FacturasGajo from './FacturasGajo';
import { APP_VERSION, APP_FECHA, CHANGELOG } from './version';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const formatCurrency = (value, decimals = true) => {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 }).format(value);
};

// Formatear número con separador de miles para inputs (permite 2 decimales)
const formatInputMonto = (value) => {
  if (!value && value !== 0) return '';
  let str = typeof value === 'string' ? value : value.toString();

  // Si es número, convertir punto decimal a coma
  if (typeof value === 'number') {
    return new Intl.NumberFormat('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
  }

  // Permitir solo dígitos, puntos (miles) y coma (decimal)
  str = str.replace(/[^\d.,]/g, '');

  // Separar parte entera y decimal
  const parts = str.split(',');
  let intPart = parts[0].replace(/\./g, ''); // quitar puntos de miles
  let decPart = parts[1] !== undefined ? parts[1].slice(0, 2) : null; // máximo 2 decimales

  if (!intPart && !decPart) return '';

  // Formatear parte entera con separador de miles
  intPart = intPart ? new Intl.NumberFormat('es-AR').format(parseInt(intPart)) : '0';

  // Retornar con o sin decimales
  if (decPart !== null) {
    return `${intPart},${decPart}`;
  }
  return intPart;
};

// Parsear monto formateado a número (soporta decimales con coma)
// Devuelve el valor "guardado": dígitos y, si hay decimales, punto + hasta 2 decimales (ej "1234.5")
const parseInputMonto = (value) => {
  if (!value) return '';
  // Quitar puntos de miles, reemplazar coma decimal por punto
  const cleaned = value.toString().replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  // Una sola coma decimal y máximo 2 decimales
  const [ent, dec] = cleaned.split('.');
  return dec !== undefined ? `${ent}.${dec.replace(/\D/g, '').slice(0, 2)}` : ent;
};

// Mostrar en un input un monto ya GUARDADO en el estado (número, o texto que salió de parseInputMonto).
// En ese texto el punto es el decimal ("1234.5"), no el separador de miles: por eso no se puede
// pasar por formatInputMonto, que lo leería como 12.345 y multiplicaría el importe.
const formatMontoGuardado = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  if (typeof value === 'number') return formatInputMonto(value);
  const [ent, dec] = String(value).split('.');
  const entFmt = ent ? new Intl.NumberFormat('es-AR').format(parseInt(ent, 10)) : '0';
  return dec !== undefined ? `${entFmt},${dec.slice(0, 2)}` : entFmt;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const date = new Date(dateStr + 'T12:00:00');
  return date.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// Fecha local en formato YYYY-MM-DD. No usar toISOString(): devuelve la fecha en UTC
// y en Argentina (UTC-3), después de las 21 hs, da el día siguiente.
const fechaISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoyISO = () => fechaISO(new Date());

// Años para los selectores: desde el primer año con datos hasta el año en curso.
// Así el año nuevo aparece solo, sin tocar el código cada enero.
const ANIO_INICIO = 2024;
const aniosHastaHoy = () => {
  const actual = new Date().getFullYear();
  return Array.from({ length: actual - ANIO_INICIO + 1 }, (_, i) => ANIO_INICIO + i);
};

// Filtro "mes puntual": compara mes Y año (antes "Diciembre" sumaba diciembre de todos los años).
// anio = 'todos' compara solo el mes.
const coincideMesAnio = (fechaStr, mes, anio) => {
  const d = new Date(fechaStr + 'T12:00:00');
  return d.getMonth() === parseInt(mes) && (anio === 'todos' || d.getFullYear() === parseInt(anio));
};

// Selector de año que acompaña a un filtro de mes. Se muestra solo cuando hay un mes puntual elegido.
function SelectorAnio({ value, onChange, className }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={className} title="Año del mes elegido">
      {aniosHastaHoy().slice().reverse().map(a => <option key={a} value={a}>{a}</option>)}
      <option value="todos">Todos los años</option>
    </select>
  );
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Vincula un pago con su factura.
// Los pagos nuevos traen factura_id y se resuelven por ID (exacto, inmune a typos
// y a que se edite el número de la factura). Los pagos viejos, cargados antes de
// que existiera la columna, caen al matching por texto sobre la descripción.
const pagoEsDeFactura = (pago, factura) => {
  if (!pago || !factura) return false;
  if (pago.factura_id != null) return parseInt(pago.factura_id) === factura.id;
  return !!(pago.descripcion && pago.descripcion.includes(factura.numero)
    && parseInt(pago.referencia_id) === factura.proveedor_id);
};

// Normaliza el número de comprobante al formato canónico "X 0000-00000000":
// letra de comprobante (A/B/C/M/E/T) + punto de venta de 4 dígitos + número de 8.
// Unifica los separadores (espacio, guión o ambos) y rellena los ceros, para que
// el mismo comprobante no quede cargado de cinco formas distintas.
// La O y la l tipeadas donde van dígitos se corrigen a 0 y 1.
// Redondeo a centavos: evita saldos de 0,0000001 por la aritmética de punto flotante
const redondear2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Saldo de una factura de proveedor.
// - pagado: pagos confirmados (la plata ya salió)
// - enOrden: pagos cargados que esperan en una orden de pago sin confirmar. Todavía no salieron,
//   pero ya están comprometidos: si no se descuentan, la factura se vuelve a pagar (pago doble).
// - nc: notas de crédito asignadas a la factura
const calcularSaldoFactura = (f, pagos, notasCredito) => {
  const suma = (lista) => redondear2(lista.reduce((s, x) => s + (Number(x.monto) || 0), 0));
  const deLaFactura = pagos.filter(p => p.tipo === 'factura' && pagoEsDeFactura(p, f));
  const pagado = suma(deLaFactura.filter(p => p.estado_pago === 'confirmado'));
  const enOrden = suma(deLaFactura.filter(p => p.estado_pago === 'pendiente'));
  const nc = suma(notasCredito.filter(n => n.factura_id === f.id));
  return { pagado, enOrden, nc, saldo: redondear2(f.monto - pagado - enOrden - nc) };
};

const normalizarNumeroFactura = (valor) => {
  if (!valor) return '';
  const limpio = valor.toString().trim().toUpperCase();
  const m = limpio.match(/^(ND|NC|[ABCMET])[\s-]*([0-9OIL]+)[\s-]+([0-9OIL]+)$/);
  if (!m) return limpio; // formato no reconocido: se respeta lo que escribió el usuario
  const aDigitos = s => s.replace(/O/g, '0').replace(/[IL]/g, '1');
  const puntoVenta = aDigitos(m[2]).padStart(4, '0');
  const numero = aDigitos(m[3]).padStart(8, '0');
  return `${m[1]} ${puntoVenta}-${numero}`;
};

const CATEGORIAS_PROVEEDOR = [
  { value: 'almacen', label: 'Almacén' },
  { value: 'alquiler', label: 'Alquiler' },
  { value: 'arreglos', label: 'Arreglos de local' },
  { value: 'bebidas', label: 'Bebidas' },
  { value: 'bodega', label: 'Bodega' },
  { value: 'carnes', label: 'Carnes' },
  { value: 'contabilidad', label: 'Contabilidad' },
  { value: 'dj_eventos', label: 'DJ Eventos' },
  { value: 'gastos_bancarios', label: 'Gastos bancarios' },
  { value: 'limpieza', label: 'Elementos de limpieza' },
  { value: 'impuestos_municipales', label: 'Impuestos municipales' },
  { value: 'iva', label: 'IVA' },
  { value: 'mariscos', label: 'Mariscos' },
  { value: 'panaderia', label: 'Panadería' },
  { value: 'pescaderia', label: 'Pescadería' },
  { value: 'planes_afip_arba', label: 'Planes AFIP/ARBA' },
  { value: 'pollo', label: 'Pollo' },
  { value: 'quesos_fiambres', label: 'Quesos y fiambres' },
  { value: 'servicio_gas', label: 'Servicio de gas' },
  { value: 'servicio_luz', label: 'Servicio de luz' },
  { value: 'tecnica_eventos', label: 'Técnica eventos' },
  { value: 'verduras', label: 'Verduras' },
  { value: 'otros', label: 'Otros' }
];

const CONDICIONES_PAGO = [
  { value: 0, label: 'Contado' },
  { value: 7, label: '7 días' },
  { value: 15, label: '15 días' },
  { value: 21, label: '21 días' },
  { value: 30, label: '30 días' },
  { value: 45, label: '45 días' },
  { value: 60, label: '60 días' }
];

const FORMAS_PAGO_PROVEEDOR = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'echeq', label: 'E-Cheq' }
];

// ==================== DATOS DEMO ====================
const DEMO_PROVEEDORES = [
  { id: 1, nombre: 'Pescadería del Puerto', categoria: 'pescaderia', condicion_pago: 15, cuit: '30-71234567-9', telefono: '011-4555-1234', email: 'ventas@pescaderiapuerto.com', banco: 'Banco Nación', cbu: '0110012345678901234567', contacto: 'Juan Pérez', celular: '11-5555-1234', forma_pago: 'transferencia' },
  { id: 2, nombre: 'Carnes Don Mario', categoria: 'carnes', condicion_pago: 7, cuit: '20-12345678-9', telefono: '011-4666-5678', email: 'pedidos@carnesdonmario.com', banco: 'Banco Galicia', cbu: '0070012345678901234568', contacto: 'Mario González', celular: '11-6666-5678', forma_pago: 'efectivo' },
  { id: 3, nombre: 'Bodega Santa Julia', categoria: 'bodega', condicion_pago: 30, cuit: '30-98765432-1', telefono: '0261-555-9999', email: 'comercial@santajulia.com', banco: 'Banco Santander', cbu: '0720012345678901234569', contacto: 'Ana Martínez', celular: '261-555-8888', forma_pago: 'echeq' },
  { id: 4, nombre: 'Distribuidora Central', categoria: 'almacen', condicion_pago: 21, cuit: '30-55566677-8', telefono: '011-4777-8888', email: 'ventas@distcentral.com', banco: 'Banco BBVA', cbu: '0170012345678901234570', contacto: 'Carlos Ruiz', celular: '11-7777-8888', forma_pago: 'transferencia' },
  { id: 5, nombre: 'Verdulería La Huerta', categoria: 'verduras', condicion_pago: 0, cuit: '20-33344455-6', telefono: '011-4888-9999', email: 'lahuerta@gmail.com', banco: null, cbu: null, contacto: 'Pedro Sánchez', celular: '11-8888-9999', forma_pago: 'efectivo' },
  { id: 6, nombre: 'Bebidas del Sur', categoria: 'bebidas', condicion_pago: 15, cuit: '30-77788899-0', telefono: '011-4999-0000', email: 'pedidos@bebidasdelsur.com', banco: 'Banco Macro', cbu: '2850012345678901234571', contacto: 'Laura Fernández', celular: '11-9999-0000', forma_pago: 'transferencia' },
];

const DEMO_EMPLEADOS = [
  { id: 1, nombre: 'María García', documento: '28.456.789', puesto: 'Chef Principal', sueldo: 850000, fecha_ingreso: '2020-03-15', banco: 'Banco Nación', cbu: '0110099988877766655544' },
  { id: 2, nombre: 'Roberto López', documento: '32.123.456', puesto: 'Ayudante de Cocina', sueldo: 520000, fecha_ingreso: '2021-06-01', banco: 'Banco Galicia', cbu: '0070099988877766655545' },
  { id: 3, nombre: 'Lucía Martínez', documento: '35.789.012', puesto: 'Mozo', sueldo: 480000, fecha_ingreso: '2022-01-10', banco: 'Mercado Pago', cbu: '0000099988877766655546' },
  { id: 4, nombre: 'Diego Fernández', documento: '30.567.890', puesto: 'Mozo', sueldo: 480000, fecha_ingreso: '2022-03-20', banco: 'Banco Santander', cbu: '0720099988877766655547' },
  { id: 5, nombre: 'Carolina Ruiz', documento: '33.234.567', puesto: 'Cajera', sueldo: 450000, fecha_ingreso: '2023-02-01', banco: 'Banco BBVA', cbu: '0170099988877766655548' },
];

const DEMO_CLIENTES = [
  { id: 1, nombre: 'Hotel Libertador', cuit: '30-11122233-4', telefono: '011-4321-1234', email: 'compras@hotellibertador.com', direccion: 'Av. Córdoba 690, CABA', condicion_iva: 'Responsable Inscripto' },
  { id: 2, nombre: 'Catering Premium SA', cuit: '30-44455566-7', telefono: '011-4321-5678', email: 'pedidos@cateringpremium.com', direccion: 'Av. del Libertador 1234, CABA', condicion_iva: 'Responsable Inscripto' },
  { id: 3, nombre: 'Eventos Corporativos SRL', cuit: '30-77788899-0', telefono: '011-4321-9012', email: 'admin@eventoscorp.com', direccion: 'Maipú 456, CABA', condicion_iva: 'Responsable Inscripto' },
  { id: 4, nombre: 'Club Náutico San Isidro', cuit: '30-99900011-2', telefono: '011-4747-3456', email: 'gerencia@clubnautico.com', direccion: 'Av. del Libertador 16789, San Isidro', condicion_iva: 'Exento' },
];

// Generar fechas relativas al día actual
const hoy = new Date();
const hace = (dias) => {
  const d = new Date(hoy);
  d.setDate(d.getDate() - dias);
  return fechaISO(d);
};
const dentro = (dias) => {
  const d = new Date(hoy);
  d.setDate(d.getDate() + dias);
  return fechaISO(d);
};

const DEMO_FACTURAS = [
  { id: 1, proveedor_id: 1, numero: 'A-0001-00012345', monto: 185000, fecha: hace(25), vencimiento: hace(10), estado: 'vencida', concepto: 'Pescados varios', proveedor: 'Pescadería del Puerto' },
  { id: 2, proveedor_id: 2, numero: 'A-0003-00098765', monto: 320000, fecha: hace(20), vencimiento: hace(13), estado: 'vencida', concepto: 'Cortes de carne', proveedor: 'Carnes Don Mario' },
  { id: 3, proveedor_id: 3, numero: 'A-0002-00054321', monto: 245000, fecha: hace(15), vencimiento: dentro(15), estado: 'pendiente', concepto: 'Vinos selección', proveedor: 'Bodega Santa Julia' },
  { id: 4, proveedor_id: 4, numero: 'B-0001-00011111', monto: 89500, fecha: hace(10), vencimiento: dentro(11), estado: 'pendiente', concepto: 'Productos secos', proveedor: 'Distribuidora Central' },
  { id: 5, proveedor_id: 5, numero: 'C-0001-00022222', monto: 45000, fecha: hace(5), vencimiento: hace(5), estado: 'pagada', concepto: 'Verduras frescas', proveedor: 'Verdulería La Huerta' },
  { id: 6, proveedor_id: 6, numero: 'A-0005-00033333', monto: 156000, fecha: hace(3), vencimiento: dentro(12), estado: 'pendiente', concepto: 'Bebidas gaseosas y aguas', proveedor: 'Bebidas del Sur' },
  { id: 7, proveedor_id: 1, numero: 'A-0001-00012346', monto: 210000, fecha: hace(2), vencimiento: dentro(13), estado: 'pendiente', concepto: 'Mariscos premium', proveedor: 'Pescadería del Puerto' },
  { id: 8, proveedor_id: 2, numero: 'A-0003-00098766', monto: 275000, fecha: hace(1), vencimiento: dentro(6), estado: 'pendiente', concepto: 'Carne vacuna', proveedor: 'Carnes Don Mario' },
];

const DEMO_PAGOS = [
  { id: 1, tipo: 'factura', referencia_id: 5, factura_id: 5, descripcion: 'Pago Saldo Verdulería La Huerta - Factura C-0001-00022222', monto: 45000, fecha: hace(5), metodo: 'Efectivo', estado_pago: 'confirmado', conciliado: true, conciliado_nota: 'Pago en efectivo' },
  { id: 2, tipo: 'factura', referencia_id: 1, factura_id: 1, descripcion: 'Pago Parcial Pescadería del Puerto - Factura A-0001-00012345', monto: 100000, fecha: hace(8), metodo: 'Transferencia', estado_pago: 'confirmado', conciliado: true, conciliado_nota: 'Banco orden 45678' },
  { id: 3, tipo: 'sueldo', referencia_id: 1, descripcion: 'Sueldo - María García', monto: 850000, fecha: hace(15), metodo: 'Transferencia', estado_pago: 'confirmado', conciliado: false },
  { id: 4, tipo: 'sueldo', referencia_id: 2, descripcion: 'Sueldo - Roberto López', monto: 520000, fecha: hace(15), metodo: 'Transferencia', estado_pago: 'confirmado', conciliado: false },
  { id: 5, tipo: 'sueldo', referencia_id: 3, descripcion: 'Sueldo - Lucía Martínez', monto: 480000, fecha: hace(15), metodo: 'Mercado Pago', estado_pago: 'confirmado', conciliado: true, conciliado_nota: 'MP confirmado' },
  { id: 6, tipo: 'factura', referencia_id: 2, factura_id: 2, descripcion: 'Pago Parcial Carnes Don Mario - Factura A-0003-00098765', monto: 320000, fecha: hace(5), metodo: 'Transferencia', estado_pago: 'confirmado', conciliado: false },
  // Semanas anteriores (para los gráficos semanales y de sueldos en modo demo)
  ...Array.from({ length: 40 }, (_, k) => ({
    id: 100 + k,
    tipo: k % 3 === 0 ? 'factura' : 'sueldo',
    referencia_id: k % 3 === 0 ? 3 : (k % 5) + 1,
    descripcion: k % 3 === 0 ? 'Pago a Bodega Santa Julia' : (k % 4 === 0 ? 'Anticipo - Demo' : 'Sueldo - Demo'),
    monto: k % 3 === 0 ? 180000 + (k * 7919) % 220000 : 110000 + (k * 3571) % 60000,
    fecha: hace(7 + k * 4),
    metodo: k % 2 ? 'Transferencia' : 'Efectivo',
    estado_pago: 'confirmado',
    conciliado: false,
  })),
];

const DEMO_NOTAS_CREDITO = [
  { id: 1, proveedor_id: 1, factura_id: 1, numero: 'NC-0001-00000123', monto: 15000, fecha: hace(12), concepto: 'Devolución mercadería en mal estado', proveedor: 'Pescadería del Puerto', factura_numero: 'A-0001-00012345' },
];

const DEMO_FACTURAS_VENTA = [
  { id: 1, cliente_id: 1, numero: 'A-0001-00000101', monto: 450000, subtotal: 371900, iva_porcentaje: 21, iva_monto: 78100, fecha: hace(20), vencimiento: dentro(10), estado: 'pendiente', concepto: 'Servicio catering evento', cliente: 'Hotel Libertador' },
  { id: 2, cliente_id: 2, numero: 'A-0001-00000102', monto: 280000, subtotal: 231405, iva_porcentaje: 21, iva_monto: 48595, fecha: hace(15), vencimiento: hace(5), estado: 'cobrada', concepto: 'Almuerzo corporativo 50 personas', cliente: 'Catering Premium SA' },
  { id: 3, cliente_id: 3, numero: 'A-0001-00000103', monto: 620000, subtotal: 512397, iva_porcentaje: 21, iva_monto: 107603, fecha: hace(10), vencimiento: dentro(20), estado: 'pendiente', concepto: 'Evento fin de año', cliente: 'Eventos Corporativos SRL' },
  { id: 4, cliente_id: 4, numero: 'A-0001-00000104', monto: 180000, subtotal: 180000, iva_porcentaje: 0, iva_monto: 0, fecha: hace(5), vencimiento: dentro(25), estado: 'pendiente', concepto: 'Almuerzo socios', cliente: 'Club Náutico San Isidro' },
];

const DEMO_COBROS = [
  { id: 1, cliente_id: 2, factura_venta_id: 2, descripcion: 'Catering Premium SA - Fact. A-0001-00000102 (Transferencia)', monto: 250000, fecha: hace(3), metodo: 'Transferencia' },
  { id: 2, cliente_id: 2, factura_venta_id: 2, descripcion: 'Catering Premium SA - Fact. A-0001-00000102 (Retención)', monto: 30000, fecha: hace(3), metodo: 'Retención' },
  { id: 3, cliente_id: 1, factura_venta_id: 1, descripcion: 'Hotel Libertador - Fact. A-0001-00000101 (Transferencia)', monto: 200000, fecha: hace(1), metodo: 'Transferencia' },
];

const DEMO_ORDENES_PAGO = [
  { id: 1, numero: 1, fecha: hace(5), pagos: [6], total: 320000, created_at: hace(5) },
];

const DEMO_ANULACIONES = [];
const DEMO_MODIFICACIONES = [];

// Función para detectar modo demo
const isDemoMode = () => {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    return params.get('demo') === 'true';
  }
  return false;
};

// Modal Informe Proveedor
function ModalInformeProveedor({ onClose, proveedores, facturas, pagos, notasCredito }) {
  const [proveedorId, setProveedorId] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState(hoyISO());
  const [generando, setGenerando] = useState(false);

  const proveedor = proveedores.find(p => p.id === parseInt(proveedorId));

  const generarPDF = () => {
    if (!proveedorId) return;
    setGenerando(true);

    try {
    const doc = new jsPDF();
    const prov = proveedores.find(p => p.id === parseInt(proveedorId));

    // Filtrar datos por proveedor y fechas
    const facturasProveedor = facturas
      .filter(f => f.proveedor_id === parseInt(proveedorId))
      .filter(f => {
        // Desde y Hasta se aplican por separado: con solo 'Hasta' también se filtra
        return (!fechaDesde || f.fecha >= fechaDesde) && (!fechaHasta || f.fecha <= fechaHasta);
      })
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

    const pagosProveedor = pagos
      // Por id de proveedor (no por nombre en la descripción) y solo confirmados: los pendientes en orden todavía no se pagaron
      .filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado' && parseInt(p.referencia_id) === parseInt(proveedorId))
      .filter(p => {
        // Desde y Hasta se aplican por separado: con solo 'Hasta' también se filtra
        return (!fechaDesde || p.fecha >= fechaDesde) && (!fechaHasta || p.fecha <= fechaHasta);
      })
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

    const ncProveedor = notasCredito
      .filter(nc => nc.proveedor_id === parseInt(proveedorId))
      .filter(nc => {
        // Desde y Hasta se aplican por separado: con solo 'Hasta' también se filtra
        return (!fechaDesde || nc.fecha >= fechaDesde) && (!fechaHasta || nc.fecha <= fechaHasta);
      })
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

    // Encabezado
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text('INFORME DE PROVEEDOR', 105, 20, { align: 'center' });

    doc.setFontSize(14);
    doc.text(prov?.nombre || 'Proveedor', 105, 30, { align: 'center' });

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const periodoTexto = fechaDesde
      ? `Período: ${formatDate(fechaDesde)} - ${formatDate(fechaHasta)}`
      : `Hasta: ${formatDate(fechaHasta)}`;
    doc.text(periodoTexto, 105, 38, { align: 'center' });

    let yPos = 50;

    // Datos del proveedor
    doc.setFontSize(10);
    if (prov?.cuit) doc.text(`CUIT: ${prov.cuit}`, 14, yPos);
    if (prov?.telefono) doc.text(`Tel: ${prov.telefono}`, 100, yPos);
    if (prov?.cuit || prov?.telefono) yPos += 10;

    // FACTURAS
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('FACTURAS', 14, yPos);
    yPos += 5;

    if (facturasProveedor.length > 0) {
      const facturasData = facturasProveedor.map(f => [
        formatDate(f.fecha),
        f.numero || '-',
        f.concepto || '-',
        formatDate(f.vencimiento),
        f.estado ? f.estado.charAt(0).toUpperCase() + f.estado.slice(1) : '-',
        formatCurrencyPDF(f.monto)
      ]);

      const totalFacturas = facturasProveedor.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);

      autoTable(doc, {
        startY: yPos,
        head: [['Fecha', 'Número', 'Concepto', 'Vencimiento', 'Estado', 'Monto']],
        body: facturasData,
        foot: [['', '', '', '', 'TOTAL:', formatCurrencyPDF(totalFacturas)]],
        theme: 'striped',
        headStyles: { fillColor: [59, 130, 246], fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        footStyles: { fillColor: [241, 245, 249], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8 },
        columnStyles: { 5: { halign: 'right' } }
      });
      yPos = doc.lastAutoTable.finalY + 10;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text('No hay facturas en el período seleccionado', 14, yPos + 5);
      yPos += 15;
    }

    // PAGOS
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('PAGOS REALIZADOS', 14, yPos);
    yPos += 5;

    if (pagosProveedor.length > 0) {
      const pagosData = pagosProveedor.map(p => {
        // Extraer número de factura de la descripción
        const facturaMatch = p.descripcion?.match(/Fact[ura]*\.?\s*([A-Za-z0-9-]+)/i);
        const facturaNum = facturaMatch ? facturaMatch[1] : '-';
        return [
          formatDate(p.fecha),
          p.descripcion || '-',
          facturaNum,
          p.metodo || '-',
          formatCurrencyPDF(p.monto)
        ];
      });

      const totalPagos = pagosProveedor.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

      autoTable(doc, {
        startY: yPos,
        head: [['Fecha', 'Descripción', 'Factura', 'Método', 'Monto']],
        body: pagosData,
        foot: [['', '', '', 'TOTAL:', formatCurrencyPDF(totalPagos)]],
        theme: 'striped',
        headStyles: { fillColor: [34, 197, 94], fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        footStyles: { fillColor: [241, 245, 249], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8 },
        columnStyles: { 4: { halign: 'right' } }
      });
      yPos = doc.lastAutoTable.finalY + 10;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text('No hay pagos en el período seleccionado', 14, yPos + 5);
      yPos += 15;
    }

    // NOTAS DE CRÉDITO
    if (ncProveedor.length > 0) {
      // Nueva página si no hay espacio
      if (yPos > 240) {
        doc.addPage();
        yPos = 20;
      }

      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('NOTAS DE CRÉDITO', 14, yPos);
      yPos += 5;

      const ncData = ncProveedor.map(nc => {
        const factura = facturas.find(f => f.id === nc.factura_id);
        return [
          formatDate(nc.fecha),
          nc.numero || '-',
          nc.concepto || '-',
          factura?.numero || '-',
          formatCurrencyPDF(nc.monto)
        ];
      });

      const totalNC = ncProveedor.reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);

      autoTable(doc, {
        startY: yPos,
        head: [['Fecha', 'Número NC', 'Motivo', 'Factura Aplicada', 'Monto']],
        body: ncData,
        foot: [['', '', '', 'TOTAL:', formatCurrencyPDF(totalNC)]],
        theme: 'striped',
        headStyles: { fillColor: [168, 85, 247], fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        footStyles: { fillColor: [241, 245, 249], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8 },
        columnStyles: { 4: { halign: 'right' } }
      });
      yPos = doc.lastAutoTable.finalY + 10;
    }

    // RESUMEN
    if (yPos > 250) {
      doc.addPage();
      yPos = 20;
    }

    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('RESUMEN', 14, yPos);
    yPos += 8;

    const totalFacturasSum = facturasProveedor.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
    const totalPagosSum = pagosProveedor.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
    const totalNCSum = ncProveedor.reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
    const saldoPendiente = totalFacturasSum - totalPagosSum - totalNCSum;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Total Facturas: ${formatCurrencyPDF(totalFacturasSum)}`, 14, yPos);
    yPos += 6;
    doc.text(`Total Pagos: ${formatCurrencyPDF(totalPagosSum)}`, 14, yPos);
    yPos += 6;
    doc.text(`Total NC: ${formatCurrencyPDF(totalNCSum)}`, 14, yPos);
    yPos += 8;
    doc.setFont('helvetica', 'bold');
    doc.text(`SALDO PENDIENTE: ${formatCurrencyPDF(saldoPendiente)}`, 14, yPos);

    // Pie de página
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(`Generado el ${new Date().toLocaleDateString('es-AR')} - Página ${i} de ${pageCount}`, 105, 290, { align: 'center' });
    }

    // Guardar PDF
    const fileName = `Informe_${prov?.nombre?.replace(/\s+/g, '_')}_${hoyISO()}.pdf`;
    doc.save(fileName);
    setGenerando(false);
    onClose();
    } catch (error) {
      console.error('Error generando PDF:', error);
      alert(`Error al generar el PDF: ${error.message || error}`);
      setGenerando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-md">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Informe de Proveedor</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Proveedor *</label>
            <select
              required
              value={proveedorId}
              onChange={e => setProveedorId(e.target.value)}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
            >
              <option value="">Seleccionar proveedor</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-slate-500 mb-1">Desde (opcional)</label>
              <input
                type="date"
                value={fechaDesde}
                onChange={e => setFechaDesde(e.target.value)}
                className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-500 mb-1">Hasta</label>
              <input
                type="date"
                value={fechaHasta}
                onChange={e => setFechaHasta(e.target.value)}
                className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
          </div>

          {proveedor && (
            <div className="p-3 bg-slate-50 rounded-xl text-sm">
              <p className="font-medium">{proveedor.nombre}</p>
              {proveedor.cuit && <p className="text-slate-500">CUIT: {proveedor.cuit}</p>}
              {proveedor.categoria && <p className="text-slate-500">Categoría: {CATEGORIAS_PROVEEDOR.find(c => c.value === proveedor.categoria)?.label || proveedor.categoria}</p>}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={generarPDF}
              disabled={!proveedorId || generando}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50"
            >
              {generando ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
              {generando ? 'Generando...' : 'Generar PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Modal Informe Cliente
function ModalInformeCliente({ onClose, clientes, facturasVenta, cobros, notasCreditoVenta = [] }) {
  const [clienteId, setClienteId] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState(hoyISO());
  const [generando, setGenerando] = useState(false);

  const cliente = clientes.find(c => c.id === parseInt(clienteId));

  const generarPDF = () => {
    if (!clienteId) return;
    setGenerando(true);

    try {
      const doc = new jsPDF();
      const cli = clientes.find(c => c.id === parseInt(clienteId));

      // Filtrar datos por cliente y fechas
      const facturasCliente = facturasVenta
        .filter(f => f.cliente_id === parseInt(clienteId))
        .filter(f => {
          // Desde y Hasta se aplican por separado: con solo 'Hasta' también se filtra
          return (!fechaDesde || f.fecha >= fechaDesde) && (!fechaHasta || f.fecha <= fechaHasta);
        })
        .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

      const cobrosCliente = cobros
        .filter(c => c.cliente_id === parseInt(clienteId))
        .filter(c => {
          // Desde y Hasta se aplican por separado: con solo 'Hasta' también se filtra
          return (!fechaDesde || c.fecha >= fechaDesde) && (!fechaHasta || c.fecha <= fechaHasta);
        })
        .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

      // Encabezado
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.text('CUENTA CORRIENTE', 105, 20, { align: 'center' });

      doc.setFontSize(14);
      doc.text(cli?.nombre || 'Cliente', 105, 30, { align: 'center' });

      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      const periodoTexto = fechaDesde
        ? `Período: ${formatDate(fechaDesde)} - ${formatDate(fechaHasta)}`
        : `Hasta: ${formatDate(fechaHasta)}`;
      doc.text(periodoTexto, 105, 38, { align: 'center' });

      let yPos = 50;

      // Datos del cliente
      doc.setFontSize(10);
      if (cli?.cuit) { doc.text(`CUIT: ${cli.cuit}`, 14, yPos); yPos += 5; }
      if (cli?.telefono) { doc.text(`Tel: ${cli.telefono}`, 14, yPos); yPos += 5; }
      if (cli?.email) { doc.text(`Email: ${cli.email}`, 14, yPos); yPos += 5; }
      if (cli?.condicion_iva) { doc.text(`Cond. IVA: ${cli.condicion_iva}`, 14, yPos); yPos += 5; }
      if (cli?.direccion) { doc.text(`Dirección: ${cli.direccion}`, 14, yPos); yPos += 5; }
      yPos += 5;

      // FACTURAS
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('FACTURAS EMITIDAS', 14, yPos);
      yPos += 5;

      if (facturasCliente.length > 0) {
        const facturasData = facturasCliente.map(f => [
          formatDate(f.fecha),
          f.numero || '-',
          formatDate(f.vencimiento),
          f.estado ? f.estado.charAt(0).toUpperCase() + f.estado.slice(1) : '-',
          formatCurrencyPDF(f.monto)
        ]);

        const totalFacturas = facturasCliente.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);

        autoTable(doc, {
          startY: yPos,
          head: [['Fecha', 'Número', 'Vencimiento', 'Estado', 'Monto']],
          body: facturasData,
          foot: [['', '', '', 'TOTAL:', formatCurrencyPDF(totalFacturas)]],
          theme: 'striped',
          headStyles: { fillColor: [59, 130, 246], fontSize: 8 },
          bodyStyles: { fontSize: 8 },
          footStyles: { fillColor: [241, 245, 249], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8 },
          columnStyles: { 4: { halign: 'right' } }
        });
        yPos = doc.lastAutoTable.finalY + 10;
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.text('No hay facturas en el período seleccionado', 14, yPos + 5);
        yPos += 15;
      }

      // COBROS
      if (yPos > 220) {
        doc.addPage();
        yPos = 20;
      }

      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('COBROS RECIBIDOS', 14, yPos);
      yPos += 5;

      if (cobrosCliente.length > 0) {
        const cobrosData = cobrosCliente.map(c => {
          const factura = facturasVenta.find(f => f.id === c.factura_venta_id);
          return [
            formatDate(c.fecha),
            factura?.numero || '-',
            c.metodo || '-',
            formatCurrencyPDF(c.monto)
          ];
        });

        const totalCobros = cobrosCliente.reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);

        autoTable(doc, {
          startY: yPos,
          head: [['Fecha', 'Factura', 'Método', 'Monto']],
          body: cobrosData,
          foot: [['', '', 'TOTAL:', formatCurrencyPDF(totalCobros)]],
          theme: 'striped',
          headStyles: { fillColor: [16, 185, 129], fontSize: 8 },
          bodyStyles: { fontSize: 8 },
          footStyles: { fillColor: [241, 245, 249], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 8 },
          columnStyles: { 3: { halign: 'right' } }
        });
        yPos = doc.lastAutoTable.finalY + 10;
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.text('No hay cobros en el período seleccionado', 14, yPos + 5);
        yPos += 15;
      }

      // RESUMEN
      if (yPos > 250) {
        doc.addPage();
        yPos = 20;
      }

      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('RESUMEN', 14, yPos);
      yPos += 8;

      const totalFacturasSum = facturasCliente.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
      const totalCobrosSum = cobrosCliente.filter(c => c.metodo !== 'Retención').reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
      const totalRetencionesSum = cobrosCliente.filter(c => c.metodo === 'Retención').reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
      // NC de venta del cliente en el período: restan del saldo, igual que en la pantalla de Cta. Corriente
      const totalNCSum = notasCreditoVenta
        .filter(nc => parseInt(nc.cliente_id) === parseInt(clienteId))
        .filter(nc => (!fechaDesde || nc.fecha >= fechaDesde) && (!fechaHasta || nc.fecha <= fechaHasta))
        .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
      const saldoPendiente = totalFacturasSum - totalCobrosSum - totalRetencionesSum - totalNCSum;

      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Total Facturado: ${formatCurrencyPDF(totalFacturasSum)}`, 14, yPos);
      yPos += 6;
      doc.text(`Total Cobros: ${formatCurrencyPDF(totalCobrosSum)}`, 14, yPos);
      yPos += 6;
      doc.text(`Total Retenciones: ${formatCurrencyPDF(totalRetencionesSum)}`, 14, yPos);
      yPos += 6;
      doc.text(`Total Notas de Crédito: ${formatCurrencyPDF(totalNCSum)}`, 14, yPos);
      yPos += 8;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      const saldoColor = saldoPendiente > 0 ? [220, 38, 38] : [16, 185, 129];
      doc.setTextColor(...saldoColor);
      doc.text(`SALDO: ${formatCurrencyPDF(saldoPendiente)}`, 14, yPos);
      doc.setTextColor(0, 0, 0);

      // Pie de página
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.text(`Generado el ${new Date().toLocaleDateString('es-AR')} - Página ${i} de ${pageCount}`, 105, 290, { align: 'center' });
      }

      // Guardar PDF
      const fileName = `CuentaCorriente_${cli?.nombre?.replace(/\s+/g, '_')}_${hoyISO()}.pdf`;
      doc.save(fileName);
      setGenerando(false);
      onClose();
    } catch (error) {
      console.error('Error generando PDF:', error);
      alert(`Error al generar el PDF: ${error.message || error}`);
      setGenerando(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-md">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Informe de Cliente</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Cliente *</label>
            <select
              required
              value={clienteId}
              onChange={e => setClienteId(e.target.value)}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
            >
              <option value="">Seleccionar cliente</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-slate-500 mb-1">Desde (opcional)</label>
              <input
                type="date"
                value={fechaDesde}
                onChange={e => setFechaDesde(e.target.value)}
                className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-500 mb-1">Hasta</label>
              <input
                type="date"
                value={fechaHasta}
                onChange={e => setFechaHasta(e.target.value)}
                className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
          </div>

          {cliente && (
            <div className="p-3 bg-slate-50 rounded-xl text-sm">
              <p className="font-medium">{cliente.nombre}</p>
              {cliente.cuit && <p className="text-slate-500">CUIT: {cliente.cuit}</p>}
              {cliente.condicion_iva && <p className="text-slate-500">Cond. IVA: {cliente.condicion_iva}</p>}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={generarPDF}
              disabled={!clienteId || generando}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all disabled:opacity-50"
            >
              {generando ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
              {generando ? 'Generando...' : 'Generar PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Función auxiliar para formato de moneda en PDF (sin símbolo raro)
const formatCurrencyPDF = (value) => {
  const num = parseFloat(value) || 0;
  return '$ ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(num);
};

// Modal Proveedor
// Situaciones de IVA
const SITUACIONES_IVA = [
  { value: 21, label: 'Responsable Inscripto (21%)' },
  { value: 10.5, label: 'Responsable Inscripto (10.5%)' },
  { value: 0, label: 'Monotributista / Exento (Sin IVA)' }
];

function ModalProveedor({ proveedor, onClose, onSave, onDelete }) {
  const [form, setForm] = useState({
    nombre: proveedor?.nombre || '',
    contacto: proveedor?.contacto || '',
    celular: proveedor?.celular || '',
    categoria: proveedor?.categoria || '',
    condicion_pago: parseInt(proveedor?.condicion_pago) || 0,
    forma_pago: proveedor?.forma_pago || '',
    situacion_iva: proveedor?.situacion_iva ?? 21,
    cuit: proveedor?.cuit || '',
    telefono: proveedor?.telefono || '',
    email: proveedor?.email || '',
    banco: proveedor?.banco || '',
    cbu: proveedor?.cbu || ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    // Sin categoría y Contado se guardan como vacío (null). Antes se omitían del update,
    // así que al editar no se podía volver a "Contado" ni sacar la categoría.
    const dataToSave = { ...form };
    if (!dataToSave.categoria) dataToSave.categoria = null;
    if (!dataToSave.condicion_pago) dataToSave.condicion_pago = null;
    const result = await onSave(dataToSave);
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar. Verificá los permisos de la base de datos.');
    }
  };

  const handleDelete = () => {
    if (onDelete && proveedor) {
      onDelete(proveedor.id);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-5 w-full max-w-lg">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-bold">{proveedor ? 'Editar Proveedor' : 'Nuevo Proveedor'}</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-2">
          <div className={proveedor ? "grid grid-cols-3 gap-2" : ""}>
            <div className={proveedor ? "col-span-2" : ""}>
              <label className="block text-xs text-slate-400 mb-0.5">Nombre *</label>
              <input type="text" required value={form.nombre} onChange={e => setForm({...form, nombre: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            {proveedor && (
              <div>
                <label className="block text-xs text-slate-400 mb-0.5">Código</label>
                <input type="text" value={proveedor?.codigo || ''} readOnly className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-500 font-mono text-sm" />
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Categoría</label>
              <select value={form.categoria} onChange={e => setForm({...form, categoria: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                <option value="">Sin categoría</option>
                {CATEGORIAS_PROVEEDOR.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Contacto</label>
              <input type="text" value={form.contacto} onChange={e => setForm({...form, contacto: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="Nombre persona" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Celular</label>
              <input type="text" value={form.celular} onChange={e => setForm({...form, celular: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="11-XXXX-XXXX" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Situación IVA</label>
              <select value={form.situacion_iva} onChange={e => setForm({...form, situacion_iva: parseFloat(e.target.value)})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                {SITUACIONES_IVA.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Condición Pago</label>
              <select value={form.condicion_pago} onChange={e => setForm({...form, condicion_pago: parseInt(e.target.value)})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                {CONDICIONES_PAGO.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Forma Pago</label>
              <select value={form.forma_pago} onChange={e => setForm({...form, forma_pago: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                <option value="">-</option>
                {FORMAS_PAGO_PROVEEDOR.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">CUIT</label>
              <input type="text" value={form.cuit} onChange={e => setForm({...form, cuit: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="XX-XXXXXXXX-X" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Teléfono</label>
              <input type="text" value={form.telefono} onChange={e => setForm({...form, telefono: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Email</label>
              <input type="email" value={form.email} onChange={e => setForm({...form, email: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Banco</label>
              <input type="text" value={form.banco} onChange={e => setForm({...form, banco: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">CBU</label>
              <input type="text" value={form.cbu} onChange={e => setForm({...form, cbu: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
          </div>
          {error && (
            <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
              {error}
            </div>
          )}
          <div className="flex gap-2 pt-2">
            {proveedor && onDelete && (
              <button type="button" onClick={handleDelete} className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-all text-sm">
                Eliminar
              </button>
            )}
            <button type="button" onClick={onClose} className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all text-sm">Cancelar</button>
            <button type="submit" disabled={saving} className="flex-1 px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {proveedor ? 'Guardar' : 'Crear'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal Factura
function ModalFactura({ factura, proveedores, facturas = [], onClose, onSave, onDelete, onRegistrarPago }) {
  // Calcular bruto desde neto si es edición (bruto = neto / (1 + iva%))
  const calcularBrutoDesdeNeto = (neto, ivaPct) => {
    if (!neto || ivaPct === null) return neto;
    return neto / (1 + ivaPct / 100);
  };

  const [form, setForm] = useState({
    proveedor_id: factura?.proveedor_id || '',
    numero: factura?.numero || '',
    bruto: factura?.bruto || (factura?.monto ? calcularBrutoDesdeNeto(factura.monto, factura.iva_porcentaje || 21) : ''),
    iva_porcentaje: factura?.iva_porcentaje ?? 21,
    otras_retenciones: factura?.otras_retenciones || 0,
    monto: factura?.monto || '', // monto = neto (total)
    fecha: factura?.fecha || hoyISO(),
    dias_vencimiento: factura ? null : 0,
    vencimiento: factura?.vencimiento || '',
    estado: factura?.estado || 'pendiente',
    concepto: factura?.concepto || '',
    // Segundo IVA (opcional)
    bruto2: factura?.bruto2 || 0,
    iva_porcentaje2: factura?.iva_porcentaje2 ?? 10.5
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [mostrarIva2, setMostrarIva2] = useState(factura?.bruto2 > 0 || false);

  // Calcular neto (total) desde bruto + IVA + bruto2 + IVA2 + otras retenciones
  const calcularNeto = (bruto, ivaPct, retenciones, bruto2 = 0, ivaPct2 = 10.5) => {
    const brutoNum = parseFloat(bruto) || 0;
    const iva = brutoNum * (ivaPct / 100);
    const bruto2Num = parseFloat(bruto2) || 0;
    const iva2 = bruto2Num * (ivaPct2 / 100);
    const ret = parseFloat(retenciones) || 0;
    return Math.round((brutoNum + iva + bruto2Num + iva2 + ret) * 100) / 100; // Redondear a 2 decimales
  };

  // Estado separado para los inputs de texto (permite escribir libremente)
  const [brutoInput, setBrutoInput] = useState(factura?.bruto ? formatInputMonto(factura.bruto) : '');
  const [retencionesInput, setRetencionesInput] = useState(factura?.otras_retenciones ? formatInputMonto(factura.otras_retenciones) : '');
  const [bruto2Input, setBruto2Input] = useState(factura?.bruto2 ? formatInputMonto(factura.bruto2) : '');

  const handleBrutoChange = (valor) => {
    setBrutoInput(valor);
    const brutoNum = parseFloat(parseInputMonto(valor)) || 0;
    const neto = calcularNeto(brutoNum, form.iva_porcentaje, form.otras_retenciones, form.bruto2, form.iva_porcentaje2);
    setForm({ ...form, bruto: brutoNum, monto: neto });
  };

  const handleIvaChange = (ivaPct) => {
    const neto = calcularNeto(form.bruto, ivaPct, form.otras_retenciones, form.bruto2, form.iva_porcentaje2);
    setForm({ ...form, iva_porcentaje: ivaPct, monto: neto });
  };

  const handleRetencionesChange = (valor) => {
    setRetencionesInput(valor);
    const ret = parseFloat(parseInputMonto(valor)) || 0;
    const neto = calcularNeto(form.bruto, form.iva_porcentaje, ret, form.bruto2, form.iva_porcentaje2);
    setForm({ ...form, otras_retenciones: ret, monto: neto });
  };

  const handleBruto2Change = (valor) => {
    setBruto2Input(valor);
    const bruto2Num = parseFloat(parseInputMonto(valor)) || 0;
    const neto = calcularNeto(form.bruto, form.iva_porcentaje, form.otras_retenciones, bruto2Num, form.iva_porcentaje2);
    setForm({ ...form, bruto2: bruto2Num, monto: neto });
  };

  const handleIva2Change = (ivaPct2) => {
    const neto = calcularNeto(form.bruto, form.iva_porcentaje, form.otras_retenciones, form.bruto2, ivaPct2);
    setForm({ ...form, iva_porcentaje2: ivaPct2, monto: neto });
  };

  // Validar si ya existe una factura con el mismo número para el mismo proveedor
  const facturaExistente = () => {
    if (!form.proveedor_id || !form.numero) return false;
    // Compara normalizado para que "A-1-123" y "A 0001-00000123" cuenten como
    // la misma factura y el duplicado se detecte igual
    const numeroNorm = normalizarNumeroFactura(form.numero);
    return facturas.some(f =>
      f.proveedor_id === parseInt(form.proveedor_id) &&
      normalizarNumeroFactura(f.numero).toLowerCase() === numeroNorm.toLowerCase() &&
      (!factura || f.id !== factura.id) // Excluir la factura actual si estamos editando
    );
  };

  const handleDelete = () => {
    if (onDelete && factura) {
      const motivo = prompt('Ingresá el motivo de la anulación:');
      if (motivo && motivo.trim()) {
        onDelete(factura.id, motivo.trim());
      } else if (motivo !== null) {
        alert('Debés ingresar un motivo para anular la factura');
      }
    }
  };

  // Calcular vencimiento cuando cambia la fecha o los días
  const calcularVencimiento = (fecha, dias) => {
    if (!fecha || dias === null || dias === undefined) return '';
    const fechaBase = new Date(fecha + 'T12:00:00');
    fechaBase.setDate(fechaBase.getDate() + dias);
    return fechaISO(fechaBase);
  };

  const handleProveedorChange = (proveedorId) => {
    const proveedor = proveedores.find(p => p.id === parseInt(proveedorId));
    const dias = parseInt(proveedor?.condicion_pago) || 0;
    const ivaPct = proveedor?.situacion_iva ?? 21;
    const vencimiento = calcularVencimiento(form.fecha, dias);
    const neto = calcularNeto(form.bruto, ivaPct, form.otras_retenciones, form.bruto2, form.iva_porcentaje2);
    setForm({
      ...form,
      proveedor_id: parseInt(proveedorId),
      dias_vencimiento: dias,
      iva_porcentaje: ivaPct,
      monto: neto,
      vencimiento: vencimiento
    });
  };

  const handleFechaChange = (fecha) => {
    const vencimiento = calcularVencimiento(fecha, form.dias_vencimiento);
    setForm({
      ...form,
      fecha: fecha,
      vencimiento: vencimiento
    });
  };

  const handleDiasChange = (dias) => {
    const vencimiento = calcularVencimiento(form.fecha, parseInt(dias));
    setForm({
      ...form,
      dias_vencimiento: parseInt(dias),
      vencimiento: vencimiento
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    // Validar factura duplicada
    if (facturaExistente()) {
      setError('Ya existe una factura con este número para este proveedor');
      return;
    }

    const nuevoMonto = parseFloat(form.monto) || 0;
    const montoOriginal = parseFloat(factura?.monto) || 0;

    // Si es edición y el monto cambió, pedir motivo
    let motivoModificacion = null;
    if (factura && nuevoMonto !== montoOriginal) {
      motivoModificacion = prompt(`El monto cambió de $${montoOriginal.toLocaleString('es-AR')} a $${nuevoMonto.toLocaleString('es-AR')}.\n\nIngresá el motivo de la modificación:`);
      if (!motivoModificacion || !motivoModificacion.trim()) {
        if (motivoModificacion !== null) {
          alert('Debés ingresar un motivo para modificar el monto');
        }
        return;
      }
    }

    setSaving(true);
    // Quitar dias_vencimiento y estado del form antes de guardar
    // El estado se calcula automáticamente según los pagos
    const { dias_vencimiento, estado, ...dataToSave } = form;
    // Si es nueva factura, siempre pendiente
    if (!factura) {
      dataToSave.estado = 'pendiente';
    }
    const result = await onSave({
      ...dataToSave,
      numero: normalizarNumeroFactura(form.numero),
      bruto: parseFloat(form.bruto) || 0,
      iva_porcentaje: parseFloat(form.iva_porcentaje) || 0,
      otras_retenciones: parseFloat(form.otras_retenciones) || 0,
      bruto2: mostrarIva2 ? (parseFloat(form.bruto2) || 0) : 0,
      iva_porcentaje2: mostrarIva2 ? (parseFloat(form.iva_porcentaje2) || 10.5) : 10.5,
      monto: nuevoMonto
    }, factura ? { montoAnterior: montoOriginal, motivo: motivoModificacion } : null);
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar. Verificá los permisos de la base de datos.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-4 w-full max-w-lg">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-lg font-bold">{factura ? 'Editar Factura' : 'Nueva Factura'}</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Proveedor *</label>
              <select required value={form.proveedor_id} onChange={e => handleProveedorChange(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                <option value="">Seleccionar</option>
                {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Número Factura *</label>
              <input type="text" required value={form.numero} onChange={e => setForm({...form, numero: e.target.value})} onBlur={e => setForm(prev => ({...prev, numero: normalizarNumeroFactura(e.target.value)}))} className={`w-full px-2 py-1.5 rounded-lg border bg-white focus:outline-none text-sm ${facturaExistente() ? 'border-red-400' : 'border-slate-200 focus:border-blue-500/50'}`} placeholder="A 0001-00000001" title="Formato: letra de comprobante + punto de venta + número. Los ceros se completan solos." />
            </div>
          </div>
          {facturaExistente() && <p className="text-xs text-red-500">Ya existe esta factura para este proveedor</p>}

          {/* Bruto + IVA + Retenciones = Neto */}
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Sub Total *</label>
              <input type="text" required value={brutoInput} onChange={e => handleBrutoChange(e.target.value)} onBlur={e => setBrutoInput(formatInputMonto(form.bruto))} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">IVA</label>
              <select value={form.iva_porcentaje} onChange={e => handleIvaChange(parseFloat(e.target.value))} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                <option value={0}>0%</option>
                <option value={10.5}>10.5%</option>
                <option value={21}>21%</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Retenciones</label>
              <input type="text" value={retencionesInput} onChange={e => handleRetencionesChange(e.target.value)} onBlur={e => setRetencionesInput(formatInputMonto(form.otras_retenciones))} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Total</label>
              <div className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-sm text-right font-semibold text-emerald-600">
                {formatInputMonto(form.monto) || '0'}
              </div>
            </div>
          </div>

          {/* Botón para agregar segundo IVA */}
          {!mostrarIva2 && (
            <button
              type="button"
              onClick={() => setMostrarIva2(true)}
              className="text-xs text-blue-500 hover:text-blue-700 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Agregar otro IVA
            </button>
          )}

          {/* Segunda fila de IVA (opcional) */}
          {mostrarIva2 && (
            <div className="grid grid-cols-4 gap-2 bg-blue-50 p-2 rounded-lg">
              <div>
                <label className="block text-xs text-slate-400 mb-0.5">Sub Total 2</label>
                <input type="text" value={bruto2Input} onChange={e => handleBruto2Change(e.target.value)} onBlur={e => setBruto2Input(formatInputMonto(form.bruto2))} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-0.5">IVA 2</label>
                <select value={form.iva_porcentaje2} onChange={e => handleIva2Change(parseFloat(e.target.value))} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                  <option value={0}>0%</option>
                  <option value={10.5}>10.5%</option>
                  <option value={21}>21%</option>
                </select>
              </div>
              <div></div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setMostrarIva2(false);
                    setBruto2Input('');
                    const neto = calcularNeto(form.bruto, form.iva_porcentaje, form.otras_retenciones, 0, 10.5);
                    setForm({ ...form, bruto2: 0, iva_porcentaje2: 10.5, monto: neto });
                  }}
                  className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1 pb-1.5"
                >
                  <X className="w-3 h-3" /> Quitar
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Fecha Factura *</label>
              <input type="date" required value={form.fecha} onChange={e => handleFechaChange(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Días Venc.</label>
              <select value={form.dias_vencimiento ?? ''} onChange={e => handleDiasChange(e.target.value)} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                {CONDICIONES_PAGO.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-0.5">Vencimiento</label>
              <input type="date" required value={form.vencimiento} onChange={e => setForm({...form, vencimiento: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-0.5">Observaciones</label>
            <input type="text" value={form.concepto} onChange={e => setForm({...form, concepto: e.target.value})} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="Opcional" />
          </div>

          {error && <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs">{error}</div>}

          <div className="flex flex-wrap gap-2 pt-2">
            {factura && onDelete && (
              <button type="button" onClick={handleDelete} className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-all text-sm">Eliminar</button>
            )}
            {factura && onRegistrarPago && (
              <button type="button" onClick={() => onRegistrarPago(factura)} className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5" />Pagar
              </button>
            )}
            <div className="flex-1"></div>
            <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all text-sm">Cancelar</button>
            <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center gap-1 text-sm">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {factura ? 'Guardar' : 'Crear'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal Empleado
function ModalEmpleado({ empleado, onClose, onSave, onBaja, onDelete, isExEmpleado = false }) {
  const [form, setForm] = useState({
    nombre: empleado?.nombre || '',
    documento: empleado?.documento || '',
    puesto: empleado?.puesto || '',
    tipo_cobro: empleado?.tipo_cobro || 'semanal',
    sueldo_semanal: empleado?.sueldo_semanal || '',
    sueldo_mensual: empleado?.sueldo_mensual || '',
    plus: empleado?.plus || '',
    sueldo: empleado?.sueldo || '',
    cantidad_turnos: empleado?.cantidad_turnos || '',
    pago_evento: empleado?.pago_evento || '',
    fecha_ingreso: empleado?.fecha_ingreso || '',
    banco: empleado?.banco || '',
    cbu: empleado?.cbu || ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [showBajaForm, setShowBajaForm] = useState(false);
  const [informeBaja, setInformeBaja] = useState('');

  // Calcular sueldo mensual y total
  const sueldoMensualCalculado = form.tipo_cobro === 'semanal'
    ? (parseFloat(form.sueldo_semanal) || 0) * 52 / 12
    : (parseFloat(form.sueldo_mensual) || 0);
  const plusMonto = parseFloat(form.plus) || 0;
  const sueldoTotal = sueldoMensualCalculado + plusMonto;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const dataToSave = {
      ...form,
      sueldo_semanal: parseFloat(form.sueldo_semanal) || 0,
      sueldo_mensual: sueldoMensualCalculado,
      plus: plusMonto,
      sueldo: sueldoTotal,
      cantidad_turnos: parseInt(form.cantidad_turnos) || 0,
      pago_evento: parseFloat(form.pago_evento) || 0
    };
    const result = await onSave(dataToSave, empleado);
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar. Verificá los permisos de la base de datos.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">{empleado ? 'Editar Empleado' : 'Nuevo Empleado'}</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-2">
          {/* Fila 1: Nombre | Documento */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nombre *</label>
              <input type="text" required value={form.nombre} onChange={e => setForm({...form, nombre: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Documento</label>
              <input type="text" value={form.documento} onChange={e => setForm({...form, documento: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="XX.XXX.XXX" />
            </div>
          </div>
          {/* Fila 2: Fecha de Ingreso | Puesto */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Fecha de Ingreso</label>
              <input type="date" value={form.fecha_ingreso} onChange={e => setForm({...form, fecha_ingreso: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Puesto</label>
              <select value={form.puesto} onChange={e => setForm({...form, puesto: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                <option value="">Seleccionar...</option>
                {PUESTOS_EMPLEADO.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          {/* Tipo de cobro */}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tipo de Cobro</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setForm({...form, tipo_cobro: 'semanal'})}
                className={`flex-1 py-1.5 rounded-lg text-sm font-medium transition-all ${form.tipo_cobro === 'semanal' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                Semanal
              </button>
              <button
                type="button"
                onClick={() => setForm({...form, tipo_cobro: 'mensual'})}
                className={`flex-1 py-1.5 rounded-lg text-sm font-medium transition-all ${form.tipo_cobro === 'mensual' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                Mensual
              </button>
            </div>
          </div>
          {/* Sueldos */}
          <div className="grid grid-cols-2 gap-3">
            {form.tipo_cobro === 'semanal' ? (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Sueldo Semanal *</label>
                <input type="text" required value={formatMontoGuardado(form.sueldo_semanal)} onChange={e => setForm({...form, sueldo_semanal: parseInputMonto(e.target.value)})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
              </div>
            ) : (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Sueldo Mensual *</label>
                <input type="text" required value={formatMontoGuardado(form.sueldo_mensual)} onChange={e => setForm({...form, sueldo_mensual: parseInputMonto(e.target.value)})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
              </div>
            )}
            <div>
              <label className="block text-xs text-slate-400 mb-1">Sueldo Mensual {form.tipo_cobro === 'semanal' ? '(calculado)' : ''}</label>
              <div className="w-full px-3 py-1.5 rounded-lg bg-slate-100 text-sm text-right font-medium text-slate-700">
                {formatCurrency(sueldoMensualCalculado, false)}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Plus Mensual</label>
              <input type="text" value={formatMontoGuardado(form.plus)} onChange={e => setForm({...form, plus: parseInputMonto(e.target.value)})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Sueldo Total</label>
              <div className="w-full px-3 py-1.5 rounded-lg bg-emerald-100 text-sm text-right font-bold text-emerald-700">
                {formatCurrency(sueldoTotal, false)}
              </div>
            </div>
          </div>
          {/* Turnos y Pago Evento */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Turnos por semana</label>
              <input type="number" min="0" max="7" value={form.cantidad_turnos} onChange={e => setForm({...form, cantidad_turnos: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Pago por evento</label>
              <input type="text" value={formatMontoGuardado(form.pago_evento)} onChange={e => setForm({...form, pago_evento: parseInputMonto(e.target.value)})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right" placeholder="0" />
            </div>
          </div>
          {/* Banco y CBU */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Banco</label>
              <input type="text" value={form.banco} onChange={e => setForm({...form, banco: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">CBU</label>
              <input type="text" value={form.cbu} onChange={e => setForm({...form, cbu: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
            </div>
          </div>
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
              {error}
            </div>
          )}
          <div className="flex gap-3 pt-4">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all">Cancelar</button>
            <button type="submit" disabled={saving} className="flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {empleado ? 'Guardar' : 'Crear'}
            </button>
          </div>
          {empleado && !isExEmpleado && onBaja && (
            <>
              {!showBajaForm ? (
                <button
                  type="button"
                  onClick={() => setShowBajaForm(true)}
                  className="w-full mt-3 px-4 py-2.5 rounded-xl border border-amber-200 text-amber-600 hover:bg-amber-50 transition-all flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Fuera de nómina
                </button>
              ) : (
                <div className="mt-3 p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                  <p className="text-sm font-medium text-amber-800">Motivo de baja (opcional)</p>
                  <textarea
                    value={informeBaja}
                    onChange={(e) => setInformeBaja(e.target.value)}
                    placeholder="Ej: Renuncia voluntaria, conflictos laborales, mejor oferta, despido, etc..."
                    className="w-full px-3 py-2 rounded-lg border border-amber-200 bg-white focus:outline-none focus:border-amber-400 text-sm resize-none"
                    rows={3}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setShowBajaForm(false); setInformeBaja(''); }}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (confirm('¿Confirmar baja del empleado?')) {
                          await onBaja(empleado.id, informeBaja);
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-lg bg-amber-500 text-white hover:bg-amber-600 text-sm font-medium"
                    >
                      Confirmar baja
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {empleado && isExEmpleado && onDelete && (
            <button
              type="button"
              onClick={() => {
                if (confirm('¿Estás seguro de eliminar definitivamente este ex empleado?')) {
                  onDelete(empleado.id);
                  onClose();
                }
              }}
              className="w-full mt-3 px-4 py-2.5 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 transition-all flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Eliminar definitivamente
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

// Modal Historial de Sueldos
function ModalHistorialSueldos({ empleado, historial, onClose }) {
  const fueModificado = (h, campo) => (h.campos_modificados || '').includes(campo);
  const claseCelda = (h, campo) =>
    fueModificado(h, campo)
      ? 'py-3 text-sm text-right mono font-bold text-blue-600'
      : 'py-3 text-sm text-right mono';

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-5xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h2 className="text-xl font-bold">Historial de Sueldos</h2>
            <p className="text-sm text-slate-500">{empleado?.nombre}</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        {historial.length === 0 ? (
          <div className="text-center py-8 text-slate-400">
            No hay cambios de sueldo registrados
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
                <th className="pb-3 font-medium">Fecha</th>
                <th className="pb-3 font-medium text-right">Semanal</th>
                <th className="pb-3 font-medium text-right">Mensual</th>
                <th className="pb-3 font-medium text-right">Plus</th>
                <th className="pb-3 font-medium text-right">Pago Evento</th>
                <th className="pb-3 font-medium text-right">Total</th>
                <th className="pb-3 font-medium text-right">Variación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {historial.map((h, idx) => (
                <tr key={h.id} className="hover:bg-slate-50/50">
                  <td className="py-3 text-sm whitespace-nowrap">{formatDate(h.fecha)}</td>
                  <td className={claseCelda(h, 'sueldo_semanal')}>{formatCurrency(h.sueldo_semanal || 0, false)}</td>
                  <td className={claseCelda(h, 'sueldo_mensual')}>{formatCurrency(h.sueldo_mensual || 0, false)}</td>
                  <td className={claseCelda(h, 'plus')}>{formatCurrency(h.plus || 0, false)}</td>
                  <td className={claseCelda(h, 'pago_evento')}>{formatCurrency(h.pago_evento || 0, false)}</td>
                  <td className="py-3 text-sm text-right mono font-medium">{formatCurrency(h.sueldo_total || 0, false)}</td>
                  <td className="py-3 text-sm text-right">
                    {idx === historial.length - 1 ? (
                      <span className="text-slate-400">-</span>
                    ) : (
                      <span className={`font-medium ${h.variacion_porcentaje > 0 ? 'text-emerald-600' : h.variacion_porcentaje < 0 ? 'text-red-500' : 'text-slate-400'}`}>
                        {h.variacion_porcentaje > 0 ? '+' : ''}{h.variacion_porcentaje?.toFixed(1)}%
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="flex justify-end mt-6">
          <button onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition-all">
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

// Modal Pago
const CONCEPTOS_EMPLEADO = [
  { value: 'sueldo', label: 'Sueldo' },
  { value: 'anticipo', label: 'Anticipo' },
  { value: 'aguinaldo', label: 'Aguinaldo' },
  { value: 'vacaciones', label: 'Vacaciones' },
  { value: 'evento_completo', label: 'Evento Completo' },
  { value: 'evento_parcial', label: 'Evento Parcial' }
];

const PUESTOS_EMPLEADO = [
  'Jefe de Cocina',
  'Cocinero',
  'Ayudante de Cocina',
  'Bachero',
  'Barra',
  'Mozo',
  'Encargado de Salon',
  'Cajero',
  'Encargado',
  'Administrativo',
  'Limpieza',
  'Comis de Salon',
  'Extra Eventos',
  'Otros'
];

function ModalPago({ onClose, onSave, tipoDefault, proveedores = [], empleados = [], facturas = [], pagos = [], notasCredito = [], facturaPreseleccionada }) {
  const [form, setForm] = useState({
    tipo: tipoDefault || 'otro',
    referencia_id: '',
    factura_id: '',
    concepto_empleado: '',
    descripcion: '',
    monto: '',
    fecha: hoyISO(),
    metodo: 'Efectivo'
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [proveedorSeleccionado, setProveedorSeleccionado] = useState(facturaPreseleccionada?.proveedor_id || null);
  const [tipoPago, setTipoPago] = useState(null); // 'total' o 'parcial'
  const [facturaSeleccionada, setFacturaSeleccionada] = useState(null);

  // Pre-seleccionar factura si viene de ModalFactura
  useEffect(() => {
    if (facturaPreseleccionada) {
      // Calcular saldo de la factura preseleccionada (descuenta también lo que ya está en una orden pendiente)
      setFacturaSeleccionada({ ...facturaPreseleccionada, ...calcularSaldoFactura(facturaPreseleccionada, pagos, notasCredito) });

      // Setear el form con los datos del proveedor y factura
      setForm(prev => ({
        ...prev,
        referencia_id: String(facturaPreseleccionada.proveedor_id),
        factura_id: String(facturaPreseleccionada.id)
      }));
    }
  }, [facturaPreseleccionada, pagos, notasCredito]);

  const getTitulo = () => {
    if (tipoDefault === 'factura') return 'Registrar Pago a Proveedor';
    if (tipoDefault === 'sueldo') return 'Registrar Pago a Empleado';
    return 'Registrar Pago';
  };

  // Calcular saldo de cada factura (monto - pagos confirmados - NC)
  const facturasDelProveedor = proveedorSeleccionado
    ? facturas
        .filter(f => f.proveedor_id === proveedorSeleccionado && f.estado !== 'pagada')
        // Saldo = monto - pagos confirmados - pagos en orden pendiente - NC
        .map(f => ({ ...f, ...calcularSaldoFactura(f, pagos, notasCredito) }))
        .filter(f => f.saldo > 0) // Solo mostrar facturas con saldo pendiente
    : [];

  const handleProveedorChange = (proveedorId) => {
    const proveedor = proveedores.find(p => p.id === parseInt(proveedorId));
    setProveedorSeleccionado(parseInt(proveedorId));
    setForm({
      ...form,
      referencia_id: proveedorId,
      factura_id: '',
      descripcion: proveedor ? `Pago a ${proveedor.nombre}` : '',
      monto: ''
    });
  };

  const handleFacturaSelect = (facturaId) => {
    // Buscar en facturasDelProveedor que ya tiene el saldo calculado
    const factura = facturasDelProveedor.find(f => f.id === parseInt(facturaId));
    setFacturaSeleccionada(factura);
    setTipoPago(null); // Reset tipo de pago cuando cambia la factura
    setForm({
      ...form,
      factura_id: facturaId,
      descripcion: '',
      monto: ''
    });
  };

  const handleTipoPagoChange = (tipo) => {
    setTipoPago(tipo);
    // Obtener nombre del proveedor (de facturaPreseleccionada o buscando por ID)
    const nombreProveedor = facturaPreseleccionada?.proveedor || proveedores.find(p => p.id === proveedorSeleccionado)?.nombre || '';
    if (tipo === 'total' && facturaSeleccionada) {
      setForm({
        ...form,
        descripcion: `Pago Saldo ${nombreProveedor} - Factura ${facturaSeleccionada.numero}`,
        monto: facturaSeleccionada.saldo
      });
    } else if (tipo === 'parcial') {
      setForm({
        ...form,
        descripcion: `Pago Parcial ${nombreProveedor} - Factura ${facturaSeleccionada?.numero || ''}`,
        monto: ''
      });
    }
  };

  const handleEmpleadoChange = (empleadoId) => {
    setForm({
      ...form,
      referencia_id: empleadoId,
      concepto_empleado: '',
      descripcion: '',
      monto: ''
    });
  };

  const handleConceptoEmpleadoChange = (concepto) => {
    const empleado = empleados.find(e => e.id === parseInt(form.referencia_id));
    const conceptoLabel = CONCEPTOS_EMPLEADO.find(c => c.value === concepto)?.label || '';

    let monto = '';
    // Si es sueldo, autocompletar con el sueldo del empleado
    if (concepto === 'sueldo' && empleado) {
      monto = empleado.sueldo;
    }

    setForm({
      ...form,
      concepto_empleado: concepto,
      descripcion: empleado ? `${conceptoLabel} - ${empleado.nombre}` : '',
      monto: monto
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    // El estado de la factura se actualiza automáticamente cuando se confirma la orden de pago

    const monto = redondear2(parseFloat(form.monto));
    if (!Number.isFinite(monto) || monto <= 0) {
      setError('El monto tiene que ser mayor a cero.');
      setSaving(false);
      return;
    }
    // Tope: no se puede pagar más que el saldo de la factura (evita sobrepagos y pagos dobles)
    if (tipoDefault === 'factura' && facturaSeleccionada) {
      if (facturaSeleccionada.saldo <= 0) {
        setError('Esta factura no tiene saldo para pagar.');
        setSaving(false);
        return;
      }
      if (monto > facturaSeleccionada.saldo + 0.01) {
        setError(`El monto (${formatCurrency(monto)}) supera el saldo de la factura (${formatCurrency(facturaSeleccionada.saldo)}).`);
        setSaving(false);
        return;
      }
    }

    const result = await onSave({ ...form, monto });
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar el pago. Verificá los permisos de la tabla "pagos" en Supabase.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-4 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-lg font-bold">{getTitulo()}</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-lg"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          {tipoDefault === 'factura' && (
            <>
              {/* Si viene con factura preseleccionada, mostrar info directamente */}
              {facturaPreseleccionada ? (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <p className="text-xs text-blue-600 mb-1">Factura seleccionada</p>
                  <p className="font-semibold text-sm">{facturaPreseleccionada.proveedor}</p>
                  <p className="text-xs text-slate-600">{facturaPreseleccionada.numero} {facturaPreseleccionada.concepto && `- ${facturaPreseleccionada.concepto}`}</p>
                  {facturaSeleccionada && (
                    <div className="mt-2 pt-2 border-t border-blue-200">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500">Total factura:</span>
                        <span className="mono">{formatCurrency(facturaSeleccionada.monto)}</span>
                      </div>
                      {facturaSeleccionada.pagado > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">Ya pagado:</span>
                          <span className="mono text-emerald-600">-{formatCurrency(facturaSeleccionada.pagado)}</span>
                        </div>
                      )}
                      {facturaSeleccionada.nc > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">Nota de crédito:</span>
                          <span className="mono text-emerald-600">-{formatCurrency(facturaSeleccionada.nc)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-semibold mt-1 pt-1 border-t border-blue-200">
                        <span className="text-amber-700">Saldo pendiente:</span>
                        <span className="mono text-amber-700">{formatCurrency(facturaSeleccionada.saldo)}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs text-slate-500 mb-0.5">Proveedor *</label>
                    <select required value={form.referencia_id} onChange={e => handleProveedorChange(e.target.value)} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                      <option value="">Seleccionar proveedor</option>
                      {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    </select>
                  </div>

                  {proveedorSeleccionado && facturasDelProveedor.length > 0 && (
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">Facturas Pendientes</label>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-1.5">
                        {facturasDelProveedor.map(f => (
                          <label key={f.id} className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-all ${form.factura_id === String(f.id) ? 'bg-blue-50 border border-blue-300' : 'bg-slate-50 hover:bg-slate-100'}`}>
                            <div className="flex items-center gap-2">
                              <input
                                type="radio"
                                name="factura"
                                value={f.id}
                                checked={form.factura_id === String(f.id)}
                                onChange={e => handleFacturaSelect(e.target.value)}
                                className="w-3.5 h-3.5 text-blue-500"
                              />
                              <div>
                                <p className="font-medium text-xs">{f.numero}</p>
                                <p className="text-xs text-slate-500">{f.concepto || 'Sin concepto'}</p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="font-semibold text-xs mono text-amber-600">Saldo: {formatCurrency(f.saldo)}</p>
                              {(f.pagado > 0 || f.enOrden > 0 || f.nc > 0) && (
                                <p className="text-xs text-slate-400">
                                  Total: {formatCurrency(f.monto)}
                                  {f.pagado > 0 && ` | Pagado: ${formatCurrency(f.pagado)}`}
                                  {f.enOrden > 0 && ` | En orden pendiente: ${formatCurrency(f.enOrden)}`}
                                  {f.nc > 0 && ` | NC: ${formatCurrency(f.nc)}`}
                                </p>
                              )}
                            </div>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {proveedorSeleccionado && facturasDelProveedor.length === 0 && (
                    <p className="text-sm text-slate-500 italic">No hay facturas pendientes para este proveedor</p>
                  )}
                </>
              )}

              {/* Factura sin saldo: ya está pagada o cubierta por una orden pendiente / NC */}
              {facturaSeleccionada && facturaSeleccionada.saldo <= 0 && (
                <div className="p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs">
                  Esta factura no tiene saldo para pagar.
                  {facturaSeleccionada.pagado > 0 && ` Pagado: ${formatCurrency(facturaSeleccionada.pagado)}.`}
                  {facturaSeleccionada.enOrden > 0 && ` En orden de pago pendiente: ${formatCurrency(facturaSeleccionada.enOrden)}.`}
                  {facturaSeleccionada.nc > 0 && ` NC: ${formatCurrency(facturaSeleccionada.nc)}.`}
                  {facturaSeleccionada.saldo < 0 && ` Hay ${formatCurrency(-facturaSeleccionada.saldo)} pagados de más.`}
                </div>
              )}

              {/* Selección de tipo de pago: Total o Parcial */}
              {facturaSeleccionada && facturaSeleccionada.saldo > 0 && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Tipo de Pago</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleTipoPagoChange('total')}
                      className={`p-2 rounded-lg border-2 transition-all text-center ${
                        tipoPago === 'total'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <p className="font-semibold text-sm">Pagar Saldo</p>
                      <p className="text-xs mono">{formatCurrency(facturaSeleccionada.saldo)}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTipoPagoChange('parcial')}
                      className={`p-2 rounded-lg border-2 transition-all text-center ${
                        tipoPago === 'parcial'
                          ? 'border-amber-500 bg-amber-50 text-amber-700'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <p className="font-semibold text-sm">Pago Parcial</p>
                      <p className="text-xs text-slate-500">Ingresar monto</p>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {tipoDefault === 'sueldo' && (
            <>
              <div>
                <label className="block text-xs text-slate-500 mb-0.5">Empleado *</label>
                <select required value={form.referencia_id} onChange={e => handleEmpleadoChange(e.target.value)} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                  <option value="">Seleccionar empleado</option>
                  {empleados.map(e => <option key={e.id} value={e.id}>{e.nombre} - {e.puesto || 'Sin puesto'}</option>)}
                </select>
              </div>

              {form.referencia_id && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Concepto *</label>
                  <div className="grid grid-cols-2 gap-2">
                    {CONCEPTOS_EMPLEADO.map(c => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => handleConceptoEmpleadoChange(c.value)}
                        className={`p-2 rounded-lg border-2 transition-all text-xs font-medium ${
                          form.concepto_empleado === c.value
                            ? 'border-blue-500 bg-blue-50 text-blue-700'
                            : 'border-slate-200 hover:border-slate-300 text-slate-600'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Mostrar campos solo si: es pago a empleado con concepto seleccionado, O es pago a proveedor con tipo de pago seleccionado */}
          {((tipoDefault === 'sueldo' && form.concepto_empleado) || (tipoDefault === 'factura' && tipoPago)) && (
            <>
              <div>
                <label className="block text-xs text-slate-500 mb-0.5">Descripción *</label>
                <input type="text" required value={form.descripcion} onChange={e => setForm({...form, descripcion: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-0.5">Monto * {tipoPago === 'parcial' && facturaSeleccionada && <span className="text-amber-600">(Máx: {formatCurrency(facturaSeleccionada.saldo)})</span>}</label>
                  <input
                    type="text"
                    required
                    value={formatMontoGuardado(form.monto)}
                    onChange={e => setForm({...form, monto: parseInputMonto(e.target.value)})}
                    readOnly={tipoPago === 'total'}
                    className={`w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-right text-sm ${tipoPago === 'total' ? 'bg-slate-100 cursor-not-allowed' : ''}`}
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-0.5">Fecha *</label>
                  <input type="date" required value={form.fecha} onChange={e => setForm({...form, fecha: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-0.5">Método</label>
                <select value={form.metodo} onChange={e => setForm({...form, metodo: e.target.value})} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Mercado Pago">Mercado Pago</option>
                  <option value="E-Cheq">E-Cheq</option>
                </select>
              </div>
            </>
          )}
          {error && (
            <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs">
              {error}
            </div>
          )}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all text-sm">Cancelar</button>
            <button
              type="submit"
              disabled={saving || (tipoDefault === 'factura' && !tipoPago) || (tipoDefault === 'sueldo' && !form.concepto_empleado) || !form.monto}
              className="flex-1 px-3 py-2 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {tipoPago === 'total' ? 'Pagar Total' : tipoPago === 'parcial' ? 'Pagar Parcial' : form.concepto_empleado ? 'Registrar Pago' : 'Registrar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal Editar Pago
function ModalEditPago({ pago, onClose, onSave, onDelete }) {
  const [form, setForm] = useState({
    fecha: pago?.fecha || '',
    descripcion: pago?.descripcion || '',
    metodo: pago?.metodo || 'Efectivo',
    monto: pago?.monto || ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    const nuevoMonto = redondear2(parseFloat(form.monto));
    const montoOriginal = parseFloat(pago.monto);
    if (!Number.isFinite(parseFloat(form.monto)) || nuevoMonto <= 0) {
      setError('El monto tiene que ser mayor a cero.');
      return;
    }

    // Si el monto cambió, pedir motivo
    let motivoModificacion = null;
    if (nuevoMonto !== montoOriginal) {
      motivoModificacion = prompt(`El monto cambió de $${montoOriginal.toLocaleString('es-AR')} a $${nuevoMonto.toLocaleString('es-AR')}.\n\nIngresá el motivo de la modificación:`);
      if (!motivoModificacion || !motivoModificacion.trim()) {
        if (motivoModificacion !== null) {
          alert('Debés ingresar un motivo para modificar el monto');
        }
        return;
      }
    }

    setSaving(true);
    const result = await onSave(pago.id, { ...form, monto: nuevoMonto }, { montoAnterior: montoOriginal, motivo: motivoModificacion });
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar');
    }
  };

  const handleDelete = () => {
    const motivo = prompt('Ingresá el motivo de la anulación:');
    if (motivo && motivo.trim()) {
      onDelete(pago.id, motivo.trim());
    } else if (motivo !== null) {
      alert('Debés ingresar un motivo para anular el pago');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-md">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Editar Pago</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Fecha</label>
            <input
              type="date"
              value={form.fecha}
              onChange={e => setForm({...form, fecha: e.target.value})}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Descripción</label>
            <input
              type="text"
              value={form.descripcion}
              onChange={e => setForm({...form, descripcion: e.target.value})}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Método de pago</label>
            <select
              value={form.metodo}
              onChange={e => setForm({...form, metodo: e.target.value})}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50"
            >
              <option value="Efectivo">Efectivo</option>
              <option value="Transferencia">Transferencia</option>
              <option value="Mercado Pago">Mercado Pago</option>
              <option value="E-Cheq">E-Cheq</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Monto</label>
            <input
              type="text"
              value={formatMontoGuardado(form.monto)}
              onChange={e => setForm({...form, monto: parseInputMonto(e.target.value)})}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-right"
              placeholder="0"
            />
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Guardar
            </button>
          </div>
          <button
            type="button"
            onClick={handleDelete}
            className="w-full px-4 py-2.5 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 transition-all flex items-center justify-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            Eliminar pago
          </button>
        </form>
      </div>
    </div>
  );
}

// Modal Nota de Crédito
function ModalNotaCredito({ nota, proveedores, facturas, onClose, onSave, onDelete }) {
  const [form, setForm] = useState({
    proveedor_id: nota?.proveedor_id || '',
    factura_id: nota?.factura_id || '',
    numero: nota?.numero || '',
    monto: nota?.monto || '',
    fecha: nota?.fecha || hoyISO(),
    concepto: nota?.concepto || ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const handleDelete = () => {
    if (nota && onDelete) {
      onDelete(nota.id);
    }
  };

  // Facturas pendientes del proveedor seleccionado
  const facturasProveedor = form.proveedor_id
    ? facturas.filter(f => f.proveedor_id === parseInt(form.proveedor_id) && f.estado !== 'pagada')
    : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const dataToSave = {
      ...form,
      monto: redondear2(parseFloat(form.monto)),
      factura_id: form.factura_id ? parseInt(form.factura_id) : null,
      proveedor_id: parseInt(form.proveedor_id)
    };
    if (!Number.isFinite(parseFloat(form.monto)) || dataToSave.monto <= 0) {
      setError('El monto de la nota de crédito tiene que ser mayor a cero.');
      setSaving(false);
      return;
    }
    const result = await onSave(dataToSave);
    setSaving(false);
    if (result?.error) {
      setError(result.error.message || 'Error al guardar. Verificá los permisos de la base de datos.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="glass rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">{nota ? 'Editar Nota de Crédito' : 'Nueva Nota de Crédito'}</h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-sm text-slate-400 mb-1">Proveedor *</label>
            <select required value={form.proveedor_id} onChange={e => setForm({...form, proveedor_id: e.target.value, factura_id: ''})} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
              <option value="">Seleccionar proveedor</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1">Asignar a Factura (opcional)</label>
            <select value={form.factura_id} onChange={e => setForm({...form, factura_id: e.target.value})} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm">
              <option value="">Sin asignar</option>
              {facturasProveedor.map(f => <option key={f.id} value={f.id}>{f.numero} - {formatCurrency(f.monto)}</option>)}
            </select>
            {form.proveedor_id && facturasProveedor.length === 0 && (
              <p className="text-xs text-slate-400 mt-1">No hay facturas pendientes para este proveedor</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm text-slate-400 mb-1">Número NC *</label>
              <input type="text" required value={form.numero} onChange={e => setForm({...form, numero: e.target.value})} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="NC-0001" />
            </div>
            <div>
              <label className="block text-sm text-slate-400 mb-1">Monto *</label>
              <input
                type="text"
                required
                value={formatMontoGuardado(form.monto)}
                onChange={e => setForm({...form, monto: parseInputMonto(e.target.value)})}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm text-right"
                placeholder="0"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1">Fecha *</label>
            <input type="date" required value={form.fecha} onChange={e => setForm({...form, fecha: e.target.value})} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1">Concepto</label>
            <input type="text" value={form.concepto} onChange={e => setForm({...form, concepto: e.target.value})} className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" placeholder="Devolución, descuento, etc." />
          </div>
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
              {error}
            </div>
          )}
          <div className="flex gap-3 pt-2">
            {nota && onDelete && (
              <button type="button" onClick={handleDelete} className="px-4 py-2 rounded-xl bg-red-500 text-white hover:bg-red-600 transition-all text-sm flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                Eliminar
              </button>
            )}
            <button type="button" onClick={onClose} className="flex-1 px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all text-sm">Cancelar</button>
            <button type="submit" disabled={saving} className="flex-1 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {nota ? 'Guardar' : 'Crear'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modales que cargan o modifican datos: el rol control no los abre
const MODALES_ESCRITURA = ['cliente', 'cobro', 'edit-pago', 'empleado', 'factura', 'factura-venta', 'nc-venta', 'nota-credito', 'pago', 'proveedor'];

function App() {
  // Detectar modo demo
  const [demoMode] = useState(() => isDemoMode());

  // ---- Sesión y perfil (Supabase Auth). En modo demo: super admin ficticio, sin login ----
  // sesion: undefined = todavía no se sabe, null = sin login
  const [sesion, setSesion] = useState(() => (isDemoMode() ? { user: { id: 'demo', email: 'demo@tero' } } : undefined));
  // En demo se puede simular un rol: ?demo=true&rol=control&secciones=facturas,informes
  const [perfil, setPerfil] = useState(() => {
    if (!isDemoMode()) return undefined;
    const q = new URLSearchParams(window.location.search);
    const rol = ['administrador', 'control'].includes(q.get('rol')) ? q.get('rol') : 'superadmin';
    return { rol, nombre: 'Demo', activo: true, secciones: (q.get('secciones') || '').split(',').filter(Boolean) };
  });
  // Vino del link de invitación o de "olvidé mi contraseña": primero elige contraseña
  const [debeElegirClave, setDebeElegirClave] = useState(() => !!TIPO_LINK_AUTH);
  const isAuthenticated = !!sesion && !!perfil && perfil.activo !== false && !debeElegirClave;
  const esSoloConsulta = perfil?.rol === 'control';
  const esSuperadmin = perfil?.rol === 'superadmin';
  const seccionesPermitidas = useMemo(() => seccionesDePerfil(perfil), [perfil]);
  const [activeTab, setActiveTab] = useState('dashboard');

  useEffect(() => {
    if (demoMode) return;
    supabase.auth.getSession().then(({ data }) => setSesion(data.session || null));
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      setSesion(s || null);
      if (evento === 'PASSWORD_RECOVERY') setDebeElegirClave(true);
    });
    return () => sub.subscription.unsubscribe();
  }, [demoMode]);

  // Perfil del usuario logueado (rol y secciones)
  const userId = sesion?.user?.id;
  useEffect(() => {
    if (demoMode) return;
    if (!userId) { setPerfil(undefined); return; }
    let vigente = true;
    setPerfil(undefined);
    supabase.from('perfiles').select('*').eq('user_id', userId).maybeSingle().then(({ data, error }) => {
      if (!vigente) return;
      if (error) console.error('Error al leer el perfil:', error);
      setPerfil(data || null);
    });
    return () => { vigente = false; };
  }, [userId, demoMode]);

  // Rol control: bloquear escrituras en el cliente (la base también las rechaza)
  useEffect(() => { setSoloConsulta(esSoloConsulta); }, [esSoloConsulta]);

  // Pestaña que se muestra: la elegida si está permitida, si no la primera permitida.
  // Se calcula en el render (no en un efecto) para que el rol control nunca vea, ni por un instante,
  // una sección que no tiene habilitada.
  const tabsPermitidas = esSuperadmin && !demoMode ? [...seccionesPermitidas, 'usuarios'] : seccionesPermitidas;
  const tabVisible = tabsPermitidas.includes(activeTab) ? activeTab : (tabsPermitidas[0] || null);
  const [proveedores, setProveedores] = useState([]);
  const [facturas, setFacturas] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [pagos, setPagos] = useState([]);
  const [notasCredito, setNotasCredito] = useState([]);
  const [anulaciones, setAnulaciones] = useState([]);
  const [modificaciones, setModificaciones] = useState([]);
  const [ordenesPago, setOrdenesPago] = useState([]);
  const [loading, setLoading] = useState(true);

  // Estados para Ingresos
  const [clientes, setClientes] = useState([]);
  const [facturasVenta, setFacturasVenta] = useState([]);
  const [cobros, setCobros] = useState([]);
  const [notasCreditoVenta, setNotasCreditoVenta] = useState([]);
  const [subTabIngresos, setSubTabIngresos] = useState('facturas'); // 'facturas' | 'cobros' | 'clientes' | 'nc'
  const [subTabEmpleados, setSubTabEmpleados] = useState('activos'); // 'activos' | 'ex'
  const [cobrosExpandidos, setCobrosExpandidos] = useState([]); // IDs de facturas expandidas en cobros

  // Modales
  const [showModal, setShowModalRaw] = useState(null); // 'proveedor', 'factura', 'empleado', 'pago'
  // Rol control: los formularios de carga/edición no se abren (los informes sí)
  const setShowModal = (m) => {
    if (perfil?.rol === 'control' && MODALES_ESCRITURA.includes(m)) return;
    setShowModalRaw(m);
  };
  const [changelogOpen, setChangelogOpen] = useState(false); // modal de Novedades (historial de versiones)

  // Cerrar Novedades con Escape. Solo escucha mientras el modal está abierto.
  useEffect(() => {
    if (!changelogOpen) return;
    const onKeyDown = (e) => { if (e.key === 'Escape') setChangelogOpen(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [changelogOpen]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [modalClienteId, setModalClienteId] = useState(null); // Cliente seleccionado en modal
  const [modalFacturaId, setModalFacturaId] = useState(null); // Factura seleccionada en modal NC
  const [modalFacturaCobroId, setModalFacturaCobroId] = useState(null); // Factura seleccionada en modal Cobro
  const [modalSubtotal, setModalSubtotal] = useState('');
  const [modalIva, setModalIva] = useState('21'); // 21, 10.5, 0 (exento)
  const [empleadoStats, setEmpleadoStats] = useState(null); // Empleado seleccionado para ver estadísticas
  // Paneles de detalle a la derecha (se guarda el id: así se ven siempre los datos actualizados)
  const [facturaDetalleId, setFacturaDetalleId] = useState(null);
  const [empleadoDetalleId, setEmpleadoDetalleId] = useState(null);
  const [filtroStatsEmpleado, setFiltroStatsEmpleado] = useState('todos'); // 'todos', 'semana', 'mes', o número de mes
  const [historialEmpleado, setHistorialEmpleado] = useState(null); // { empleado, historial } para ver historial de sueldos
  const [editandoInforme, setEditandoInforme] = useState(null); // { id, nombre, informe } para editar informe de ex empleado

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('todos');
  const [filtroMesPago, setFiltroMesPago] = useState('todos');
  const [filtroAnioPago, setFiltroAnioPago] = useState(new Date().getFullYear().toString());
  const [filtroTipoPago, setFiltroTipoPago] = useState('todos');
  const [filtroMesEmpleado, setFiltroMesEmpleado] = useState('todos'); // solapa Pago Empleados
  const [filtroAnioPagoEmp, setFiltroAnioPagoEmp] = useState(new Date().getFullYear().toString());
  // La solapa Empleados tiene su propio filtro: compartirlo con Pago Empleados rompía la vista
  // (Pago Empleados tiene opciones como "Últ. 7 días" que Empleados no entiende)
  const [filtroMesEmpleadosTab, setFiltroMesEmpleadosTab] = useState('todos');
  const [filtroAnioEmpleadosTab, setFiltroAnioEmpleadosTab] = useState(new Date().getFullYear().toString());
  const [filtroConceptoEmpleado, setFiltroConceptoEmpleado] = useState('todos');
  const [filtroPuestosEmpleado, setFiltroPuestosEmpleado] = useState([]); // Array de puestos seleccionados
  const [showFiltroPuestos, setShowFiltroPuestos] = useState(false); // Mostrar dropdown de puestos
  const [filtroCategoriaProveedor, setFiltroCategoriaProveedor] = useState('todos');
  const [filtroMetodoPago, setFiltroMetodoPago] = useState('todos');
  const [filtroProveedorFactura, setFiltroProveedorFactura] = useState('todos');
  const [filtroMesFactura, setFiltroMesFactura] = useState('todos');
  const [filtroAnioFactura, setFiltroAnioFactura] = useState('todos');
  const [filtroMesFechaFactura, setFiltroMesFechaFactura] = useState('todos'); // Filtro por fecha de factura (no vencimiento)

  // Filtros Informes
  const [informeActivo, setInformeActivo] = useState('saldo-proveedor');
  const [mesInicialResultado, setMesInicialResultado] = useState(null); // al abrir Resultado mensual desde el Dashboard
  const [filtroMesInforme, setFiltroMesInforme] = useState('todos');
  const [filtroAnioInforme, setFiltroAnioInforme] = useState(new Date().getFullYear().toString());

  // Orden de pago seleccionada para ver detalle
  const [ordenSeleccionada, setOrdenSeleccionada] = useState(null);

  // Filtro compras del mes en dashboard
  const [filtroMesComprasDash, setFiltroMesComprasDash] = useState(new Date().getMonth().toString());
  const [filtroAnioComprasDash, setFiltroAnioComprasDash] = useState(new Date().getFullYear().toString());

  // Filtro sueldos del mes en dashboard
  const [filtroMesSueldosDash, setFiltroMesSueldosDash] = useState(new Date().getMonth().toString());
  const [filtroAnioSueldosDash, setFiltroAnioSueldosDash] = useState(new Date().getFullYear().toString());

  // Filtro eventos en dashboard
  const [filtroMesEventosDash, setFiltroMesEventosDash] = useState(new Date().getMonth().toString());
  const [filtroAnioEventosDash, setFiltroAnioEventosDash] = useState(new Date().getFullYear().toString());

  // Filtro categoría para gráfico de gastos
  const [filtroCategoriaGrafico, setFiltroCategoriaGrafico] = useState('todos');

  // Filtros para Facturas de Venta (Ingresos)
  const [filtroClienteFacturaVenta, setFiltroClienteFacturaVenta] = useState('todos');
  const [filtroMesFacturaVenta, setFiltroMesFacturaVenta] = useState('todos');
  const [filtroAnioFacturaVenta, setFiltroAnioFacturaVenta] = useState(new Date().getFullYear().toString());
  const [filtroEstadoFacturaVenta, setFiltroEstadoFacturaVenta] = useState('todos');

  // Filtros para Pago Proveedores
  const [filtroProveedorPagoProv, setFiltroProveedorPagoProv] = useState('todos');
  const [filtroMesPagoProv, setFiltroMesPagoProv] = useState('todos');
  const [filtroAnioPagoProv, setFiltroAnioPagoProv] = useState(new Date().getFullYear().toString());
  const [filtroFechaPagoProv, setFiltroFechaPagoProv] = useState(''); // fecha específica
  const [subTabPagoProv, setSubTabPagoProv] = useState('pagos'); // 'pagos' | 'conciliacion'

  // Autenticación para conciliación
  const [conciliacionAuth, setConciliacionAuth] = useState(false);
  const [conciliacionAuthTime, setConciliacionAuthTime] = useState(null);
  const [claveConciliacion, setClaveConciliacion] = useState('');
  const [errorClaveConciliacion, setErrorClaveConciliacion] = useState(false);

  // Verificar si la sesión de conciliación expiró (5 minutos)
  const isConciliacionAuthValid = () => {
    if (!conciliacionAuth || !conciliacionAuthTime) return false;
    const ahora = Date.now();
    const cincominutos = 5 * 60 * 1000;
    return (ahora - conciliacionAuthTime) < cincominutos;
  };

  // Resetear auth cuando se sale de la solapa conciliación
  const handleSubTabChange = (tab) => {
    if (tab !== 'conciliacion') {
      setConciliacionAuth(false);
      setConciliacionAuthTime(null);
      setClaveConciliacion('');
    }
    setSubTabPagoProv(tab);
  };

  // Validar clave de conciliación
  const validarClaveConciliacion = (e) => {
    e.preventDefault();
    if (claveConciliacion === '1970') {
      setConciliacionAuth(true);
      setConciliacionAuthTime(Date.now());
      setErrorClaveConciliacion(false);
    } else {
      setErrorClaveConciliacion(true);
    }
  };

  // Helper: trae todas las filas de una tabla paginando para evitar el límite de 1000 de Supabase
  const fetchAllPaginated = async (tabla, { select = '*', orderBy = null, ascending = true } = {}) => {
    const PAGE_SIZE = 1000;
    let todas = [];
    let from = 0;
    while (true) {
      let query = supabase.from(tabla).select(select);
      if (orderBy) query = query.order(orderBy, { ascending });
      // Desempate obligatorio por id: sin un criterio único, Postgres no garantiza
      // un orden estable entre páginas y las filas empatadas (misma fecha) se
      // duplican o se pierden en la frontera de cada .range()
      query = query.order('id', { ascending: true });
      query = query.range(from, from + PAGE_SIZE - 1);
      const { data, error } = await query;
      if (error) return { data: null, error };
      todas = todas.concat(data || []);
      if (!data || data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
    return { data: todas, error: null };
  };

  // Cargar datos desde Supabase
  const fetchProveedores = async () => {
    const { data, error } = await fetchAllPaginated('proveedores', { orderBy: 'nombre' });
    if (!error) {
      setProveedores(data || []);
    }
  };

  const fetchFacturas = async () => {
    const { data, error } = await fetchAllPaginated('facturas', {
      select: '*, proveedores(nombre)',
      orderBy: 'vencimiento',
      ascending: true
    });
    if (!error) {
      const facturasConProveedor = (data || []).map(f => ({
        ...f,
        proveedor: f.proveedores?.nombre || 'Sin proveedor'
      }));
      setFacturas(facturasConProveedor);
    }
  };

  const fetchEmpleados = async () => {
    const { data, error } = await fetchAllPaginated('empleados', { orderBy: 'nombre' });
    if (!error) setEmpleados(data || []);
  };

  const fetchPagos = async () => {
    const { data, error } = await fetchAllPaginated('pagos', { orderBy: 'fecha', ascending: false });
    console.log('Pagos cargados:', data?.length, 'Error:', error);
    if (!error) setPagos(data || []);
  };

  const fetchNotasCredito = async () => {
    try {
      const { data, error } = await fetchAllPaginated('notas_credito', {
        select: '*, proveedores(nombre), facturas(numero)',
        orderBy: 'fecha',
        ascending: false
      });
      if (!error && data) {
        const notasConRelaciones = data.map(nc => ({
          ...nc,
          proveedor: nc.proveedores?.nombre || 'Sin proveedor',
          factura_numero: nc.facturas?.numero || null
        }));
        setNotasCredito(notasConRelaciones);
      } else {
        setNotasCredito([]);
      }
    } catch (e) {
      setNotasCredito([]);
    }
  };

  const fetchAnulaciones = async () => {
    try {
      const { data, error } = await fetchAllPaginated('anulaciones', {
        orderBy: 'fecha_anulacion',
        ascending: false
      });
      if (!error && data) {
        setAnulaciones(data);
      } else {
        setAnulaciones([]);
      }
    } catch (e) {
      setAnulaciones([]);
    }
  };

  const fetchModificaciones = async () => {
    try {
      const { data, error } = await fetchAllPaginated('modificaciones', {
        orderBy: 'fecha_modificacion',
        ascending: false
      });
      if (!error && data) {
        setModificaciones(data);
      } else {
        setModificaciones([]);
      }
    } catch (e) {
      setModificaciones([]);
    }
  };

  const fetchOrdenesPago = async () => {
    try {
      const { data, error } = await fetchAllPaginated('ordenes_pago', {
        orderBy: 'created_at',
        ascending: false
      });
      if (!error && data) {
        setOrdenesPago(data);
      } else {
        setOrdenesPago([]);
      }
    } catch (e) {
      setOrdenesPago([]);
    }
  };

  // Fetch para Ingresos
  const fetchClientes = async () => {
    try {
      const { data, error } = await fetchAllPaginated('clientes', { orderBy: 'nombre' });
      if (!error) setClientes(data || []);
    } catch (e) {
      setClientes([]);
    }
  };

  const fetchFacturasVenta = async () => {
    try {
      const { data, error } = await fetchAllPaginated('facturas_venta', {
        select: '*, clientes(nombre)',
        orderBy: 'vencimiento',
        ascending: true
      });
      if (!error) {
        const facturasConCliente = (data || []).map(f => ({
          ...f,
          cliente: f.clientes?.nombre || 'Sin cliente'
        }));
        setFacturasVenta(facturasConCliente);
      }
    } catch (e) {
      setFacturasVenta([]);
    }
  };

  const fetchCobros = async () => {
    try {
      const { data, error } = await fetchAllPaginated('cobros', { orderBy: 'fecha', ascending: false });
      if (!error) setCobros(data || []);
    } catch (e) {
      setCobros([]);
    }
  };

  const fetchNotasCreditoVenta = async () => {
    try {
      const { data, error } = await fetchAllPaginated('notas_credito_venta', { orderBy: 'fecha', ascending: false });
      if (!error) setNotasCreditoVenta(data || []);
    } catch (e) {
      setNotasCreditoVenta([]);
    }
  };

  const fetchAllData = async () => {
    setLoading(true);

    // Si está en modo demo, cargar datos de ejemplo
    if (demoMode) {
      setProveedores(DEMO_PROVEEDORES);
      setFacturas(DEMO_FACTURAS);
      setEmpleados(DEMO_EMPLEADOS);
      setPagos(DEMO_PAGOS);
      setNotasCredito(DEMO_NOTAS_CREDITO);
      setAnulaciones(DEMO_ANULACIONES);
      setModificaciones(DEMO_MODIFICACIONES);
      setOrdenesPago(DEMO_ORDENES_PAGO);
      setClientes(DEMO_CLIENTES);
      setFacturasVenta(DEMO_FACTURAS_VENTA);
      setCobros(DEMO_COBROS);
      setLoading(false);
      return;
    }

    await Promise.all([
      fetchProveedores(), fetchFacturas(), fetchEmpleados(), fetchPagos(),
      fetchNotasCredito(), fetchAnulaciones(), fetchModificaciones(), fetchOrdenesPago(),
      fetchClientes(), fetchFacturasVenta(), fetchCobros(), fetchNotasCreditoVenta()
    ]);
    // Sincronizar estados de facturas con sus saldos al cargar
    await actualizarEstadosFacturas();
    setLoading(false);
  };

  // Corregir estados de facturas que figuran como pagadas pero tienen saldo
  const corregirEstadosFacturas = async () => {
    // Obtener datos frescos (paginados para evitar el límite de 1000 de Supabase)
    const { data: facturasDB } = await fetchAllPaginated('facturas');
    const { data: pagosDB } = await fetchAllPaginated('pagos');
    const { data: notasCreditoDB } = await fetchAllPaginated('notas_credito');

    // Si falló la lectura de CUALQUIERA de las tres tablas, no tocar nada: con pagos o NC vacíos
    // por un error de red, todas las facturas parecerían impagas y se reescribirían mal en la base.
    if (!facturasDB || !pagosDB || !notasCreditoDB) return { corregidas: 0, error: 'No se pudieron leer los datos. No se cambió nada.' };

    // Calcular pagos por factura (matching por proveedor + número)
    const pagosMap = {};
    pagosDB.filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado').forEach(p => {
      facturasDB.forEach(f => {
        if (pagoEsDeFactura(p, f)) {
          pagosMap[f.id] = (pagosMap[f.id] || 0) + p.monto;
        }
      });
    });

    // Calcular NC por factura
    const ncMap = {};
    notasCreditoDB.filter(nc => nc.factura_id).forEach(nc => {
      ncMap[nc.factura_id] = (ncMap[nc.factura_id] || 0) + nc.monto;
    });

    // Buscar facturas mal marcadas
    const facturasACorregir = facturasDB.filter(f => {
      if (f.estado !== 'pagada') return false;
      const pagado = pagosMap[f.id] || 0;
      const nc = ncMap[f.id] || 0;
      const saldo = redondear2(f.monto - pagado - nc);
      return saldo > 0; // Tiene saldo pero figura como pagada
    });

    // Corregir cada una
    let corregidas = 0;
    for (const f of facturasACorregir) {
      const { error } = await supabase.from('facturas').update({ estado: 'pendiente' }).eq('id', f.id);
      if (!error) corregidas++;
    }

    // Refrescar datos
    await fetchFacturas();

    return { corregidas, total: facturasACorregir.length };
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchAllData();
    }
  }, [isAuthenticated]);

  // Auto-logout por inactividad (10 minutos)
  useEffect(() => {
    // No aplicar en modo demo
    if (demoMode) return;

    let inactivityTimer;
    const INACTIVITY_TIMEOUT = 10 * 60 * 1000; // 10 minutos en milisegundos

    const resetTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        // Cerrar sesión por inactividad
        handleLogout();
      }, INACTIVITY_TIMEOUT);
    };

    // Eventos que indican actividad del usuario
    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];

    // Agregar listeners
    activityEvents.forEach(event => {
      document.addEventListener(event, resetTimer, { passive: true });
    });

    // Iniciar el timer
    resetTimer();

    // Limpiar al desmontar
    return () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      activityEvents.forEach(event => {
        document.removeEventListener(event, resetTimer);
      });
    };
  }, [demoMode]);

  // ---- Proveedores compartidos con Gajo (misma lista y mismos códigos; ver api/proveedores-gajo.js) ----
  const llamarProveedoresGajo = (accion, datos = {}) => llamarApiGajo('/api/proveedores-gajo', accion, datos);
  const llamarFacturasGajo = (accion, datos = {}) => llamarApiGajo('/api/facturas-gajo', accion, datos);
  const llamarApiGajo = async (ruta, accion, datos = {}) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(ruta, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ accion, ...datos }),
      });
      const cuerpo = await res.json().catch(() => null);
      if (!cuerpo) return { error: 'La conexión con Gajo funciona en el sistema publicado' };
      if (!res.ok) return { error: cuerpo.error || `Error ${res.status}` };
      return cuerpo;
    } catch {
      return { error: 'No se pudo conectar con el servidor' };
    }
  };
  const [sincronizandoGajo, setSincronizandoGajo] = useState(false);
  const [mensajeGajo, setMensajeGajo] = useState('');
  const puedeSincronizarGajo = !demoMode && !MODO_PRUEBA && ['superadmin', 'administrador'].includes(perfil?.rol) && perfil?.activo;
  const sincronizarProveedoresGajo = async () => {
    const r = await llamarProveedoresGajo('sincronizar');
    if (!r.error && (r.creadosAdmin?.length || r.completados?.some(p => p.enAdmin.length))) await fetchProveedores();
    return r;
  };
  // Al entrar: traer de Gajo los proveedores dados de alta allá (una vez por sesión)
  useEffect(() => {
    if (!puedeSincronizarGajo) return;
    sincronizarProveedoresGajo().then(r => { if (r.error) console.warn('Proveedores Gajo:', r.error); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puedeSincronizarGajo]);

  // CRUD Proveedores
  const createProveedor = async (proveedor) => {
    // Código automático PROV-0001, PROV-0002, etc. El próximo libre se pide al servidor, que mira
    // Admin y Gajo: así un proveedor nuevo nunca repite un código que ya usa el otro sistema.
    const codigosExistentes = proveedores
      .map(p => p.codigo)
      .filter(c => c && c.startsWith('PROV-'))
      .map(c => parseInt(c.replace('PROV-', '')) || 0);
    const maxCodigo = codigosExistentes.length > 0 ? Math.max(...codigosExistentes) : 0;
    let nuevoCodigo = `PROV-${String(maxCodigo + 1).padStart(4, '0')}`;
    if (puedeSincronizarGajo) {
      const r = await llamarProveedoresGajo('siguiente_codigo');
      if (r.codigo) nuevoCodigo = r.codigo;
    }

    const { data, error } = await supabase.from('proveedores').insert([{ ...proveedor, codigo: nuevoCodigo }]).select();
    if (error) {
      console.error('Error:', error);
    } else {
      // Darlo de alta también en Gajo. Si falla, se reintenta solo en la próxima sincronización.
      if (puedeSincronizarGajo && data?.[0]?.id) {
        const r = await llamarProveedoresGajo('enviar', { id: data[0].id });
        if (r.error) console.warn('No se pudo copiar a Gajo (se reintenta al sincronizar):', r.error);
      }
      await fetchProveedores();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateProveedor = async (id, proveedor) => {
    const anterior = proveedores.find(p => p.id === id);
    const { data, error } = await supabase.from('proveedores').update(proveedor).eq('id', id).select();
    if (error) {
      console.error('Error completo:', JSON.stringify(error, null, 2));
    } else {
      // Copiar a Gajo solo los campos que cambiaron
      const normal = (v) => (v === undefined || v === null ? '' : String(v).trim());
      const campos = Object.keys(proveedor).filter(c => normal(proveedor[c]) !== normal(anterior?.[c]));
      if (puedeSincronizarGajo && campos.length) {
        const r = await llamarProveedoresGajo('actualizar', { id, campos });
        if (r.error) console.warn('No se pudo copiar el cambio a Gajo:', r.error);
      }
      await fetchProveedores();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteProveedor = async (id) => {
    if (!confirm('¿Estás seguro de eliminar este proveedor?')) return;
    const { error } = await supabase.from('proveedores').delete().eq('id', id);
    if (!error) await fetchProveedores();
  };

  // CRUD Facturas
  const createFactura = async (factura) => {
    const { error } = await supabase.from('facturas').insert([factura]);
    if (!error) {
      await fetchFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateFactura = async (id, facturaData, modificacion = null) => {
    // Si hay modificación de monto, guardar en la tabla modificaciones
    if (modificacion?.motivo) {
      const facturaOriginal = facturas.find(f => f.id === id);
      await supabase.from('modificaciones').insert([{
        tipo: 'factura',
        referencia_id: id,
        datos_originales: facturaOriginal,
        campo_modificado: 'monto',
        valor_anterior: modificacion.montoAnterior,
        valor_nuevo: facturaData.monto,
        motivo: modificacion.motivo,
        fecha_modificacion: new Date().toISOString()
      }]);
      await fetchModificaciones();
    }

    const { error } = await supabase.from('facturas').update(facturaData).eq('id', id);
    if (!error) {
      // Si cambió el monto, la factura puede pasar de pagada a pendiente (o al revés)
      await actualizarEstadosFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteFactura = async (id, motivo) => {
    // Buscar la factura para guardar sus datos
    const factura = facturas.find(f => f.id === id);
    if (!factura) return;

    // Verificar si la factura tiene pagos asociados
    const pagosFactura = pagos.filter(p => p.tipo === 'factura' && pagoEsDeFactura(p, factura));
    if (pagosFactura.length > 0) {
      alert('No se puede anular esta factura porque tiene pagos registrados. Primero debe anular los pagos asociados.');
      return;
    }

    // Verificar si la factura tiene notas de crédito asociadas
    const ncFactura = notasCredito.filter(nc => nc.factura_id === id);
    if (ncFactura.length > 0) {
      alert('No se puede anular esta factura porque tiene notas de crédito asociadas. Primero debe anular las notas de crédito.');
      return;
    }

    // Guardar en anulaciones
    const { error: errorAnulacion } = await supabase.from('anulaciones').insert([{
      tipo: 'factura',
      datos_originales: factura,
      motivo: motivo
    }]);

    if (errorAnulacion) {
      alert('Error al registrar la anulación');
      return;
    }

    // Eliminar la factura
    const { error } = await supabase.from('facturas').delete().eq('id', id);
    if (!error) {
      await fetchFacturas();
      await fetchAnulaciones();
      setShowModal(null);
      setSelectedItem(null);
    }
  };

  // CRUD Empleados
  const createEmpleado = async (empleado) => {
    const { error } = await supabase.from('empleados').insert([empleado]);
    if (!error) {
      await fetchEmpleados();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateEmpleado = async (id, empleado, empleadoAnterior) => {
    const { error } = await supabase.from('empleados').update(empleado).eq('id', id);
    if (!error) {
      // Detectar cambios en cualquiera de los campos monetarios
      const camposMonetarios = ['sueldo_semanal', 'sueldo_mensual', 'plus', 'pago_evento'];
      const cambios = camposMonetarios.filter(c =>
        Number(empleadoAnterior?.[c] || 0) !== Number(empleado[c] || 0)
      );

      if (cambios.length > 0) {
        const sueldoAnterior = Number(empleadoAnterior?.sueldo || 0);
        const sueldoNuevo = Number(empleado.sueldo || 0);
        const variacion = sueldoAnterior > 0
          ? ((sueldoNuevo - sueldoAnterior) / sueldoAnterior) * 100
          : 0;

        const { error: histError } = await supabase.from('historial_sueldos').insert([{
          empleado_id: id,
          fecha: hoyISO(),
          sueldo_semanal: Number(empleado.sueldo_semanal) || 0,
          sueldo_mensual: Number(empleado.sueldo_mensual) || 0,
          plus: Number(empleado.plus) || 0,
          pago_evento: Number(empleado.pago_evento) || 0,
          sueldo_total: sueldoNuevo,
          variacion_porcentaje: variacion,
          campos_modificados: cambios.join(', ')
        }]);

        if (histError) {
          console.error('Error guardando historial de sueldos:', histError);
        }
      }
      await fetchEmpleados();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteEmpleado = async (id) => {
    if (!confirm('¿Estás seguro de eliminar este empleado?')) return;
    const { error } = await supabase.from('empleados').delete().eq('id', id);
    if (!error) await fetchEmpleados();
  };

  const verHistorialSueldos = async (empleado) => {
    const { data, error } = await supabase
      .from('historial_sueldos')
      .select('*')
      .eq('empleado_id', empleado.id)
      .order('fecha', { ascending: false });
    if (!error) {
      setHistorialEmpleado({ empleado, historial: data || [] });
    }
  };

  // Dar de baja empleado (fuera de nómina)
  const darBajaEmpleado = async (id, informe = '') => {
    const { error } = await supabase
      .from('empleados')
      .update({
        activo: false,
        fecha_baja: hoyISO(),
        informe_baja: informe
      })
      .eq('id', id);
    if (!error) {
      await fetchEmpleados();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  // Reactivar empleado
  const reactivarEmpleado = async (id) => {
    const { error } = await supabase
      .from('empleados')
      .update({
        activo: true,
        fecha_baja: null,
        informe_baja: null
      })
      .eq('id', id);
    if (!error) await fetchEmpleados();
    return { error };
  };

  // Actualizar informe de baja
  const updateInformeBaja = async (id, informe) => {
    const { error } = await supabase
      .from('empleados')
      .update({ informe_baja: informe })
      .eq('id', id);
    if (!error) await fetchEmpleados();
    return { error };
  };

  const pagarSueldo = async (empleado) => {
    const pago = {
      tipo: 'sueldo',
      referencia_id: empleado.id,
      descripcion: `Sueldo ${MESES[new Date().getMonth()]} - ${empleado.nombre}`,
      monto: empleado.sueldo,
      fecha: hoyISO(),
      metodo: 'Transferencia'
    };
    const { error } = await supabase.from('pagos').insert([pago]);
    if (!error) await fetchPagos();
  };

  // CRUD Clientes
  const createCliente = async (cliente) => {
    // Generar código automático CLI-0001, CLI-0002, etc.
    const codigosExistentes = clientes
      .map(c => c.codigo)
      .filter(c => c && c.startsWith('CLI-'))
      .map(c => parseInt(c.replace('CLI-', '')) || 0);
    const maxCodigo = codigosExistentes.length > 0 ? Math.max(...codigosExistentes) : 0;
    const nuevoCodigo = `CLI-${String(maxCodigo + 1).padStart(4, '0')}`;

    const { error } = await supabase.from('clientes').insert([{ ...cliente, codigo: nuevoCodigo }]);
    if (!error) {
      await fetchClientes();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateCliente = async (id, cliente) => {
    const { error } = await supabase.from('clientes').update(cliente).eq('id', id);
    if (!error) {
      await fetchClientes();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteCliente = async (id) => {
    if (!confirm('¿Estás seguro de eliminar este cliente?')) return;
    const { error } = await supabase.from('clientes').delete().eq('id', id);
    if (!error) await fetchClientes();
  };

  // CRUD Facturas de Venta
  const createFacturaVenta = async (factura) => {
    const { error } = await supabase.from('facturas_venta').insert([factura]);
    if (!error) {
      await fetchFacturasVenta();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateFacturaVenta = async (id, factura) => {
    const { error } = await supabase.from('facturas_venta').update(factura).eq('id', id);
    if (!error) {
      await fetchFacturasVenta();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteFacturaVenta = async (id) => {
    if (!confirm('¿Estás seguro de eliminar esta factura?')) return;
    const { error } = await supabase.from('facturas_venta').delete().eq('id', id);
    if (!error) await fetchFacturasVenta();
  };

  // CRUD Cobros
  const createCobro = async (cobro) => {
    const { error } = await supabase.from('cobros').insert([cobro]);
    if (!error) {
      await fetchCobros();
      // Actualizar estado de factura si corresponde
      if (cobro.factura_venta_id) {
        await actualizarEstadoFacturaVenta(cobro.factura_venta_id);
      }
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateCobro = async (id, cobro) => {
    // Obtener el cobro anterior para actualizar estado de factura vieja si cambió
    const { data: cobroAnterior } = await supabase.from('cobros').select('factura_venta_id').eq('id', id).single();
    const { error } = await supabase.from('cobros').update(cobro).eq('id', id);
    if (!error) {
      await fetchCobros();
      // Actualizar estado de factura anterior si cambió
      if (cobroAnterior?.factura_venta_id && cobroAnterior.factura_venta_id !== cobro.factura_venta_id) {
        await actualizarEstadoFacturaVenta(cobroAnterior.factura_venta_id);
      }
      // Actualizar estado de factura actual
      if (cobro.factura_venta_id) {
        await actualizarEstadoFacturaVenta(cobro.factura_venta_id);
      }
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteCobro = async (id) => {
    if (!confirm('¿Estás seguro de eliminar este cobro?')) return;
    // Obtener factura_venta_id antes de eliminar
    const { data: cobro } = await supabase.from('cobros').select('factura_venta_id').eq('id', id).single();
    const { error } = await supabase.from('cobros').delete().eq('id', id);
    if (!error) {
      await fetchCobros();
      // Actualizar estado de factura si tenía una asociada
      if (cobro?.factura_venta_id) {
        await actualizarEstadoFacturaVenta(cobro.factura_venta_id);
      }
    }
  };

  // Sincronizar cobros antiguos con facturas (por descripción o cliente)
  const sincronizarCobrosConFacturas = async () => {
    const cobrosSinFactura = cobros.filter(c => !c.factura_venta_id || c.factura_venta_id === 0 || c.factura_venta_id === '0' || c.factura_venta_id === '');
    if (cobrosSinFactura.length === 0) {
      alert('Todos los cobros ya están asociados a facturas');
      return;
    }

    let actualizados = 0;
    const facturasActualizadas = new Set();
    for (const cobro of cobrosSinFactura) {
      // Buscar número de factura en la descripción (ej: "Fact. 0001-00000123")
      const match = cobro.descripcion?.match(/Fact\.\s*([A-Z0-9\-]+)/i);
      if (match) {
        const numeroFactura = match[1];
        const factura = facturasVenta.find(f => f.numero === numeroFactura);
        if (factura) {
          const { error } = await supabase
            .from('cobros')
            .update({ factura_venta_id: factura.id })
            .eq('id', cobro.id);
          if (!error) {
            actualizados++;
            facturasActualizadas.add(factura.id);
          }
        }
      }
    }

    await fetchCobros();
    // Actualizar estados de todas las facturas afectadas
    for (const facturaId of facturasActualizadas) {
      await actualizarEstadoFacturaVenta(facturaId);
    }
    alert(`Se actualizaron ${actualizados} de ${cobrosSinFactura.length} cobros`);
  };

  // Corregir facturas con monto = 0 usando el monto de cobros
  const corregirFacturasSinMonto = async () => {
    const facturasSinMonto = facturasVenta.filter(f => !f.monto || parseFloat(f.monto) === 0);
    if (facturasSinMonto.length === 0) {
      alert('No hay facturas con monto = 0 para corregir');
      return;
    }

    let corregidas = 0;
    for (const factura of facturasSinMonto) {
      // Buscar cobros de esta factura
      const cobrosFactura = cobros.filter(c => parseInt(c.factura_venta_id) === parseInt(factura.id));
      const totalCobros = cobrosFactura.reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);

      if (totalCobros > 0) {
        // Actualizar el monto de la factura con el total de cobros
        const { error } = await supabase
          .from('facturas_venta')
          .update({ monto: totalCobros, subtotal: totalCobros })
          .eq('id', factura.id);
        if (!error) corregidas++;
      }
    }

    await fetchFacturasVenta();
    alert(`Se corrigieron ${corregidas} de ${facturasSinMonto.length} facturas`);
  };

  // Recalcular estados de todas las facturas de venta
  const recalcularEstadosFacturasVenta = async () => {
    if (!confirm('¿Recalcular estados de todas las facturas de venta?')) return;

    // Obtener todos los cobros y NC de la base de datos (paginado por límite de 1000 de Supabase)
    const { data: todosLosCobros } = await fetchAllPaginated('cobros');
    const { data: todasLasNC } = await fetchAllPaginated('notas_credito_venta');
    const { data: todasLasFacturas } = await fetchAllPaginated('facturas_venta');

    let actualizadas = 0;
    let cambios = 0;

    for (const factura of todasLasFacturas || []) {
      const totalCobros = (todosLosCobros || [])
        .filter(c => parseInt(c.factura_venta_id) === parseInt(factura.id))
        .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);

      const totalNC = (todasLasNC || [])
        .filter(nc => parseInt(nc.factura_venta_id) === parseInt(factura.id))
        .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);

      const montoFactura = parseFloat(factura.monto) || 0;
      const saldoPendiente = montoFactura - totalNC - totalCobros;
      // Tolerancia de $10 para diferencias de redondeo
      const nuevoEstado = saldoPendiente <= 10 ? 'cobrada' : 'pendiente';

      if (factura.estado !== nuevoEstado) {
        await supabase.from('facturas_venta').update({ estado: nuevoEstado }).eq('id', factura.id);
        cambios++;
        console.log(`Factura ${factura.numero}: ${factura.estado} -> ${nuevoEstado} (Monto: ${montoFactura}, Cobros: ${totalCobros}, NC: ${totalNC}, Saldo: ${saldoPendiente})`);
      }
      actualizadas++;
    }

    await fetchFacturasVenta();
    alert(`Se revisaron ${actualizadas} facturas. Se actualizaron ${cambios} estados.`);
  };

  // CRUD Notas de Crédito de Venta
  const createNotaCreditoVenta = async (nc) => {
    const { error } = await supabase.from('notas_credito_venta').insert([nc]);
    if (!error) {
      // La NC baja el saldo de su factura: puede pasar a cobrada
      if (nc.factura_venta_id) await actualizarEstadoFacturaVenta(parseInt(nc.factura_venta_id));
      await fetchNotasCreditoVenta();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateNotaCreditoVenta = async (id, nc) => {
    const anterior = notasCreditoVenta.find(n => n.id === id);
    const { error } = await supabase.from('notas_credito_venta').update(nc).eq('id', id);
    if (!error) {
      // Recalcular la factura nueva y, si cambió, también la anterior
      const ids = new Set([anterior?.factura_venta_id, nc.factura_venta_id].filter(Boolean).map(x => parseInt(x)));
      for (const fid of ids) await actualizarEstadoFacturaVenta(fid);
      await fetchNotasCreditoVenta();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteNotaCreditoVenta = async (id) => {
    if (!confirm('¿Estás seguro de eliminar esta nota de crédito?')) return;
    const anterior = notasCreditoVenta.find(n => n.id === id);
    const { error } = await supabase.from('notas_credito_venta').delete().eq('id', id);
    if (!error) {
      // Sin la NC, la factura puede volver a tener saldo
      if (anterior?.factura_venta_id) await actualizarEstadoFacturaVenta(parseInt(anterior.factura_venta_id));
      await fetchNotasCreditoVenta();
    }
  };

  // Actualizar estado de factura de venta según cobros
  const actualizarEstadoFacturaVenta = async (facturaId) => {
    // Obtener cobros directamente de la base para evitar problemas de timing
    const { data: cobrosDB, error: e1 } = await supabase.from('cobros').select('*').eq('factura_venta_id', facturaId);
    // Obtener NC de esta factura
    const { data: ncDB, error: e2 } = await supabase.from('notas_credito_venta').select('*').eq('factura_venta_id', facturaId);
    // Obtener la factura
    const { data: facturaDB, error: e3 } = await supabase.from('facturas_venta').select('*').eq('id', facturaId).single();

    // Si falló alguna lectura no se toca el estado: con cobros vacíos por un error de red,
    // una factura cobrada volvería a "pendiente"
    if (e1 || e2 || e3) {
      console.error('actualizarEstadoFacturaVenta: falló la lectura, no se cambia el estado', e1 || e2 || e3);
      return;
    }
    const totalCobros = (cobrosDB || []).reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
    const totalNC = (ncDB || []).reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);

    if (facturaDB) {
      const montoFactura = parseFloat(facturaDB.monto) || 0;
      const saldoPendiente = montoFactura - totalNC - totalCobros;
      // Tolerancia de $10 para diferencias de redondeo
      const nuevoEstado = saldoPendiente <= 10 ? 'cobrada' : 'pendiente';
      await supabase.from('facturas_venta').update({ estado: nuevoEstado }).eq('id', facturaId);
      await fetchFacturasVenta();
    }
  };

  // CRUD Pagos
  const createPago = async (pago) => {
    // concepto_empleado es solo del formulario. factura_id sí se persiste: es el
    // vínculo del pago con su factura (antes se resolvía buscando el número dentro
    // de la descripción, que se rompía con cualquier typo).
    const { concepto_empleado, ...pagoData } = pago;
    pagoData.factura_id = pagoData.tipo === 'factura' && pagoData.factura_id
      ? parseInt(pagoData.factura_id)
      : null;
    console.log('Creando pago:', pagoData);

    // Agregar a orden pendiente según tipo
    if (pagoData.tipo === 'factura' || pagoData.tipo === 'sueldo') {
      // Proveedores: una sola orden pendiente. Empleados: una por método de pago.
      const tipoOrden = pagoData.tipo === 'factura' ? 'proveedores' : 'empleados';
      const metodo = tipoOrden === 'empleados' ? (pagoData.metodo || 'Efectivo') : null;
      const ordenPendiente = await obtenerOrdenPendiente(tipoOrden, metodo);
      // Sin orden no se guarda: un pago sin orden ni estado no aparece en saldos, órdenes ni historial
      if (!ordenPendiente) {
        return { error: { message: 'No se pudo crear la orden de pago. El pago NO se guardó: revisá la conexión y probá de nuevo.' } };
      }
      pagoData.orden_pago_id = ordenPendiente.id;
      pagoData.estado_pago = 'pendiente';
    } else {
      // Otros pagos se confirman directamente
      pagoData.estado_pago = 'confirmado';
    }

    const { data, error } = await supabase.from('pagos').insert([pagoData]).select();
    console.log('Respuesta Supabase pagos:', { data, error });
    if (error) {
      console.error('Error al crear pago:', JSON.stringify(error, null, 2));
    } else {
      await fetchPagos();
      await fetchOrdenesPago();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  // Pagar varias facturas de un proveedor juntas (panel de detalle → "Pagar seleccionadas").
  // Van a la orden de pago pendiente como cualquier pago, en UN solo insert: o entran todos o ninguno.
  const pagarFacturasJuntas = async (lista, { metodo, fecha }) => {
    const filas = [];
    for (const f of lista) {
      const { saldo } = calcularSaldoFactura(f, pagos, notasCredito);
      if (saldo <= 0.005) continue;
      filas.push({
        tipo: 'factura',
        referencia_id: f.proveedor_id,
        factura_id: f.id,
        descripcion: `Pago Saldo ${f.proveedor} - Factura ${f.numero}`,
        monto: redondear2(saldo),
        fecha,
        metodo,
      });
    }
    if (!filas.length) return { error: { message: 'Las facturas marcadas ya no tienen saldo' } };
    const orden = await obtenerOrdenPendiente('proveedores', null);
    if (!orden) return { error: { message: 'No se pudo crear la orden de pago. No se guardó nada.' } };
    const { error } = await supabase.from('pagos').insert(filas.map(x => ({ ...x, orden_pago_id: orden.id, estado_pago: 'pendiente' })));
    if (!error) { await fetchPagos(); await fetchOrdenesPago(); }
    return { error };
  };

  const updatePago = async (id, pagoData, modificacion = null) => {
    // Si hay modificación de monto, guardar en la tabla modificaciones
    if (modificacion?.motivo) {
      const pagoOriginal = pagos.find(p => p.id === id);
      await supabase.from('modificaciones').insert([{
        tipo: 'pago',
        referencia_id: id,
        datos_originales: pagoOriginal,
        campo_modificado: 'monto',
        valor_anterior: modificacion.montoAnterior,
        valor_nuevo: pagoData.monto,
        motivo: modificacion.motivo,
        fecha_modificacion: new Date().toISOString()
      }]);
      await fetchModificaciones();
    }

    const { error } = await supabase.from('pagos').update(pagoData).eq('id', id);
    if (!error) {
      await fetchPagos();
      // Sincronizar estados de facturas tras editar pago
      await actualizarEstadosFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deletePago = async (id, motivo) => {
    // Buscar el pago para guardar sus datos
    const pago = pagos.find(p => p.id === id);
    if (!pago) return;

    // Guardar en anulaciones
    const { error: errorAnulacion } = await supabase.from('anulaciones').insert([{
      tipo: 'pago',
      datos_originales: pago,
      motivo: motivo
    }]);

    if (errorAnulacion) {
      alert('Error al registrar la anulación');
      return;
    }

    // Eliminar el pago
    const { error } = await supabase.from('pagos').delete().eq('id', id);
    if (!error) {
      await fetchPagos();
      await fetchAnulaciones();
      // Actualizar estados de facturas automáticamente
      await actualizarEstadosFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
  };

  // CRUD Ordenes de Pago
  // Busca la orden pendiente DIRECTO en la base (no en la pantalla, que puede estar vieja si
  // otra computadora confirmó la orden) y si no hay, crea una. Devuelve null si algo falla.
  const obtenerOrdenPendiente = async (tipo, metodoPago = null) => {
    let query = supabase
      .from('ordenes_pago')
      .select('*')
      .eq('estado', 'pendiente')
      .order('id', { ascending: false })
      .limit(1);
    query = tipo === 'proveedores'
      ? query.or('tipo.eq.proveedores,tipo.is.null')
      : query.eq('tipo', 'empleados').eq('metodo_pago', metodoPago);
    const { data, error } = await query;
    if (error) return null;
    if (data && data.length > 0) return data[0];
    return await createOrdenPago(tipo, metodoPago);
  };

  const createOrdenPago = async (tipo = 'proveedores', metodoPago = null) => {
    const ordenData = {
      fecha: hoyISO(),
      estado: 'pendiente',
      tipo: tipo
    };
    if (metodoPago) {
      ordenData.metodo_pago = metodoPago;
    }
    const { data, error } = await supabase
      .from('ordenes_pago')
      .insert([ordenData])
      .select();
    if (!error && data) {
      await fetchOrdenesPago();
      return data[0];
    }
    return null;
  };

  const confirmarOrdenPago = async (ordenId) => {
    // Marcar todos los pagos de la orden como confirmados
    const { error: errorPagos } = await supabase
      .from('pagos')
      .update({ estado_pago: 'confirmado' })
      .eq('orden_pago_id', ordenId);

    if (errorPagos) {
      alert('Error al confirmar los pagos');
      return;
    }

    // Marcar la orden como confirmada
    const { error } = await supabase
      .from('ordenes_pago')
      .update({ estado: 'confirmada' })
      .eq('id', ordenId);

    if (!error) {
      await fetchOrdenesPago();
      await fetchPagos();
      // Actualizar estados de facturas automáticamente
      await actualizarEstadosFacturas();
    }
  };

  // Confirmar un pago individual (para pagos que quedaron pendientes en órdenes confirmadas)
  const confirmarPagoIndividual = async (pagoId) => {
    const { error } = await supabase
      .from('pagos')
      .update({ estado_pago: 'confirmado' })
      .eq('id', pagoId);

    if (!error) {
      await fetchPagos();
      await actualizarEstadosFacturas();
    }
    return { error };
  };

  // Actualizar estados de facturas según sus saldos
  const actualizarEstadosFacturas = async () => {
    // Paginado para evitar el límite de 1000 de Supabase
    const { data: facturasDB } = await fetchAllPaginated('facturas');
    const { data: pagosDB } = await fetchAllPaginated('pagos');
    const { data: notasCreditoDB } = await fetchAllPaginated('notas_credito');

    // Si falló la lectura de CUALQUIERA de las tres tablas, no tocar nada: con pagos o NC vacíos
    // por un error de red, todas las facturas pagadas pasarían a "pendiente" en la base.
    if (!facturasDB || !pagosDB || !notasCreditoDB) {
      console.error('actualizarEstadosFacturas: falló la lectura de datos, no se cambia ningún estado');
      return;
    }

    // Calcular pagos por factura (matching por proveedor + número)
    const pagosMap = {};
    pagosDB.filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado').forEach(p => {
      facturasDB.forEach(f => {
        if (pagoEsDeFactura(p, f)) {
          pagosMap[f.id] = (pagosMap[f.id] || 0) + p.monto;
        }
      });
    });

    // Calcular NC por factura
    const ncMap = {};
    notasCreditoDB.filter(nc => nc.factura_id).forEach(nc => {
      ncMap[nc.factura_id] = (ncMap[nc.factura_id] || 0) + nc.monto;
    });

    // Actualizar cada factura según su saldo
    for (const f of facturasDB) {
      const pagado = pagosMap[f.id] || 0;
      const nc = ncMap[f.id] || 0;
      const saldo = redondear2(f.monto - pagado - nc);
      const nuevoEstado = saldo <= 0 ? 'pagada' : 'pendiente';

      if (f.estado !== nuevoEstado) {
        await supabase.from('facturas').update({ estado: nuevoEstado }).eq('id', f.id);
      }
    }

    await fetchFacturas();
  };

  const anularPagoDeOrden = async (pagoId) => {
    // Eliminar el pago pendiente de la orden (no va a anulaciones porque nunca se confirmó)
    const { error } = await supabase.from('pagos').delete().eq('id', pagoId);
    if (!error) {
      await fetchPagos();
    }
  };

  const anularOrdenPago = async (ordenId) => {
    // Eliminar todos los pagos pendientes de la orden
    const { error: errorPagos } = await supabase
      .from('pagos')
      .delete()
      .eq('orden_pago_id', ordenId)
      .eq('estado_pago', 'pendiente');

    if (errorPagos) {
      alert('Error al anular los pagos de la orden');
      return;
    }

    // Marcar la orden como anulada
    const { error } = await supabase
      .from('ordenes_pago')
      .update({ estado: 'anulada' })
      .eq('id', ordenId);

    if (!error) {
      await fetchOrdenesPago();
      await fetchPagos();
    }
  };

  // CRUD Notas de Crédito
  const createNotaCredito = async (nota) => {
    const { error } = await supabase.from('notas_credito').insert([nota]);
    if (!error) {
      await fetchNotasCredito();
      await actualizarEstadosFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const updateNotaCredito = async (id, nota) => {
    const { error } = await supabase.from('notas_credito').update(nota).eq('id', id);
    if (!error) {
      await fetchNotasCredito();
      await actualizarEstadosFacturas();
      setShowModal(null);
      setSelectedItem(null);
    }
    return { error };
  };

  const deleteNotaCredito = async (id) => {
    if (!confirm('¿Estás seguro de eliminar esta nota de crédito?')) return;
    const { error } = await supabase.from('notas_credito').delete().eq('id', id);
    if (!error) {
      await fetchNotasCredito();
      await actualizarEstadosFacturas();
    }
  };

  // Stats calculados
  const stats = useMemo(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const mesActual = hoy.getMonth();
    const anioActual = hoy.getFullYear();

    // Calcular pagos confirmados por factura para stats (matching por proveedor + número)
    const pagosConfirmadosPorFactura = {};
    pagos.filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado').forEach(p => {
      facturas.forEach(f => {
        if (pagoEsDeFactura(p, f)) {
          pagosConfirmadosPorFactura[f.id] = (pagosConfirmadosPorFactura[f.id] || 0) + p.monto;
        }
      });
    });

    // Calcular NC por factura para stats (usando notasCredito)
    const ncPorFacturaStats = {};
    notasCredito.filter(nc => nc.factura_id).forEach(nc => {
      ncPorFacturaStats[nc.factura_id] = (ncPorFacturaStats[nc.factura_id] || 0) + nc.monto;
    });

    // Calcular saldo de cada factura
    const getSaldo = (f) => {
      const pagado = pagosConfirmadosPorFactura[f.id] || 0;
      const nc = ncPorFacturaStats[f.id] || 0;
      return Math.max(0, f.monto - pagado - nc);
    };

    // Facturas pendientes (no vencidas y con saldo > 0)
    const facturasPendientes = facturas.filter(f => {
      if (f.estado === 'pagada' || f.tipo === 'NC') return false;
      const saldo = getSaldo(f);
      if (saldo <= 0) return false;
      const venc = new Date(f.vencimiento + 'T12:00:00');
      return venc >= hoy;
    });

    // Facturas vencidas (fecha pasada, no pagadas y con saldo > 0)
    const facturasVencidas = facturas.filter(f => {
      if (f.estado === 'pagada' || f.tipo === 'NC') return false;
      const saldo = getSaldo(f);
      if (saldo <= 0) return false;
      const venc = new Date(f.vencimiento + 'T12:00:00');
      return venc < hoy;
    });

    const totalPendiente = facturasPendientes.reduce((sum, f) => sum + getSaldo(f), 0);
    const totalVencido = facturasVencidas.reduce((sum, f) => sum + getSaldo(f), 0);

    // Sueldos pagados este mes (solo confirmados)
    const pagosSueldosMes = pagos.filter(p => {
      if (p.tipo !== 'sueldo' || p.estado_pago !== 'confirmado') return false;
      const fechaPago = new Date(p.fecha + 'T12:00:00');
      return fechaPago.getMonth() === mesActual && fechaPago.getFullYear() === anioActual;
    });
    const totalSueldosPagados = pagosSueldosMes.reduce((sum, p) => sum + p.monto, 0);

    // Solo contar pagos confirmados a proveedores
    const pagosProveedoresMes = pagos
      .filter(p => {
        if (p.estado_pago !== 'confirmado' || p.tipo !== 'factura') return false;
        const fechaPago = new Date(p.fecha + 'T12:00:00');
        return fechaPago.getMonth() === mesActual && fechaPago.getFullYear() === anioActual;
      });
    const totalPagadoProveedoresMes = pagosProveedoresMes.reduce((sum, p) => sum + p.monto, 0);
    const cantidadPagosProveedoresMes = pagosProveedoresMes.length;

    // Total de sueldos fijos
    // Solo empleados activos: los dados de baja no cobran sueldo
    const totalSueldosFijos = empleados.filter(e => e.activo !== false).reduce((sum, e) => sum + (e.sueldo || 0), 0);

    return {
      facturasPendientes: facturasPendientes.length,
      facturasVencidas: facturasVencidas.length,
      totalPendiente,
      totalVencido,
      totalSueldosPagados,
      totalSueldosFijos,
      totalPagadoProveedoresMes,
      cantidadPagosProveedoresMes,
      totalProveedores: proveedores.length,
      totalEmpleados: empleados.length
    };
  }, [facturas, empleados, pagos, proveedores, notasCredito]);

  // Calcular pagos por factura (pagos normales) - ANTES de usarlo en otros cálculos
  const pagosPorFactura = useMemo(() => {
    const pagosMap = {};
    pagos.filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado').forEach(p => {
      facturas.forEach(f => {
        if (pagoEsDeFactura(p, f)) {
          pagosMap[f.id] = (pagosMap[f.id] || 0) + p.monto;
        }
      });
    });
    return pagosMap;
  }, [pagos, facturas]);

  // Calcular NC por factura
  const ncPorFactura = useMemo(() => {
    const ncMap = {};
    notasCredito.filter(nc => nc.factura_id).forEach(nc => {
      ncMap[nc.factura_id] = (ncMap[nc.factura_id] || 0) + nc.monto;
    });
    return ncMap;
  }, [notasCredito]);

  // Calcular pagos PENDIENTES por factura (para mostrar estado "aprobar")
  const pagosPendientesPorFactura = useMemo(() => {
    const pagosMap = {};
    pagos.filter(p => p.tipo === 'factura' && p.estado_pago === 'pendiente').forEach(p => {
      facturas.forEach(f => {
        if (pagoEsDeFactura(p, f)) {
          pagosMap[f.id] = (pagosMap[f.id] || 0) + p.monto;
        }
      });
    });
    return pagosMap;
  }, [pagos, facturas]);

  // Helper para calcular saldo de una factura
  const getSaldoFactura = (f) => {
    const pagado = pagosPorFactura[f.id] || 0;
    const nc = ncPorFactura[f.id] || 0;
    return Math.max(0, f.monto - pagado - nc);
  };

  // Facturas próximas a vencer (7 días) con saldo > 0
  const facturasProximas = useMemo(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const en7dias = new Date();
    en7dias.setDate(hoy.getDate() + 7);

    return facturas
      .filter(f => (f.estado === 'pendiente' || f.estado === 'vencida') && f.tipo !== 'NC')
      .filter(f => {
        const saldo = getSaldoFactura(f);
        if (saldo <= 0) return false;
        const venc = new Date(f.vencimiento + 'T12:00:00');
        return venc >= hoy && venc <= en7dias;
      })
      .map(f => ({ ...f, saldo: getSaldoFactura(f) }))
      .sort((a, b) => new Date(a.vencimiento) - new Date(b.vencimiento));
  }, [facturas, pagosPorFactura, ncPorFactura]);

  // Facturas vencidas para el dashboard (con saldo > 0)
  const facturasVencidasDash = useMemo(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    return facturas
      .filter(f => (f.estado === 'pendiente' || f.estado === 'vencida') && f.tipo !== 'NC')
      .filter(f => {
        const saldo = getSaldoFactura(f);
        if (saldo <= 0) return false;
        const venc = new Date(f.vencimiento + 'T12:00:00');
        return venc < hoy;
      })
      .map(f => ({ ...f, saldo: getSaldoFactura(f) }))
      .sort((a, b) => new Date(a.vencimiento) - new Date(b.vencimiento));
  }, [facturas, pagosPorFactura, ncPorFactura]);

  // Compras del mes para el dashboard
  const comprasDelMes = useMemo(() => {
    return facturas.filter(f => {
      const fechaFactura = new Date(f.fecha + 'T12:00:00');
      const matchMes = filtroMesComprasDash === 'todos' || fechaFactura.getMonth() === parseInt(filtroMesComprasDash);
      const matchAnio = filtroAnioComprasDash === 'todos' || fechaFactura.getFullYear() === parseInt(filtroAnioComprasDash);
      return matchMes && matchAnio;
    });
  }, [facturas, filtroMesComprasDash, filtroAnioComprasDash]);

  // Datos para gráficos (filtrado por categoría de proveedor)
  const datosPorCategoria = useMemo(() => {
    const categorias = {};
    facturas
      .filter(f => {
        if (filtroCategoriaGrafico === 'todos') return true;
        const proveedor = proveedores.find(p => p.id === f.proveedor_id);
        return proveedor?.categoria === filtroCategoriaGrafico;
      })
      .forEach(f => {
        const prov = f.proveedor;
        categorias[prov] = (categorias[prov] || 0) + f.monto;
      });
    return Object.entries(categorias)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [facturas, proveedores, filtroCategoriaGrafico]);

  // Desde el Dashboard: ir a Facturas con un filtro de estado y sin otros filtros que lo recorten
  const irAFacturas = (estado) => {
    setSearchTerm(''); setFiltroProveedorFactura('todos'); setFiltroMesFactura('todos');
    setFiltroAnioFactura('todos'); setFiltroMesFechaFactura('todos'); setFiltroEstado(estado);
    setFacturaDetalleId(null); setActiveTab('facturas'); window.scrollTo(0, 0);
  };

  const abrirFacturaDesdeDashboard = (id) => { irAFacturas('todos'); setFacturaDetalleId(id); };

  // Cuentas por cobrar: saldo de las facturas de venta no cobradas (monto − cobros − NC de venta)
  // Cuentas por cobrar: igual que Cta. Corriente (facturado − NC − cobros de cada cliente),
  // así los dos números coinciden aunque un cobro no tenga factura asignada.
  // Para saber cuánto está vencido, lo cobrado de más o sin imputar se descuenta
  // de las facturas más viejas de ese cliente.
  const porCobrar = useMemo(() => {
    const hoy = hoyISO();
    const porCliente = {};
    const cli = (id) => (porCliente[id] ??= { facturas: [], credito: 0 });
    const cobradoFactura = {}, ncFactura = {};
    cobros.forEach(c => {
      const m = parseFloat(c.monto) || 0;
      if (c.factura_venta_id) cobradoFactura[c.factura_venta_id] = (cobradoFactura[c.factura_venta_id] || 0) + m;
      else cli(c.cliente_id).credito += m;
    });
    notasCreditoVenta.forEach(n => {
      const m = parseFloat(n.monto) || 0;
      if (n.factura_venta_id) ncFactura[n.factura_venta_id] = (ncFactura[n.factura_venta_id] || 0) + m;
      else cli(n.cliente_id).credito += m;
    });
    facturasVenta.forEach(f => {
      const saldo = (parseFloat(f.monto) || 0) - (cobradoFactura[f.id] || 0) - (ncFactura[f.id] || 0);
      if (saldo < 0) cli(f.cliente_id).credito += -saldo; // cobrada de más: queda a favor del cliente
      else if (saldo > 0) cli(f.cliente_id).facturas.push({ saldo, vencimiento: f.vencimiento || '' });
    });
    // Cobros que entraron sin decir a qué factura corresponden (a cuenta, pendientes de conciliar)
    const sinImputar = cobros.filter(c => !c.factura_venta_id).reduce((s, c) => s + (parseFloat(c.monto) || 0), 0);
    let total = 0, cantidad = 0, vencido = 0;
    Object.values(porCliente).forEach(({ facturas: fs, credito }) => {
      let resto = credito;
      fs.sort((a, b) => a.vencimiento.localeCompare(b.vencimiento)).forEach(x => {
        const aplicado = Math.min(resto, x.saldo);
        resto -= aplicado;
        const queda = redondear2(x.saldo - aplicado);
        if (queda <= 0.005) return;
        total += queda; cantidad++;
        if (x.vencimiento && x.vencimiento < hoy) vencido += queda;
      });
    });
    return { total: redondear2(total), cantidad, vencido: redondear2(vencido), sinImputar: redondear2(sinImputar) };
  }, [facturasVenta, cobros, notasCreditoVenta]);

  // Paleta sobria del diseño D: oxford, petróleo, bordó, mandarina, ciruela, gris
  const COLORS = ['#0f5499', '#0d7680', '#990f3d', '#b86b1c', '#6b4373', '#9c8e83'];

  // Calcular pagos por empleado (filtrado por mes) - usa referencia_id directamente
  const pagosPorEmpleado = useMemo(() => {
    const pagosMap = {};
    pagos
      .filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado')
      .filter(p => filtroMesEmpleadosTab === 'todos' || coincideMesAnio(p.fecha, filtroMesEmpleadosTab, filtroAnioEmpleadosTab))
      .forEach(p => {
        // Usar referencia_id directamente (más confiable que buscar por nombre)
        if (p.referencia_id) {
          pagosMap[p.referencia_id] = (pagosMap[p.referencia_id] || 0) + p.monto;
        }
      });
    return pagosMap;
  }, [pagos, filtroMesEmpleadosTab, filtroAnioEmpleadosTab]);

  // Avance del mes en curso: sueldo + anticipos pagados (confirmados) por empleado, contra su sueldo pactado
  const sueldoPagadoEsteMes = useMemo(() => {
    const hoy = new Date();
    const m = {};
    pagos
      .filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado' && coincideMesAnio(p.fecha, hoy.getMonth(), hoy.getFullYear()))
      .filter(p => cuentaParaSueldo(conceptoDePago(p.descripcion)))
      .forEach(p => { m[p.referencia_id] = (m[p.referencia_id] || 0) + (parseFloat(p.monto) || 0); });
    return m;
  }, [pagos]);

  // Total pagado a empleados en el mes seleccionado (suma directa de pagos confirmados)
  const totalPagadoEmpleadosMes = useMemo(() => {
    return pagos
      .filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado')
      .filter(p => filtroMesEmpleadosTab === 'todos' || coincideMesAnio(p.fecha, filtroMesEmpleadosTab, filtroAnioEmpleadosTab))
      .reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
  }, [pagos, filtroMesEmpleadosTab, filtroAnioEmpleadosTab]);

  // Combinar pagos confirmados y NC aplicadas para mostrar en sección Pagos
  const pagosYNC = useMemo(() => {
    const pagosConfirmados = pagos.filter(p => p.estado_pago === 'confirmado');
    const ncAplicadas = notasCredito
      .filter(nc => nc.factura_id) // Solo NC aplicadas a facturas
      .map(nc => {
        const factura = facturas.find(f => f.id === nc.factura_id);
        const proveedor = proveedores.find(p => p.id === nc.proveedor_id);
        return {
          id: `nc-${nc.id}`,
          tipo: 'nc',
          fecha: nc.fecha,
          descripcion: `NC ${nc.numero} - ${proveedor?.nombre || 'Proveedor'} - Fact. ${factura?.numero || ''}`,
          metodo: 'Nota de Crédito',
          monto: nc.monto
        };
      });
    return [...pagosConfirmados, ...ncAplicadas].sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
  }, [pagos, notasCredito, facturas, proveedores]);

  // Facturas filtradas con saldo calculado (incluye pagos + NC)
  // Factura con pagado, en orden, NC, saldo y estado visual (lo usan la lista y el panel de detalle)
  const enriquecerFactura = (f) => {
        const pagado = pagosPorFactura[f.id] || 0;
        const pendiente = pagosPendientesPorFactura[f.id] || 0;
        const nc = ncPorFactura[f.id] || 0;
        const saldo = f.monto - pagado - nc;
        // Determinar estado visual
        let estadoDisplay = f.estado;
        if (pendiente > 0) {
          // Tiene pagos pendientes de aprobar
          estadoDisplay = 'aprobar';
        } else if (f.estado === 'pendiente' && (pagado > 0 || nc > 0) && saldo > 0) {
          estadoDisplay = 'parcial';
        }
        return {
          ...f,
          pagado,
          pendiente,
          nc,
          totalPagado: pagado + nc,
          saldo,
          estadoDisplay
        };
  };

  const facturasFiltradas = useMemo(() => {
    return facturas
      .map(enriquecerFactura)
      .filter(f => {
        const matchSearch = f.proveedor.toLowerCase().includes(searchTerm.toLowerCase()) ||
                           f.numero.toLowerCase().includes(searchTerm.toLowerCase());
        // Calcular si vence esta semana (próximos 7 días) y no está pagada
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        const venc = new Date(f.vencimiento + 'T12:00:00');
        const diasHastaVenc = Math.ceil((venc - hoy) / (1000 * 60 * 60 * 24));
        const venceEstaSemana = diasHastaVenc >= 0 && diasHastaVenc <= 7 && f.estado !== 'pagada';
        // Para filtro de estado
        const estaVencida = venc < hoy && f.estado !== 'pagada' && f.saldo > 0;
        let matchEstado = false;
        if (filtroEstado === 'todos') {
          matchEstado = true;
        } else if (filtroEstado === 'aprobar') {
          matchEstado = f.estadoDisplay === 'aprobar';
        } else if (filtroEstado === 'parcial') {
          matchEstado = f.estadoDisplay === 'parcial';
        } else if (filtroEstado === 'vence_semana') {
          matchEstado = venceEstaSemana;
        } else if (filtroEstado === 'vencida') {
          matchEstado = estaVencida;
        } else if (filtroEstado === 'con_saldo') {
          // Todo lo que se debe (pendientes + vencidas): lo que suma "Total deuda"
          matchEstado = f.estado !== 'pagada' && f.saldo > 0.005;
        } else if (filtroEstado === 'pendiente') {
          // Pendientes que NO están vencidas
          matchEstado = f.estado === 'pendiente' && !estaVencida && f.saldo > 0;
        } else {
          matchEstado = f.estado === filtroEstado;
        }
        const matchProveedor = filtroProveedorFactura === 'todos' || f.proveedor_id === parseInt(filtroProveedorFactura);
        // Usar vencimiento para filtrar por mes/año (no fecha de confección)
        const fechaVencimiento = new Date(f.vencimiento + 'T12:00:00');
        const matchAnio = filtroAnioFactura === 'todos' || fechaVencimiento.getFullYear() === parseInt(filtroAnioFactura);

        // Filtro por mes con opciones especiales (usa 'hoy' ya declarada arriba)
        let matchMes = true;
        if (filtroMesFactura === 'hoy') {
          const fechaSinHora = new Date(fechaVencimiento);
          fechaSinHora.setHours(0, 0, 0, 0);
          matchMes = fechaSinHora.getTime() === hoy.getTime();
        } else if (filtroMesFactura === 'ayer') {
          const ayer = new Date(hoy);
          ayer.setDate(ayer.getDate() - 1);
          const fechaSinHora = new Date(fechaVencimiento);
          fechaSinHora.setHours(0, 0, 0, 0);
          matchMes = fechaSinHora.getTime() === ayer.getTime();
        } else if (filtroMesFactura === 'semana') {
          // Esta semana calendario (lunes a domingo)
          const diaSemana = hoy.getDay(); // 0=domingo, 1=lunes...
          const diasDesdeIunes = diaSemana === 0 ? 6 : diaSemana - 1;
          const inicioSemana = new Date(hoy);
          inicioSemana.setDate(hoy.getDate() - diasDesdeIunes);
          inicioSemana.setHours(0, 0, 0, 0);
          const finSemana = new Date(inicioSemana);
          finSemana.setDate(inicioSemana.getDate() + 6);
          finSemana.setHours(23, 59, 59, 999);
          const fechaSinHora = new Date(fechaVencimiento);
          fechaSinHora.setHours(12, 0, 0, 0);
          matchMes = fechaSinHora >= inicioSemana && fechaSinHora <= finSemana;
        } else if (filtroMesFactura === '2semanas') {
          // Esta semana y la próxima (lunes a domingo x2)
          const diaSemana = hoy.getDay();
          const diasDesdeIunes = diaSemana === 0 ? 6 : diaSemana - 1;
          const inicioSemana = new Date(hoy);
          inicioSemana.setDate(hoy.getDate() - diasDesdeIunes);
          inicioSemana.setHours(0, 0, 0, 0);
          const finDosSemanas = new Date(inicioSemana);
          finDosSemanas.setDate(inicioSemana.getDate() + 13); // 2 semanas = 14 días - 1
          finDosSemanas.setHours(23, 59, 59, 999);
          const fechaSinHora = new Date(fechaVencimiento);
          fechaSinHora.setHours(12, 0, 0, 0);
          matchMes = fechaSinHora >= inicioSemana && fechaSinHora <= finDosSemanas;
        } else if (filtroMesFactura === 'proximos7') {
          const en7dias = new Date(hoy);
          en7dias.setDate(en7dias.getDate() + 7);
          matchMes = fechaVencimiento >= hoy && fechaVencimiento <= en7dias;
        } else if (filtroMesFactura !== 'todos') {
          matchMes = fechaVencimiento.getMonth() === parseInt(filtroMesFactura);
        }

        // Filtro por fecha de factura (fecha de confección, no vencimiento)
        let matchFechaFactura = true;
        if (filtroMesFechaFactura === 'semana') {
          const fechaFactura = new Date(f.fecha + 'T12:00:00');
          const diaSemana = hoy.getDay();
          const diasDesdeIunes = diaSemana === 0 ? 6 : diaSemana - 1;
          const inicioSemana = new Date(hoy);
          inicioSemana.setDate(hoy.getDate() - diasDesdeIunes);
          inicioSemana.setHours(0, 0, 0, 0);
          const finSemana = new Date(inicioSemana);
          finSemana.setDate(inicioSemana.getDate() + 6);
          finSemana.setHours(23, 59, 59, 999);
          matchFechaFactura = fechaFactura >= inicioSemana && fechaFactura <= finSemana;
        } else if (filtroMesFechaFactura === '2semanas') {
          const fechaFactura = new Date(f.fecha + 'T12:00:00');
          const diaSemana = hoy.getDay();
          const diasDesdeIunes = diaSemana === 0 ? 6 : diaSemana - 1;
          const inicioSemana = new Date(hoy);
          inicioSemana.setDate(hoy.getDate() - diasDesdeIunes);
          inicioSemana.setHours(0, 0, 0, 0);
          const finDosSemanas = new Date(inicioSemana);
          finDosSemanas.setDate(inicioSemana.getDate() + 13);
          finDosSemanas.setHours(23, 59, 59, 999);
          matchFechaFactura = fechaFactura >= inicioSemana && fechaFactura <= finDosSemanas;
        } else if (filtroMesFechaFactura !== 'todos') {
          const fechaFactura = new Date(f.fecha + 'T12:00:00');
          matchFechaFactura = fechaFactura.getMonth() === parseInt(filtroMesFechaFactura);
        }

        return matchSearch && matchEstado && matchProveedor && matchAnio && matchMes && matchFechaFactura;
      })
      // Lo último cargado arriba (el id crece con cada alta, también las que llegan de Gajo)
      .sort((a, b) => b.id - a.id);
  }, [facturas, searchTerm, filtroEstado, filtroProveedorFactura, filtroAnioFactura, filtroMesFactura, filtroMesFechaFactura, pagosPorFactura, pagosPendientesPorFactura, ncPorFactura]);

  const getDiasVencimiento = (vencimiento) => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const venc = new Date(vencimiento + 'T12:00:00');
    const diff = Math.ceil((venc - hoy) / (1000 * 60 * 60 * 24));
    
    if (diff < 0) return { texto: `Vencida hace ${Math.abs(diff)} días`, clase: 'text-red-600' };
    if (diff === 0) return { texto: 'Vence hoy', clase: 'text-red-600' };
    if (diff === 1) return { texto: 'Vence mañana', clase: 'text-slate-700 font-medium' };
    if (diff <= 7) return { texto: `Vence en ${diff} días`, clase: 'text-slate-700 font-medium' };
    return { texto: `Vence en ${diff} días`, clase: 'text-slate-400' };
  };

  function handleLogout() {
    // scope local: cierra la sesión de ESTE navegador (la del celular sigue)
    if (!demoMode) supabase.auth.signOut({ scope: 'local' });
    setSesion(null);
    setPerfil(undefined);
    // Limpiar datos para que no se muestren datos viejos al re-loguearse
    setProveedores([]);
    setFacturas([]);
    setEmpleados([]);
    setPagos([]);
    setNotasCredito([]);
    setAnulaciones([]);
    setModificaciones([]);
    setOrdenesPago([]);
    setClientes([]);
    setFacturasVenta([]);
    setCobros([]);
    setNotasCreditoVenta([]);
    setLoading(true);
  };

  // ---- Puertas de entrada ----
  if (sesion === undefined || (sesion && perfil === undefined && !debeElegirClave)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
      </div>
    );
  }
  if (!sesion) return <LoginScreen />;
  if (debeElegirClave) {
    return (
      <ElegirClave
        email={sesion.user?.email}
        onListo={() => {
          setDebeElegirClave(false);
          // Limpiar ?bienvenida=1 de la dirección
          window.history.replaceState(null, '', window.location.pathname);
        }}
      />
    );
  }
  if (!perfil) {
    return <SinAcceso email={sesion.user?.email} onSalir={handleLogout}
      motivo="Tu usuario todavía no tiene permisos en Administración Tero. Pedíselos a Francisco." />;
  }
  if (perfil.activo === false) {
    return <SinAcceso email={sesion.user?.email} onSalir={handleLogout}
      motivo="Tu usuario está dado de baja." />;
  }

  return (
    <div className={`min-h-screen${esSoloConsulta ? ' solo-consulta' : ''}`}>
      {/* Banner Modo Demo */}
      {demoMode && (
        <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white text-center py-2 text-sm font-medium">
          <span className="inline-flex items-center gap-2">
            <span className="animate-pulse">●</span>
            Modo Demo - Los datos mostrados son ficticios
            <span className="animate-pulse">●</span>
          </span>
        </div>
      )}
      {/* Banner Modo Prueba: datos reales, sin guardar */}
      {MODO_PRUEBA && (
        <div className="bg-slate-800 text-white text-center py-2 text-sm font-medium">
          Modo prueba · Datos reales · No se guarda ningún cambio
        </div>
      )}
      {/* Encabezado tipo diario (diseño D): título con serifa centrado, fecha y versión */}
      <header className="bg-papel border-b border-slate-200" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-2 relative">
          <div className="text-center">
            <h1 className="font-serif text-2xl sm:text-4xl font-semibold text-slate-800 leading-tight">
              Administración Tero
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              <span>{(() => { const t = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); })()}</span>
              <span className="mx-1.5">·</span>Gestión financiera
              <span className="mx-1.5">·</span>
              <button
                type="button"
                onClick={() => setChangelogOpen(true)}
                className="inline-flex items-center gap-1 mono hover:text-slate-800 transition-colors"
                title="Ver novedades"
              >
                {APP_VERSION} ({APP_FECHA})
                <History className="w-3 h-3" />
              </button>
            </p>
          </div>
          <div className="absolute right-4 sm:right-6 top-4 flex items-center gap-2 sm:gap-3">
            <div className="hidden md:block text-right leading-tight">
              <div className="text-sm text-slate-700">{perfil.nombre || sesion.user?.email}</div>
              <div className="text-xs text-slate-500">{nombreRol(perfil.rol)}{esSoloConsulta ? ' · solo consulta' : ''}</div>
            </div>
            <button onClick={handleLogout} className="p-2 text-slate-500 hover:text-red-500 transition-colors" title="Cerrar sesión">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Secciones: fila de texto con línea gruesa de tinta debajo, como un diario */}
      <nav className="sticky top-0 z-40 bg-papel border-b-4 border-slate-800">
        <div className="max-w-7xl mx-auto px-2 sm:px-6 flex sm:justify-center gap-0.5 sm:gap-2 overflow-x-auto">
          {[
            { id: 'dashboard', label: 'Dashboard' },
            { id: 'ingresos', label: 'Ingresos' },
            { id: 'facturas', label: 'Facturas' },
            { id: 'proveedores', label: 'Proveedores' },
            { id: 'pago-proveedores', label: 'Pago prov.' },
            { id: 'ordenes-pago', label: 'Órdenes' },
            { id: 'notas-credito', label: 'NC' },
            { id: 'empleados', label: 'Empleados' },
            { id: 'pago-empleados', label: 'Pago emp.' },
            { id: 'pagos', label: 'Pagos' },
            { id: 'informes', label: 'Informes' },
            { id: 'usuarios', label: 'Usuarios' },
          ].filter(tab => (tab.id === 'usuarios' ? esSuperadmin && !demoMode : seccionesPermitidas.includes(tab.id))).map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-2.5 transition-colors text-sm whitespace-nowrap ${
                tabVisible === tab.id ? 'tab-active' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>
      <div className="h-4" />

      <main className="max-w-7xl mx-auto px-2 sm:px-6 pb-12">
        {/* Rol control: aviso fijo de solo consulta */}
        {esSoloConsulta && (
          <div className="mb-3 px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-sm">
            Tu usuario es de <b>solo consulta</b>: podés ver e imprimir, pero no cargar ni modificar datos.
          </div>
        )}
        {!tabVisible && (
          <div className="glass rounded-2xl p-8 text-center text-slate-500">Tu usuario no tiene secciones habilitadas. Pedíselas a Francisco.</div>
        )}
        {/* Usuarios (solo super admin) */}
        {tabVisible === 'usuarios' && esSuperadmin && <SeccionUsuarios />}

        {/* Dashboard */}
        {tabVisible === 'dashboard' && (
          <div className="space-y-6">
            {/* Stats Cards */}
            <div className="franja-indicadores grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
              <div className="stat-card glass rounded-2xl p-4 sm:p-5 glow cursor-pointer" onClick={() => irAFacturas('con_saldo')} title="Ver facturas con saldo">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-slate-400 text-xs sm:text-sm mb-1">Total Deuda</p>
                    <p className="text-lg sm:text-2xl font-bold mono text-blue-400">{formatCurrency(stats.totalPendiente + stats.totalVencido, false)}</p>
                    <p className="text-xs text-slate-500 mt-1">{stats.facturasPendientes + stats.facturasVencidas} facturas</p>
                  </div>
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
                    <DollarSign className="w-5 h-5" />
                  </div>
                </div>
              </div>

              <div className="stat-card glass rounded-2xl p-4 sm:p-5 glow cursor-pointer" onClick={() => irAFacturas('vence_semana')} title="Ver las que vencen esta semana">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-slate-400 text-xs sm:text-sm mb-1">A pagar 7 días</p>
                    <p className="text-lg sm:text-2xl font-bold mono text-amber-400">{formatCurrency(facturasProximas.reduce((sum, f) => sum + f.saldo, 0), false)}</p>
                    <p className="text-xs text-slate-500 mt-1">{facturasProximas.length} facturas</p>
                  </div>
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
                    <Clock className="w-5 h-5" />
                  </div>
                </div>
              </div>

              <div className="stat-card glass rounded-2xl p-4 sm:p-5 glow cursor-pointer" onClick={() => irAFacturas('vencida')} title="Ver facturas vencidas">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-slate-400 text-xs sm:text-sm mb-1">Vencidas</p>
                    <p className="text-lg sm:text-2xl font-bold mono text-red-400">{formatCurrency(stats.totalVencido, false)}</p>
                    <p className="text-xs text-slate-500 mt-1">{stats.facturasVencidas} facturas</p>
                  </div>
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                </div>
              </div>
              <div className="stat-card glass rounded-2xl p-4 sm:p-5 glow cursor-pointer" onClick={() => { setActiveTab('ingresos'); setSubTabIngresos('cta-cte'); }} title="Ver cuenta corriente de clientes">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-slate-400 text-xs sm:text-sm mb-1">Por cobrar</p>
                    <p className="text-lg sm:text-2xl font-bold mono text-emerald-600">{formatCurrency(porCobrar.total, false)}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {porCobrar.cantidad} facturas{porCobrar.vencido > 0 && <> · <span className="text-red-500">{formatCurrency(porCobrar.vencido, false)} vencido</span></>}
                    </p>
                    {porCobrar.sinImputar > 0.005 && (
                      <p className="text-xs text-slate-500" title="Cobros que entraron sin factura asignada: ya están descontados del saldo, falta saber a qué factura corresponden">
                        {formatCurrency(porCobrar.sinImputar, false)} a cuenta, sin imputar
                      </p>
                    )}
                  </div>
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </div>

            {/* Dos columnas tipo diario: a la izquierda lo urgente (vencimientos, pagos), a la derecha el mes */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0">
              <div className="columna-diario lg:col-span-7 space-y-6 lg:pr-6">
                {/* Alertas de Vencimientos */}
                <div className="space-y-6">
                  {/* Facturas Vencidas */}
                  <div className="glass rounded-2xl p-4 glow border-l-4 border-red-400">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-red-400" />
                        Facturas Vencidas
                        {facturasVencidasDash.length > 0 && (
                          <span className="px-1.5 py-0.5 bg-red-100 text-red-600 rounded-full text-[10px] font-medium">
                            {facturasVencidasDash.length}
                          </span>
                        )}
                      </h3>
                      {facturasVencidasDash.length > 0 && (
                        <p className="text-sm font-bold text-red-600 mono">
                          {formatCurrency(facturasVencidasDash.reduce((sum, f) => sum + f.saldo, 0))}
                        </p>
                      )}
                    </div>
                    {facturasVencidasDash.length === 0 ? (
                      <p className="text-slate-400 text-xs">No hay facturas vencidas</p>
                    ) : (
                      <div className="space-y-1.5 max-h-52 overflow-y-auto">
                        {facturasVencidasDash.map(f => {
                          const dias = getDiasVencimiento(f.vencimiento);
                          return (
                            <div key={f.id} onClick={() => abrirFacturaDesdeDashboard(f.id)} title="Ver detalle" className="flex items-center justify-between p-2 rounded-lg cursor-pointer">
                              <div>
                                <p className="font-medium text-xs">{f.proveedor}</p>
                                <p className="text-[10px] text-slate-400">{f.numero}</p>
                              </div>
                              <div className="text-right">
                                <p className="font-semibold mono text-xs text-red-600">{formatCurrency(f.saldo)}</p>
                                <p className={`text-[10px] ${dias.clase}`}>{dias.texto}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Próximos vencimientos (7 días) */}
                  <div className="glass rounded-2xl p-4 glow border-l-4 border-amber-400">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold flex items-center gap-2">
                        <Clock className="w-4 h-4 text-amber-400" />
                        Vencen en 7 días
                        {facturasProximas.length > 0 && (
                          <span className="px-1.5 py-0.5 bg-amber-100 text-amber-600 rounded-full text-[10px] font-medium">
                            {facturasProximas.length}
                          </span>
                        )}
                      </h3>
                      {facturasProximas.length > 0 && (
                        <p className="text-sm font-bold text-amber-600 mono">
                          {formatCurrency(facturasProximas.reduce((sum, f) => sum + f.saldo, 0))}
                        </p>
                      )}
                    </div>
                    {facturasProximas.length === 0 ? (
                      <p className="text-slate-400 text-xs">No hay facturas por vencer en los próximos 7 días</p>
                    ) : (
                      <div className="space-y-1.5 max-h-52 overflow-y-auto">
                        {facturasProximas.map(f => {
                          const dias = getDiasVencimiento(f.vencimiento);
                          return (
                            <div key={f.id} onClick={() => abrirFacturaDesdeDashboard(f.id)} title="Ver detalle" className="flex items-center justify-between p-2 rounded-lg cursor-pointer">
                              <div>
                                <p className="font-medium text-xs">{f.proveedor}</p>
                                <p className="text-[10px] text-slate-400">{f.numero}</p>
                              </div>
                              <div className="text-right">
                                <p className="font-semibold mono text-xs">{formatCurrency(f.saldo)}</p>
                                <p className={`text-[10px] ${dias.clase}`}>{dias.texto}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Resultado del último mes cerrado (ventas de Gajo − gastos). Solo para quien ve Informes */}
                {seccionesPermitidas.includes('informes') && (
                  <ResultadoResumen facturas={facturas} notasCredito={notasCredito} pagos={pagos} proveedores={proveedores} formatCurrency={formatCurrency}
                    onVerDetalle={(mes) => { setMesInicialResultado(mes); setActiveTab('informes'); setInformeActivo('gastos-tipo'); window.scrollTo(0, 0); }} />
                )}

                {/* Pagos por semana: para comparar la semana con la anterior y con el promedio */}
                <div className="glass rounded-2xl p-4 glow">
                  <div className="flex items-baseline justify-between mb-3">
                    <h3 className="text-sm font-semibold">Pagos por semana</h3>
                    <span className="text-[11px] text-slate-500">confirmados · lunes a domingo</span>
                  </div>
                  <PagosSemanales pagos={pagos} formatCurrency={formatCurrency} />
                </div>

                {/* Últimos pagos: misma lista que Vencidas, para que se lea igual */}
                <div className="glass rounded-2xl p-4 glow">
                  <div className="flex items-baseline justify-between mb-3">
                    <h3 className="text-sm font-semibold">Últimos pagos</h3>
                    <button onClick={() => { setActiveTab('pagos'); window.scrollTo(0, 0); }} className="text-[11px] text-blue-600 hover:underline">Ver todos →</button>
                  </div>
                  {(() => {
                    const ultimos = pagos.filter(p => p.estado_pago === 'confirmado').slice().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.id - a.id)).slice(0, 8);
                    if (!ultimos.length) return <p className="text-slate-400 text-xs">Sin pagos confirmados</p>;
                    return (
                      <div className="space-y-1.5">
                        {ultimos.map(p => (
                          <div key={p.id} className="flex items-center justify-between gap-3 p-2 bg-slate-50 rounded-lg">
                            <div className="min-w-0">
                              <p className="font-medium text-xs truncate">{p.descripcion || '—'}</p>
                              <p className="text-[10px] text-slate-400">{formatDate(p.fecha)} · {p.metodo || '—'}</p>
                            </div>
                            <p className="font-semibold mono text-xs text-slate-800 shrink-0">{formatCurrency(p.monto)}</p>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
              <div className="columna-diario lg:col-span-5 space-y-6 lg:pl-6 lg:border-l border-slate-200">
                {/* Compras del Mes */}
                <div className="glass rounded-2xl p-4 glow">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      <FileText className="w-5 h-5 text-blue-500" />
                      Compras del Mes
                    </h3>
                    <div className="flex items-center gap-2">
                      <select
                        value={filtroMesComprasDash}
                        onChange={(e) => setFiltroMesComprasDash(e.target.value)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                      >
                        {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                      </select>
                      <select
                        value={filtroAnioComprasDash}
                        onChange={(e) => setFiltroAnioComprasDash(e.target.value)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                      >
                        {[...new Set(facturas.map(f => new Date(f.fecha + 'T12:00:00').getFullYear()))].sort((a, b) => b - a).map(a => (
                          <option key={a} value={a}>{a}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {(() => {
                    const totalCompras = comprasDelMes.reduce((sum, f) => sum + f.monto, 0);
                    // Pagos a proveedores hechos en el mismo mes/año seleccionado
                    const pagosDelMes = pagos.filter(p => {
                      if (p.estado_pago !== 'confirmado' || p.tipo !== 'factura') return false;
                      const fechaPago = new Date(p.fecha + 'T12:00:00');
                      return fechaPago.getMonth() === parseInt(filtroMesComprasDash) &&
                             fechaPago.getFullYear() === parseInt(filtroAnioComprasDash);
                    });
                    const totalPagadoMes = pagosDelMes.reduce((sum, p) => sum + p.monto, 0);
                    // Saldo pendiente actual de las facturas de ese mes
                    const saldoPendienteCompras = comprasDelMes.reduce((sum, f) => {
                      const pagado = pagosPorFactura[f.id] || 0;
                      const nc = ncPorFactura[f.id] || 0;
                      const saldo = f.monto - pagado - nc;
                      return sum + (saldo > 0 ? saldo : 0);
                    }, 0);
                    return (
                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <div className="bg-blue-50 rounded-xl p-3">
                          <p className="text-xs text-slate-500">Compras del Mes</p>
                          <p className="text-lg font-bold text-blue-600 mono">{formatCurrency(totalCompras, false)}</p>
                          <p className="text-xs text-slate-400">{comprasDelMes.length} facturas</p>
                        </div>
                        <div className="bg-emerald-50 rounded-xl p-3">
                          <p className="text-xs text-slate-500">Pago Proveedores</p>
                          <p className="text-lg font-bold text-emerald-600 mono">{formatCurrency(totalPagadoMes, false)}</p>
                          <p className="text-xs text-slate-400">{pagosDelMes.length} pagos</p>
                        </div>
                        <div className="bg-amber-50 rounded-xl p-3">
                          <p className="text-xs text-slate-500">Saldo Pendiente</p>
                          <p className="text-lg font-bold text-amber-600 mono">{formatCurrency(saldoPendienteCompras, false)}</p>
                          <p className="text-xs text-slate-400">de compras del mes</p>
                        </div>
                        <div className="bg-purple-50 rounded-xl p-3">
                          <p className="text-xs text-slate-500">Proveedores</p>
                          <p className="text-lg font-bold text-purple-600">{new Set(comprasDelMes.map(f => f.proveedor_id)).size}</p>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Sueldos y Eventos en grid */}
                <div className="space-y-6">
                  {/* Sueldos del Mes */}
                  <div className="glass rounded-2xl p-4 glow">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                      <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Users className="w-5 h-5 text-emerald-500" />
                        Sueldos del Mes
                      </h3>
                      <div className="flex items-center gap-2">
                        <select
                          value={filtroMesSueldosDash}
                          onChange={(e) => setFiltroMesSueldosDash(e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-emerald-500/50 text-xs"
                        >
                          {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                        </select>
                        <select
                          value={filtroAnioSueldosDash}
                          onChange={(e) => setFiltroAnioSueldosDash(e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-emerald-500/50 text-xs"
                        >
                          {aniosHastaHoy().map(a => (
                            <option key={a} value={a}>{a}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {(() => {
                      const sueldosDelMes = pagos.filter(p => {
                        if (p.tipo !== 'sueldo' || p.estado_pago !== 'confirmado') return false;
                        const fechaPago = new Date(p.fecha + 'T12:00:00');
                        return fechaPago.getMonth() === parseInt(filtroMesSueldosDash) &&
                               fechaPago.getFullYear() === parseInt(filtroAnioSueldosDash);
                      });
                      const totalSueldos = sueldosDelMes.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
                      const empleadosPagados = new Set(sueldosDelMes.map(p => p.referencia_id)).size;
                      return (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="bg-emerald-50 rounded-xl p-3">
                            <p className="text-xs text-slate-500">Total Pagado</p>
                            <p className="text-lg font-bold text-emerald-600 mono">{formatCurrency(totalSueldos, false)}</p>
                            <p className="text-xs text-slate-400">{sueldosDelMes.length} pagos</p>
                          </div>
                          <div className="bg-blue-50 rounded-xl p-3">
                            <p className="text-xs text-slate-500">Empleados</p>
                            <p className="text-lg font-bold text-blue-600">{empleadosPagados}</p>
                            <p className="text-xs text-slate-400">con pagos</p>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Eventos del Mes */}
                  <div className="glass rounded-2xl p-4 glow">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                      <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Calendar className="w-5 h-5 text-purple-500" />
                        Eventos del Mes
                      </h3>
                      <div className="flex items-center gap-2">
                        <select
                          value={filtroMesEventosDash}
                          onChange={(e) => setFiltroMesEventosDash(e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-purple-500/50 text-xs"
                        >
                          {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                        </select>
                        <select
                          value={filtroAnioEventosDash}
                          onChange={(e) => setFiltroAnioEventosDash(e.target.value)}
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-purple-500/50 text-xs"
                        >
                          {aniosHastaHoy().map(a => (
                            <option key={a} value={a}>{a}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {(() => {
                      const eventosDelMes = pagos.filter(p => {
                        if (p.tipo !== 'sueldo' || p.estado_pago !== 'confirmado') return false;
                        if (!p.descripcion || !p.descripcion.startsWith('Evento Completo')) return false;
                        const fechaPago = new Date(p.fecha + 'T12:00:00');
                        return fechaPago.getMonth() === parseInt(filtroMesEventosDash) &&
                               fechaPago.getFullYear() === parseInt(filtroAnioEventosDash);
                      });
                      const totalEventos = eventosDelMes.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
                      const cantidadEmpleados = new Set(eventosDelMes.map(p => p.referencia_id)).size;
                      return (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="bg-purple-50 rounded-xl p-3">
                            <p className="text-xs text-slate-500">Total Pagado</p>
                            <p className="text-lg font-bold text-purple-600 mono">{formatCurrency(totalEventos, false)}</p>
                          </div>
                          <div className="bg-indigo-50 rounded-xl p-3">
                            <p className="text-xs text-slate-500">Empleados</p>
                            <p className="text-lg font-bold text-indigo-600">{cantidadEmpleados}</p>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Gráfico por proveedor */}
                <div className="glass rounded-2xl p-5 glow">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      <Building2 className="w-5 h-5 text-blue-500" />
                      Gastos por Proveedor
                    </h3>
                    <select
                      value={filtroCategoriaGrafico}
                      onChange={(e) => setFiltroCategoriaGrafico(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                    >
                      <option value="todos">Todas las categorías</option>
                      {CATEGORIAS_PROVEEDOR.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </div>
                  {datosPorCategoria.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4">
                      <ResponsiveContainer width="100%" height={200}>
                        <PieChart>
                          <Pie
                            data={datosPorCategoria.slice(0, 6)}
                            cx="50%"
                            cy="50%"
                            outerRadius={70}
                            dataKey="value"
                            label={({ name, percent }) => `${(percent * 100).toFixed(0)}%`}
                            labelLine={false}
                          >
                            {datosPorCategoria.slice(0, 6).map((entry, index) => (
                              <Cell key={index} fill={COLORS[index % COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {datosPorCategoria.map((item, index) => (
                          <div key={item.name} className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                            <div className="flex items-center gap-2">
                              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                              <span className="text-sm font-medium truncate max-w-32">{item.name}</span>
                            </div>
                            <span className="text-sm font-semibold mono">{formatCurrency(item.value)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-400 text-sm text-center py-8">No hay datos para mostrar</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* INGRESOS */}
        {tabVisible === 'ingresos' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <h2 className="text-lg font-bold">Ingresos</h2>
            </div>

            {/* Solapas Facturas / NC / Cobros / Clientes / Cta Cte */}
            <div className="flex gap-2 border-b border-slate-200 overflow-x-auto">
              <button
                onClick={() => setSubTabIngresos('facturas')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  subTabIngresos === 'facturas'
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Facturas
              </button>
              <button
                onClick={() => setSubTabIngresos('nc')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  subTabIngresos === 'nc'
                    ? 'border-red-500 text-red-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                NC
              </button>
              <button
                onClick={() => setSubTabIngresos('cobros')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  subTabIngresos === 'cobros'
                    ? 'border-emerald-500 text-emerald-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Cobros
              </button>
              <button
                onClick={() => setSubTabIngresos('clientes')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  subTabIngresos === 'clientes'
                    ? 'border-purple-500 text-purple-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Clientes
              </button>
              <button
                onClick={() => setSubTabIngresos('cta-cte')}
                className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  subTabIngresos === 'cta-cte'
                    ? 'border-amber-500 text-amber-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Cta. Corriente
              </button>
            </div>

            {/* Subtab: Facturas de Venta */}
            {subTabIngresos === 'facturas' && (() => {
              // Filtrar facturas de venta
              const facturasVentaFiltradas = facturasVenta.filter(f => {
                const matchCliente = filtroClienteFacturaVenta === 'todos' || parseInt(f.cliente_id) === parseInt(filtroClienteFacturaVenta);
                const matchEstado = filtroEstadoFacturaVenta === 'todos' || f.estado === filtroEstadoFacturaVenta;
                const fechaFactura = new Date(f.fecha + 'T12:00:00');
                const hoy = new Date();
                hoy.setHours(0, 0, 0, 0);
                let matchMes = true;
                if (filtroMesFacturaVenta === 'hoy') {
                  const fechaSinHora = new Date(fechaFactura);
                  fechaSinHora.setHours(0, 0, 0, 0);
                  matchMes = fechaSinHora.getTime() === hoy.getTime();
                } else if (filtroMesFacturaVenta === 'ayer') {
                  const ayer = new Date(hoy);
                  ayer.setDate(ayer.getDate() - 1);
                  const fechaSinHora = new Date(fechaFactura);
                  fechaSinHora.setHours(0, 0, 0, 0);
                  matchMes = fechaSinHora.getTime() === ayer.getTime();
                } else if (filtroMesFacturaVenta === 'ultimos7') {
                  const hace7dias = new Date(hoy);
                  hace7dias.setDate(hace7dias.getDate() - 7);
                  matchMes = fechaFactura >= hace7dias;
                } else if (filtroMesFacturaVenta !== 'todos') {
                  matchMes = coincideMesAnio(f.fecha, filtroMesFacturaVenta, filtroAnioFacturaVenta);
                }
                return matchCliente && matchMes && matchEstado;
              });

              return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filtroClienteFacturaVenta}
                    onChange={(e) => setFiltroClienteFacturaVenta(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs"
                  >
                    <option value="todos">Todos</option>
                    {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                  <select
                    value={filtroMesFacturaVenta}
                    onChange={(e) => setFiltroMesFacturaVenta(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs"
                  >
                    <option value="todos">Todos</option>
                    <option value="hoy">Hoy</option>
                    <option value="ayer">Ayer</option>
                    <option value="ultimos7">Últ. 7 días</option>
                    {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                  </select>
                  {!['todos', 'hoy', 'ayer', 'ultimos7'].includes(filtroMesFacturaVenta) && (
                    <SelectorAnio value={filtroAnioFacturaVenta} onChange={setFiltroAnioFacturaVenta} className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs" />
                  )}
                  <select
                    value={filtroEstadoFacturaVenta}
                    onChange={(e) => setFiltroEstadoFacturaVenta(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs"
                  >
                    <option value="todos">Todos</option>
                    <option value="pendiente">Pendiente</option>
                    <option value="cobrada">Cobrada</option>
                    <option value="vencida">Vencida</option>
                  </select>
                  <div className="flex items-center gap-2 ml-2">
                    {(() => {
                      const totalFacturado = facturasVentaFiltradas.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                      const idsFacturasFiltradas = facturasVentaFiltradas.map(f => parseInt(f.id));
                      const clientesFiltrados = filtroClienteFacturaVenta !== 'todos'
                        ? [parseInt(filtroClienteFacturaVenta)]
                        : [...new Set(facturasVentaFiltradas.map(f => parseInt(f.cliente_id)))];
                      const totalNC = notasCreditoVenta
                        .filter(nc => idsFacturasFiltradas.includes(parseInt(nc.factura_venta_id)) ||
                          (filtroClienteFacturaVenta !== 'todos' && parseInt(nc.cliente_id) === parseInt(filtroClienteFacturaVenta)))
                        .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
                      // Incluir cobros con factura asignada Y cobros sin factura pero del cliente filtrado
                      const totalCobrado = cobros
                        .filter(c =>
                          idsFacturasFiltradas.includes(parseInt(c.factura_venta_id)) ||
                          (!c.factura_venta_id && clientesFiltrados.includes(parseInt(c.cliente_id)))
                        )
                        .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                      const saldo = totalFacturado - totalNC - totalCobrado;
                      return (
                        <>
                          <div className="text-center">
                            <p className="text-[10px] text-slate-500">Facturado</p>
                            <p className="text-sm font-bold text-blue-500 mono">{formatCurrency(totalFacturado, false)}</p>
                          </div>
                          <div className="text-center">
                            <p className="text-[10px] text-slate-500">NC</p>
                            <p className="text-sm font-bold text-red-500 mono">{formatCurrency(totalNC, false)}</p>
                          </div>
                          <div className="text-center">
                            <p className="text-[10px] text-slate-500">Cobrado</p>
                            <p className="text-sm font-bold text-emerald-500 mono">{formatCurrency(totalCobrado, false)}</p>
                          </div>
                          <div className="text-center">
                            <p className="text-[10px] text-slate-500">Saldo</p>
                            <p className="text-sm font-bold text-amber-600 mono">{formatCurrency(saldo, false)}</p>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto">
                    {facturasVenta.some(f => !f.monto || parseFloat(f.monto) === 0) && (
                      <button data-escritura
                        onClick={corregirFacturasSinMonto}
                        className="flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 font-medium hover:bg-amber-100 transition-all text-xs"
                        title="Corregir facturas con Total = $0"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Corregir
                      </button>
                    )}
                    <button data-escritura
                      onClick={recalcularEstadosFacturasVenta}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 text-slate-700 font-medium hover:bg-slate-100 transition-all text-xs"
                      title="Recalcular estados de facturas según cobros"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Recalcular
                    </button>
                    <button data-escritura
                      onClick={() => { setSelectedItem(null); setShowModal('factura-venta'); }}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-xs"
                    >
                      <Plus className="w-3 h-3" />
                      Nueva
                    </button>
                  </div>
                </div>

                <div className="glass rounded-2xl glow overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                          <th className="px-3 py-3 font-medium">Fecha</th>
                          <th className="px-3 py-3 font-medium">Número</th>
                          <th className="px-3 py-3 font-medium">Cliente</th>
                          <th className="px-3 py-3 font-medium">Venc.</th>
                          <th className="px-3 py-3 font-medium">Estado</th>
                          <th className="px-3 py-3 font-medium text-right">Total</th>
                          <th className="px-3 py-3 font-medium text-right">NC</th>
                          <th className="px-3 py-3 font-medium text-right">Cobrado</th>
                          <th className="px-3 py-3 font-medium text-right">Saldo</th>
                          <th className="px-3 py-3 font-medium text-right">Acc.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {facturasVentaFiltradas.length === 0 ? (
                          <tr><td colSpan="10" className="px-3 py-8 text-center text-slate-400 text-xs">No hay facturas de venta registradas</td></tr>
                        ) : (
                          facturasVentaFiltradas.map(f => {
                            const total = parseFloat(f.monto) || 0;
                            // NC aplicadas a esta factura
                            const ncFactura = notasCreditoVenta
                              .filter(nc => parseInt(nc.factura_venta_id) === parseInt(f.id))
                              .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
                            // Cobros de esta factura (suma)
                            const cobradoFactura = cobros
                              .filter(c => parseInt(c.factura_venta_id) === parseInt(f.id))
                              .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                            // Saldo = Total - NC - Cobrado
                            const saldoFactura = total - ncFactura - cobradoFactura;
                            return (
                              <tr key={f.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                                <td className="px-3 py-2.5 text-xs">{formatDate(f.fecha)}</td>
                                <td className="px-3 py-2.5 text-xs font-medium">{f.numero}</td>
                                <td className="px-3 py-2.5 text-xs">{f.cliente}</td>
                                <td className="px-3 py-2.5 text-xs">{formatDate(f.vencimiento)}</td>
                                <td className="px-3 py-2.5">
                                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                                    f.estado === 'cobrada' ? 'bg-emerald-100 text-emerald-700' :
                                    f.estado === 'vencida' ? 'bg-red-100 text-red-700' :
                                    'bg-amber-100 text-amber-700'
                                  }`}>
                                    {f.estado === 'cobrada' ? 'Cobrada' : f.estado === 'vencida' ? 'Vencida' : 'Pendiente'}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-blue-500 text-xs">{formatCurrency(total, false)}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-red-500 text-xs">
                                  {ncFactura > 0 ? formatCurrency(ncFactura, false) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-emerald-500 text-xs">
                                  {cobradoFactura > 0 ? formatCurrency(cobradoFactura, false) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold mono text-xs">
                                  <span className={saldoFactura > 0 ? 'text-amber-600' : 'text-slate-400'}>{formatCurrency(saldoFactura, false)}</span>
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  <button data-escritura onClick={() => { setSelectedItem(f); setModalSubtotal(formatInputMonto(f.subtotal || f.monto || 0)); setModalIva(f.iva_porcentaje?.toString() || '21'); setShowModal('factura-venta'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button data-escritura onClick={() => deleteFacturaVenta(f.id)} className="p-1.5 hover:bg-red-100 rounded-lg transition-colors text-red-500" title="Eliminar">
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
            })()}

            {/* Subtab: Notas de Crédito */}
            {subTabIngresos === 'nc' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Total NC</p>
                    <p className="text-lg font-bold text-red-500 mono">{formatCurrency(notasCreditoVenta.reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0))}</p>
                  </div>
                  <button data-escritura
                    onClick={() => { setSelectedItem(null); setModalClienteId(null); setModalFacturaId(''); setShowModal('nc-venta'); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-red-500 to-red-600 text-white font-medium hover:from-red-600 hover:to-red-700 transition-all text-sm"
                  >
                    <Plus className="w-4 h-4" />
                    Nueva NC
                  </button>
                </div>

                <div className="glass rounded-2xl overflow-hidden glow">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Fecha</th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Cliente</th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Número</th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Factura</th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600">Concepto</th>
                          <th className="px-3 py-2 text-right font-semibold text-slate-600">Monto</th>
                          <th className="px-3 py-2 text-center font-semibold text-slate-600">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {notasCreditoVenta.length === 0 ? (
                          <tr><td colSpan="7" className="px-3 py-8 text-center text-slate-400">No hay notas de crédito</td></tr>
                        ) : (
                          notasCreditoVenta.map(nc => {
                            const cliente = clientes.find(c => c.id === nc.cliente_id);
                            const factura = facturasVenta.find(f => f.id === nc.factura_venta_id);
                            return (
                              <tr key={nc.id} className="hover:bg-slate-50/50">
                                <td className="px-3 py-2.5 text-xs">{formatDate(nc.fecha)}</td>
                                <td className="px-3 py-2.5 font-medium text-xs">{cliente?.nombre || '-'}</td>
                                <td className="px-3 py-2.5 text-xs">{nc.numero}</td>
                                <td className="px-3 py-2.5 text-xs">{factura?.numero || '-'}</td>
                                <td className="px-3 py-2.5 text-xs text-slate-500">{nc.concepto || '-'}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-red-500 text-xs">{formatCurrency(nc.monto)}</td>
                                <td className="px-3 py-2.5">
                                  <div className="flex justify-center gap-1">
                                    <button data-escritura onClick={() => { setSelectedItem(nc); setModalClienteId(nc.cliente_id); setModalFacturaId(nc.factura_venta_id || ''); setShowModal('nc-venta'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                                      <Edit3 className="w-3.5 h-3.5 text-slate-400" />
                                    </button>
                                    <button data-escritura onClick={() => deleteNotaCreditoVenta(nc.id)} className="p-1.5 hover:bg-red-50 rounded-lg transition-colors" title="Eliminar">
                                      <Trash2 className="w-3.5 h-3.5 text-red-400" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Subtab: Cobros */}
            {subTabIngresos === 'cobros' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="text-right">
                    <p className="text-xs text-slate-500">Total Cobrado</p>
                    <p className="text-lg font-bold text-emerald-500 mono">{formatCurrency(cobros.reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0), false)}</p>
                  </div>
                  <div className="flex gap-2">
                    {cobros.some(c => !c.factura_venta_id || c.factura_venta_id === 0 || c.factura_venta_id === '0' || c.factura_venta_id === '') && (
                      <button data-escritura
                        onClick={sincronizarCobrosConFacturas}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-700 font-medium hover:bg-amber-100 transition-all text-sm"
                        title="Asociar cobros antiguos a sus facturas"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Sincronizar
                      </button>
                    )}
                    <button data-escritura
                      onClick={() => { setSelectedItem(null); setShowModal('cobro'); }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm"
                    >
                      <Plus className="w-4 h-4" />
                      Nuevo Cobro
                    </button>
                  </div>
                </div>

                {/* Cobros sin factura asignada */}
                {(() => {
                  const cobrosSinFactura = cobros.filter(c => !c.factura_venta_id || c.factura_venta_id === 0 || c.factura_venta_id === '0' || c.factura_venta_id === '');
                  if (cobrosSinFactura.length === 0) return null;

                  return (
                    <div className="glass rounded-xl p-4 border-2 border-amber-200 bg-amber-50/30">
                      <div className="flex items-center gap-2 mb-3">
                        <AlertCircle className="w-4 h-4 text-amber-500" />
                        <h4 className="font-semibold text-amber-700">Cobros sin factura asignada ({cobrosSinFactura.length})</h4>
                      </div>
                      <div className="space-y-2">
                        {cobrosSinFactura.map(c => {
                          const cliente = clientes.find(cl => cl.id === c.cliente_id);
                          return (
                            <div key={c.id} className="flex items-center justify-between bg-white rounded-lg p-3 border border-amber-200">
                              <div className="flex items-center gap-4">
                                <div>
                                  <p className="font-medium text-sm">{cliente?.nombre || 'Sin cliente'}</p>
                                  <p className="text-xs text-slate-500">{formatDate(c.fecha)} - {c.metodo}</p>
                                  {c.descripcion && <p className="text-xs text-slate-400">{c.descripcion}</p>}
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="font-bold text-emerald-600 mono">{formatCurrency(c.monto, false)}</span>
                                <button data-escritura onClick={() => { setSelectedItem(c); setShowModal('cobro'); }} className="p-1.5 hover:bg-blue-100 rounded-lg transition-colors" title="Editar / Asignar factura">
                                  <Edit3 className="w-4 h-4 text-blue-500" />
                                </button>
                                <button data-escritura onClick={() => deleteCobro(c.id)} className="p-1.5 hover:bg-red-100 rounded-lg transition-colors" title="Eliminar">
                                  <Trash2 className="w-4 h-4 text-red-400" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Cobros agrupados por factura */}
                <div className="space-y-2">
                  {(() => {
                    // Agrupar cobros por factura
                    const facturasConCobros = facturasVenta.filter(f =>
                      cobros.some(c => parseInt(c.factura_venta_id) === parseInt(f.id))
                    );

                    const cobrosSinFactura = cobros.filter(c => !c.factura_venta_id || c.factura_venta_id === 0 || c.factura_venta_id === '0' || c.factura_venta_id === '');

                    if (facturasConCobros.length === 0 && cobrosSinFactura.length === 0) {
                      return <p className="text-slate-400 text-sm text-center py-8">No hay cobros registrados</p>;
                    }

                    if (facturasConCobros.length === 0) {
                      return null; // Solo hay cobros sin factura, ya se muestran arriba
                    }

                    const toggleExpandido = (id) => {
                      setCobrosExpandidos(prev =>
                        prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                      );
                    };

                    return facturasConCobros.map(f => {
                      const cliente = clientes.find(c => parseInt(c.id) === parseInt(f.cliente_id));
                      const cobrosFactura = cobros.filter(c => parseInt(c.factura_venta_id) === parseInt(f.id));
                      const totalCobrado = cobrosFactura.reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                      const expandido = cobrosExpandidos.includes(f.id);

                      return (
                        <div key={f.id} className="glass rounded-lg overflow-hidden">
                          {/* Header colapsable */}
                          <div
                            onClick={() => toggleExpandido(f.id)}
                            className="px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${expandido ? 'rotate-90' : ''}`} />
                              <span className="font-medium text-sm">{f.numero}</span>
                              <span className="text-xs text-slate-400">{cliente?.nombre}</span>
                              <span className="text-xs text-slate-400">({cobrosFactura.length} cobros)</span>
                            </div>
                            <span className="text-emerald-600 font-bold text-sm mono">{formatCurrency(totalCobrado, false)}</span>
                          </div>
                          {/* Detalle de cobros (expandible) */}
                          {expandido && (
                            <div className="border-t border-slate-100 bg-slate-50/50 divide-y divide-slate-100">
                              {cobrosFactura.map(c => (
                                <div key={c.id} className="px-4 py-1.5 flex items-center justify-between">
                                  <div className="flex items-center gap-3 text-xs">
                                    <span className="text-slate-500">{formatDate(c.fecha)}</span>
                                    <span className="px-1.5 py-0.5 bg-slate-200 rounded text-slate-600 text-[10px]">{c.metodo}</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-emerald-600 text-xs mono">{formatCurrency(c.monto, false)}</span>
                                    <button data-escritura onClick={(e) => { e.stopPropagation(); setSelectedItem(c); setShowModal('cobro'); }} className="p-1 hover:bg-slate-200 rounded transition-colors" title="Editar">
                                      <Edit3 className="w-3 h-3 text-slate-400" />
                                    </button>
                                    <button data-escritura onClick={(e) => { e.stopPropagation(); deleteCobro(c.id); }} className="p-1 hover:bg-red-100 rounded transition-colors" title="Eliminar">
                                      <Trash2 className="w-3 h-3 text-red-400" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            )}

            {/* Subtab: Clientes */}
            {subTabIngresos === 'clientes' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <p className="text-sm text-slate-500">{clientes.length} clientes registrados</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowModal('informe-cliente')}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 transition-all text-sm"
                    >
                      <Printer className="w-4 h-4" />
                      Informe
                    </button>
                    <button data-escritura
                      onClick={() => { setSelectedItem(null); setShowModal('cliente'); }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-purple-600 text-white font-medium hover:from-purple-600 hover:to-purple-700 transition-all text-sm"
                    >
                      <Plus className="w-4 h-4" />
                      Nuevo Cliente
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {clientes.length === 0 ? (
                    <p className="text-slate-400 text-sm col-span-full text-center py-8">No hay clientes registrados</p>
                  ) : (
                    clientes.map(c => (
                      <div key={c.id} className="glass rounded-xl p-4 hover:shadow-lg transition-all">
                        <div className="flex justify-between items-start mb-2">
                          <div>
                            <h3 className="font-semibold text-slate-800">{c.nombre}</h3>
                            {c.codigo && <p className="text-xs text-slate-400 font-mono">ID: {c.codigo}</p>}
                          </div>
                          <div className="flex gap-1">
                            <button data-escritura onClick={() => { setSelectedItem(c); setShowModal('cliente'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button data-escritura onClick={() => deleteCliente(c.id)} className="p-1.5 hover:bg-red-100 rounded-lg transition-colors text-red-500" title="Eliminar">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {c.cuit && <p className="text-xs text-slate-500">CUIT: {c.cuit}</p>}
                        {c.telefono && <p className="text-xs text-slate-500">Tel: {c.telefono}</p>}
                        {c.email && <p className="text-xs text-slate-500">{c.email}</p>}
                        {c.condicion_iva && <p className="text-xs text-purple-600 mt-1">{c.condicion_iva}</p>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Subtab: Cuentas Corrientes */}
            {subTabIngresos === 'cta-cte' && (
              <div className="space-y-4">
                <div className="text-right">
                  <p className="text-xs text-slate-500">Saldo Total Pendiente</p>
                  <p className="text-lg font-bold text-amber-600 mono">
                    {formatCurrency(
                      clientes.reduce((total, cliente) => {
                        const facturado = facturasVenta
                          .filter(f => f.cliente_id === cliente.id)
                          .reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                        const ncCliente = notasCreditoVenta
                          .filter(nc => nc.cliente_id === cliente.id)
                          .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
                        const cobrado = cobros
                          .filter(c => c.cliente_id === cliente.id)
                          .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                        return total + (facturado - ncCliente - cobrado);
                      }, 0), false
                    )}
                  </p>
                </div>

                <div className="glass rounded-2xl glow overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                          <th className="px-3 py-3 font-medium">Cliente</th>
                          <th className="px-3 py-3 font-medium text-right">Facturado</th>
                          <th className="px-3 py-3 font-medium text-right">NC</th>
                          <th className="px-3 py-3 font-medium text-right">Cobros</th>
                          <th className="px-3 py-3 font-medium text-right">Retenciones</th>
                          <th className="px-3 py-3 font-medium text-right">Saldo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clientes.length === 0 ? (
                          <tr><td colSpan="6" className="px-3 py-8 text-center text-slate-400 text-xs">No hay clientes registrados</td></tr>
                        ) : (
                          clientes.map(cliente => {
                            const facturado = facturasVenta
                              .filter(f => f.cliente_id === cliente.id)
                              .reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                            const ncCliente = notasCreditoVenta
                              .filter(nc => nc.cliente_id === cliente.id)
                              .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
                            const cobrosCliente = cobros.filter(c => c.cliente_id === cliente.id);
                            const totalCobros = cobrosCliente
                              .filter(c => c.metodo !== 'Retención')
                              .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                            const totalRetenciones = cobrosCliente
                              .filter(c => c.metodo === 'Retención')
                              .reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
                            const saldo = facturado - ncCliente - totalCobros - totalRetenciones;

                            return (
                              <tr key={cliente.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                                <td className="px-3 py-2.5 text-xs font-medium">{cliente.nombre}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-blue-500 text-xs">{formatCurrency(facturado, false)}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-red-500 text-xs">{ncCliente > 0 ? formatCurrency(ncCliente, false) : '-'}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-emerald-500 text-xs">{formatCurrency(totalCobros, false)}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-purple-500 text-xs">{formatCurrency(totalRetenciones, false)}</td>
                                <td className={`px-3 py-2.5 text-right font-bold mono text-xs ${saldo > 0 ? 'text-amber-600' : saldo < 0 ? 'text-red-500' : 'text-slate-400'}`}>
                                  {formatCurrency(saldo, false)}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                          <td className="px-3 py-3 text-xs">TOTALES</td>
                          <td className="px-3 py-3 text-right mono text-blue-600 text-xs">
                            {formatCurrency(facturasVenta.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0), false)}
                          </td>
                          <td className="px-3 py-3 text-right mono text-red-600 text-xs">
                            {formatCurrency(notasCreditoVenta.reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0), false)}
                          </td>
                          <td className="px-3 py-3 text-right mono text-emerald-600 text-xs">
                            {formatCurrency(cobros.filter(c => c.metodo !== 'Retención').reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0), false)}
                          </td>
                          <td className="px-3 py-3 text-right mono text-purple-600 text-xs">
                            {formatCurrency(cobros.filter(c => c.metodo === 'Retención').reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0), false)}
                          </td>
                          <td className="px-3 py-3 text-right mono text-amber-600 text-xs">
                            {formatCurrency(
                              facturasVenta.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0) -
                              notasCreditoVenta.reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0) -
                              cobros.reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0), false
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Facturas */}
        {tabVisible === 'facturas' && (
          <div className="space-y-4">
            {/* Barra de acciones y filtros */}
            <div className="glass rounded-2xl p-4">
              <div className="flex items-center gap-2">
                {/* Filtros */}
                <div className="relative flex-shrink-0">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Buscar..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 w-28 text-sm"
                  />
                </div>
                <select
                  value={filtroAnioFactura}
                  onChange={(e) => setFiltroAnioFactura(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm flex-shrink-0"
                >
                  <option value="todos">Año</option>
                  {[...new Set(facturas.map(f => new Date(f.vencimiento + 'T12:00:00').getFullYear()))].sort((a, b) => b - a).map(a => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
                <select
                  value={filtroMesFactura}
                  onChange={(e) => setFiltroMesFactura(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm flex-shrink-0"
                  title="Filtrar por vencimiento"
                >
                  <option value="todos">Venc.</option>
                  <option value="hoy">Hoy</option>
                  <option value="ayer">Ayer</option>
                  <option value="semana">Esta sem.</option>
                  <option value="2semanas">2 sem.</option>
                  <option value="proximos7">Próx. 7 días</option>
                  {MESES.map((mes, index) => (
                    <option key={index} value={index}>{mes.slice(0, 3)}</option>
                  ))}
                </select>
                <select
                  value={filtroMesFechaFactura}
                  onChange={(e) => setFiltroMesFechaFactura(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm flex-shrink-0"
                  title="Filtrar por fecha de factura"
                >
                  <option value="todos">F.Fact.</option>
                  <option value="semana">Esta sem.</option>
                  <option value="2semanas">2 sem.</option>
                  {MESES.map((mes, index) => (
                    <option key={index} value={index}>{mes.slice(0, 3)}</option>
                  ))}
                </select>
                <select
                  value={filtroProveedorFactura}
                  onChange={(e) => setFiltroProveedorFactura(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm flex-shrink-0 max-w-[120px]"
                >
                  <option value="todos">Proveedor</option>
                  {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
                <select
                  value={filtroEstado}
                  onChange={(e) => setFiltroEstado(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm flex-shrink-0"
                >
                  <option value="todos">Estado</option>
                  <option value="con_saldo">Con saldo</option>
                  <option value="pendiente">Pend.</option>
                  <option value="aprobar">Aprobar</option>
                  <option value="parcial">Parcial</option>
                  <option value="pagada">Pagada</option>
                  <option value="vencida">Vencida</option>
                  <option value="vence_semana">Vence sem.</option>
                </select>

                {/* Espaciador flexible */}
                <div className="flex-1 min-w-[10px]"></div>

                {/* Botones de acción a la derecha */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button data-escritura
                    onClick={() => { setSelectedItem(null); setShowModal('factura'); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-sm whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    Nueva Factura
                  </button>
                  <button data-escritura
                    onClick={() => { setSelectedItem({ tipo: 'factura' }); setShowModal('pago'); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm whitespace-nowrap"
                  >
                    <DollarSign className="w-4 h-4" />
                    Reg. Pago
                  </button>
                  <button data-escritura
                    onClick={async () => {
                      if (confirm('¿Corregir facturas marcadas como pagadas que tienen saldo pendiente?')) {
                        const result = await corregirEstadosFacturas();
                        alert(result.error || `Se corrigieron ${result.corregidas} facturas`);
                      }
                    }}
                    className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700 transition-all"
                    title="Corregir estados incorrectos"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Lo que llega de Gajo (Tero): solo administradores, fuera de modo prueba */}
            {puedeSincronizarGajo && (
              <FacturasGajo
                llamar={llamarFacturasGajo}
                facturas={facturas}
                formatCurrency={formatCurrency}
                formatDate={formatDate}
                onCambios={async () => { await fetchFacturas(); await fetchNotasCredito(); }}
              />
            )}

            {/* Resumen de totales - más compacto */}
            <div className="flex flex-wrap gap-4 px-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Total:</span>
                <span className="font-semibold text-slate-800 mono text-sm">{formatCurrency(facturasFiltradas.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0))}</span>
                <span className="text-xs text-slate-400">({facturasFiltradas.length})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Pendiente:</span>
                <span className="font-semibold text-slate-800 mono text-sm">{formatCurrency(facturasFiltradas.filter(f => f.estado !== 'pagada').reduce((sum, f) => sum + (parseFloat(f.saldo) || 0), 0))}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Pagado:</span>
                <span className="font-semibold text-slate-800 mono text-sm">{formatCurrency(facturasFiltradas.reduce((sum, f) => sum + (parseFloat(f.totalPagado) || 0), 0))}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Vencido:</span>
                <span className="font-semibold text-red-600 mono text-sm">
                  {formatCurrency(facturasFiltradas.filter(f => {
                    if (f.estado === 'pagada' || f.saldo <= 0) return false;
                    const hoy = new Date();
                    hoy.setHours(0, 0, 0, 0);
                    const venc = new Date(f.vencimiento + 'T12:00:00');
                    return venc < hoy;
                  }).reduce((sum, f) => sum + (parseFloat(f.saldo) || 0), 0))}
                </span>
              </div>
            </div>

            {(() => {
              // Puede abrirse una factura que no está en la lista filtrada (desde "Proveedor"): se calcula igual
              const facturaDetalle = facturaDetalleId
                ? facturasFiltradas.find(f => f.id === facturaDetalleId) || (() => { const raw = facturas.find(f => f.id === facturaDetalleId); return raw ? enriquecerFactura(raw) : null; })()
                : null;
              return (
            <div className={`grid grid-cols-1 ${facturaDetalle ? 'lg:grid-cols-12' : ''} gap-0`}>
            <div className={`glass rounded-2xl glow overflow-hidden ${facturaDetalle ? 'lg:col-span-7 self-start' : ''}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                      <th className="px-3 py-2 font-medium">Proveedor</th>
                      <th className="px-3 py-2 font-medium">Número</th>
                      {!facturaDetalle && <th className="px-3 py-2 font-medium">Obs.</th>}
                      {!facturaDetalle && <th className="px-3 py-2 font-medium">Fecha</th>}
                      <th className="px-3 py-2 font-medium">Vencimiento</th>
                      <th className="px-3 py-2 font-medium">Estado</th>
                      {!facturaDetalle && <th className="px-3 py-2 font-medium text-right">Monto</th>}
                      <th className="px-3 py-2 font-medium text-right">Saldo</th>
                      {!facturaDetalle && <th className="px-3 py-2 font-medium text-right">Acc.</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {facturasFiltradas.map(f => {
                      const dias = getDiasVencimiento(f.vencimiento);
                      const tienePagos = f.pagado > 0;
                      const tieneNC = f.nc > 0;
                      // Calcular si vence pronto (7 días o menos) y no está pagada
                      const hoy = new Date();
                      hoy.setHours(0, 0, 0, 0);
                      const venc = new Date(f.vencimiento + 'T12:00:00');
                      const diasHastaVenc = Math.ceil((venc - hoy) / (1000 * 60 * 60 * 24));
                      const venceProximaSemana = diasHastaVenc >= 0 && diasHastaVenc <= 7 && f.estado !== 'pagada';
                      const estaVencida = diasHastaVenc < 0 && f.estado !== 'pagada';
                      // Color de fila según urgencia
                      // Sin fondos de color: lo vencido lleva una línea bordó a la izquierda
                      const rowBg = estaVencida ? 'fila-vencida hover:bg-slate-50' : 'hover:bg-slate-50';
                      return (
                        <tr
                          key={f.id}
                          onClick={() => setFacturaDetalleId(facturaDetalleId === f.id ? null : f.id)}
                          className={`border-b border-slate-100 transition-colors cursor-pointer ${facturaDetalleId === f.id ? 'fila-seleccionada' : rowBg}`}
                          title="Ver detalle"
                        >
                          <td className="px-3 py-2 font-medium">{f.proveedor}</td>
                          <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{f.numero}</td>
                          {!facturaDetalle && <td className="px-3 py-2">{f.concepto}</td>}
                          {!facturaDetalle && <td className="px-3 py-2 text-slate-500">{formatDate(f.fecha)}</td>}
                          <td className="px-3 py-2">
                            <div>
                              <p className="whitespace-nowrap">{formatDate(f.vencimiento)}</p>
                              {f.estado === 'pendiente' && (
                                <p className={`text-xs ${dias.clase}`}>{dias.texto}</p>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`estado estado-${f.estadoDisplay}`}>
                              {f.estadoDisplay.charAt(0).toUpperCase() + f.estadoDisplay.slice(1)}
                            </span>
                          </td>
                          {!facturaDetalle && <td className="px-3 py-2 text-right font-semibold mono">{formatCurrency(f.monto)}</td>}
                          <td className="px-3 py-2 text-right">
                            <div>
                              <p className={`font-semibold mono ${f.saldo <= 0.005 ? 'text-slate-400' : estaVencida ? 'text-red-600' : 'text-slate-800'}`}>
                                {formatCurrency(f.saldo)}
                              </p>
                              {tienePagos && (
                                <p className="text-xs text-slate-400">Pagado: {formatCurrency(f.pagado)}</p>
                              )}
                              {tieneNC && (
                                <p className="text-xs text-slate-400">NC: {formatCurrency(f.nc)}</p>
                              )}
                            </div>
                          </td>
{!facturaDetalle && (
                          <td className="px-3 py-2 text-right">
                            <button data-escritura onClick={(ev) => { ev.stopPropagation(); setSelectedItem(f); setShowModal('factura'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                              <Edit3 className="w-4 h-4" />
                            </button>
                          </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            {facturaDetalle && (
              <div className="lg:col-span-5">
                <DetalleFactura
                  factura={facturaDetalle}
                  proveedor={proveedores.find(p => p.id === facturaDetalle.proveedor_id)}
                  facturas={facturas}
                  pagos={pagos}
                  notasCredito={notasCredito}
                  ordenesPago={ordenesPago}
                  pagoEsDeFactura={pagoEsDeFactura}
                  calcularSaldoFactura={calcularSaldoFactura}
                  formatCurrency={formatCurrency}
                  formatDate={formatDate}
                  hoyISO={hoyISO}
                  onCerrar={() => setFacturaDetalleId(null)}
                  onPagarVarias={pagarFacturasJuntas}
                  onAbrirFactura={(id) => setFacturaDetalleId(id)}
                  onEditar={(f) => { setSelectedItem(f); setShowModal('factura'); }}
                  onPagar={(f) => { setSelectedItem({ tipo: 'factura', facturaPreseleccionada: f }); setShowModal('pago'); }}
                  onVerFacturasProveedor={() => { setFiltroProveedorFactura(String(facturaDetalle.proveedor_id)); setFiltroEstado('todos'); setSearchTerm(''); }}
                />
              </div>
            )}
            </div>
              );
            })()}
          </div>
        )}

        {/* Proveedores */}
        {tabVisible === 'proveedores' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
              <h2 className="text-xl font-bold">Proveedores</h2>
              <div className="flex flex-wrap gap-2 items-center">
                <select
                  value={filtroCategoriaProveedor}
                  onChange={(e) => setFiltroCategoriaProveedor(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                >
                  <option value="todos">Todas las categorías</option>
                  {CATEGORIAS_PROVEEDOR.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <button
                  onClick={() => setShowModal('informe-proveedor')}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-all text-sm"
                >
                  <Printer className="w-4 h-4" />
                  Informe
                </button>
                {puedeSincronizarGajo && (
                  <button data-escritura
                    disabled={sincronizandoGajo}
                    title="Trae de Gajo los proveedores dados de alta allá y envía a Gajo los nuevos de acá (se comparan por código)"
                    onClick={async () => {
                      setSincronizandoGajo(true);
                      const r = await sincronizarProveedoresGajo();
                      setSincronizandoGajo(false);
                      if (r.error) { setMensajeGajo(`No se pudo sincronizar: ${r.error}`); return; }
                      const n1 = r.creadosAdmin?.length || 0, n2 = r.creadosGajo?.length || 0, n3 = r.completados?.length || 0;
                      setMensajeGajo(n1 || n2 || n3
                        ? [n1 && `Traídos de Gajo (${n1}): ${r.creadosAdmin.map(p => `${p.codigo} ${p.nombre}`).join(', ')}`,
                           n2 && `Enviados a Gajo (${n2}): ${r.creadosGajo.map(p => `${p.codigo} ${p.nombre}`).join(', ')}`,
                           n3 && `Datos completados (${n3}): ${r.completados.map(p => `${p.nombre} (${[...p.enAdmin, ...p.enGajo].join(', ')})`).join('; ')}`].filter(Boolean).join(' · ')
                        : 'Admin y Gajo tienen los mismos proveedores');
                    }}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 transition-all text-sm disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${sincronizandoGajo ? 'animate-spin' : ''}`} />
                    Sincronizar con Gajo
                  </button>
                )}
                <button data-escritura
                  onClick={() => { setSelectedItem(null); setShowModal('proveedor'); }}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-sm"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo
                </button>
              </div>
            </div>

            {mensajeGajo && (
              <p className="text-xs text-slate-600 border border-slate-200 rounded-lg px-3 py-2 bg-tarjeta flex justify-between gap-3">
                <span>{mensajeGajo}</span>
                <button onClick={() => setMensajeGajo('')} className="text-slate-400 hover:text-slate-900">✕</button>
              </p>
            )}

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {proveedores
                .filter(p => filtroCategoriaProveedor === 'todos' || p.categoria === filtroCategoriaProveedor)
                .map(p => {
                  const categoriaLabel = CATEGORIAS_PROVEEDOR.find(c => c.value === p.categoria)?.label || 'Sin categoría';
                  const condicionLabel = CONDICIONES_PAGO.find(c => c.value == p.condicion_pago)?.label || 'Contado';
                  const formaLabel = FORMAS_PAGO_PROVEEDOR.find(f => f.value === p.forma_pago)?.label || '';
                  return (
                    <div key={p.id} className="glass rounded-xl p-3 glow hover:border-blue-500/30 border border-transparent transition-all cursor-pointer" onClick={() => { setSelectedItem(p); setShowModal('proveedor'); }}>
                      <div className="flex items-start justify-between mb-2">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${categoriaLabel !== 'Sin categoría' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>{categoriaLabel}</span>
                        <Edit3 className="w-3 h-3 text-slate-400" />
                      </div>
                      <h3 className="font-semibold text-sm mb-1 truncate">{p.nombre}</h3>
                      {p.codigo && <p className="text-xs text-slate-400 font-mono">ID: {p.codigo}</p>}
                      {p.contacto && <p className="text-xs text-blue-600 truncate">{p.contacto}</p>}
                      {p.celular && <p className="text-xs text-slate-500 truncate">{p.celular}</p>}
                      <p className="text-xs text-slate-500 mt-1">
                        <span className="font-semibold">{condicionLabel}</span>
                        {formaLabel && <span> · {formaLabel}</span>}
                      </p>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Empleados */}
        {tabVisible === 'empleados' && (() => {
          // Separar empleados activos y ex empleados
          const empleadosActivos = empleados.filter(e => e.activo !== false);
          const exEmpleados = empleados.filter(e => e.activo === false);

          // Filtrar empleados por puestos seleccionados
          const empleadosFiltrados = filtroPuestosEmpleado.length === 0
            ? empleadosActivos
            : empleadosActivos.filter(e => filtroPuestosEmpleado.includes(e.puesto));

          const empleadoDetalle = empleadoDetalleId ? empleados.find(x => x.id === empleadoDetalleId) || null : null;

          return (
          <div className="space-y-6">
            {/* Sub-tabs: Empleados / Ex Empleados */}
            <div className="flex gap-2 border-b border-slate-200 pb-2">
              <button
                onClick={() => { setSubTabEmpleados('activos'); setEmpleadoDetalleId(null); }}
                className={`px-4 py-2 rounded-t-lg text-sm font-medium transition-all ${
                  subTabEmpleados === 'activos'
                    ? 'bg-blue-500 text-white'
                    : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                Empleados ({empleadosActivos.length})
              </button>
              <button
                onClick={() => { setSubTabEmpleados('ex'); setEmpleadoDetalleId(null); }}
                className={`px-4 py-2 rounded-t-lg text-sm font-medium transition-all ${
                  subTabEmpleados === 'ex'
                    ? 'bg-amber-500 text-white'
                    : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                Ex Empleados ({exEmpleados.length})
              </button>
            </div>

            {subTabEmpleados === 'activos' && (
            <>
            <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
              <h2 className="text-xl font-bold">Empleados</h2>
              <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center">
                <div className="flex gap-2">
                  <select
                    value={filtroMesEmpleadosTab}
                    onChange={(e) => setFiltroMesEmpleadosTab(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los meses</option>
                    {MESES.map((mes, index) => (
                      <option key={index} value={index}>{mes}</option>
                    ))}
                  </select>
                  {filtroMesEmpleadosTab !== 'todos' && (
                    <SelectorAnio value={filtroAnioEmpleadosTab} onChange={setFiltroAnioEmpleadosTab} className="px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
                  )}
                </div>
                {/* Dropdown filtro por puestos */}
                <div className="relative">
                  <button
                    onClick={() => setShowFiltroPuestos(!showFiltroPuestos)}
                    className={`px-3 py-2 rounded-xl border text-sm flex items-center gap-2 ${
                      filtroPuestosEmpleado.length > 0
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <Filter className="w-4 h-4" />
                    {filtroPuestosEmpleado.length > 0 ? `${filtroPuestosEmpleado.length} puestos` : 'Puestos'}
                    <ChevronDown className={`w-4 h-4 transition-transform ${showFiltroPuestos ? 'rotate-180' : ''}`} />
                  </button>
                  {showFiltroPuestos && (
                    <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 min-w-[200px] max-h-[300px] overflow-y-auto">
                      <div className="p-2 border-b border-slate-100 flex justify-between items-center">
                        <span className="text-xs text-slate-500">Seleccionar puestos</span>
                        {filtroPuestosEmpleado.length > 0 && (
                          <button
                            onClick={() => setFiltroPuestosEmpleado([])}
                            className="text-xs text-red-500 hover:text-red-700"
                          >
                            Limpiar
                          </button>
                        )}
                      </div>
                      {PUESTOS_EMPLEADO.map(puesto => (
                        <label
                          key={puesto}
                          className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={filtroPuestosEmpleado.includes(puesto)}
                            onChange={() => {
                              if (filtroPuestosEmpleado.includes(puesto)) {
                                setFiltroPuestosEmpleado(filtroPuestosEmpleado.filter(p => p !== puesto));
                              } else {
                                setFiltroPuestosEmpleado([...filtroPuestosEmpleado, puesto]);
                              }
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-blue-500 focus:ring-blue-500"
                          />
                          {puesto}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <button data-escritura
                  onClick={() => { setSelectedItem(null); setShowModal('empleado'); }}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-sm"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo
                </button>
              </div>
            </div>

            <div className={`grid grid-cols-1 ${empleadoDetalle ? 'lg:grid-cols-12' : ''}`}>
            <div className={`glass rounded-2xl glow overflow-hidden ${empleadoDetalle ? 'lg:col-span-7 self-start' : ''}`}>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="text-left text-slate-400 text-sm border-b border-slate-200">
                      <th className="px-5 py-4 font-medium">Nombre</th>
                      {!empleadoDetalle && <th className="px-5 py-4 font-medium">Documento</th>}
                      <th className="px-5 py-4 font-medium">Puesto</th>
                      {!empleadoDetalle && <th className="px-5 py-4 font-medium">Ingreso</th>}
                      {!empleadoDetalle && <th className="px-5 py-4 font-medium">Banco</th>}
                      <th className="px-5 py-4 font-medium text-right">Sueldo</th>
                      <th className="px-5 py-4 font-medium text-right">Pagado {filtroMesEmpleadosTab !== 'todos' ? `${MESES[parseInt(filtroMesEmpleadosTab)]}${filtroAnioEmpleadosTab !== 'todos' ? ' ' + filtroAnioEmpleadosTab : ''}` : ''}</th>
                      <th className="px-5 py-4 font-medium" title="Sueldo y anticipos pagados este mes, contra lo pactado">{MESES[new Date().getMonth()]}</th>
                      {!empleadoDetalle && <th className="px-5 py-4 font-medium text-right">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {empleadosFiltrados.map(e => {
                      const pagadoMes = pagosPorEmpleado[e.id] || 0;
                      return (
                        <tr
                          key={e.id}
                          onClick={() => setEmpleadoDetalleId(empleadoDetalleId === e.id ? null : e.id)}
                          className={`border-b border-slate-100 transition-colors cursor-pointer ${empleadoDetalleId === e.id ? 'fila-seleccionada' : 'hover:bg-slate-50'}`}
                          title="Ver detalle"
                        >
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-cyan-600 flex items-center justify-center">
                                <span className="text-sm font-medium text-white">{e.nombre.split(' ').map(n => n[0]).join('')}</span>
                              </div>
                              <span className="font-medium whitespace-nowrap">{e.nombre}</span>
                            </div>
                          </td>
                          {!empleadoDetalle && <td className="px-5 py-4 text-sm text-slate-400">{e.documento || '-'}</td>}
                          <td className="px-5 py-4 text-sm">{e.puesto || '-'}</td>
                          {!empleadoDetalle && <td className="px-5 py-4 text-sm text-slate-400">{formatDate(e.fecha_ingreso)}</td>}
                          {!empleadoDetalle && <td className="px-5 py-4 text-sm text-slate-400">{e.banco || '-'}</td>}
                          <td className="px-5 py-4 text-right font-semibold mono">{formatCurrency(e.sueldo, false)}</td>
                          <td className="px-5 py-4 text-right">
                            <span className={`font-semibold mono ${pagadoMes > 0 ? 'text-emerald-500' : 'text-slate-300'}`}>
                              {formatCurrency(pagadoMes, false)}
                            </span>
                          </td>
                          <td className="px-5 py-4 w-36">
                            {(() => {
                              const pactado = parseFloat(e.sueldo) || 0;
                              const pagado = sueldoPagadoEsteMes[e.id] || 0;
                              if (pactado <= 0) return <span className="text-xs text-slate-400">sin sueldo fijo</span>;
                              const pct = Math.round((pagado / pactado) * 100);
                              const falta = pactado - pagado;
                              return (
                                <div title={`Pagado ${formatCurrency(pagado, false)} de ${formatCurrency(pactado, false)}`}>
                                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div className={`h-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${Math.min(100, pct)}%` }} />
                                  </div>
                                  <p className={`text-[11px] mt-1 ${falta > 1 ? 'text-slate-500' : 'text-emerald-600'}`}>
                                    {falta > 1 ? `falta ${formatCurrency(falta, false)}` : pct > 100 ? `completo · ${pct}%` : 'completo'}
                                  </p>
                                </div>
                              );
                            })()}
                          </td>
                          {!empleadoDetalle && (
                          <td className="px-5 py-4 text-right" onClick={(ev) => ev.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button onClick={() => verHistorialSueldos(e)} className="p-2 hover:bg-emerald-100 rounded-lg transition-colors text-emerald-500" title="Historial de sueldos">
                                <TrendingUp className="w-4 h-4" />
                              </button>
                              <button onClick={() => { setEmpleadoStats(e); setFiltroStatsEmpleado('todos'); }} className="p-2 hover:bg-blue-100 rounded-lg transition-colors text-blue-500" title="Ver pagos">
                                <BarChart3 className="w-4 h-4" />
                              </button>
                              <button data-escritura onClick={() => { setSelectedItem(e); setShowModal('empleado'); }} className="p-2 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                                <Edit3 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            {empleadoDetalle && (
              <div className="lg:col-span-5">
                <DetalleEmpleado
                  empleado={empleadoDetalle}
                  pagos={pagos}
                  formatCurrency={formatCurrency}
                  formatDate={formatDate}
                  onCerrar={() => setEmpleadoDetalleId(null)}
                  onEditar={(emp) => { setSelectedItem(emp); setShowModal('empleado'); }}
                  onVerEstadisticas={(emp) => { setEmpleadoStats(emp); setFiltroStatsEmpleado('todos'); }}
                />
              </div>
            )}
            </div>

            {/* Resumen de sueldos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="glass rounded-2xl p-5 glow">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-semibold">Sueldos Mensuales</h3>
                    <p className="text-slate-400 text-sm">{empleadosActivos.length} empleados</p>
                  </div>
                  <p className="text-2xl font-bold mono text-slate-600">{formatCurrency(stats.totalSueldosFijos)}</p>
                </div>
              </div>
              <div className="glass rounded-2xl p-5 glow">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-semibold">Pagado {filtroMesEmpleadosTab !== 'todos' ? `${MESES[parseInt(filtroMesEmpleadosTab)]}${filtroAnioEmpleadosTab !== 'todos' ? ' ' + filtroAnioEmpleadosTab : ''}` : 'Total'}</h3>
                    <p className="text-slate-400 text-sm">{Object.keys(pagosPorEmpleado).length} empleados con pagos</p>
                  </div>
                  <p className="text-2xl font-bold mono text-emerald-500">{formatCurrency(totalPagadoEmpleadosMes)}</p>
                </div>
              </div>
            </div>
            </>
            )}

            {/* Ex Empleados */}
            {subTabEmpleados === 'ex' && (
            <>
            <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
              <h2 className="text-xl font-bold text-amber-700">Ex Empleados</h2>
            </div>

            {exEmpleados.length === 0 ? (
              <div className="glass rounded-2xl p-8 text-center">
                <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <p className="text-slate-400">No hay ex empleados registrados</p>
              </div>
            ) : (
              <div className={`grid grid-cols-1 ${empleadoDetalle ? 'lg:grid-cols-12' : ''}`}>
              <div className={`glass rounded-2xl glow overflow-hidden ${empleadoDetalle ? 'lg:col-span-7 self-start' : ''}`}>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="text-left text-slate-400 text-sm border-b border-slate-200">
                        <th className="px-5 py-4 font-medium">Nombre</th>
                        <th className="px-5 py-4 font-medium">Puesto</th>
                        <th className="px-5 py-4 font-medium">Fecha Ingreso</th>
                        <th className="px-5 py-4 font-medium">Fecha Baja</th>
                        {!empleadoDetalle && <th className="px-5 py-4 font-medium">Informe</th>}
                        {!empleadoDetalle && <th className="px-5 py-4 font-medium text-right">Acciones</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {exEmpleados.map(e => (
                        <tr
                          key={e.id}
                          onClick={() => setEmpleadoDetalleId(empleadoDetalleId === e.id ? null : e.id)}
                          className={`border-b border-slate-100 transition-colors cursor-pointer ${empleadoDetalleId === e.id ? 'fila-seleccionada' : 'hover:bg-amber-50/30'}`}
                          title="Ver detalle"
                        >
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
                                <span className="text-sm font-medium text-white">{e.nombre.split(' ').map(n => n[0]).join('')}</span>
                              </div>
                              <span className="font-medium text-slate-600">{e.nombre}</span>
                            </div>
                          </td>
                          <td className="px-5 py-4 text-sm">{e.puesto || '-'}</td>
                          <td className="px-5 py-4 text-sm text-slate-400">{formatDate(e.fecha_ingreso)}</td>
                          <td className="px-5 py-4 text-sm text-amber-600 font-medium">{formatDate(e.fecha_baja)}</td>
                          {!empleadoDetalle && <td className="px-5 py-4">
                            {e.informe_baja ? (
                              <div className="max-w-xs">
                                <p className="text-sm text-slate-600 line-clamp-2">{e.informe_baja}</p>
                              </div>
                            ) : (
                              <span className="text-slate-300 text-sm">Sin informe</span>
                            )}
                          </td>}
{!empleadoDetalle && (
                          <td className="px-5 py-4 text-right" onClick={(ev) => ev.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button data-escritura
                                onClick={() => setEditandoInforme({ id: e.id, nombre: e.nombre, informe: e.informe_baja || '' })}
                                className="p-2 hover:bg-amber-100 rounded-lg transition-colors text-amber-600"
                                title="Editar informe"
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => verHistorialSueldos(e)}
                                className="p-2 hover:bg-emerald-100 rounded-lg transition-colors text-emerald-500"
                                title="Historial de sueldos"
                              >
                                <TrendingUp className="w-4 h-4" />
                              </button>
                              <button data-escritura
                                onClick={async () => {
                                  if (confirm(`¿Reactivar a ${e.nombre}?`)) {
                                    await reactivarEmpleado(e.id);
                                  }
                                }}
                                className="p-2 hover:bg-blue-100 rounded-lg transition-colors text-blue-500"
                                title="Reactivar empleado"
                              >
                                <RefreshCw className="w-4 h-4" />
                              </button>
                              <button data-escritura
                                onClick={() => { setSelectedItem(e); setShowModal('empleado'); }}
                                className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                                title="Editar datos"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {empleadoDetalle && (
                <div className="lg:col-span-5">
                  <DetalleEmpleado
                    empleado={empleadoDetalle}
                    pagos={pagos}
                    formatCurrency={formatCurrency}
                    formatDate={formatDate}
                    onCerrar={() => setEmpleadoDetalleId(null)}
                    onEditar={(emp) => { setSelectedItem(emp); setShowModal('empleado'); }}
                    onVerEstadisticas={(emp) => { setEmpleadoStats(emp); setFiltroStatsEmpleado('todos'); }}
                    onEditarInforme={(emp) => setEditandoInforme({ id: emp.id, nombre: emp.nombre, informe: emp.informe_baja || '' })}
                    onReactivar={async (emp) => { if (confirm(`¿Reactivar a ${emp.nombre}?`)) { await reactivarEmpleado(emp.id); setEmpleadoDetalleId(null); } }}
                  />
                </div>
              )}
              </div>
            )}
            </>
            )}
          </div>
        );
        })()}

        {/* Pago Proveedores */}
        {tabVisible === 'pago-proveedores' && (() => {
          // Filtrar pagos a proveedores
          const pagosFiltrados = pagos.filter(p => {
            if (p.tipo !== 'factura' || p.estado_pago !== 'confirmado') return false;
            // Filtro por proveedor: por id (referencia_id), no por el nombre dentro de la descripción
            if (filtroProveedorPagoProv !== 'todos' && parseInt(p.referencia_id) !== parseInt(filtroProveedorPagoProv)) return false;
            // Filtro por fecha específica o mes/año
            const fechaPago = new Date(p.fecha + 'T12:00:00');
            const hoy = new Date();
            hoy.setHours(0, 0, 0, 0);

            // Si hay fecha específica, filtrar solo por esa fecha
            if (filtroFechaPagoProv) {
              if (p.fecha !== filtroFechaPagoProv) return false;
            } else if (filtroMesPagoProv === 'ayer') {
              const ayer = new Date(hoy);
              ayer.setDate(ayer.getDate() - 1);
              const fechaPagoSinHora = new Date(fechaPago);
              fechaPagoSinHora.setHours(0, 0, 0, 0);
              if (fechaPagoSinHora.getTime() !== ayer.getTime()) return false;
            } else if (filtroMesPagoProv === 'ultimos7') {
              const hace7dias = new Date(hoy);
              hace7dias.setDate(hace7dias.getDate() - 7);
              if (fechaPago < hace7dias) return false;
            } else {
              if (filtroAnioPagoProv !== 'todos' && fechaPago.getFullYear() !== parseInt(filtroAnioPagoProv)) return false;
              if (filtroMesPagoProv !== 'todos' && fechaPago.getMonth() !== parseInt(filtroMesPagoProv)) return false;
            }
            return true;
          });
          const totalFiltrado = pagosFiltrados.reduce((sum, p) => sum + p.monto, 0);

          // Función para actualizar conciliación (actualiza estado local para evitar re-render)
          const toggleConciliacion = async (pagoId, valorActual) => {
            // Actualizar estado local inmediatamente
            setPagos(prev => prev.map(p =>
              p.id === pagoId ? { ...p, conciliado: !valorActual } : p
            ));
            // Guardar en Supabase
            await supabase
              .from('pagos')
              .update({ conciliado: !valorActual })
              .eq('id', pagoId);
          };

          // Función para guardar nota de conciliación
          const guardarNotaConciliacion = async (pagoId, nota) => {
            // Actualizar estado local
            setPagos(prev => prev.map(p =>
              p.id === pagoId ? { ...p, conciliado_nota: nota } : p
            ));
            // Guardar en Supabase
            await supabase
              .from('pagos')
              .update({ conciliado_nota: nota })
              .eq('id', pagoId);
          };

          // Contadores y totales para conciliación
          const pagosConciliados = pagosFiltrados.filter(p => p.conciliado).length;
          const pagosPendientesConciliar = pagosFiltrados.filter(p => !p.conciliado).length;
          const totalConciliado = pagosFiltrados.filter(p => p.conciliado).reduce((sum, p) => sum + p.monto, 0);
          const totalPorConciliar = pagosFiltrados.filter(p => !p.conciliado).reduce((sum, p) => sum + p.monto, 0);

          return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h2 className="text-lg font-bold">Pago a Proveedores</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filtroProveedorPagoProv}
                    onChange={(e) => setFiltroProveedorPagoProv(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los proveedores</option>
                    {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                  <select
                    value={filtroMesPagoProv}
                    onChange={(e) => { setFiltroMesPagoProv(e.target.value); setFiltroFechaPagoProv(''); }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los meses</option>
                    <option value="ayer">Ayer</option>
                    <option value="ultimos7">Últimos 7 días</option>
                    {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                  </select>
                  <select
                    value={filtroAnioPagoProv}
                    onChange={(e) => { setFiltroAnioPagoProv(e.target.value); setFiltroFechaPagoProv(''); }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los años</option>
                    {[...new Set(pagos.filter(p => p.tipo === 'factura').map(p => new Date(p.fecha + 'T12:00:00').getFullYear()))].sort((a, b) => b - a).map(a => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    <input
                      type="date"
                      value={filtroFechaPagoProv}
                      onChange={(e) => { setFiltroFechaPagoProv(e.target.value); if (e.target.value) { setFiltroMesPagoProv('todos'); setFiltroAnioPagoProv('todos'); } }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                    />
                    {filtroFechaPagoProv && (
                      <button
                        onClick={() => setFiltroFechaPagoProv('')}
                        className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600"
                        title="Limpiar fecha"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Solapas Pagos / Conciliación */}
              <div className="flex gap-2 border-b border-slate-200">
                <button
                  onClick={() => handleSubTabChange('pagos')}
                  className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                    subTabPagoProv === 'pagos'
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Pagos
                </button>
                <button
                  onClick={() => handleSubTabChange('conciliacion')}
                  className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
                    subTabPagoProv === 'conciliacion'
                      ? 'border-emerald-500 text-emerald-600'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  Conciliación
                  {pagosPendientesConciliar > 0 && (
                    <span className="px-1.5 py-0.5 text-xs rounded-full bg-amber-100 text-amber-700">
                      {pagosPendientesConciliar}
                    </span>
                  )}
                </button>
              </div>

              {/* Contenido según solapa activa */}
              {subTabPagoProv === 'pagos' && (
                <>
                  {/* Resumen */}
                  <div className="glass rounded-xl p-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <p className="text-xs text-slate-500">Total pagado {filtroMesPagoProv !== 'todos' ? MESES[parseInt(filtroMesPagoProv)] : ''} {filtroAnioPagoProv !== 'todos' ? filtroAnioPagoProv : ''}</p>
                        <p className="text-xs text-slate-400">{pagosFiltrados.length} pagos</p>
                      </div>
                      <p className="text-2xl font-bold text-emerald-500 mono">{formatCurrency(totalFiltrado)}</p>
                    </div>
                  </div>

                  <div className="glass rounded-2xl glow overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                            <th className="px-3 py-3 font-medium">Fecha</th>
                            <th className="px-3 py-3 font-medium">Proveedor / Factura</th>
                            <th className="px-3 py-3 font-medium">Método</th>
                            <th className="px-3 py-3 font-medium text-right">Monto</th>
                            <th className="px-3 py-3 font-medium text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagosFiltrados.length === 0 ? (
                            <tr><td colSpan="5" className="px-3 py-8 text-center text-slate-400 text-xs">No hay pagos en el período seleccionado</td></tr>
                          ) : (
                            pagosFiltrados.map(p => (
                              <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                                <td className="px-3 py-2.5 text-xs">{formatDate(p.fecha)}</td>
                                <td className="px-3 py-2.5 text-xs">{p.descripcion}</td>
                                <td className="px-3 py-2.5 text-xs text-slate-500">{p.metodo}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-emerald-500 text-xs">{formatCurrency(p.monto)}</td>
                                <td className="px-3 py-2.5 text-right">
                                  <button data-escritura onClick={() => { setSelectedItem(p); setShowModal('edit-pago'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Ver detalle">
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {subTabPagoProv === 'conciliacion' && (
                <>
                  {/* Pantalla de clave si no está autenticado */}
                  {!isConciliacionAuthValid() ? (
                    <div className="glass rounded-2xl p-8 max-w-sm mx-auto">
                      <div className="text-center mb-6">
                        <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-3">
                          <CheckCircle className="w-6 h-6 text-emerald-600" />
                        </div>
                        <h3 className="text-lg font-semibold text-slate-800">Acceso a Conciliación</h3>
                        <p className="text-sm text-slate-500 mt-1">Ingresá la clave para continuar</p>
                      </div>
                      <form onSubmit={validarClaveConciliacion}>
                        <input
                          type="password"
                          value={claveConciliacion}
                          onChange={(e) => { setClaveConciliacion(e.target.value); setErrorClaveConciliacion(false); }}
                          placeholder="Clave"
                          className={`w-full px-4 py-3 rounded-xl border ${errorClaveConciliacion ? 'border-red-400 bg-red-50' : 'border-slate-200'} focus:outline-none focus:border-emerald-500 text-center text-lg tracking-widest`}
                          autoFocus
                        />
                        {errorClaveConciliacion && (
                          <p className="text-red-500 text-xs text-center mt-2">Clave incorrecta</p>
                        )}
                        <button
                          type="submit"
                          className="w-full mt-4 px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all"
                        >
                          Ingresar
                        </button>
                      </form>
                    </div>
                  ) : (
                    <>
                      {/* Resumen Conciliación */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="glass rounded-xl p-4">
                          <div className="flex items-center gap-3">
                            <CheckCircle className="w-6 h-6 text-emerald-500" />
                            <div>
                              <p className="text-xs text-slate-500">Conciliados ({pagosConciliados})</p>
                              <p className="text-xl font-bold text-emerald-500 mono">{formatCurrency(totalConciliado)}</p>
                            </div>
                          </div>
                        </div>
                        <div className="glass rounded-xl p-4">
                          <div className="flex items-center gap-3">
                            <Clock className="w-6 h-6 text-amber-500" />
                            <div>
                              <p className="text-xs text-slate-500">Por conciliar ({pagosPendientesConciliar})</p>
                              <p className="text-xl font-bold text-amber-500 mono">{formatCurrency(totalPorConciliar)}</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="glass rounded-2xl glow overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                            <th className="px-3 py-3 font-medium w-12 text-center">Conciliado</th>
                            <th className="px-3 py-3 font-medium">Observación</th>
                            <th className="px-3 py-3 font-medium">Fecha Pago</th>
                            <th className="px-3 py-3 font-medium">Proveedor / Factura</th>
                            <th className="px-3 py-3 font-medium">Método</th>
                            <th className="px-3 py-3 font-medium text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagosFiltrados.length === 0 ? (
                            <tr><td colSpan="6" className="px-3 py-8 text-center text-slate-400 text-xs">No hay pagos en el período seleccionado</td></tr>
                          ) : (
                            pagosFiltrados.map(p => (
                              <tr key={p.id} className={`border-b border-slate-100 hover:bg-slate-50 transition-colors ${p.conciliado ? 'bg-emerald-50/50' : ''}`}>
                                <td className="px-3 py-2.5 text-center">
                                  <button data-escritura
                                    onClick={() => toggleConciliacion(p.id, p.conciliado)}
                                    className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${
                                      p.conciliado
                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                        : 'border-slate-300 hover:border-emerald-400'
                                    }`}
                                    title={p.conciliado ? 'Marcar como no conciliado' : 'Marcar como conciliado'}
                                  >
                                    {p.conciliado && <CheckCircle className="w-4 h-4" />}
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <input
                                    type="text"
                                    defaultValue={p.conciliado_nota || ''}
                                    onBlur={(e) => {
                                      if (e.target.value !== (p.conciliado_nota || '')) {
                                        guardarNotaConciliacion(p.id, e.target.value);
                                      }
                                    }}
                                    placeholder="Ej: Banco OP 123"
                                    className="w-full px-2 py-1 text-xs rounded border border-slate-200 focus:outline-none focus:border-blue-400 bg-white"
                                  />
                                </td>
                                <td className="px-3 py-2.5 text-xs">{formatDate(p.fecha)}</td>
                                <td className="px-3 py-2.5 text-xs">{p.descripcion}</td>
                                <td className="px-3 py-2.5 text-xs text-slate-500">{p.metodo}</td>
                                <td className="px-3 py-2.5 text-right font-semibold mono text-emerald-500 text-xs">{formatCurrency(p.monto)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                    </>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {/* Notas de Crédito */}
        {tabVisible === 'notas-credito' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold">Notas de Crédito Proveedores</h2>
              <div className="flex items-center gap-3">
                <div className="text-right hidden sm:block">
                  <p className="text-xs text-slate-500">Total NC</p>
                  <p className="text-lg font-bold text-purple-500 mono">{formatCurrency(notasCredito.reduce((sum, nc) => sum + nc.monto, 0))}</p>
                </div>
                <button data-escritura
                  onClick={() => { setSelectedItem(null); setShowModal('nota-credito'); }}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-500 to-purple-600 text-white font-medium hover:from-purple-600 hover:to-purple-700 transition-all text-sm"
                >
                  <Plus className="w-4 h-4" />
                  Nueva NC
                </button>
              </div>
            </div>

            <div className="glass rounded-2xl glow overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                      <th className="px-3 py-3 font-medium">Fecha</th>
                      <th className="px-3 py-3 font-medium">Número</th>
                      <th className="px-3 py-3 font-medium">Proveedor</th>
                      <th className="px-3 py-3 font-medium">Factura Asignada</th>
                      <th className="px-3 py-3 font-medium">Concepto</th>
                      <th className="px-3 py-3 font-medium text-right">Monto</th>
                      <th className="px-3 py-3 font-medium text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notasCredito.length === 0 ? (
                      <tr><td colSpan="7" className="px-3 py-8 text-center text-slate-400 text-xs">No hay notas de crédito registradas</td></tr>
                    ) : (
                      notasCredito.map(nc => (
                        <tr key={nc.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                          <td className="px-3 py-2.5 text-xs">{formatDate(nc.fecha)}</td>
                          <td className="px-3 py-2.5 text-xs font-medium">{nc.numero}</td>
                          <td className="px-3 py-2.5 text-xs">{nc.proveedor}</td>
                          <td className="px-3 py-2.5 text-xs">
                            {nc.factura_numero ? (
                              <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-xs">{nc.factura_numero}</span>
                            ) : (
                              <span className="text-slate-400">Sin asignar</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-500">{nc.concepto || '-'}</td>
                          <td className="px-3 py-2.5 text-right font-semibold mono text-purple-500 text-xs">{formatCurrency(nc.monto)}</td>
                          <td className="px-3 py-2.5 text-right">
                            <button data-escritura onClick={() => { setSelectedItem(nc); setShowModal('nota-credito'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Pago Empleados */}
        {tabVisible === 'pago-empleados' && (() => {
          const pagosEmpleados = pagos.filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado');

          // Filtrar por fecha
          const hoy = new Date();
          hoy.setHours(0, 0, 0, 0);
          const pagosFiltradosFecha = pagosEmpleados.filter(p => {
            const fechaPago = new Date(p.fecha + 'T12:00:00');
            if (filtroMesEmpleado === 'todos') return true;
            if (filtroMesEmpleado === 'ultimos7') {
              const hace7dias = new Date(hoy);
              hace7dias.setDate(hace7dias.getDate() - 7);
              return fechaPago >= hace7dias;
            }
            if (filtroMesEmpleado === 'ultimos15') {
              const hace15dias = new Date(hoy);
              hace15dias.setDate(hace15dias.getDate() - 15);
              return fechaPago >= hace15dias;
            }
            return coincideMesAnio(p.fecha, filtroMesEmpleado, filtroAnioPagoEmp);
          });

          // Filtrar por concepto
          const pagosFiltrados = pagosFiltradosFecha.filter(p => filtroConceptoEmpleado === 'todos' || p.descripcion?.includes(filtroConceptoEmpleado));

          // Calcular totales por concepto (sobre los filtrados por fecha)
          const totalPorConcepto = {};
          CONCEPTOS_EMPLEADO.forEach(c => {
            totalPorConcepto[c.label] = pagosFiltradosFecha
              .filter(p => p.descripcion?.includes(c.label))
              .reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
          });
          const totalGeneral = pagosFiltrados.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

          return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  value={filtroMesEmpleado}
                  onChange={(e) => setFiltroMesEmpleado(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs"
                >
                  <option value="todos">Todos</option>
                  <option value="ultimos7">Últ. 7 días</option>
                  <option value="ultimos15">Últ. 15 días</option>
                  {MESES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                </select>
                {!['todos', 'ultimos7', 'ultimos15'].includes(filtroMesEmpleado) && (
                  <SelectorAnio value={filtroAnioPagoEmp} onChange={setFiltroAnioPagoEmp} className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs" />
                )}
                <select
                  value={filtroConceptoEmpleado}
                  onChange={(e) => setFiltroConceptoEmpleado(e.target.value)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-xs"
                >
                  <option value="todos">Todos</option>
                  {CONCEPTOS_EMPLEADO.map(c => <option key={c.value} value={c.label}>{c.label}</option>)}
                </select>
              </div>
              <div className="flex items-center gap-2">
                {filtroConceptoEmpleado === 'todos' ? (
                  <>
                    {CONCEPTOS_EMPLEADO.map(c => (
                      totalPorConcepto[c.label] > 0 && (
                        <div key={c.value} className="text-center">
                          <p className="text-[10px] text-slate-500">{c.label}</p>
                          <p className="text-sm font-bold text-emerald-500 mono">{formatCurrency(totalPorConcepto[c.label], false)}</p>
                        </div>
                      )
                    ))}
                  </>
                ) : (
                  <div className="text-center">
                    <p className="text-[10px] text-slate-500">{filtroConceptoEmpleado}</p>
                    <p className="text-sm font-bold text-emerald-500 mono">{formatCurrency(totalGeneral, false)}</p>
                  </div>
                )}
                <div className="text-center border-l border-slate-200 pl-2 ml-1">
                  <p className="text-[10px] text-slate-500">Total</p>
                  <p className="text-sm font-bold text-blue-500 mono">{formatCurrency(totalGeneral, false)}</p>
                </div>
              </div>
              <button data-escritura
                onClick={() => { setSelectedItem({ tipo: 'sueldo' }); setShowModal('pago'); }}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-xs"
              >
                <Plus className="w-3 h-3" />
                Nuevo
              </button>
            </div>

            <div className="glass rounded-2xl glow overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                      <th className="px-3 py-3 font-medium">Fecha</th>
                      <th className="px-3 py-3 font-medium">Empleado / Concepto</th>
                      <th className="px-3 py-3 font-medium">Método</th>
                      <th className="px-3 py-3 font-medium text-right">Monto</th>
                      <th className="px-3 py-3 font-medium text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagosFiltrados.length === 0 ? (
                      <tr><td colSpan="5" className="px-3 py-8 text-center text-slate-400 text-xs">No hay pagos con los filtros seleccionados</td></tr>
                    ) : (
                      pagosFiltrados.map(p => (
                          <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                            <td className="px-3 py-2.5 text-xs">{formatDate(p.fecha)}</td>
                            <td className="px-3 py-2.5 text-xs">{p.descripcion}</td>
                            <td className="px-3 py-2.5 text-xs text-slate-500">{p.metodo}</td>
                            <td className="px-3 py-2.5 text-right font-semibold mono text-emerald-500 text-xs">{formatCurrency(p.monto)}</td>
                            <td className="px-3 py-2.5 text-right">
                              <button data-escritura onClick={() => { setSelectedItem(p); setShowModal('edit-pago'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors" title="Editar">
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
        })()}

        {/* Pagos - Consulta General */}
        {tabVisible === 'pagos' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
              <h2 className="text-lg font-bold">Consulta de Pagos</h2>
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <select
                  value={filtroMesPago}
                  onChange={(e) => setFiltroMesPago(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                >
                  <option value="todos">Todos los meses</option>
                  {MESES.map((mes, index) => (
                    <option key={index} value={index}>{mes}</option>
                  ))}
                </select>
                {filtroMesPago !== 'todos' && (
                  <SelectorAnio value={filtroAnioPago} onChange={setFiltroAnioPago} className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm" />
                )}
                <select
                  value={filtroTipoPago}
                  onChange={(e) => setFiltroTipoPago(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                >
                  <option value="todos">Todos los tipos</option>
                  <option value="factura">Proveedores</option>
                  <option value="sueldo">Empleados</option>
                  <option value="evento">Evento</option>
                  <option value="evento_parcial">Evento Parcial</option>
                  <option value="nc">Notas de Crédito</option>
                </select>
                <select
                  value={filtroMetodoPago}
                  onChange={(e) => setFiltroMetodoPago(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                >
                  <option value="todos">Todas las formas</option>
                  <option value="Efectivo">Efectivo</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Mercado Pago">Mercado Pago</option>
                  <option value="E-Cheq">E-Cheq</option>
                </select>
              </div>
            </div>

            {/* Resumen */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="glass rounded-xl p-3">
                <p className="text-xs text-slate-500">Total Proveedores</p>
                <p className="text-lg font-bold text-blue-500 mono">
                  {formatCurrency(pagos
                    .filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado')
                    .filter(p => filtroMesPago === 'todos' || coincideMesAnio(p.fecha, filtroMesPago, filtroAnioPago))
                    .filter(p => filtroMetodoPago === 'todos' || p.metodo === filtroMetodoPago)
                    .reduce((sum, p) => sum + p.monto, 0), false)}
                </p>
              </div>
              <div className="glass rounded-xl p-3">
                <p className="text-xs text-slate-500">Total Empleados</p>
                <p className="text-lg font-bold text-cyan-500 mono">
                  {formatCurrency(pagos
                    .filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado')
                    .filter(p => filtroMesPago === 'todos' || coincideMesAnio(p.fecha, filtroMesPago, filtroAnioPago))
                    .filter(p => filtroMetodoPago === 'todos' || p.metodo === filtroMetodoPago)
                    .reduce((sum, p) => sum + p.monto, 0), false)}
                </p>
              </div>
              <div className="glass rounded-xl p-3">
                <p className="text-xs text-slate-500">Total General</p>
                <p className="text-lg font-bold text-emerald-500 mono">
                  {formatCurrency(pagos
                    .filter(p => p.estado_pago === 'confirmado')
                    .filter(p => filtroTipoPago === 'todos' || p.tipo === filtroTipoPago)
                    .filter(p => filtroMesPago === 'todos' || coincideMesAnio(p.fecha, filtroMesPago, filtroAnioPago))
                    .filter(p => filtroMetodoPago === 'todos' || p.metodo === filtroMetodoPago)
                    .reduce((sum, p) => sum + p.monto, 0), false)}
                </p>
              </div>
            </div>

            <div className="glass rounded-2xl glow overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                      <th className="px-3 py-3 font-medium">Fecha</th>
                      <th className="px-3 py-3 font-medium">Tipo</th>
                      <th className="px-3 py-3 font-medium">Descripción</th>
                      <th className="px-3 py-3 font-medium">Método</th>
                      <th className="px-3 py-3 font-medium text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagosYNC
                      .filter(p => filtroTipoPago === 'todos' || p.tipo === filtroTipoPago)
                      .filter(p => filtroMesPago === 'todos' || coincideMesAnio(p.fecha, filtroMesPago, filtroAnioPago))
                      .filter(p => filtroMetodoPago === 'todos' || p.metodo === filtroMetodoPago)
                      .length === 0 ? (
                      <tr><td colSpan="5" className="px-3 py-8 text-center text-slate-400 text-xs">No hay pagos con los filtros seleccionados</td></tr>
                    ) : (
                      pagosYNC
                        .filter(p => filtroTipoPago === 'todos' || p.tipo === filtroTipoPago)
                        .filter(p => filtroMesPago === 'todos' || coincideMesAnio(p.fecha, filtroMesPago, filtroAnioPago))
                        .filter(p => filtroMetodoPago === 'todos' || p.metodo === filtroMetodoPago)
                        .map(p => (
                          <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                            <td className="px-3 py-2.5 text-xs">{formatDate(p.fecha)}</td>
                            <td className="px-3 py-2.5">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                                p.tipo === 'factura' ? 'bg-blue-500/15 text-blue-700' :
                                p.tipo === 'nc' ? 'bg-purple-500/15 text-purple-700' :
                                'bg-cyan-500/15 text-cyan-700'
                              }`}>
                                {p.tipo === 'factura' ? 'Proveedor' : p.tipo === 'nc' ? 'NC' : 'Empleado'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-xs">{p.descripcion}</td>
                            <td className="px-3 py-2.5 text-xs text-slate-500">{p.metodo}</td>
                            <td className={`px-3 py-2.5 text-right font-semibold mono text-xs ${p.tipo === 'nc' ? 'text-purple-500' : 'text-emerald-500'}`}>{formatCurrency(p.monto)}</td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ORDENES DE PAGO */}
        {tabVisible === 'ordenes-pago' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
              <h2 className="text-lg font-bold">Órdenes de Pago</h2>
            </div>

            {/* Órdenes pendientes de PROVEEDORES */}
            {ordenesPago.filter(o => o.estado === 'pendiente' && (o.tipo === 'proveedores' || !o.tipo)).length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-blue-600 flex items-center gap-2">
                  <Truck className="w-4 h-4" />
                  Proveedores - Pendientes
                </h3>
                {ordenesPago.filter(o => o.estado === 'pendiente' && (o.tipo === 'proveedores' || !o.tipo)).map(orden => {
                  const pagosOrden = pagos.filter(p => p.orden_pago_id === orden.id && p.estado_pago === 'pendiente');
                  const totalOrden = pagosOrden.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

                  return (
                    <div key={orden.id} className="glass rounded-xl p-4 border-2 border-blue-200">
                      <div className="flex justify-between items-start mb-3">
                        <div>
                          <p className="font-semibold">Orden #{orden.id}</p>
                          <p className="text-xs text-slate-500">{formatDate(orden.fecha)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold text-blue-600 mono">{formatCurrency(totalOrden)}</p>
                          <p className="text-xs text-slate-500">{pagosOrden.length} pago(s)</p>
                        </div>
                      </div>

                      {/* Lista de pagos en la orden */}
                      <div className="space-y-2 mb-4">
                        {pagosOrden.map(p => (
                          <div key={p.id} className="flex justify-between items-center bg-white/50 rounded-lg p-2 text-sm">
                            <div className="flex-1">
                              <p className="font-medium text-xs">{p.descripcion}</p>
                              <p className="text-xs text-slate-400">{p.metodo}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold mono text-sm">{formatCurrency(p.monto)}</span>
                              <button data-escritura
                                onClick={() => {
                                  if (confirm('¿Quitar este pago de la orden?')) {
                                    anularPagoDeOrden(p.id);
                                  }
                                }}
                                className="p-1 text-red-500 hover:bg-red-50 rounded"
                                title="Quitar de la orden"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Botones de acción */}
                      <div className="flex gap-2">
                        <button data-escritura
                          onClick={() => {
                            if (confirm('¿Confirmar esta orden de pago? Los pagos serán aplicados.')) {
                              confirmarOrdenPago(orden.id);
                            }
                          }}
                          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm"
                        >
                          <CheckCircle className="w-4 h-4" />
                          Confirmar Orden
                        </button>
                        <button data-escritura
                          onClick={() => {
                            if (confirm('¿Anular toda la orden? Se eliminarán todos los pagos pendientes.')) {
                              anularOrdenPago(orden.id);
                            }
                          }}
                          className="px-4 py-2 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 transition-all text-sm"
                        >
                          Anular
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Órdenes pendientes de EMPLEADOS (agrupadas por método de pago) */}
            {ordenesPago.filter(o => o.estado === 'pendiente' && o.tipo === 'empleados').length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-cyan-600 flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  Empleados - Pendientes
                </h3>
                {ordenesPago.filter(o => o.estado === 'pendiente' && o.tipo === 'empleados').map(orden => {
                  const pagosOrden = pagos.filter(p => p.orden_pago_id === orden.id && p.estado_pago === 'pendiente');
                  const totalOrden = pagosOrden.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

                  return (
                    <div key={orden.id} className="glass rounded-xl p-4 border-2 border-cyan-200">
                      <div className="flex justify-between items-start mb-3">
                        <div>
                          <p className="font-semibold flex items-center gap-2">
                            Orden #{orden.id}
                            <span className="px-2 py-0.5 text-xs bg-cyan-100 text-cyan-700 rounded-full">
                              {orden.metodo_pago || 'Sin método'}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">{formatDate(orden.fecha)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold text-cyan-600 mono">{formatCurrency(totalOrden)}</p>
                          <p className="text-xs text-slate-500">{pagosOrden.length} pago(s)</p>
                        </div>
                      </div>

                      {/* Lista de pagos en la orden */}
                      <div className="space-y-2 mb-4">
                        {pagosOrden.map(p => (
                          <div key={p.id} className="flex justify-between items-center bg-white/50 rounded-lg p-2 text-sm">
                            <div className="flex-1">
                              <p className="font-medium text-xs">{p.descripcion}</p>
                              <p className="text-xs text-slate-400">{formatDate(p.fecha)}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold mono text-sm">{formatCurrency(p.monto)}</span>
                              <button data-escritura
                                onClick={() => {
                                  if (confirm('¿Quitar este pago de la orden?')) {
                                    anularPagoDeOrden(p.id);
                                  }
                                }}
                                className="p-1 text-red-500 hover:bg-red-50 rounded"
                                title="Quitar de la orden"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Botones de acción */}
                      <div className="flex gap-2">
                        <button data-escritura
                          onClick={() => {
                            if (confirm('¿Confirmar esta orden de pago? Los pagos serán aplicados.')) {
                              confirmarOrdenPago(orden.id);
                            }
                          }}
                          className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm"
                        >
                          <CheckCircle className="w-4 h-4" />
                          Confirmar Orden
                        </button>
                        <button data-escritura
                          onClick={() => {
                            if (confirm('¿Anular toda la orden? Se eliminarán todos los pagos pendientes.')) {
                              anularOrdenPago(orden.id);
                            }
                          }}
                          className="px-4 py-2 rounded-xl border border-red-200 text-red-500 hover:bg-red-50 transition-all text-sm"
                        >
                          Anular
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Mensaje si no hay órdenes pendientes */}
            {ordenesPago.filter(o => o.estado === 'pendiente').length === 0 && (
              <div className="glass rounded-xl p-8 text-center">
                <CheckCircle className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
                <p className="text-slate-500">No hay órdenes pendientes de confirmación</p>
                <p className="text-xs text-slate-400 mt-1">Los pagos a proveedores y empleados aparecerán aquí para su aprobación</p>
              </div>
            )}

            {/* Historial de órdenes confirmadas */}
            {ordenesPago.filter(o => o.estado === 'confirmada').length > 0 && (
              <div className="space-y-3 mt-6">
                <h3 className="text-sm font-semibold text-emerald-600 flex items-center gap-2">
                  <CheckCircle className="w-4 h-4" />
                  Órdenes Confirmadas
                  <span className="text-xs text-slate-400 font-normal ml-2">(click para ver detalle)</span>
                </h3>
                <div className="space-y-2">
                  {ordenesPago.filter(o => o.estado === 'confirmada').slice(0, 20).map(orden => {
                    const pagosOrden = pagos.filter(p => p.orden_pago_id === orden.id);
                    const pagosPendientesOrden = pagosOrden.filter(p => p.estado_pago === 'pendiente');
                    const totalOrden = pagosOrden.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
                    const isExpanded = ordenSeleccionada === orden.id;
                    return (
                      <div key={orden.id} className={`glass rounded-xl overflow-hidden ${pagosPendientesOrden.length > 0 ? 'ring-2 ring-amber-400' : ''}`}>
                        <div
                          className="flex justify-between items-center p-3 cursor-pointer hover:bg-slate-50 transition-colors"
                          onClick={() => setOrdenSeleccionada(isExpanded ? null : orden.id)}
                        >
                          <div className="flex items-center gap-3">
                            <span className={`transform transition-transform ${isExpanded ? 'rotate-90' : ''}`}>
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            </span>
                            <span className="font-medium">Orden #{orden.id}</span>
                            <span className={`px-2 py-0.5 text-xs rounded-full font-medium ${orden.tipo === 'empleados' ? 'bg-cyan-100 text-cyan-700' : 'bg-blue-100 text-blue-700'}`}>
                              {orden.tipo === 'empleados' ? `Emp - ${orden.metodo_pago || ''}` : 'Prov'}
                            </span>
                            <span className="text-xs text-slate-500">{formatDate(orden.fecha)}</span>
                            {pagosPendientesOrden.length > 0 && (
                              <span className="px-2 py-0.5 text-xs bg-amber-100 text-amber-700 rounded-full font-medium">
                                {pagosPendientesOrden.length} por confirmar
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-4">
                            <span className="text-xs text-slate-500">{pagosOrden.length} pago(s)</span>
                            <span className="font-semibold mono text-emerald-600">{formatCurrency(totalOrden)}</span>
                          </div>
                        </div>
                        {isExpanded && (
                          <div className="border-t border-slate-100 p-3 bg-slate-50/50">
                            <div className="space-y-2">
                              {pagosOrden.map(p => (
                                <div key={p.id} className={`flex justify-between items-center rounded-lg p-2 text-sm ${p.estado_pago === 'pendiente' ? 'bg-amber-50 border border-amber-200' : 'bg-white'}`}>
                                  <div className="flex-1">
                                    <p className="font-medium text-xs">{p.descripcion}</p>
                                    <p className="text-xs text-slate-400">{p.metodo} - {formatDate(p.fecha)}</p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {p.estado_pago === 'pendiente' && (
                                      <button data-escritura
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          confirmarPagoIndividual(p.id);
                                        }}
                                        className="px-2 py-1 text-xs bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 transition-colors"
                                        title="Confirmar este pago"
                                      >
                                        Confirmar
                                      </button>
                                    )}
                                    <span className={`font-semibold mono text-sm ${p.estado_pago === 'pendiente' ? 'text-amber-600' : 'text-emerald-600'}`}>{formatCurrency(p.monto)}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="mt-3 pt-2 border-t border-slate-200 flex justify-end">
                              <span className="text-sm font-bold mono text-emerald-600">Total: {formatCurrency(totalOrden)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* INFORMES */}
        {tabVisible === 'informes' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0">
            {/* Columna izquierda: índice de informes y período, como el sumario de un diario */}
            <aside className="lg:col-span-3 lg:pr-6 lg:border-r border-slate-200 space-y-4">
              <h2 className="font-serif text-2xl font-semibold text-slate-800 pb-2 border-b-2 border-slate-800">Informes</h2>
              <div className={informeActivo === 'gastos-tipo' ? 'hidden' : ''}>
                <p className="text-xs uppercase tracking-wide text-slate-500 mb-1.5">Período</p>
                <div className="flex lg:flex-col gap-2">
                  <select
                    value={filtroAnioInforme}
                    onChange={(e) => setFiltroAnioInforme(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los años</option>
                    {aniosHastaHoy().slice().reverse().map(a => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                  <select
                    value={filtroMesInforme}
                    onChange={(e) => setFiltroMesInforme(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50 text-sm"
                  >
                    <option value="todos">Todos los meses</option>
                    {MESES.map((mes, index) => (
                      <option key={index} value={index}>{mes}</option>
                    ))}
                  </select>
                </div>
              </div>
              <nav>
                <p className="text-xs uppercase tracking-wide text-slate-500 mb-1">Ver</p>
                <div className="flex lg:flex-col flex-wrap gap-x-4">
                  {[
                    { id: 'gastos-tipo', label: 'Resultado mensual' },
                    { id: 'saldo-proveedor', label: 'Saldo por proveedor' },
                    { id: 'compras-proveedor', label: 'Compras por proveedor' },
                    { id: 'compras-rubro', label: 'Compras por rubro' },
                    { id: 'pagos-mes', label: 'Pagos del mes' },
                    { id: 'modificaciones', label: 'Modificaciones' },
                    { id: 'anulaciones', label: 'Anulaciones' },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => { setInformeActivo(tab.id); setMesInicialResultado(null); }}
                      className={`text-left py-2 text-sm lg:border-b border-slate-200 transition-colors ${
                        informeActivo === tab.id
                          ? 'font-semibold text-slate-900 lg:pl-2 lg:border-l-2 lg:border-l-red-500'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </nav>
            </aside>

            {/* Columna derecha: el informe elegido */}
            <section className="lg:col-span-9 lg:pl-6 space-y-4 min-w-0">
            {/* INFORME: Resultado mensual (ventas de Gajo − gastos por tipo) */}
            {informeActivo === 'gastos-tipo' && (
              <GastosPorTipo key={mesInicialResultado ? `${mesInicialResultado.anio}-${mesInicialResultado.mes}` : 'actual'} mesInicial={mesInicialResultado} facturas={facturas} notasCredito={notasCredito} pagos={pagos} proveedores={proveedores} formatCurrency={formatCurrency} formatDate={formatDate} />
            )}

            {/* INFORME: Saldo por Proveedor */}
            {informeActivo === 'saldo-proveedor' && (
              <div className="space-y-4">
                {(() => {
                  // Calcular saldo por proveedor
                  const saldosPorProveedor = proveedores.map(prov => {
                    // Facturas pendientes del proveedor
                    const facturasProveedor = facturas.filter(f => f.proveedor_id === prov.id && f.estado !== 'pagada');
                    const totalFacturas = facturasProveedor.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);

                    // Pagos confirmados al proveedor (matching por proveedor + número)
                    const pagosProveedor = pagos
                      .filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado' && p.descripcion)
                      .filter(p => facturasProveedor.some(f => pagoEsDeFactura(p, f)))
                      .reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

                    // NC del proveedor aplicadas a facturas pendientes
                    const ncProveedor = notasCredito
                      .filter(nc => nc.proveedor_id === prov.id && facturasProveedor.some(f => f.id === nc.factura_id))
                      .reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);

                    const saldo = totalFacturas - pagosProveedor - ncProveedor;

                    return {
                      ...prov,
                      totalFacturas,
                      pagado: pagosProveedor,
                      nc: ncProveedor,
                      saldo,
                      cantidadFacturas: facturasProveedor.length
                    };
                  }).filter(p => p.saldo > 0).sort((a, b) => b.saldo - a.saldo);

                  const totalGeneral = saldosPorProveedor.reduce((sum, p) => sum + p.saldo, 0);

                  // Saldos a favor: cuenta COMPLETA del proveedor (todas sus facturas - pagos confirmados - todas sus NC).
                  // La tabla de arriba solo mira facturas pendientes, así que un sobrepago nunca aparecía.
                  const saldosAFavor = proveedores.map(prov => {
                    const facturado = facturas.filter(f => f.proveedor_id === prov.id).reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                    const pagado = pagos
                      .filter(p => p.tipo === 'factura' && p.estado_pago === 'confirmado' && parseInt(p.referencia_id) === prov.id)
                      .reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
                    const nc = notasCredito.filter(n => n.proveedor_id === prov.id).reduce((sum, n) => sum + (parseFloat(n.monto) || 0), 0);
                    return { ...prov, aFavor: redondear2(pagado + nc - facturado) };
                  }).filter(p => p.aFavor >= 0.01).sort((a, b) => b.aFavor - a.aFavor);
                  const totalAFavor = saldosAFavor.reduce((sum, p) => sum + p.aFavor, 0);

                  return (
                    <>
                      {/* Resumen total */}
                      <div className="glass rounded-xl p-4 border-l-4 border-amber-400">
                        <p className="text-xs text-slate-500">Total Adeudado a Proveedores</p>
                        <p className="text-2xl font-bold text-amber-600 mono">{formatCurrency(totalGeneral)}</p>
                        <p className="text-xs text-slate-400 mt-1">{saldosPorProveedor.length} proveedores con saldo pendiente</p>
                      </div>

                      {/* Tabla de saldos */}
                      <div className="glass rounded-xl overflow-hidden">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                              <th className="px-4 py-3 font-medium">Proveedor</th>
                              <th className="px-4 py-3 font-medium text-center">Facturas</th>
                              <th className="px-4 py-3 font-medium text-right">Total Fact.</th>
                              <th className="px-4 py-3 font-medium text-right">Pagado</th>
                              <th className="px-4 py-3 font-medium text-right">NC</th>
                              <th className="px-4 py-3 font-medium text-right">Saldo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {saldosPorProveedor.length === 0 ? (
                              <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-400 text-xs">No hay saldos pendientes</td></tr>
                            ) : (
                              saldosPorProveedor.map(p => (
                                <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                                  <td className="px-4 py-3 font-medium">{p.nombre}</td>
                                  <td className="px-4 py-3 text-center text-slate-500">{p.cantidadFacturas}</td>
                                  <td className="px-4 py-3 text-right mono text-slate-600">{formatCurrency(p.totalFacturas)}</td>
                                  <td className="px-4 py-3 text-right mono text-emerald-600">{formatCurrency(p.pagado)}</td>
                                  <td className="px-4 py-3 text-right mono text-purple-600">{formatCurrency(p.nc)}</td>
                                  <td className="px-4 py-3 text-right font-bold mono text-amber-600">{formatCurrency(p.saldo)}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                          {saldosPorProveedor.length > 0 && (
                            <tfoot>
                              <tr className="bg-slate-50 font-semibold">
                                <td className="px-4 py-3">TOTAL</td>
                                <td className="px-4 py-3 text-center">{saldosPorProveedor.reduce((sum, p) => sum + p.cantidadFacturas, 0)}</td>
                                <td className="px-4 py-3 text-right mono">{formatCurrency(saldosPorProveedor.reduce((sum, p) => sum + p.totalFacturas, 0))}</td>
                                <td className="px-4 py-3 text-right mono text-emerald-600">{formatCurrency(saldosPorProveedor.reduce((sum, p) => sum + p.pagado, 0))}</td>
                                <td className="px-4 py-3 text-right mono text-purple-600">{formatCurrency(saldosPorProveedor.reduce((sum, p) => sum + p.nc, 0))}</td>
                                <td className="px-4 py-3 text-right mono text-amber-600">{formatCurrency(totalGeneral)}</td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>

                      {/* Saldos a favor (pagos de más) */}
                      {saldosAFavor.length > 0 && (
                        <div className="glass rounded-xl overflow-hidden">
                          <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-baseline">
                            <div>
                              <p className="text-sm font-semibold text-slate-800">Saldos a favor</p>
                              <p className="text-xs text-slate-400">Se les pagó de más: corresponde devolución o NC</p>
                            </div>
                            <p className="font-bold mono text-slate-800">{formatCurrency(totalAFavor)}</p>
                          </div>
                          <table className="w-full text-sm">
                            <tbody>
                              {saldosAFavor.map(p => (
                                <tr key={p.id} className="border-b border-slate-100">
                                  <td className="px-4 py-2 font-medium">{p.nombre}</td>
                                  <td className="px-4 py-2 text-right mono">{formatCurrency(p.aFavor)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* INFORME: Anulaciones */}
            {informeActivo === 'anulaciones' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="glass rounded-xl p-4 border-l-4 border-red-400">
                    <p className="text-xs text-slate-500">Facturas Anuladas</p>
                    <p className="text-2xl font-bold text-red-500">
                      {anulaciones.filter(a => a.tipo === 'factura').filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).length}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Total: {formatCurrency(anulaciones.filter(a => a.tipo === 'factura').filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).reduce((sum, a) => sum + (parseFloat(a.datos_originales?.monto) || 0), 0))}
                    </p>
                  </div>
                  <div className="glass rounded-xl p-4 border-l-4 border-orange-400">
                    <p className="text-xs text-slate-500">Pagos Anulados</p>
                    <p className="text-2xl font-bold text-orange-500">
                      {anulaciones.filter(a => a.tipo === 'pago').filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).length}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Total: {formatCurrency(anulaciones.filter(a => a.tipo === 'pago').filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).reduce((sum, a) => sum + (parseFloat(a.datos_originales?.monto) || 0), 0))}
                    </p>
                  </div>
                </div>
                <div className="glass rounded-2xl glow overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-slate-400 text-xs border-b border-slate-200 bg-slate-50">
                          <th className="px-4 py-3 font-medium">Fecha</th>
                          <th className="px-4 py-3 font-medium">Tipo</th>
                          <th className="px-4 py-3 font-medium">Detalle</th>
                          <th className="px-4 py-3 font-medium text-right">Monto</th>
                          <th className="px-4 py-3 font-medium">Motivo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {anulaciones.filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).length === 0 ? (
                          <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-400 text-sm">No hay anulaciones</td></tr>
                        ) : (
                          anulaciones.filter(a => (filtroAnioInforme === 'todos' || new Date(a.fecha_anulacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(a.fecha_anulacion).getMonth() === parseInt(filtroMesInforme))).map(a => (
                            <tr key={a.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-4 py-3 text-xs">{new Date(a.fecha_anulacion).toLocaleDateString('es-AR')}</td>
                              <td className="px-4 py-3">
                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${a.tipo === 'factura' ? 'bg-red-500/15 text-red-700' : 'bg-orange-500/15 text-orange-700'}`}>
                                  {a.tipo === 'factura' ? 'Factura' : 'Pago'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs">
                                {a.tipo === 'factura' ? `${a.datos_originales?.proveedor} - Fact. ${a.datos_originales?.numero}` : a.datos_originales?.descripcion}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold mono text-red-500">{formatCurrency(a.datos_originales?.monto || 0)}</td>
                              <td className="px-4 py-3 text-xs text-slate-500">{a.motivo}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* INFORME: Modificaciones */}
            {informeActivo === 'modificaciones' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="glass rounded-xl p-4 border-l-4 border-purple-400">
                    <p className="text-xs text-slate-500">Total Modificaciones</p>
                    <p className="text-2xl font-bold text-purple-500">
                      {modificaciones.filter(m => (filtroAnioInforme === 'todos' || new Date(m.fecha_modificacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(m.fecha_modificacion).getMonth() === parseInt(filtroMesInforme))).length}
                    </p>
                  </div>
                  <div className="glass rounded-xl p-4 border-l-4 border-blue-400">
                    <p className="text-xs text-slate-500">Diferencia Neta</p>
                    <p className="text-2xl font-bold text-blue-500 mono">
                      {formatCurrency(modificaciones.filter(m => (filtroAnioInforme === 'todos' || new Date(m.fecha_modificacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(m.fecha_modificacion).getMonth() === parseInt(filtroMesInforme))).reduce((sum, m) => sum + ((parseFloat(m.valor_nuevo) || 0) - (parseFloat(m.valor_anterior) || 0)), 0))}
                    </p>
                  </div>
                </div>
                <div className="glass rounded-2xl glow overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-slate-400 text-xs border-b border-slate-200 bg-slate-50">
                          <th className="px-4 py-3 font-medium">Fecha</th>
                          <th className="px-4 py-3 font-medium">Tipo</th>
                          <th className="px-4 py-3 font-medium">Detalle</th>
                          <th className="px-4 py-3 font-medium text-right">Anterior</th>
                          <th className="px-4 py-3 font-medium text-right">Nuevo</th>
                          <th className="px-4 py-3 font-medium">Motivo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {modificaciones.filter(m => (filtroAnioInforme === 'todos' || new Date(m.fecha_modificacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(m.fecha_modificacion).getMonth() === parseInt(filtroMesInforme))).length === 0 ? (
                          <tr><td colSpan="6" className="px-4 py-8 text-center text-slate-400 text-sm">No hay modificaciones</td></tr>
                        ) : (
                          modificaciones.filter(m => (filtroAnioInforme === 'todos' || new Date(m.fecha_modificacion).getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(m.fecha_modificacion).getMonth() === parseInt(filtroMesInforme))).map(m => (
                            <tr key={m.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-4 py-3 text-xs">{new Date(m.fecha_modificacion).toLocaleDateString('es-AR')}</td>
                              <td className="px-4 py-3">
                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${m.tipo === 'factura' ? 'bg-blue-500/15 text-blue-700' : 'bg-purple-500/15 text-purple-700'}`}>
                                  {m.tipo === 'pago' ? 'Pago' : m.tipo === 'factura' ? 'Factura' : m.tipo}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs">{m.tipo === 'factura' ? `${m.datos_originales?.proveedor || proveedores.find(p => p.id === m.datos_originales?.proveedor_id)?.nombre || ''} - Fact. ${m.datos_originales?.numero || ''}` : (m.datos_originales?.descripcion || '-')}</td>
                              <td className="px-4 py-3 text-right font-semibold mono text-slate-500">{formatCurrency(m.valor_anterior || 0)}</td>
                              <td className="px-4 py-3 text-right font-semibold mono text-purple-600">{formatCurrency(m.valor_nuevo || 0)}</td>
                              <td className="px-4 py-3 text-xs text-slate-500">{m.motivo}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* INFORME: Compras por Proveedor */}
            {informeActivo === 'compras-proveedor' && (() => {
              const facturasFiltradas = facturas.filter(f => (filtroAnioInforme === 'todos' || new Date(f.fecha + 'T12:00:00').getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(f.fecha + 'T12:00:00').getMonth() === parseInt(filtroMesInforme)));
              const comprasPorProveedor = proveedores.map(p => {
                const facturasProveedor = facturasFiltradas.filter(f => f.proveedor_id === p.id);
                const total = facturasProveedor.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                return { ...p, facturas: facturasProveedor.length, total };
              }).filter(p => p.total > 0).sort((a, b) => b.total - a.total);
              const totalGeneral = comprasPorProveedor.reduce((sum, p) => sum + p.total, 0);

              return (
                <div className="space-y-4">
                  <div className="glass rounded-xl p-4">
                    <p className="text-xs text-slate-500">Total Compras</p>
                    <p className="text-2xl font-bold text-blue-500 mono">{formatCurrency(totalGeneral)}</p>
                    <p className="text-xs text-slate-400">{comprasPorProveedor.length} proveedores</p>
                  </div>
                  <div className="glass rounded-2xl glow overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200 bg-slate-50">
                            <th className="px-4 py-3 font-medium">Proveedor</th>
                            <th className="px-4 py-3 font-medium">Categoría</th>
                            <th className="px-4 py-3 font-medium text-center">Facturas</th>
                            <th className="px-4 py-3 font-medium text-right">Total</th>
                            <th className="px-4 py-3 font-medium text-right">%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {comprasPorProveedor.length === 0 ? (
                            <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-400 text-sm">No hay compras en el período</td></tr>
                          ) : (
                            comprasPorProveedor.map(p => (
                              <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                                <td className="px-4 py-3 font-medium">{p.nombre}</td>
                                <td className="px-4 py-3 text-xs text-slate-500">{CATEGORIAS_PROVEEDOR.find(c => c.value === p.categoria)?.label || '-'}</td>
                                <td className="px-4 py-3 text-center">{p.facturas}</td>
                                <td className="px-4 py-3 text-right font-semibold mono text-blue-500">{formatCurrency(p.total)}</td>
                                <td className="px-4 py-3 text-right text-xs text-slate-500">{((p.total / totalGeneral) * 100).toFixed(1)}%</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {comprasPorProveedor.length > 0 && (
                          <tfoot>
                            <tr className="bg-slate-50 font-bold">
                              <td className="px-4 py-3" colSpan="3">TOTAL</td>
                              <td className="px-4 py-3 text-right mono text-blue-600">{formatCurrency(totalGeneral)}</td>
                              <td className="px-4 py-3 text-right">100%</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* INFORME: Compras por Rubro */}
            {informeActivo === 'compras-rubro' && (() => {
              const facturasFiltradas = facturas.filter(f => (filtroAnioInforme === 'todos' || new Date(f.fecha + 'T12:00:00').getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(f.fecha + 'T12:00:00').getMonth() === parseInt(filtroMesInforme)));
              let comprasPorRubro = CATEGORIAS_PROVEEDOR.map(cat => {
                const proveedoresRubro = proveedores.filter(p => p.categoria === cat.value);
                const facturasRubro = facturasFiltradas.filter(f => proveedoresRubro.some(p => p.id === f.proveedor_id));
                const total = facturasRubro.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0);
                return { ...cat, facturas: facturasRubro.length, proveedores: proveedoresRubro.length, total };
              });
              // Proveedores sin categoría o con una que ya no está en la lista: antes quedaban afuera sin aviso
              // y el total no coincidía con "Compras por Proveedor"
              const categoriasValidas = new Set(CATEGORIAS_PROVEEDOR.map(c => c.value));
              const proveedoresSinRubro = proveedores.filter(p => !categoriasValidas.has(p.categoria));
              const facturasSinRubro = facturasFiltradas.filter(f => proveedoresSinRubro.some(p => p.id === f.proveedor_id));
              comprasPorRubro.push({
                value: '__sin_categoria',
                label: 'Sin categoría',
                facturas: facturasSinRubro.length,
                proveedores: proveedoresSinRubro.length,
                total: facturasSinRubro.reduce((sum, f) => sum + (parseFloat(f.monto) || 0), 0)
              });
              comprasPorRubro = comprasPorRubro.filter(r => r.total > 0).sort((a, b) => b.total - a.total);
              const totalGeneral = comprasPorRubro.reduce((sum, r) => sum + r.total, 0);

              return (
                <div className="space-y-4">
                  <div className="glass rounded-xl p-4">
                    <p className="text-xs text-slate-500">Total por Rubro</p>
                    <p className="text-2xl font-bold text-purple-500 mono">{formatCurrency(totalGeneral)}</p>
                    <p className="text-xs text-slate-400">{comprasPorRubro.length} rubros con movimiento</p>
                  </div>
                  <div className="glass rounded-2xl glow overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200 bg-slate-50">
                            <th className="px-4 py-3 font-medium">Rubro</th>
                            <th className="px-4 py-3 font-medium text-center">Proveedores</th>
                            <th className="px-4 py-3 font-medium text-center">Facturas</th>
                            <th className="px-4 py-3 font-medium text-right">Total</th>
                            <th className="px-4 py-3 font-medium text-right">%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {comprasPorRubro.length === 0 ? (
                            <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-400 text-sm">No hay compras en el período</td></tr>
                          ) : (
                            comprasPorRubro.map(r => (
                              <tr key={r.value} className="border-b border-slate-100 hover:bg-slate-50">
                                <td className="px-4 py-3 font-medium">{r.label}</td>
                                <td className="px-4 py-3 text-center text-slate-500">{r.proveedores}</td>
                                <td className="px-4 py-3 text-center">{r.facturas}</td>
                                <td className="px-4 py-3 text-right font-semibold mono text-purple-500">{formatCurrency(r.total)}</td>
                                <td className="px-4 py-3 text-right text-xs text-slate-500">{((r.total / totalGeneral) * 100).toFixed(1)}%</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {comprasPorRubro.length > 0 && (
                          <tfoot>
                            <tr className="bg-slate-50 font-bold">
                              <td className="px-4 py-3" colSpan="3">TOTAL</td>
                              <td className="px-4 py-3 text-right mono text-purple-600">{formatCurrency(totalGeneral)}</td>
                              <td className="px-4 py-3 text-right">100%</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* INFORME: Pagos del Mes */}
            {informeActivo === 'pagos-mes' && (() => {
              const pagosFiltrados = pagos.filter(p => p.estado_pago === 'confirmado' && (filtroAnioInforme === 'todos' || new Date(p.fecha + 'T12:00:00').getFullYear() === parseInt(filtroAnioInforme)) && (filtroMesInforme === 'todos' || new Date(p.fecha + 'T12:00:00').getMonth() === parseInt(filtroMesInforme)));
              const pagosProveedores = pagosFiltrados.filter(p => p.tipo === 'factura');
              const pagosEmpleados = pagosFiltrados.filter(p => p.tipo === 'sueldo');
              const totalProveedores = pagosProveedores.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
              const totalEmpleados = pagosEmpleados.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
              const totalGeneral = totalProveedores + totalEmpleados;

              // Agrupar por método de pago
              const pagosPorMetodo = ['Efectivo', 'Transferencia', 'Mercado Pago', 'E-Cheq'].map(metodo => {
                const pagosMetodo = pagosFiltrados.filter(p => p.metodo === metodo);
                return { metodo, cantidad: pagosMetodo.length, total: pagosMetodo.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0) };
              }).filter(m => m.total > 0);

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="glass rounded-xl p-4 border-l-4 border-blue-400">
                      <p className="text-xs text-slate-500">Pagos a Proveedores</p>
                      <p className="text-xl font-bold text-blue-500 mono">{formatCurrency(totalProveedores)}</p>
                      <p className="text-xs text-slate-400">{pagosProveedores.length} pagos</p>
                    </div>
                    <div className="glass rounded-xl p-4 border-l-4 border-cyan-400">
                      <p className="text-xs text-slate-500">Pagos a Empleados</p>
                      <p className="text-xl font-bold text-cyan-500 mono">{formatCurrency(totalEmpleados)}</p>
                      <p className="text-xs text-slate-400">{pagosEmpleados.length} pagos</p>
                    </div>
                    <div className="glass rounded-xl p-4 border-l-4 border-emerald-400">
                      <p className="text-xs text-slate-500">Total General</p>
                      <p className="text-xl font-bold text-emerald-500 mono">{formatCurrency(totalGeneral)}</p>
                      <p className="text-xs text-slate-400">{pagosFiltrados.length} pagos</p>
                    </div>
                  </div>

                  {/* Por método de pago */}
                  <div className="glass rounded-2xl p-4">
                    <h3 className="text-sm font-semibold mb-3">Por Método de Pago</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {pagosPorMetodo.map(m => (
                        <div key={m.metodo} className="bg-slate-50 rounded-lg p-3 text-center">
                          <p className="text-xs text-slate-500">{m.metodo}</p>
                          <p className="font-bold mono text-sm">{formatCurrency(m.total)}</p>
                          <p className="text-xs text-slate-400">{m.cantidad} pagos</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Tabla de pagos */}
                  <div className="glass rounded-2xl glow overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200 bg-slate-50">
                            <th className="px-4 py-3 font-medium">Fecha</th>
                            <th className="px-4 py-3 font-medium">Tipo</th>
                            <th className="px-4 py-3 font-medium">Descripción</th>
                            <th className="px-4 py-3 font-medium">Método</th>
                            <th className="px-4 py-3 font-medium text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagosFiltrados.length === 0 ? (
                            <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-400 text-sm">No hay pagos en el período</td></tr>
                          ) : (
                            pagosFiltrados.map(p => (
                              <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                                <td className="px-4 py-3 text-xs">{formatDate(p.fecha)}</td>
                                <td className="px-4 py-3">
                                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${p.tipo === 'factura' ? 'bg-blue-500/15 text-blue-700' : 'bg-cyan-500/15 text-cyan-700'}`}>
                                    {p.tipo === 'factura' ? 'Proveedor' : 'Empleado'}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-xs">{p.descripcion}</td>
                                <td className="px-4 py-3 text-xs text-slate-500">{p.metodo}</td>
                                <td className="px-4 py-3 text-right font-semibold mono text-emerald-500">{formatCurrency(p.monto)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        {pagosFiltrados.length > 0 && (
                          <tfoot>
                            <tr className="bg-slate-50 font-bold">
                              <td className="px-4 py-3" colSpan="4">TOTAL</td>
                              <td className="px-4 py-3 text-right mono text-emerald-600">{formatCurrency(totalGeneral)}</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}
            </section>
          </div>
        )}
      </main>

      {/* Modal Proveedor */}
      {showModal === 'proveedor' && (
        <ModalProveedor
          proveedor={selectedItem}
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={selectedItem ? (data) => updateProveedor(selectedItem.id, data) : createProveedor}
          onDelete={deleteProveedor}
        />
      )}

      {/* Modal Informe Proveedor */}
      {showModal === 'informe-proveedor' && (
        <ModalInformeProveedor
          onClose={() => setShowModal(null)}
          proveedores={proveedores}
          facturas={facturas}
          pagos={pagos}
          notasCredito={notasCredito}
        />
      )}

      {/* Modal Informe Cliente */}
      {showModal === 'informe-cliente' && (
        <ModalInformeCliente
          onClose={() => setShowModal(null)}
          clientes={clientes}
          facturasVenta={facturasVenta}
          cobros={cobros}
          notasCreditoVenta={notasCreditoVenta}
        />
      )}

      {/* Modal Factura */}
      {showModal === 'factura' && (
        <ModalFactura
          factura={selectedItem}
          proveedores={proveedores}
          facturas={facturas}
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={selectedItem ? (data, modificacion) => updateFactura(selectedItem.id, data, modificacion) : createFactura}
          onDelete={deleteFactura}
          onRegistrarPago={(factura) => {
            setSelectedItem({ tipo: 'factura', facturaPreseleccionada: factura });
            setShowModal('pago');
          }}
        />
      )}

      {/* Modal Empleado */}
      {showModal === 'empleado' && (
        <ModalEmpleado
          empleado={selectedItem}
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={selectedItem ? (data, empleadoAnterior) => updateEmpleado(selectedItem.id, data, empleadoAnterior) : createEmpleado}
          onBaja={darBajaEmpleado}
          onDelete={deleteEmpleado}
          isExEmpleado={selectedItem?.activo === false}
        />
      )}

      {/* Modal Historial de Sueldos */}
      {historialEmpleado && (
        <ModalHistorialSueldos
          empleado={historialEmpleado.empleado}
          historial={historialEmpleado.historial}
          onClose={() => setHistorialEmpleado(null)}
        />
      )}

      {/* Modal Editar Informe de Baja */}
      {editandoInforme && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="glass rounded-2xl p-6 w-full max-w-lg">
            <div className="flex justify-between items-center mb-4">
              <div>
                <h2 className="text-lg font-bold text-amber-700">Informe de Baja</h2>
                <p className="text-sm text-slate-500">{editandoInforme.nombre}</p>
              </div>
              <button onClick={() => setEditandoInforme(null)} className="p-2 hover:bg-slate-100 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>
            <textarea
              value={editandoInforme.informe}
              onChange={(e) => setEditandoInforme({ ...editandoInforme, informe: e.target.value })}
              placeholder="Escribir motivo de baja: renuncia voluntaria, conflictos laborales, mejor oferta, despido con/sin causa, juicio laboral, etc..."
              className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-400 text-sm resize-none"
              rows={6}
            />
            <div className="flex gap-3 mt-4">
              <button
                onClick={() => setEditandoInforme(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={async () => {
                  await updateInformeBaja(editandoInforme.id, editandoInforme.informe);
                  setEditandoInforme(null);
                }}
                className="flex-1 px-4 py-2.5 rounded-xl bg-amber-500 text-white font-medium hover:bg-amber-600 transition-all"
              >
                Guardar Informe
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pago */}
      {showModal === 'pago' && (
        <ModalPago
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={createPago}
          tipoDefault={selectedItem?.tipo}
          proveedores={proveedores}
          empleados={empleados}
          facturas={facturas}
          pagos={pagos}
          notasCredito={notasCredito}
          facturaPreseleccionada={selectedItem?.facturaPreseleccionada}
        />
      )}

      {/* Modal Nota de Crédito */}
      {showModal === 'nota-credito' && (
        <ModalNotaCredito
          nota={selectedItem}
          proveedores={proveedores}
          facturas={facturas}
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={selectedItem ? (data) => updateNotaCredito(selectedItem.id, data) : createNotaCredito}
          onDelete={deleteNotaCredito}
        />
      )}

      {/* Modal Editar Pago */}
      {showModal === 'edit-pago' && selectedItem && (
        <ModalEditPago
          pago={selectedItem}
          onClose={() => { setShowModal(null); setSelectedItem(null); }}
          onSave={updatePago}
          onDelete={deletePago}
        />
      )}

      {/* Modal Cliente */}
      {showModal === 'cliente' && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-slate-800">{selectedItem ? 'Editar Cliente' : 'Nuevo Cliente'}</h2>
                <button onClick={() => { setShowModal(null); setSelectedItem(null); }} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={async (e) => {
                e.preventDefault();
                const formData = new FormData(e.target);
                const data = {
                  nombre: formData.get('nombre'),
                  cuit: formData.get('cuit') || null,
                  telefono: formData.get('telefono') || null,
                  email: formData.get('email') || null,
                  direccion: formData.get('direccion') || null,
                  condicion_iva: formData.get('condicion_iva') || null
                };
                if (selectedItem) {
                  await updateCliente(selectedItem.id, data);
                } else {
                  await createCliente(data);
                }
              }} className="space-y-4" autoComplete="off">
                <div className={selectedItem ? "grid grid-cols-3 gap-3" : ""}>
                  <div className={selectedItem ? "col-span-2" : ""}>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Nombre *</label>
                    <input name="nombre" defaultValue={selectedItem?.nombre || ''} required autoComplete="off" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500" />
                  </div>
                  {selectedItem && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Código</label>
                      <input value={selectedItem?.codigo || ''} readOnly className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 font-mono" />
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">CUIT</label>
                  <input name="cuit" defaultValue={selectedItem?.cuit || ''} autoComplete="off" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Teléfono</label>
                    <input name="telefono" defaultValue={selectedItem?.telefono || ''} autoComplete="off" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                    <input name="email" type="email" defaultValue={selectedItem?.email || ''} autoComplete="off" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Dirección</label>
                  <input name="direccion" defaultValue={selectedItem?.direccion || ''} autoComplete="off" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Condición IVA</label>
                  <select name="condicion_iva" defaultValue={selectedItem?.condicion_iva || ''} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-purple-500">
                    <option value="">Seleccionar...</option>
                    <option value="Responsable Inscripto">Responsable Inscripto</option>
                    <option value="Monotributista">Monotributista</option>
                    <option value="Consumidor Final">Consumidor Final</option>
                    <option value="Exento">Exento</option>
                  </select>
                </div>
                <div className="flex gap-3 pt-4">
                  <button type="submit" className="flex-1 px-4 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-purple-600 text-white font-medium hover:from-purple-600 hover:to-purple-700 transition-all">
                    {selectedItem ? 'Guardar' : 'Crear Cliente'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal Factura de Venta */}
      {showModal === 'factura-venta' && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
            <div className="p-4">
              <div className="flex justify-between items-center mb-3">
                <h2 className="text-lg font-bold text-slate-800">{selectedItem ? 'Editar Factura' : 'Nueva Factura de Venta'}</h2>
                <button onClick={() => { setShowModal(null); setSelectedItem(null); setModalClienteId(null); setModalSubtotal(''); setModalIva('21'); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Paso 1: Seleccionar Cliente */}
              <div className="mb-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Cliente *</label>
                <select
                  value={selectedItem?.cliente_id || modalClienteId || ''}
                  onChange={(e) => setModalClienteId(e.target.value ? parseInt(e.target.value) : null)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                >
                  <option value="">Seleccionar cliente...</option>
                  {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>

              {/* Paso 2: Resto del formulario (solo si hay cliente) */}
              {(modalClienteId || selectedItem?.cliente_id) && (
                <form onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.target);
                  const subtotal = parseFloat(parseInputMonto(modalSubtotal || (selectedItem?.subtotal || selectedItem?.monto || 0))) || 0;
                  const ivaPercent = parseFloat(modalIva || selectedItem?.iva_porcentaje || 21) || 0;
                  const ivaAmount = subtotal * (ivaPercent / 100);
                  const total = subtotal + ivaAmount;

                  const data = {
                    numero: formData.get('numero'),
                    cliente_id: selectedItem?.cliente_id || modalClienteId,
                    subtotal: subtotal,
                    iva_porcentaje: ivaPercent,
                    iva_monto: ivaAmount,
                    monto: total,
                    fecha: formData.get('fecha'),
                    vencimiento: formData.get('vencimiento'),
                    concepto: formData.get('concepto') || null,
                    estado: selectedItem?.estado || 'pendiente'
                  };
                  if (selectedItem) {
                    await updateFacturaVenta(selectedItem.id, data);
                  } else {
                    await createFacturaVenta(data);
                  }
                  setModalClienteId(null);
                  setModalSubtotal('');
                  setModalIva('21');
                }} className="space-y-3">
                  <input type="hidden" name="cliente_id" value={selectedItem?.cliente_id || modalClienteId} />

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Número de Factura *</label>
                    <input name="numero" defaultValue={selectedItem?.numero || ''} required className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm" />
                  </div>

                  {/* Subtotal, IVA y Total */}
                  <div className="p-3 bg-slate-50 rounded-lg space-y-2">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Subtotal *</label>
                        <input
                          value={modalSubtotal || (selectedItem ? formatInputMonto(selectedItem.subtotal || selectedItem.monto) : '')}
                          onChange={(e) => setModalSubtotal(formatInputMonto(e.target.value))}
                          required
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">IVA</label>
                        <select
                          value={modalIva || (selectedItem?.iva_porcentaje?.toString() || '21')}
                          onChange={(e) => setModalIva(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm"
                        >
                          <option value="21">21%</option>
                          <option value="10.5">10,5%</option>
                          <option value="0">Exento</option>
                        </select>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-slate-200">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-medium text-slate-700">Total:</span>
                        <span className="text-base font-bold text-blue-600 mono">
                          {formatCurrency(
                            (parseFloat(parseInputMonto(modalSubtotal || (selectedItem?.subtotal || selectedItem?.monto || 0))) || 0) *
                            (1 + (parseFloat(modalIva || selectedItem?.iva_porcentaje || 21) / 100))
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Fecha *</label>
                      <input name="fecha" type="date" defaultValue={selectedItem?.fecha || hoyISO()} required className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Vencimiento *</label>
                      <input name="vencimiento" type="date" defaultValue={selectedItem?.vencimiento || ''} required className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Concepto</label>
                    <input name="concepto" defaultValue={selectedItem?.concepto || ''} className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm" />
                  </div>
                  <div className="flex gap-3 pt-2">
                    <button type="submit" className="flex-1 px-4 py-2 rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all text-sm">
                      {selectedItem ? 'Guardar' : 'Crear Factura'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Cobro */}
      {showModal === 'cobro' && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full">
            <div className="p-4">
              <div className="flex justify-between items-center mb-3">
                <h2 className="text-lg font-bold text-slate-800">{selectedItem ? 'Editar Cobro' : 'Nuevo Cobro'}</h2>
                <button onClick={() => { setShowModal(null); setSelectedItem(null); setModalClienteId(null); setModalFacturaCobroId(null); }} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Paso 1: Seleccionar Cliente */}
              <div className="mb-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Cliente *</label>
                <select
                  value={selectedItem?.cliente_id || modalClienteId || ''}
                  onChange={(e) => { setModalClienteId(e.target.value ? parseInt(e.target.value) : null); setModalFacturaCobroId(null); }}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm"
                >
                  <option value="">Seleccionar cliente...</option>
                  {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </div>

              {/* Paso 2: Resto del formulario (solo si hay cliente) */}
              {(modalClienteId || selectedItem?.cliente_id) && (() => {
                const clienteSeleccionado = selectedItem?.cliente_id || modalClienteId;

                // Calcular NC por factura
                const ncPorFacturaVenta = {};
                notasCreditoVenta.forEach(nc => {
                  if (nc.factura_venta_id) {
                    const key = parseInt(nc.factura_venta_id);
                    ncPorFacturaVenta[key] = (ncPorFacturaVenta[key] || 0) + (parseFloat(nc.monto) || 0);
                  }
                });

                // Calcular cobros por factura
                const cobrosPorFactura = {};
                cobros.forEach(c => {
                  if (c.factura_venta_id) {
                    const key = parseInt(c.factura_venta_id);
                    cobrosPorFactura[key] = (cobrosPorFactura[key] || 0) + (parseFloat(c.monto) || 0);
                  }
                });

                // Todas las facturas del cliente con su saldo calculado
                const facturasCliente = facturasVenta
                  .filter(f => parseInt(f.cliente_id) === parseInt(clienteSeleccionado))
                  .map(f => {
                    const fid = parseInt(f.id);
                    const nc = ncPorFacturaVenta[fid] || 0;
                    const cobrado = cobrosPorFactura[fid] || 0;
                    const saldo = (parseFloat(f.monto) || 0) - nc - cobrado;
                    return { ...f, nc, cobrado, saldo };
                  });

                // Para nuevo cobro: solo facturas con saldo pendiente
                // Para editar: todas las facturas del cliente (para poder reasignar)
                const facturasPendientesCliente = selectedItem
                  ? facturasCliente
                  : facturasCliente.filter(f => f.saldo > 0);

                return (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    const formData = new FormData(e.target);
                    const clienteId = clienteSeleccionado;
                    const facturaId = formData.get('factura_venta_id');
                    const cliente = clientes.find(c => c.id === parseInt(clienteId));
                    const factura = facturasVenta.find(f => f.id === parseInt(facturaId));
                    const fecha = formData.get('fecha');

                    if (selectedItem) {
                      // Editar cobro existente
                      const data = {
                        cliente_id: parseInt(clienteId) || null,
                        factura_venta_id: parseInt(facturaId) || null,
                        descripcion: `${cliente?.nombre || 'Cliente'} - ${factura ? 'Fact. ' + factura.numero : 'Cobro'}`,
                        monto: parseFloat(parseInputMonto(formData.get('monto1'))),
                        fecha: fecha,
                        metodo: formData.get('metodo1')
                      };
                      await updateCobro(selectedItem.id, data);
                    } else {
                      // Crear múltiples cobros si hay varios montos
                      const montos = [
                        { monto: formData.get('monto1'), metodo: formData.get('metodo1') },
                        { monto: formData.get('monto2'), metodo: formData.get('metodo2') },
                        { monto: formData.get('monto3'), metodo: formData.get('metodo3') }
                      ].filter(m => m.monto && parseInputMonto(m.monto));

                      for (const item of montos) {
                        const data = {
                          cliente_id: parseInt(clienteId) || null,
                          factura_venta_id: parseInt(facturaId) || null,
                          descripcion: `${cliente?.nombre || 'Cliente'} - ${factura ? 'Fact. ' + factura.numero : 'Cobro'} (${item.metodo})`,
                          monto: parseFloat(parseInputMonto(item.monto)),
                          fecha: fecha,
                          metodo: item.metodo
                        };
                        await createCobro(data);
                      }
                    }
                    setShowModal(null);
                    setSelectedItem(null);
                    setModalClienteId(null);
                    setModalFacturaCobroId(null);
                  }} className="space-y-2">

                    {/* Factura y Fecha en una fila */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Factura</label>
                        <select
                          name="factura_venta_id"
                          value={modalFacturaCobroId || selectedItem?.factura_venta_id || ''}
                          onChange={(e) => setModalFacturaCobroId(e.target.value ? parseInt(e.target.value) : null)}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm"
                        >
                          <option value="">Sin factura (a cuenta)</option>
                          {facturasPendientesCliente.map(f => (
                            <option key={f.id} value={f.id}>{f.numero} {f.saldo <= 0 ? '(pagada)' : ''}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Fecha *</label>
                        <input name="fecha" type="date" defaultValue={selectedItem?.fecha || hoyISO()} required className="w-full px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm" />
                      </div>
                    </div>

                    {/* Info de factura seleccionada con NC - compacto */}
                    {(() => {
                      const facturaIdSeleccionada = modalFacturaCobroId || selectedItem?.factura_venta_id;
                      const facturaInfo = facturasPendientesCliente.find(f => f.id === facturaIdSeleccionada);
                      if (!facturaInfo) return null;
                      return (
                        <div className="p-2 bg-blue-50 rounded-lg border border-blue-200 text-xs">
                          <div className="flex flex-wrap gap-x-4 gap-y-1">
                            <span><span className="text-slate-600">Total:</span> <span className="font-semibold text-blue-600">{formatCurrency(facturaInfo.monto, false)}</span></span>
                            {facturaInfo.nc > 0 && <span><span className="text-slate-600">NC:</span> <span className="font-semibold text-red-500">-{formatCurrency(facturaInfo.nc, false)}</span></span>}
                            {facturaInfo.cobrado > 0 && <span><span className="text-slate-600">Cobrado:</span> <span className="font-semibold text-emerald-500">-{formatCurrency(facturaInfo.cobrado, false)}</span></span>}
                            <span className="font-medium"><span className="text-slate-700">Saldo:</span> <span className="font-bold text-amber-600">{formatCurrency(facturaInfo.saldo, false)}</span></span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Pagos compactos */}
                    <div className="space-y-2">
                      <div className="flex gap-2 items-center">
                        <span className="text-xs text-slate-500 w-12">Pago 1</span>
                        <input name="monto1" defaultValue={selectedItem ? formatInputMonto(selectedItem.monto) : ''} placeholder="Monto" required className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm" onChange={(e) => e.target.value = formatInputMonto(e.target.value)} />
                        <select name="metodo1" defaultValue={selectedItem?.metodo || 'Transferencia'} className="px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm">
                          <option value="Transferencia">Transferencia</option>
                          <option value="Efectivo">Efectivo</option>
                          <option value="Mercado Pago">Mercado Pago</option>
                          <option value="Retención">Retención</option>
                          <option value="Tarjeta">Tarjeta</option>
                        </select>
                      </div>
                      {!selectedItem && (
                        <div className="flex gap-2 items-center">
                          <span className="text-xs text-slate-400 w-12">Pago 2</span>
                          <input name="monto2" placeholder="Monto" className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm" onChange={(e) => e.target.value = formatInputMonto(e.target.value)} />
                          <select name="metodo2" defaultValue="Efectivo" className="px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm">
                            <option value="Transferencia">Transferencia</option>
                            <option value="Efectivo">Efectivo</option>
                            <option value="Mercado Pago">Mercado Pago</option>
                            <option value="Retención">Retención</option>
                            <option value="Tarjeta">Tarjeta</option>
                          </select>
                        </div>
                      )}
                      {!selectedItem && (
                        <div className="flex gap-2 items-center">
                          <span className="text-xs text-slate-400 w-12">Pago 3</span>
                          <input name="monto3" placeholder="Monto" className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm" onChange={(e) => e.target.value = formatInputMonto(e.target.value)} />
                          <select name="metodo3" defaultValue="Retención" className="px-2 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-500 text-sm">
                            <option value="Transferencia">Transferencia</option>
                            <option value="Efectivo">Efectivo</option>
                            <option value="Mercado Pago">Mercado Pago</option>
                            <option value="Retención">Retención</option>
                            <option value="Tarjeta">Tarjeta</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <button type="submit" className="w-full px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-medium hover:from-emerald-600 hover:to-emerald-700 transition-all text-sm">
                      {selectedItem ? 'Guardar' : 'Registrar Cobro(s)'}
                    </button>
                  </form>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Modal Nota de Crédito de Venta */}
      {showModal === 'nc-venta' && (() => {
        // Usar estados del modal (se inicializan al abrir)
        const clienteNCId = modalClienteId || '';
        const facturaNCId = modalFacturaId || '';

        // Filtrar facturas del cliente seleccionado
        const facturasDelCliente = facturasVenta.filter(f => f.cliente_id === parseInt(clienteNCId));

        // Calcular cobros y NC por factura para determinar saldo
        const saldosPorFactura = {};
        facturasDelCliente.forEach(f => {
          const totalCobros = cobros.filter(c => parseInt(c.factura_venta_id) === f.id).reduce((sum, c) => sum + (parseFloat(c.monto) || 0), 0);
          const totalNC = notasCreditoVenta.filter(nc => parseInt(nc.factura_venta_id) === f.id && nc.id !== selectedItem?.id).reduce((sum, nc) => sum + (parseFloat(nc.monto) || 0), 0);
          const saldo = (parseFloat(f.monto) || 0) - totalCobros - totalNC;
          saldosPorFactura[f.id] = saldo;
        });

        // Calcular NC por factura (excluyendo la NC actual si se está editando)
        const ncPorFacturaVenta = {};
        notasCreditoVenta.forEach(nc => {
          if (nc.factura_venta_id && nc.id !== selectedItem?.id) {
            ncPorFacturaVenta[nc.factura_venta_id] = (ncPorFacturaVenta[nc.factura_venta_id] || 0) + nc.monto;
          }
        });

        return (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
              <div className="p-6">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl font-bold text-slate-800">{selectedItem ? 'Editar NC' : 'Nueva Nota de Crédito'}</h2>
                  <button onClick={() => { setShowModal(null); setSelectedItem(null); setModalClienteId(null); setModalFacturaId(null); }} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.target);
                  const data = {
                    cliente_id: parseInt(clienteNCId) || null,
                    factura_venta_id: parseInt(facturaNCId) || null,
                    numero: formData.get('numero'),
                    monto: parseFloat(parseInputMonto(formData.get('monto'))),
                    fecha: formData.get('fecha'),
                    concepto: formData.get('concepto') || ''
                  };

                  if (selectedItem) {
                    await updateNotaCreditoVenta(selectedItem.id, data);
                  } else {
                    await createNotaCreditoVenta(data);
                  }
                  setModalClienteId(null);
                  setModalFacturaId(null);
                }} className="space-y-4">

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Cliente *</label>
                    <select
                      value={clienteNCId}
                      onChange={(e) => { setModalClienteId(e.target.value ? parseInt(e.target.value) : null); setModalFacturaId(null); }}
                      required
                      className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500"
                    >
                      <option value="">Seleccionar cliente...</option>
                      {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </select>
                  </div>

                  {clienteNCId && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Factura asociada</label>
                      {facturasDelCliente.length === 0 ? (
                        <p className="text-sm text-slate-500 italic py-2">Este cliente no tiene facturas</p>
                      ) : (
                        <select
                          value={facturaNCId}
                          onChange={(e) => setModalFacturaId(e.target.value ? parseInt(e.target.value) : '')}
                          className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500"
                        >
                          <option value="">Sin factura asociada</option>
                          {facturasDelCliente.map(f => {
                            const saldo = saldosPorFactura[f.id] || 0;
                            const tieneNC = ncPorFacturaVenta[f.id] > 0;
                            // Solo mostrar facturas con saldo > $10 (ignorar centavos), o la factura actualmente asociada
                            const esFacturaActual = selectedItem && parseInt(selectedItem.factura_venta_id) === f.id;
                            if (saldo < 10 && !esFacturaActual) return null;
                            return (
                              <option key={f.id} value={f.id}>
                                {f.numero} - Saldo: {formatCurrency(saldo)} {tieneNC ? `[NC: ${formatCurrency(ncPorFacturaVenta[f.id])}]` : ''}
                              </option>
                            );
                          })}
                        </select>
                      )}
                      {facturasDelCliente.length > 0 && facturasDelCliente.every(f => (saldosPorFactura[f.id] || 0) < 10) && !selectedItem?.factura_venta_id && (
                        <p className="text-xs text-amber-600 mt-1">Todas las facturas de este cliente están cobradas</p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Número NC *</label>
                      <input name="numero" defaultValue={selectedItem?.numero || ''} required placeholder="NC-0001" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Fecha *</label>
                      <input name="fecha" type="date" defaultValue={selectedItem?.fecha || hoyISO()} required className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Monto *</label>
                    <input name="monto" defaultValue={selectedItem ? formatInputMonto(selectedItem.monto) : ''} required placeholder="0" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500 text-right" onChange={(e) => e.target.value = formatInputMonto(e.target.value)} />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Concepto</label>
                    <input name="concepto" defaultValue={selectedItem?.concepto || ''} placeholder="Descripción opcional" className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-red-500" />
                  </div>

                  <div className="flex gap-3 pt-4">
                    <button type="button" onClick={() => { setShowModal(null); setSelectedItem(null); setModalClienteId(null); setModalFacturaId(null); }} className="flex-1 px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 transition-all">
                      Cancelar
                    </button>
                    <button type="submit" className="flex-1 px-4 py-2 rounded-xl bg-gradient-to-r from-red-500 to-red-600 text-white font-medium hover:from-red-600 hover:to-red-700 transition-all">
                      {selectedItem ? 'Guardar' : 'Crear NC'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Estadísticas Empleado */}
      {empleadoStats && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="glass rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Historial de Pagos</h2>
                <p className="text-sm text-slate-500">{empleadoStats.nombre}</p>
              </div>
              <button onClick={() => setEmpleadoStats(null)} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filtros */}
            <div className="flex flex-wrap gap-2 mb-4">
              <button
                onClick={() => setFiltroStatsEmpleado('todos')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filtroStatsEmpleado === 'todos' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                Todos
              </button>
              <button
                onClick={() => setFiltroStatsEmpleado('semana')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filtroStatsEmpleado === 'semana' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                Esta semana
              </button>
              <button
                onClick={() => setFiltroStatsEmpleado('mes')}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${filtroStatsEmpleado === 'mes' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                Este mes
              </button>
              <select
                value={filtroStatsEmpleado.startsWith('mes-') ? filtroStatsEmpleado : ''}
                onChange={(e) => e.target.value && setFiltroStatsEmpleado(e.target.value)}
                className="px-3 py-1.5 rounded-lg text-sm border border-slate-200 bg-white"
              >
                <option value="">Mes específico...</option>
                {MESES.map((mes, index) => (
                  <option key={index} value={`mes-${index}`}>{mes}</option>
                ))}
              </select>
            </div>

            {/* Lista de pagos */}
            {(() => {
              const hoy = new Date();
              hoy.setHours(0, 0, 0, 0);

              const pagosEmpleado = pagos
                .filter(p => p.tipo === 'sueldo' && p.estado_pago === 'confirmado' && parseInt(p.referencia_id) === empleadoStats.id)
                .filter(p => {
                  if (filtroStatsEmpleado === 'todos') return true;
                  const fechaPago = new Date(p.fecha + 'T12:00:00');
                  if (filtroStatsEmpleado === 'semana') {
                    // Semana calendario: domingo a sábado
                    const inicioSemana = new Date(hoy);
                    inicioSemana.setDate(hoy.getDate() - hoy.getDay()); // Domingo
                    const finSemana = new Date(inicioSemana);
                    finSemana.setDate(inicioSemana.getDate() + 6); // Sábado
                    return fechaPago >= inicioSemana && fechaPago <= finSemana;
                  }
                  if (filtroStatsEmpleado === 'mes') {
                    return fechaPago.getMonth() === hoy.getMonth() && fechaPago.getFullYear() === hoy.getFullYear();
                  }
                  if (filtroStatsEmpleado.startsWith('mes-')) {
                    const mesNum = parseInt(filtroStatsEmpleado.replace('mes-', ''));
                    return fechaPago.getMonth() === mesNum;
                  }
                  return true;
                })
                .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

              const totalPagos = pagosEmpleado.reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);

              // Calcular totales por concepto para este empleado
              const totalPorConceptoEmpleado = {};
              CONCEPTOS_EMPLEADO.forEach(c => {
                totalPorConceptoEmpleado[c.label] = pagosEmpleado
                  .filter(p => p.descripcion?.includes(c.label))
                  .reduce((sum, p) => sum + (parseFloat(p.monto) || 0), 0);
              });

              return (
                <>
                  {/* Resumen por concepto */}
                  <div className="flex flex-wrap items-center justify-center gap-3 mb-4">
                    {CONCEPTOS_EMPLEADO.map(c => (
                      totalPorConceptoEmpleado[c.label] > 0 && (
                        <div key={c.value} className="text-center">
                          <p className="text-[10px] text-slate-500">{c.label}</p>
                          <p className="text-sm font-bold text-emerald-500 mono">{formatCurrency(totalPorConceptoEmpleado[c.label], false)}</p>
                        </div>
                      )
                    ))}
                    <div className="text-center border-l border-slate-200 pl-3 ml-1">
                      <p className="text-[10px] text-slate-500">Total</p>
                      <p className="text-sm font-bold text-blue-500 mono">{formatCurrency(totalPagos, false)}</p>
                    </div>
                  </div>

                  {/* Tabla de pagos */}
                  {pagosEmpleado.length === 0 ? (
                    <p className="text-center text-slate-400 py-8">No hay pagos en el período seleccionado</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-slate-400 text-xs border-b border-slate-200">
                            <th className="px-3 py-2 font-medium">Fecha</th>
                            <th className="px-3 py-2 font-medium">Concepto</th>
                            <th className="px-3 py-2 font-medium">Método</th>
                            <th className="px-3 py-2 font-medium text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagosEmpleado.map(p => (
                            <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-3 py-2 text-slate-600">{formatDate(p.fecha)}</td>
                              <td className="px-3 py-2">{p.descripcion || '-'}</td>
                              <td className="px-3 py-2 text-slate-500">{p.metodo || '-'}</td>
                              <td className="px-3 py-2 text-right font-semibold mono text-emerald-600">{formatCurrency(p.monto)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* NOVEDADES (historial de versiones) */}
      {changelogOpen && (
        <div
          className="fixed inset-0 bg-black/40 flex items-start sm:items-center justify-center z-[70] p-4 pt-10 sm:pt-4 overflow-y-auto"
          onClick={(e) => e.target === e.currentTarget && setChangelogOpen(false)}
        >
          <div className="bg-white rounded-2xl border border-slate-200 p-5 w-full max-w-md max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <History className="w-4 h-4" />
                Novedades
              </h2>
              <button onClick={() => setChangelogOpen(false)} className="p-1.5 hover:bg-slate-100 rounded-lg" title="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-5">
              {CHANGELOG.map((v, i) => (
                <div key={v.version}>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="mono font-semibold text-slate-800">{v.version}</span>
                    {i === 0 && (
                      <span className="text-[10px] font-medium text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                        actual
                      </span>
                    )}
                    <span className="ml-auto mono text-xs text-slate-400">{v.fecha}</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-slate-600">
                    {v.cambios.map((c, j) => (
                      <li key={j}>{c}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Loading overlay */}
      {loading && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="glass rounded-2xl p-8 flex flex-col items-center gap-4">
            <Loader2 className="w-10 h-10 animate-spin text-blue-500" />
            <p className="text-white">Cargando datos...</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
