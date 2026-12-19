import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://kvdnbnfcfhxxznxngxre.supabase.co'
const supabaseKey = 'sb_publishable_gv9IulWH54yzS6JZgouD9Q_sGVjyT1Y'

// Link de invitación o de "olvidé mi contraseña": Supabase vuelve con #...&type=invite o
// type=recovery. Se lee ANTES de crear el cliente, que procesa el hash y lo borra.
// Con eso la app muestra la pantalla "Elegí tu contraseña".
export const TIPO_LINK_AUTH = (() => {
  if (typeof window === 'undefined') return null
  const h = window.location.hash || ''
  if (h.includes('type=invite')) return 'invite'
  if (h.includes('type=recovery')) return 'recovery'
  return null
})()

const cliente = createClient(supabaseUrl, supabaseKey)

// ==================== MODOS DE SOLO LECTURA ====================
// Se cortan todas las escrituras (insert/update/upsert/delete y rpc) antes de que salgan:
// devuelven un error y no tocan la base. Se activa en tres casos:
// - ?demo=true   → datos ficticios. Sin el bloqueo, borrar la "factura demo nº 1" borraba la REAL nº 1
// - ?prueba=true → datos REALES, sin guardar nada. Para probar cambios con la base de verdad
// - localhost    → la app local apunta a la base REAL de producción: arranca siempre en modo
//                  prueba para no pisar el trabajo de la administración. ?real=true lo desactiva.
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()
const esLocal = typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
const esModoDemo = params.get('demo') === 'true'
export const MODO_PRUEBA = !esModoDemo && (params.get('prueba') === 'true' || (esLocal && params.get('real') !== 'true'))
const SOLO_LECTURA = esModoDemo || MODO_PRUEBA

// Rol control: solo consulta. Lo activa la app al entrar; la base igual rechaza sus escrituras,
// esto es para cortarlas antes con un mensaje claro.
let soloConsulta = false
export const setSoloConsulta = (v) => { soloConsulta = !!v }

const mensajeBloqueo = () => esModoDemo
  ? 'Modo demo: los cambios no se guardan'
  : MODO_PRUEBA
    ? 'Modo prueba: los cambios no se guardan'
    : 'Tu usuario es de solo consulta: no puede cargar ni modificar datos'

const bloqueada = () => SOLO_LECTURA || soloConsulta

// Objeto que acepta cualquier cadena de métodos (.eq().select()...) y al final resuelve al error
const escrituraBloqueada = () => {
  const p = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then'
      ? (ok, ko) => Promise.resolve({ data: null, error: { message: mensajeBloqueo() } }).then(ok, ko)
      : () => p),
    apply: () => p,
  })
  return p
}

const ESCRITURAS = ['insert', 'update', 'upsert', 'delete']

// Siempre envuelto: el bloqueo se decide en el momento de cada escritura, porque el rol
// control se conoce recién después del login. .auth pasa directo (login, logout, contraseña).
export const supabase = new Proxy(cliente, {
  get(target, prop) {
    if (prop === 'rpc') return (...a) => (bloqueada() ? escrituraBloqueada() : target.rpc(...a))
    if (prop === 'from') {
      return (tabla) => {
        const builder = target.from(tabla)
        return new Proxy(builder, {
          get(b, k) {
            if (ESCRITURAS.includes(k) && bloqueada()) return () => escrituraBloqueada()
            const v = b[k]
            return typeof v === 'function' ? v.bind(b) : v
          },
        })
      }
    }
    const v = target[prop]
    return typeof v === 'function' ? v.bind(target) : v
  },
})
