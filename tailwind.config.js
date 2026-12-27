/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Fraunces Variable"', 'Georgia', 'serif'],
        sans: ['"Inter Variable"', 'system-ui', 'sans-serif'],
      },
      colors: {
        bg: 'var(--bg)',
        bg2: 'var(--bg2)',
        surface: 'var(--surface)',
        surface2: 'var(--surface2)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        line: 'var(--line)',
        brand: 'var(--brand)',
        brandink: 'var(--brandink)',
        clay: 'var(--clay)',
        sage: 'var(--sage)',
        sagesoft: 'var(--sage-soft)',
        amber: 'var(--amber)',
        ambersoft: 'var(--amber-soft)',
        blue: 'var(--blue)',
        bluesoft: 'var(--blue-soft)',
        danger: 'var(--danger)',
        dangersoft: 'var(--danger-soft)',
      },
      boxShadow: {
        soft: '0 10px 30px -12px rgba(59,36,22,0.18)',
        card: '0 1px 0 rgba(59,36,22,0.04), 0 10px 30px -18px rgba(59,36,22,0.28)',
      },
    },
  },
  plugins: [],
}
