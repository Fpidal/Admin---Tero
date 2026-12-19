// Historial de versiones de la app (changelog).
// En CADA push a producción: agregar una entrada NUEVA arriba de todo en CHANGELOG.
// APP_VERSION y APP_FECHA se derivan solas de la primera entrada, no tocarlas a mano.

/**
 * @typedef {Object} VersionEntry
 * @property {string} version  Ej: 'V.3'
 * @property {string} fecha    Formato DD/MM/AA
 * @property {string[]} cambios
 */

/** @type {VersionEntry[]} */
export const CHANGELOG = [
  {
    version: 'V.11',
    fecha: '19/12/26',
    cambios: [
      'Las facturas que llegan de Gajo traen el detalle: subtotal, IVA (hasta dos alícuotas) y percepciones en "Retenciones", además del total',
      'Las que ya se importaron se completan solas al abrir Facturas o tocar "Traer de Gajo"',
    ],
  },
  {
    version: 'V.10',
    fecha: '19/12/26',
    cambios: [
      'Facturas: la lista muestra arriba las últimas cargadas (antes ordenaba por vencimiento, de la más vieja a la más nueva)',
    ],
  },
  {
    version: 'V.9',
    fecha: '19/12/26',
    cambios: [
      'Conciliación con Gajo solo desde noviembre 2026: lo anterior queda como estaba en Admin, sin diferencias ni facturas para revisar',
      'Lo cargado antes de conectar los sistemas ya no se puede cambiar, anular ni importar desde Gajo: en esas facturas manda Admin, para no generar deudas o saldos a favor que no son reales',
    ],
  },
  {
    version: 'V.8',
    fecha: '19/12/26',
    cambios: [
      'Las notas de crédito cargadas en Gajo ya no entran solas a Admin: quedan en "Para revisar" del recuadro Gajo, porque en Gajo también se usan para ajustes de costo que no son una NC del proveedor',
    ],
  },
  {
    version: 'V.7',
    fecha: '19/12/26',
    cambios: [
      'Facturas de Gajo: las facturas y notas de crédito que se cargan en Gajo (Tero) entran solas a Admin, con el vencimiento según la condición de pago del proveedor. Si en Gajo se corrigen o se anulan, se corrigen o se anulan en Admin',
      'Facturas: recuadro "Gajo" que muestra lo que llegó en los últimos 7 días, las de diciembre que faltan para revisar (importar o unir con una ya cargada) y el botón "Traer de Gajo"',
      'Conciliación con Gajo: las facturas cargadas en los dos sistemas quedaron unidas. Las que coinciden (o difieren hasta $10 por redondeo) quedan conciliadas; las demás aparecen en "Diferencias" para igualar al monto de Gajo o dejar el de Admin',
      'Facturas cargadas en Gajo durante 2026 que no están en Admin: aparecen en "Para revisar" para importarlas o unirlas con una ya cargada',
    ],
  },
  {
    version: 'V.6',
    fecha: '19/12/26',
    cambios: [
      'Proveedores compartidos con Gajo (Tero): mismos códigos en los dos sistemas. Las altas y los cambios (contacto, celular, CUIT, categoría, etc.) se copian solos en los dos sentidos',
      'Proveedores: botón "Sincronizar con Gajo" que muestra qué proveedores trajo, envió o completó',
    ],
  },
  {
    version: 'V.5',
    fecha: '19/12/26',
    cambios: [
      'Dashboard: tarjeta "Resultado" con ventas, gastos, resultado y food cost del último mes cerrado, y cómo va el mes en curso. "Ver detalle" abre el informe Resultado mensual',
    ],
  },
  {
    version: 'V.4',
    fecha: '19/12/26',
    cambios: [
      'Informes: nuevo "Resultado mensual". Ventas del mes (traídas de Gajo) menos gastos, separados en Variables (food cost, con los mismos rubros que Gajo), Personal, Gastos fijos, Impuestos y Otros gastos. Muestra el resultado, el % de food cost y el detalle por rubro de los últimos 6 meses',
      'Proveedores: nueva categoría "Gastos bancarios" (suma en Gastos fijos)',
    ],
  },
  {
    version: 'V.3',
    fecha: '18/12/26',
    cambios: [
      'Dashboard: "Por cobrar" coincide con el saldo de Cta. Corriente. Los cobros sin factura asignada y lo cobrado de más se descuentan de las facturas más viejas del cliente',
      'Dashboard: debajo de "Por cobrar" se ve cuánto entró a cuenta sin factura asignada (pendiente de conciliar)',
    ],
  },
  {
    version: 'V.2',
    fecha: '18/12/26',
    cambios: [
      'Facturas más sobrias: sin fondos de color en las filas; el estado es un punto con texto y solo lo vencido se marca en bordó',
      'Dashboard: las listas de vencidas y por vencer sin fondo de color',
    ],
  },
  {
    version: 'V.1',
    fecha: '18/12/26',
    cambios: [
      'Montos con decimales: al escribir 1.234,56 en un pago parcial, una nota de crédito, la edición de un pago o un sueldo, se guarda 1.234,56 (antes podía guardarse 123.456)',
      'Pago a proveedores: lo que ya está cargado en una orden de pago sin confirmar se descuenta del saldo, así la factura no se vuelve a pagar',
      'Pago a proveedores: no deja pagar más que el saldo de la factura, ni pagar una factura que ya no tiene saldo (avisa cuánto está pagado, en orden o con NC)',
      'Si no se puede crear la orden de pago, el pago no se guarda y avisa (antes quedaba un pago "invisible")',
      'Fechas: después de las 21 hs ya no se propone la fecha de mañana en pagos, facturas, NC, cobros y órdenes',
      'Los filtros de año incluyen el año en curso solos (2027 aparece el 1° de enero sin tocar nada)',
      'Dashboard: un pago del día 1 ya no se cuenta en el mes anterior. El historial de sueldos muestra la fecha correcta',
      'Al entrar, si se corta la conexión mientras se leen los datos, ya no se cambia el estado de ninguna factura',
      'Modo demo: no guarda, edita ni borra nada en la base real',
      'Informe de proveedor (PDF) y filtro de Pago Proveedores: los pagos se buscan por el proveedor, no por su nombre en la descripción. El PDF solo cuenta pagos confirmados',
      'PDFs: la fecha "Hasta" se respeta aunque no se cargue "Desde". Las NC muestran su concepto. La cuenta corriente de clientes descuenta las notas de crédito',
      'Saldo por Proveedor: se ven los saldos a favor (pagos de más)',
      'Filtros por mes: al elegir un mes aparece el año, así "Diciembre" ya no suma dos años juntos (Pagos, Empleados, Pago Empleados y Facturas de venta)',
      'Empleados y Pago Empleados tienen cada uno su filtro de mes',
      'Compras por Rubro incluye "Sin categoría". Sueldos Mensuales cuenta solo empleados activos. Últimos Pagos muestra solo confirmados',
      'Proveedores: se puede volver a "Contado" o dejar sin categoría',
      'Editar el monto de una factura actualiza si está pagada o pendiente. Las NC de venta actualizan el estado de su factura',
      'Pagos y NC: no se puede guardar un monto vacío o en cero',
      'Versión y Novedades: debajo del título se ve la versión; al tocarla se abre este historial',
      'Ingreso con usuario y contraseña propios (ya no hay una clave compartida). "Olvidé mi contraseña" manda un link por mail',
      'Usuarios: el super admin invita por mail y elige el rol. Administrador ve y carga todo; Control ve solo las secciones elegidas y no puede modificar nada',
      'Arriba a la derecha se ve quién está conectado y con qué rol',
      'Nuevo diseño: fondo papel, títulos con serifa y cifras en columnas parejas. Bordó para lo vencido, petróleo para lo pagado',
      'Dashboard a dos columnas: a la izquierda vencimientos y últimos pagos, a la derecha compras, sueldos, eventos y gastos por proveedor',
      'Informes a dos columnas: a la izquierda el período y la lista de informes, a la derecha el informe elegido',
      'Dashboard: nuevo indicador "Por cobrar" (saldo de facturas de venta, con lo vencido). Tocar cualquier indicador lleva a la lista filtrada',
      'Facturas: al tocar una fila se abre el detalle a la derecha, con saldo, pagos, órdenes, notas de crédito y datos para transferir. Desde ahí se paga o se edita',
      'Empleados: al tocar una fila se abre la ficha a la derecha, con sueldo, antigüedad, pagos del mes y del año, últimos pagos e historial de sueldo',
      'Facturas: nuevo filtro "Con saldo" (pendientes y vencidas juntas)',
      'Paneles de detalle con pestañas y su propio desplazamiento, del mismo alto que la pantalla',
      'Facturas, pestaña Proveedor: cuánto se le debe y cuánto está vencido, cuántos días se le paga en promedio contra su condición, compras de los últimos 6 meses y CBU para copiar',
      'Facturas: se pueden marcar varias facturas del mismo proveedor y pagarlas juntas. Van a la orden de pago pendiente como cualquier pago',
      'Empleados: pactado contra pagado del mes (sueldo y anticipos), gráfico de 6 meses y total del año por concepto. En la lista, una barra muestra cuánto se pagó del mes',
      'Dashboard: nuevo gráfico de pagos por semana (proveedores, empleados y otros) para comparar con la semana anterior y el promedio',
      'Dashboard: Últimos pagos con la misma letra que el resto. Tocar una factura vencida o por vencer abre su detalle',
    ],
  },
];

export const APP_VERSION = CHANGELOG[0].version;
export const APP_FECHA = CHANGELOG[0].fecha;
