# Instrucciones para Claude Code - Administración Tero

## Contexto del Proyecto

Dashboard de **gestión financiera/administrativa** para el restaurante Tero. Permite:
- Gestionar proveedores y facturas
- Controlar vencimientos de pagos
- Administrar empleados y sueldos
- Registrar pagos realizados
- Generar órdenes de pago
- Ver estadísticas e informes financieros

## Archivos Principales

| Archivo | Descripción |
|---------|-------------|
| `src/App.jsx` | Componente principal con todo el dashboard |
| `src/supabase.js` | Configuración de conexión a Supabase (en modo demo bloquea todas las escrituras) |
| `src/version.js` | Historial de versiones (CHANGELOG) que se ve en el modal de Novedades |
| `src/index.css` | Estilos globales y clases custom |

## Tecnologías

- React 18 + Hooks (useState, useEffect, useMemo)
- Vite como bundler
- Tailwind CSS para estilos
- Supabase para base de datos (PostgreSQL)
- Recharts para gráficos
- Lucide React para iconos
- jsPDF + jspdf-autotable para generación de PDFs

## Base de Datos - Supabase

### Tablas:

```sql
-- Proveedores
CREATE TABLE proveedores (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  codigo TEXT, -- código autogenerado PROV-0001, PROV-0002, etc.
  categoria TEXT, -- pescaderia, carnes, bodega, almacen, verduras, arreglos, bebidas, otros
  condicion_pago INTEGER DEFAULT 0, -- 0=contado, 7, 15, 21, 30, 45, 60 días
  cuit TEXT,
  telefono TEXT,
  email TEXT,
  banco TEXT,
  cbu TEXT,
  contacto TEXT, -- persona de contacto
  celular TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Facturas
CREATE TABLE facturas (
  id SERIAL PRIMARY KEY,
  proveedor_id INTEGER REFERENCES proveedores(id),
  numero TEXT NOT NULL,
  monto NUMERIC NOT NULL,
  fecha DATE NOT NULL,
  vencimiento DATE NOT NULL,
  estado TEXT DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagada', 'vencida')),
  concepto TEXT, -- observaciones
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Empleados
CREATE TABLE empleados (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  documento TEXT,
  puesto TEXT,
  sueldo NUMERIC,
  fecha_ingreso DATE,
  banco TEXT,
  cbu TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Pagos
CREATE TABLE pagos (
  id SERIAL PRIMARY KEY,
  tipo TEXT CHECK (tipo IN ('factura', 'sueldo', 'otro')),
  referencia_id INTEGER,
  descripcion TEXT,
  monto NUMERIC NOT NULL,
  fecha DATE NOT NULL,
  metodo TEXT, -- Efectivo, Transferencia, Mercado Pago, E-Cheq
  estado_pago TEXT, -- 'pendiente' (en una orden de pago sin confirmar) o 'confirmado'. Los anulados se BORRAN y quedan en anulaciones
  orden_pago_id INTEGER REFERENCES ordenes_pago(id),
  factura_id INTEGER REFERENCES facturas(id), -- vínculo con la factura (ver migración 20260812). referencia_id es el PROVEEDOR
  conciliado BOOLEAN DEFAULT FALSE, -- para conciliación bancaria
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Notas de Crédito
CREATE TABLE notas_credito (
  id SERIAL PRIMARY KEY,
  proveedor_id INTEGER REFERENCES proveedores(id),
  factura_id INTEGER REFERENCES facturas(id), -- opcional
  numero TEXT NOT NULL,
  monto NUMERIC NOT NULL,
  fecha DATE NOT NULL,
  concepto TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Órdenes de Pago
CREATE TABLE ordenes_pago (
  id SERIAL PRIMARY KEY,
  numero INTEGER NOT NULL,
  fecha DATE NOT NULL,
  pagos JSONB, -- array de IDs de pagos incluidos
  total NUMERIC NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Anulaciones (registro de pagos anulados)
CREATE TABLE anulaciones (
  id SERIAL PRIMARY KEY,
  pago_id INTEGER,
  descripcion TEXT,
  monto NUMERIC,
  fecha_anulacion TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  motivo TEXT
);

-- Modificaciones (historial de cambios de monto)
CREATE TABLE modificaciones (
  id SERIAL PRIMARY KEY,
  tipo TEXT, -- 'factura' o 'pago'
  referencia_id INTEGER,
  monto_anterior NUMERIC,
  monto_nuevo NUMERIC,
  fecha_modificacion TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  descripcion TEXT
);

-- Clientes (para ingresos/ventas)
CREATE TABLE clientes (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  codigo TEXT, -- código autogenerado CLI-0001, CLI-0002, etc.
  cuit TEXT,
  telefono TEXT,
  email TEXT,
  direccion TEXT,
  condicion_iva TEXT, -- Responsable Inscripto, Monotributista, Consumidor Final, Exento
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Facturas de Venta
CREATE TABLE facturas_venta (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER REFERENCES clientes(id),
  numero TEXT NOT NULL,
  monto NUMERIC NOT NULL,
  fecha DATE NOT NULL,
  vencimiento DATE NOT NULL,
  estado TEXT DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'cobrada', 'vencida')),
  concepto TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Cobros (pagos de clientes)
CREATE TABLE cobros (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER REFERENCES clientes(id),
  factura_venta_id INTEGER REFERENCES facturas_venta(id),
  descripcion TEXT,
  monto NUMERIC NOT NULL,
  fecha DATE NOT NULL,
  metodo TEXT, -- Efectivo, Transferencia, Mercado Pago, Tarjeta
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

## Módulos del Dashboard

1. **Dashboard** - Vista general con:
   - Total por pagar (facturas pendientes)
   - Total vencido
   - Sueldos del mes
   - Total pagado este mes
   - Próximos vencimientos
   - Gráfico de gastos por proveedor (con filtro por categoría)
   - Compras del mes (con filtros mes/año)
   - Últimos pagos

2. **Ingresos** - Gestión de ventas con 4 subsecciones:
   - **Facturas**: CRUD de facturas de venta con cliente, vencimiento y estado (actualiza automáticamente al cobrar)
   - **Cobros**: Registro de cobros asociados a facturas o clientes
   - **Clientes**: CRUD completo con código autogenerado (CLI-0001, CLI-0002, etc.)
   - **Cta. Corriente**: Vista de saldos por cliente

3. **Facturas** - CRUD de facturas de proveedores con:
   - Búsqueda y filtros por estado, proveedor, mes, año
   - Alerta de vencimientos
   - Detección de facturas duplicadas
   - Marcar como pagada
   - Totales de facturas filtradas

4. **Proveedores** - CRUD de proveedores con:
   - Código autogenerado (PROV-0001, PROV-0002, etc.)
   - Categorías (Pescadería, Carnes, Bodega, Almacén, Verduras, Arreglos, Bebidas, Otros)
   - Condiciones de pago (Contado, 7, 15, 21, 30, 45, 60 días)
   - Datos de contacto (persona de contacto, celular)
   - Datos bancarios
   - Filtro por categoría

5. **Pago Proveedores** - Registro de pagos con:
   - Pagos totales o parciales de facturas
   - Filtros por proveedor, mes, año, ayer, últimos 7 días
   - Vista de facturas pendientes con saldo
   - Solapa de Conciliación bancaria (marcar pagos como conciliados)

6. **Órdenes de Pago** - Sistema de órdenes:
   - Generación de órdenes de pago
   - Agrupación de pagos por orden
   - Numeración automática

7. **Notas de Crédito** - CRUD de NC con:
   - Asignación a factura específica (opcional)
   - Gestión por proveedor

8. **Empleados** - CRUD de empleados con:
   - Datos personales
   - Puesto y sueldo
   - Datos bancarios

9. **Pago Empleados** - Pagos de sueldos con:
   - Registro por mes
   - Diferentes conceptos (sueldo, aguinaldo, etc.)
   - Filtros por mes y concepto

10. **Pagos** - Historial de pagos con:
    - Todos los pagos registrados
    - Filtro por mes, tipo y forma de pago
    - Edición y anulación de pagos

11. **Informes** - Reportes con:
    - Saldo por Proveedor
    - Anulaciones
    - Modificaciones (de montos en facturas y pagos)
    - Compras por Proveedor
    - Compras por Rubro
    - Pagos del Mes
    - Generación de PDF por proveedor

## Estado Actual

- ✅ Estructura base creada
- ✅ Supabase conectado con RLS habilitado
- ✅ Autenticación con contraseña
- ✅ CRUD completo para todas las entidades
- ✅ Códigos autogenerados para proveedores (PROV-0001) y clientes (CLI-0001)
- ✅ Categorías y condiciones de pago en proveedores (incluyendo 21 días)
- ✅ Auto-cálculo de vencimiento en facturas
- ✅ Detección de facturas duplicadas
- ✅ Notas de crédito con asignación a facturas
- ✅ Sistema de órdenes de pago
- ✅ Registro de anulaciones y modificaciones
- ✅ Múltiples informes y reportes
- ✅ Generación de PDF
- ✅ Filtros avanzados en todas las secciones (incluyendo ayer, últimos 7 días)
- ✅ Separador de miles en inputs numéricos
- ✅ Responsive design
- ✅ Conciliación bancaria en Pago Proveedores
- ✅ Módulo de Ingresos (Clientes, Facturas de Venta, Cobros, Cta. Corriente)
- ✅ Estado de factura de venta actualizado automáticamente al cobrar

## Versiones / Changelog

La app muestra su versión debajo de "Gestión Financiera" (ej: `V.1 (18/12/26)`). Al hacer clic se abre el modal de **Novedades** con el historial completo. Todo sale de `src/version.js`. Es el mismo esquema que Eventos y recetas-tero.

### Regla obligatoria en CADA push a producción

Agregar una entrada NUEVA arriba de todo en el array `CHANGELOG` de `src/version.js`:

```js
export const CHANGELOG = [
  {
    version: 'V.2',        // subir el número respecto de la entrada anterior
    fecha: '19/12/26',     // fecha del push, formato DD/MM/AA
    cambios: [
      'Descripción corta y clara del cambio, en lenguaje de usuario',
    ],
  },
  // ...entradas anteriores debajo, NO borrarlas
];
```

- La entrada más nueva va SIEMPRE primera: la app la marca como "actual".
- `APP_VERSION` y `APP_FECHA` se derivan solas de `CHANGELOG[0]` — nunca editarlas a mano.
- Los `cambios` se escriben pensando en quien usa el sistema, no en términos técnicos.
- Nunca borrar entradas viejas: el historial sirve para rastrear qué versión introdujo un problema.

## Reglas para no perder datos

- Antes de cualquier cambio que escriba en la base (migraciones, updates masivos, correcciones de datos): respaldo JSON de las 13 tablas en `~/Proyectos/Admin-Tero-respaldos/<fecha>-<motivo>/` y verificar que las cantidades coincidan con la base.
- Fechas: usar `hoyISO()` / `fechaISO(d)`; nunca `toISOString().split('T')[0]` (da la fecha UTC: después de las 21 hs, el día siguiente). Las fechas `YYYY-MM-DD` se leen con `new Date(f + 'T12:00:00')`.
- Montos en inputs: si el estado guarda el valor de `parseInputMonto` ("1234.5"), mostrarlo con `formatMontoGuardado`, no con `formatInputMonto`.
- Saldo de una factura de proveedor: `calcularSaldoFactura` (descuenta confirmados, pagos en orden pendiente y NC, redondeado a centavos).
- La app local corre en `http://localhost:5180` (el 5173 es de Eventos) y arranca siempre en **modo prueba**: datos reales, sin escrituras. `?real=true` lo desactiva; `?demo=true` usa datos ficticios.

## Deploy

Push a main → Vercel hace deploy automático. No hay staging: **nunca pushear a main sin el OK de Francisco.** Trabajar en una rama y actualizar `src/version.js` antes de cada push.
