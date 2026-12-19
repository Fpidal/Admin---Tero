// Secciones (pestañas) de la app y roles de usuario.
// Es la ÚNICA lista: la usan el menú, la pantalla Usuarios y /api/usuarios
// (para validar las secciones que se le asignan al rol control).

export const SECCIONES = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'ingresos', label: 'Ingresos' },
  { id: 'facturas', label: 'Facturas' },
  { id: 'proveedores', label: 'Proveedores' },
  { id: 'pago-proveedores', label: 'Pago proveedores' },
  { id: 'ordenes-pago', label: 'Órdenes de pago' },
  { id: 'notas-credito', label: 'Notas de crédito' },
  { id: 'empleados', label: 'Empleados' },
  { id: 'pago-empleados', label: 'Pago empleados' },
  { id: 'pagos', label: 'Pagos' },
  { id: 'informes', label: 'Informes' },
];

export const IDS_SECCIONES = SECCIONES.map(s => s.id);

// superadmin: todo + Usuarios. administrador: todas las secciones, carga y edita.
// control: solo las secciones elegidas y SOLO CONSULTA (lo garantiza la base).
export const ROLES = [
  { valor: 'superadmin', nombre: 'Super admin', descripcion: 'Todo, incluida la pantalla Usuarios' },
  { valor: 'administrador', nombre: 'Administrador', descripcion: 'Todas las secciones. Carga, edita y borra' },
  { valor: 'control', nombre: 'Control', descripcion: 'Solo las secciones elegidas, y solo consulta' },
];

export const nombreRol = (rol) => ROLES.find(r => r.valor === rol)?.nombre || rol || '';

// Secciones que puede ver un perfil
export const seccionesDePerfil = (perfil) => {
  if (!perfil) return [];
  if (perfil.rol === 'superadmin' || perfil.rol === 'administrador') return IDS_SECCIONES;
  return IDS_SECCIONES.filter(id => (perfil.secciones || []).includes(id));
};
