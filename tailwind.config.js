/** @type {import('tailwindcss').Config} */

// Diseño D · "diario financiero" (papel salmón).
// En vez de cambiar las ~1.400 clases de color de App.jsx, se redefinen las paletas
// que ya usa la app. Así cada color conserva su función:
//   slate   → grises cálidos (tinta carbón #33302e, líneas #e3d3c5)
//   blue    → azul oxford (#0f5499): acciones principales y links
//   emerald → petróleo (#0d7680): pagado, cobrado, lo que mejora
//   red     → bordó (#990f3d): vencido, deuda, borrar
//   amber   → mandarina apagada: pendiente, por vencer
//   purple/indigo/cyan/orange → versiones sobrias para que nada "grite"
const escala = (o) => o;

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        slate: escala({
          50: '#fbf3ea', 100: '#f4e7da', 200: '#e3d3c5', 300: '#cdbcad', 400: '#9c8e83',
          500: '#6b625c', 600: '#57504b', 700: '#45403c', 800: '#33302e', 900: '#262422', 950: '#1a1817',
        }),
        blue: escala({
          50: '#eef3f9', 100: '#d9e5f1', 200: '#b5cce4', 300: '#86abd1', 400: '#4f84b9',
          500: '#0f5499', 600: '#0d4a87', 700: '#0b3f73', 800: '#09345f', 900: '#07294b',
        }),
        emerald: escala({
          50: '#e9f4f4', 100: '#d0e8e9', 200: '#a3d0d3', 300: '#6fb3b8', 400: '#36929a',
          500: '#0d7680', 600: '#0b6770', 700: '#09575f', 800: '#07474e', 900: '#05373c',
        }),
        green: escala({
          50: '#e9f4f4', 100: '#d0e8e9', 200: '#a3d0d3', 300: '#6fb3b8', 400: '#36929a',
          500: '#0d7680', 600: '#0b6770', 700: '#09575f', 800: '#07474e', 900: '#05373c',
        }),
        red: escala({
          50: '#f9ecf0', 100: '#f2d5de', 200: '#e3aabd', 300: '#cf7493', 400: '#b8416a',
          500: '#990f3d', 600: '#870d36', 700: '#740b2e', 800: '#600926', 900: '#4c071e',
        }),
        amber: escala({
          50: '#fbf1e4', 100: '#f6e0c4', 200: '#eec597', 300: '#e2a462', 400: '#d18636',
          500: '#b86b1c', 600: '#9c5916', 700: '#7f4812', 800: '#63380e', 900: '#4a2a0a',
        }),
        orange: escala({
          50: '#fbf1e4', 100: '#f6e0c4', 200: '#eec597', 300: '#e2a462', 400: '#d18636',
          500: '#b86b1c', 600: '#9c5916', 700: '#7f4812', 800: '#63380e', 900: '#4a2a0a',
        }),
        purple: escala({
          50: '#f3eef4', 100: '#e5dbe7', 200: '#cbb7cf', 300: '#a98aaf', 400: '#86608e',
          500: '#6b4373', 600: '#5c3963', 700: '#4c2f52', 800: '#3c2541', 900: '#2d1c31',
        }),
        indigo: escala({
          50: '#eef3f9', 100: '#d9e5f1', 200: '#b5cce4', 300: '#86abd1', 400: '#4f84b9',
          500: '#0f5499', 600: '#0d4a87', 700: '#0b3f73', 800: '#09345f', 900: '#07294b',
        }),
        cyan: escala({
          50: '#e9f4f4', 100: '#d0e8e9', 200: '#a3d0d3', 300: '#6fb3b8', 400: '#36929a',
          500: '#0d7680', 600: '#0b6770', 700: '#09575f', 800: '#07474e', 900: '#05373c',
        }),
        rose: escala({
          50: '#f9ecf0', 100: '#f2d5de', 200: '#e3aabd', 300: '#cf7493', 400: '#b8416a',
          500: '#990f3d', 600: '#870d36', 700: '#740b2e', 800: '#600926', 900: '#4c071e',
        }),
        papel: '#fff1e5',
        tarjeta: '#fff9f3',
      },
      // Bordes más rectos: un diario no tiene esquinas de burbuja
      borderRadius: {
        lg: '4px',
        xl: '6px',
        '2xl': '8px',
        '3xl': '10px',
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        serif: ['"Source Serif 4"', 'Georgia', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
