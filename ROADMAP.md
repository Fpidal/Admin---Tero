# Roadmap - Administración Tero

## ✅ V.1 (18/12/26)
- Correcciones de montos, saldos, fechas y filtros (ver Novedades en la app)
- Usuarios propios con roles: super admin, administrador y control (solo lectura por secciones)
- Base cerrada a `anon`: solo usuarios activos leen; solo administradores escriben
- Diseño D ("diario financiero"): papel, serifa, cifras mono, Dashboard e Informes a dos columnas
- Indicador "Por cobrar"; indicadores clickeables; filtro "Con saldo"
- Paneles de detalle en Facturas (pestaña Proveedor, pagar varias juntas) y Empleados (pactado vs pagado)
- Pagos por semana en el Dashboard

## ✅ V.5 (19/12/26)
- Dashboard: tarjeta Resultado del último mes cerrado (ventas, gastos, resultado, food cost) y avance del mes en curso

## ✅ V.4 (19/12/26)
- Informe Resultado mensual: ventas de Gajo menos gastos por tipo (food cost, personal, fijos, impuestos, otros)
- Categoría de proveedor "Gastos bancarios"

## Próximo
- [ ] Cargar los gastos bancarios (un proveedor por banco, factura mensual)
- [ ] Mismo panel de detalle en Proveedores y Clientes (Ingresos)
- [ ] Búsqueda global (proveedor, factura, empleado desde cualquier pantalla)
- [ ] Facturas: "Agrupar por proveedor"
- [ ] Respaldo diario automático de las 13 tablas
- [ ] Actualizar jsPDF (vulnerabilidad conocida)
- [ ] Resolver sobrepagos abiertos (FRIGONOR, Limpia Glass)

## Más adelante (a consultar antes)
- [ ] Dividir `App.jsx` en archivos por sección
