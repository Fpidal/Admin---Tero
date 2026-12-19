import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://kvdnbnfcfhxxznxngxre.supabase.co'
const supabaseKey = 'sb_publishable_gv9IulWH54yzS6JZgouD9Q_sGVjyT1Y'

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

const ERROR_DEMO = { data: null, error: { message: esModoDemo ? 'Modo demo: los cambios no se guardan' : 'Modo prueba: los cambios no se guardan' } }

// Objeto que acepta cualquier cadena de métodos (.eq().select()...) y al final resuelve al error
const escrituraBloqueada = () => {
  const p = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? (ok, ko) => Promise.resolve(ERROR_DEMO).then(ok, ko) : () => p),
    apply: () => p,
  })
  return p
}

const ESCRITURAS = ['insert', 'update', 'upsert', 'delete']

export const supabase = SOLO_LECTURA
  ? new Proxy(cliente, {
      get(target, prop) {
        if (prop === 'rpc') return () => escrituraBloqueada()
        if (prop === 'from') {
          return (tabla) => {
            const builder = target.from(tabla)
            return new Proxy(builder, {
              get(b, k) {
                if (ESCRITURAS.includes(k)) return () => escrituraBloqueada()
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
  : cliente
