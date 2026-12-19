# Administración Tero

Dashboard de gestión financiera y administrativa para el restaurante Tero.

## Características

- **Dashboard** - Dos columnas: indicadores clickeables (deuda, vencido, por cobrar), vencimientos, pagos por semana, últimos pagos, compras, sueldos y gastos por proveedor
- **Ingresos** - Gestión de ventas con facturas, cobros, clientes y cuenta corriente
- **Facturas** - CRUD completo con filtros por estado (incluye "Con saldo"), proveedor, mes y año. Panel de detalle a la derecha con pestañas Factura / Proveedor / Pagos y pago de varias facturas juntas
- **Proveedores** - Gestión con categorías, condiciones de pago, código autogenerado (PROV-0001)
- **Pago Proveedores** - Registro de pagos con filtros (ayer, últimos 7 días, mes, año) y conciliación bancaria
- **Órdenes de Pago** - Sistema de órdenes de pago para control de egresos
- **Notas de Crédito** - Gestión de NC con asignación opcional a facturas
- **Empleados** - CRUD con datos personales, puesto, sueldo y datos bancarios. Ficha a la derecha con pactado contra pagado, gráfico de 6 meses y totales por concepto
- **Usuarios** - Solo super admin: invitación por mail, roles y secciones visibles
- **Pago Empleados** - Registro de pagos de sueldos por mes
- **Pagos** - Historial completo de pagos con filtros
- **Informes** - Resultado mensual (ventas de Gajo − gastos: variables/food cost, personal, fijos, impuestos, otros), saldo por proveedor, anulaciones, modificaciones, compras por proveedor/rubro, pagos del mes (índice a la izquierda, informe a la derecha)

## Usuarios y roles

El ingreso es con usuario y contraseña de Supabase Auth. Cada usuario tiene una fila en `perfiles`:

| Rol | Qué puede hacer |
|-----|-----------------|
| `superadmin` | Todo, más la sección **Usuarios** (invitar, cambiar rol, desactivar) |
| `administrador` | Ve y carga todo |
| `control` | Solo **ve** las secciones que le asigna el super admin. No ve botones de carga y la base le rechaza escrituras |

- Alta: el super admin invita desde **Usuarios** → llega un mail → el usuario elige su contraseña.
- Las invitaciones las hace la función `api/usuarios.js` (Vercel) con `SUPABASE_SERVICE_ROLE_KEY`, que **solo** vive en las variables de entorno de Vercel.
- Las ventas del Resultado mensual las trae `api/ventas.js` desde el proyecto Supabase **Gajo** (tabla `ventas_diarias`, restaurante Tero), con `GAJO_SERVICE_ROLE_KEY` (solo en Vercel). Solo lee y devuelve totales por mes. Los proveedores se comparten con Gajo (solo restaurante Tero) por CÓDIGO: `api/proveedores-gajo.js` da el próximo código libre mirando los dos sistemas, copia a Gajo los proveedores nuevos de Admin y trae a Admin los nuevos de Gajo; altas y cambios viajan solos en los dos sentidos (trigger `avisar_admin_proveedor` en Gajo, ver `supabase/gajo/`). Las facturas y NC de Gajo entran solas por `api/facturas-gajo.js` (trigger `avisar_admin_factura`); cada comprobante traído guarda `gajo_id` para no duplicarse, y lo cargado antes de conectar se revisa a mano desde el recuadro Gajo de Facturas (`src/FacturasGajo.jsx`). Qué categoría de proveedor va en cada grupo de gasto se define en `GRUPOS_GASTO` (`src/Resultado.jsx`).
- En la base: funciones `usuario_activo()`, `puede_editar()` y `es_superadmin()`; las políticas RLS de las 13 tablas usan esas funciones. `anon` no tiene acceso a nada (migración `20261218_02_cerrar_base_anon.sql`).

## Versiones

La versión se ve debajo del título (ej. `V.1 (18/12/26)`); al tocarla se abre **Novedades**. Sale de `src/version.js`: en cada push a producción se agrega una entrada nueva arriba de todo.

## Tecnologías

- **Frontend**: React 18 + Vite
- **Estilos**: Tailwind CSS
- **Base de datos**: Supabase (PostgreSQL) con RLS habilitado
- **Gráficos**: Recharts
- **Iconos**: Lucide React
- **PDF**: jsPDF + jspdf-autotable

## Instalación

```bash
# Clonar el repositorio
git clone https://github.com/Fpidal/Admin---Tero.git

# Instalar dependencias
npm install

# Configurar variables de entorno
# Crear archivo .env con:
VITE_SUPABASE_URL=tu_url_supabase
VITE_SUPABASE_ANON_KEY=tu_anon_key

# Iniciar servidor de desarrollo (http://localhost:5180)
npm run dev
```

