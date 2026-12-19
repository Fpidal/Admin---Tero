import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://kvdnbnfcfhxxznxngxre.supabase.co'
const supabaseKey = 'sb_publishable_gv9IulWH54yzS6JZgouD9Q_sGVjyT1Y'

const cliente = createClient(supabaseUrl, supabaseKey)

// ==================== MODO DEMO: SOLO LECTURA ====================
// Con ?demo=true la app muestra datos ficticios, pero el cliente de Supabase es el real.
// Sin este bloqueo, borrar la "factura demo nº 1" borraba la factura REAL nº 1.
// Acá se cortan todas las escrituras (insert/update/upsert/delete y rpc) antes de que
// salgan: devuelven un error y no tocan la base.
const esModoDemo = typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('demo') === 'true'

const ERROR_DEMO = { data: null, error: { message: 'Modo demo: los cambios no se guardan' } }

// Objeto que acepta cualquier cadena de métodos (.eq().select()...) y al final resuelve al error
const escrituraBloqueada = () => {
  const p = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? (ok, ko) => Promise.resolve(ERROR_DEMO).then(ok, ko) : () => p),
    apply: () => p,
  })
  return p
}

const ESCRITURAS = ['insert', 'update', 'upsert', 'delete']

export const supabase = esModoDemo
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
