// Ingreso con usuario (Supabase Auth), "elegí tu contraseña" y pantalla Usuarios.
// Reemplaza a la contraseña única que estaba escrita en el código.
import { useState, useEffect } from 'react';
import { Loader2, Mail, Lock, UserPlus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { supabase } from './supabase';
import { SECCIONES, ROLES, nombreRol } from './secciones';

const inputCls = 'w-full px-4 py-3 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500/50';
const botonCls = 'w-full px-4 py-3 rounded-xl bg-gradient-to-r from-blue-500 to-blue-600 text-white font-medium hover:from-blue-600 hover:to-blue-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2';

function Tarjeta({ titulo, subtitulo, children }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="glass rounded-2xl p-8 w-full max-w-sm">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">{titulo}</h1>
          {subtitulo && <p className="text-sm text-slate-500 mt-1">{subtitulo}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

const traducirError = (m = '') => {
  if (/invalid login credentials/i.test(m)) return 'Mail o contraseña incorrectos';
  if (/email not confirmed/i.test(m)) return 'Todavía no aceptaste la invitación: buscá el mail de Tero Admin';
  if (/banned|user is banned/i.test(m)) return 'Tu usuario está dado de baja';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos. Esperá unos minutos';
  if (/password should be at least/i.test(m)) return 'La contraseña tiene que tener al menos 8 caracteres';
  return m || 'Error inesperado';
};

// ---------- Ingreso ----------
export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);

  const ingresar = async (e) => {
    e.preventDefault();
    setEnviando(true); setError(''); setAviso('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setEnviando(false);
    if (error) { setError(traducirError(error.message)); setPassword(''); }
    // Si sale bien, onAuthStateChange en App toma la sesión
  };

  const olvide = async () => {
    if (!email.trim()) { setError('Escribí tu mail y volvé a tocar "Olvidé mi contraseña"'); return; }
    setEnviando(true); setError('');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/?bienvenida=1` });
    setEnviando(false);
    if (error) setError(traducirError(error.message));
    else setAviso('Si ese mail tiene usuario, te llegó un link para elegir una contraseña nueva');
  };

  return (
    <Tarjeta titulo="Tero Admin" subtitulo="Ingresá con tu usuario">
      <form onSubmit={ingresar} className="space-y-4">
        <input type="email" value={email} onChange={e => { setEmail(e.target.value); setError(''); }}
          placeholder="Mail" autoComplete="username" className={inputCls} autoFocus required />
        <input type="password" value={password} onChange={e => { setPassword(e.target.value); setError(''); }}
          placeholder="Contraseña" autoComplete="current-password" className={inputCls} required />
        {error && <p className="text-red-500 text-sm text-center">{error}</p>}
        {aviso && <p className="text-emerald-600 text-sm text-center">{aviso}</p>}
        <button type="submit" disabled={enviando} className={botonCls}>
          {enviando && <Loader2 className="w-4 h-4 animate-spin" />} Ingresar
        </button>
        <button type="button" onClick={olvide} disabled={enviando} className="w-full text-sm text-slate-500 hover:text-slate-800">
          Olvidé mi contraseña
        </button>
      </form>
    </Tarjeta>
  );
}

// ---------- Elegir contraseña (invitación o "olvidé mi contraseña") ----------
export function ElegirClave({ email, onListo }) {
  const [clave, setClave] = useState('');
  const [repetir, setRepetir] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const guardar = async (e) => {
    e.preventDefault();
    if (clave.length < 8) { setError('Usá al menos 8 caracteres'); return; }
    if (clave !== repetir) { setError('Las dos contraseñas no coinciden'); return; }
    setEnviando(true); setError('');
    const { error } = await supabase.auth.updateUser({ password: clave });
    setEnviando(false);
    if (error) setError(traducirError(error.message));
    else onListo();
  };

  return (
    <Tarjeta titulo="Elegí tu contraseña" subtitulo={email}>
      <form onSubmit={guardar} className="space-y-4">
        <input type="password" value={clave} onChange={e => { setClave(e.target.value); setError(''); }}
          placeholder="Contraseña nueva (mínimo 8)" autoComplete="new-password" className={inputCls} autoFocus />
        <input type="password" value={repetir} onChange={e => { setRepetir(e.target.value); setError(''); }}
          placeholder="Repetila" autoComplete="new-password" className={inputCls} />
        {error && <p className="text-red-500 text-sm text-center">{error}</p>}
        <button type="submit" disabled={enviando} className={botonCls}>
          {enviando && <Loader2 className="w-4 h-4 animate-spin" />} Guardar y entrar
        </button>
      </form>
    </Tarjeta>
  );
}

// ---------- Usuario sin perfil o dado de baja ----------
export function SinAcceso({ email, motivo, onSalir }) {
  return (
    <Tarjeta titulo="Sin acceso" subtitulo={email}>
      <p className="text-sm text-slate-600 text-center mb-6">{motivo}</p>
      <button onClick={onSalir} className={botonCls}>Salir</button>
    </Tarjeta>
  );
}

// ---------- Pantalla Usuarios (solo super admin) ----------
async function llamarApi(accion, datos = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  let res;
  try {
    res = await fetch('/api/usuarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
      body: JSON.stringify({ accion, ...datos }),
    });
  } catch {
    return { error: 'No se pudo conectar con el servidor' };
  }
  const texto = await res.text();
  let cuerpo = null;
  try { cuerpo = JSON.parse(texto); } catch { /* no es JSON */ }
  if (!cuerpo) {
    // En localhost (npm run dev) /api no existe: las funciones de Vercel corren solo en el sistema publicado
    return { error: 'La administración de usuarios funciona en el sistema publicado, no en la copia local' };
  }
  if (!res.ok) return { error: cuerpo.error || `Error ${res.status}` };
  return cuerpo;
}

const formatFechaHora = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function SelectorSecciones({ value, onChange }) {
  const alternar = (id) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {SECCIONES.map(s => (
        <label key={s.id} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input type="checkbox" checked={value.includes(s.id)} onChange={() => alternar(s.id)} />
          {s.label}
        </label>
      ))}
    </div>
  );
}

function ModalUsuario({ usuario, onCerrar, onGuardado }) {
  const nuevo = !usuario;
  const [form, setForm] = useState({
    email: usuario?.email || '',
    nombre: usuario?.nombre || '',
    rol: usuario?.rol || 'control',
    secciones: usuario?.secciones || [],
    activo: usuario?.activo !== false,
  });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const guardar = async (e) => {
    e.preventDefault();
    if (form.rol === 'control' && form.secciones.length === 0) { setError('Elegí al menos una sección'); return; }
    setEnviando(true); setError('');
    const r = nuevo
      ? await llamarApi('invitar', { email: form.email, nombre: form.nombre, rol: form.rol, secciones: form.secciones })
      : await llamarApi('actualizar', { user_id: usuario.user_id, nombre: form.nombre, rol: form.rol, secciones: form.secciones, activo: form.activo });
    setEnviando(false);
    if (r.error) setError(r.error);
    else onGuardado(nuevo ? `Invitación enviada a ${form.email}` : 'Usuario actualizado');
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onCerrar}>
      <div className="glass rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto bg-white" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-800">{nuevo ? 'Invitar usuario' : 'Editar usuario'}</h3>
          <button onClick={onCerrar} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={guardar} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-500 mb-1">Mail</label>
            <input type="email" value={form.email} disabled={!nuevo} required
              onChange={e => setForm({ ...form, email: e.target.value })} className={inputCls + (nuevo ? '' : ' bg-slate-50 text-slate-500')} />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Nombre</label>
            <input type="text" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-sm text-slate-500 mb-1">Rol</label>
            <div className="space-y-2">
              {ROLES.filter(r => r.valor !== 'superadmin').map(r => (
                <label key={r.valor} className={`flex items-start gap-2 p-3 rounded-xl border cursor-pointer ${form.rol === r.valor ? 'border-blue-500 bg-blue-50/50' : 'border-slate-200'}`}>
                  <input type="radio" name="rol" checked={form.rol === r.valor} onChange={() => setForm({ ...form, rol: r.valor })} className="mt-1" />
                  <span><span className="font-medium text-slate-800">{r.nombre}</span><br /><span className="text-xs text-slate-500">{r.descripcion}</span></span>
                </label>
              ))}
            </div>
          </div>
          {form.rol === 'control' && (
            <div>
              <label className="block text-sm text-slate-500 mb-2">Secciones que puede consultar</label>
              <SelectorSecciones value={form.secciones} onChange={secciones => setForm({ ...form, secciones })} />
            </div>
          )}
          {!nuevo && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })} />
              Activo (destildar para dar de baja: deja de ver datos en el momento)
            </label>
          )}
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <button type="submit" disabled={enviando} className={botonCls}>
            {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
            {nuevo ? 'Enviar invitación' : 'Guardar'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function SeccionUsuarios() {
  const [usuarios, setUsuarios] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [editando, setEditando] = useState(undefined); // undefined = cerrado, null = nuevo

  const cargar = async () => {
    setError('');
    const r = await llamarApi('listar');
    if (r.error) { setError(r.error); setUsuarios([]); }
    else setUsuarios(r.usuarios);
  };
  useEffect(() => { cargar(); }, []);

  const reenviar = async (u) => {
    setAviso(''); setError('');
    const r = await llamarApi('reenviar', { user_id: u.user_id });
    if (r.error) setError(r.error);
    else setAviso(u.confirmado ? `Le mandamos a ${u.email} un link para elegir contraseña nueva` : `Invitación reenviada a ${u.email}`);
  };

  const nombresSecciones = (ids) => SECCIONES.filter(s => ids.includes(s.id)).map(s => s.label).join(', ');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-800">Usuarios</h2>
          <p className="text-sm text-slate-500">Quién entra al sistema y qué puede ver</p>
        </div>
        <button onClick={() => setEditando(null)} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700">
          <UserPlus className="w-4 h-4" /> Invitar
        </button>
      </div>

      {aviso && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm">{aviso}</div>}
      {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}

      <div className="glass rounded-2xl overflow-hidden">
        {usuarios === null ? (
          <div className="p-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
        ) : usuarios.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">Sin usuarios para mostrar</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="p-3">Usuario</th><th className="p-3">Rol</th><th className="p-3">Accede a</th>
                  <th className="p-3">Último ingreso</th><th className="p-3">Estado</th><th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {usuarios.map(u => (
                  <tr key={u.user_id} className={`border-b border-slate-100 ${u.activo ? '' : 'opacity-50'}`}>
                    <td className="p-3"><div className="font-medium text-slate-800">{u.nombre || '—'}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                    <td className="p-3">
                      <span className="inline-flex items-center gap-1">
                        {u.rol === 'superadmin' && <ShieldCheck className="w-4 h-4 text-blue-600" />}
                        {nombreRol(u.rol)}
                      </span>
                    </td>
                    <td className="p-3 text-slate-600 max-w-xs">{u.rol === 'control' ? <>{nombresSecciones(u.secciones)} <span className="text-xs text-slate-400">(solo consulta)</span></> : 'Todo'}</td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{formatFechaHora(u.ultimo_ingreso)}</td>
                    <td className="p-3 whitespace-nowrap">
                      {!u.activo ? <span className="text-red-600">Dado de baja</span>
                        : !u.confirmado ? <span className="text-amber-600">Invitación pendiente</span>
                        : <span className="text-emerald-600">Activo</span>}
                    </td>
                    <td className="p-3 whitespace-nowrap text-right">
                      {u.rol !== 'superadmin' && (
                        <>
                          <button onClick={() => reenviar(u)} title={u.confirmado ? 'Mandar link para elegir contraseña nueva' : 'Reenviar invitación'} className="p-2 text-slate-400 hover:text-blue-600">
                            {u.confirmado ? <Lock className="w-4 h-4" /> : <Mail className="w-4 h-4" />}
                          </button>
                          <button onClick={() => setEditando(u)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50">Editar</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <button onClick={cargar} className="text-sm text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"><RefreshCw className="w-3 h-3" /> Actualizar lista</button>

      {editando !== undefined && (
        <ModalUsuario
          usuario={editando}
          onCerrar={() => setEditando(undefined)}
          onGuardado={(msg) => { setEditando(undefined); setAviso(msg); cargar(); }}
        />
      )}
    </div>
  );
}
