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
      'Versión y Novedades: debajo del título se ve la versión; al tocarla se abre este historial',
    ],
  },
];

export const APP_VERSION = CHANGELOG[0].version;
export const APP_FECHA = CHANGELOG[0].fecha;