En localhost la app arranca en **modo prueba**: lee los datos reales pero no escribe nada. `?real=true` lo desactiva, `?demo=true` usa datos ficticios y `?demo=true&rol=control&secciones=facturas,informes` simula un usuario de control.

## Scripts

| Comando | Descripción |
|---------|-------------|
| `npm run dev` | Inicia servidor de desarrollo |
| `npm run build` | Genera build de producción |
| `npm run preview` | Preview del build de producción |

## Base de Datos

### Tablas principales

**Egresos:**
- **proveedores** - Datos de proveedores con código autogenerado (PROV-0001, PROV-0002, etc.)
- **facturas** - Facturas de proveedores (número, monto, fecha, vencimiento, estado)
- **pagos** - Registro de todos los pagos (facturas, sueldos, otros) con conciliación bancaria
- **notas_credito** - Notas de crédito de proveedores
- **ordenes_pago** - Órdenes de pago generadas

**Ingresos:**
- **clientes** - Datos de clientes con código autogenerado (CLI-0001, CLI-0002, etc.)
- **facturas_venta** - Facturas de venta con estado automático al cobrar
- **cobros** - Registro de cobros de clientes
- **notas_credito_venta** - Notas de crédito de venta

**Empleados:**
- **empleados** - Datos de empleados (nombre, documento, puesto, sueldo, datos bancarios)

**Auditoría:**
- **anulaciones** - Registro de pagos anulados
- **modificaciones** - Historial de modificaciones de montos

### Categorías de Proveedores

- Almacén
- Alquiler
- Arreglos de local
- Bebidas
- Bodega
- Carnes
- Contabilidad
- DJ Eventos
- Elementos de limpieza
- Impuestos municipales
- IVA
- Mariscos
- Panadería
- Pescadería
- Planes AFIP/ARBA
- Pollo
- Quesos y fiambres
- Servicio de gas
- Servicio de luz
- Técnica eventos
- Verduras
- Otros

### Condiciones de Pago

- Contado
- 7 días
- 15 días
- 21 días
- 30 días
- 45 días
- 60 días

## Funcionalidades Destacadas

- Usuarios propios con roles (super admin, administrador, control)
- Paneles de detalle en Facturas y Empleados
- Pago de varias facturas del mismo proveedor en una orden
- Códigos autogenerados para proveedores (PROV-0001) y clientes (CLI-0001)
- Auto-cálculo de vencimiento según condición de pago del proveedor
- Estado de factura de venta actualizado automáticamente al cobrar
- Detección de facturas duplicadas
- Conciliación bancaria en Pago Proveedores
- Registro automático de anulaciones y modificaciones
- Generación de informes en PDF
- Separador de miles en campos numéricos
- Filtros avanzados (hoy, ayer, últimos 7 días, fecha específica, mes, año, proveedor, categoría, estado)
- Validación de NC: no permite asociar a facturas cobradas al 100%
- Responsive design para móviles

## Deploy

Push a `main` → Vercel hace deploy automático. **No hay staging**: se trabaja en una rama y se sube con el OK de Francisco.

Antes de cada push: respaldo JSON de las 13 tablas en `~/Proyectos/Admin-Tero-respaldos/<fecha>-<motivo>/` y entrada nueva en `src/version.js`.

Para volver a una versión anterior: en Vercel → Deployments → *Promote* del deploy anterior, o `git revert`. La última versión del diseño viejo quedó marcada con el tag `version-anterior-v0`.

## Estructura del Proyecto

```
admin-tero/
├── src/
│   ├── App.jsx        # Componente principal con toda la lógica
│   ├── Acceso.jsx     # Login, elegir contraseña, sin acceso, sección Usuarios
│   ├── Detalles.jsx   # Paneles de detalle (factura, empleado)
│   ├── Graficos.jsx   # Gráficos del Dashboard (pagos por semana)
│   ├── Resultado.jsx  # Informe Resultado mensual (grupos de gasto + ventas de Gajo)
│   ├── secciones.js   # Secciones y roles
│   ├── version.js     # Changelog / Novedades
│   ├── main.jsx       # Punto de entrada de React
│   ├── supabase.js    # Cliente de Supabase (bloquea escrituras en modo prueba/demo/control)
│   └── index.css      # Estilos globales y Tailwind
├── api/
│   └── usuarios.js    # Función de Vercel: invitar y administrar usuarios
├── supabase/migrations/
├── public/
├── package.json
├── vite.config.js
├── tailwind.config.js
└── postcss.config.js
```

## Licencia

Proyecto privado - Restaurante Tero
