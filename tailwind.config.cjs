/**
 * Configuración de Tailwind usada por el CLI para GENERAR el archivo
 * src/css/tailwind-build.css (ver "npm run build:css" en package.json).
 *
 * Antes esta misma paleta vivía en src/js/tailwind-config.js y se
 * interpretaba EN VIVO en el navegador con el script del CDN — eso es lo
 * que causaba el parpadeo al cambiar de pantalla (cada página recompilaba
 * Tailwind desde cero). Ahora se compila UNA vez aquí, en tiempo de
 * desarrollo, y cada página solo carga el CSS ya resuelto.
 *
 * Cada color apunta a una variable CSS (definida en src/css/theme.css) en
 * vez de a un hex fijo: eso es lo que permite el modo oscuro sin tocar
 * ninguna clase de Tailwind en el HTML — con la clase "dark" en <html>,
 * el navegador resuelve esas mismas clases (bg-surface, text-on-primary...)
 * contra otros valores automáticamente. No hace falta el plugin darkMode de
 * Tailwind ni variantes dark: en el markup.
 */
module.exports = {
  content: ['./src/pages/**/*.html', './src/partials/**/*.html', './src/js/**/*.js'],
  theme: {
    extend: {
      colors: {
        'surface-container-highest': 'var(--color-surface-container-highest)',
        'on-primary': 'var(--color-on-primary)',
        tertiary: 'var(--color-tertiary)',
        'on-secondary-container': 'var(--color-on-secondary-container)',
        'on-error-container': 'var(--color-on-error-container)',
        'inverse-primary': 'var(--color-inverse-primary)',
        primary: 'var(--color-primary)',
        'on-tertiary-container': 'var(--color-on-tertiary-container)',
        'surface-tint': 'var(--color-surface-tint)',
        'on-surface-variant': 'var(--color-on-surface-variant)',
        'outline-variant': 'var(--color-outline-variant)',
        'error-container': 'var(--color-error-container)',
        secondary: 'var(--color-secondary)',
        'primary-fixed-dim': 'var(--color-primary-fixed-dim)',
        'tertiary-container': 'var(--color-tertiary-container)',
        'primary-fixed': 'var(--color-primary-fixed)',
        outline: 'var(--color-outline)',
        'surface-bright': 'var(--color-surface-bright)',
        'tertiary-fixed-dim': 'var(--color-tertiary-fixed-dim)',
        'surface-container': 'var(--color-surface-container)',
        'surface-variant': 'var(--color-surface-variant)',
        'surface-container-low': 'var(--color-surface-container-low)',
        'on-tertiary-fixed-variant': 'var(--color-on-tertiary-fixed-variant)',
        'primary-container': 'var(--color-primary-container)',
        'on-background': 'var(--color-on-background)',
        'inverse-surface': 'var(--color-inverse-surface)',
        'surface-dim': 'var(--color-surface-dim)',
        'tertiary-fixed': 'var(--color-tertiary-fixed)',
        'on-secondary-fixed': 'var(--color-on-secondary-fixed)',
        surface: 'var(--color-surface)',
        background: 'var(--color-background)',
        'on-tertiary': 'var(--color-on-tertiary)',
        'on-error': 'var(--color-on-error)',
        'on-primary-fixed-variant': 'var(--color-on-primary-fixed-variant)',
        'surface-container-high': 'var(--color-surface-container-high)',
        'inverse-on-surface': 'var(--color-inverse-on-surface)',
        'secondary-fixed': 'var(--color-secondary-fixed)',
        'surface-container-lowest': 'var(--color-surface-container-lowest)',
        'on-secondary': 'var(--color-on-secondary)',
        'on-primary-fixed': 'var(--color-on-primary-fixed)',
        'on-primary-container': 'var(--color-on-primary-container)',
        'on-surface': 'var(--color-on-surface)',
        'secondary-container': 'var(--color-secondary-container)',
        error: 'var(--color-error)',
        'secondary-fixed-dim': 'var(--color-secondary-fixed-dim)',
        'on-tertiary-fixed': 'var(--color-on-tertiary-fixed)',
        'on-secondary-fixed-variant': 'var(--color-on-secondary-fixed-variant)',
      },
      borderRadius: {
        DEFAULT: '0.125rem',
        lg: '0.25rem',
        xl: '0.5rem',
        full: '0.75rem',
      },
      spacing: {
        gutter: '16px',
        'container-padding': '24px',
        unit: '4px',
        'sidebar-width': '260px',
        'sidebar-collapsed': '72px',
      },
      fontFamily: {
        sans: ['Inter'],
        'label-sm': ['Inter'],
        'title-lg': ['Inter'],
        'body-lg': ['Inter'],
        'headline-md': ['Inter'],
        'label-md': ['Inter'],
        'body-md': ['Inter'],
        'headline-sm': ['Inter'],
        'display-lg': ['Inter'],
      },
      fontSize: {
        'label-sm': ['11px', { lineHeight: '14px', fontWeight: '500' }],
        'title-lg': ['18px', { lineHeight: '24px', fontWeight: '600' }],
        'body-lg': ['16px', { lineHeight: '24px', fontWeight: '400' }],
        'headline-md': ['24px', { lineHeight: '32px', letterSpacing: '-0.01em', fontWeight: '600' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.05em', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        'headline-sm': ['20px', { lineHeight: '28px', fontWeight: '600' }],
        'display-lg': ['36px', { lineHeight: '44px', letterSpacing: '-0.02em', fontWeight: '700' }],
      },
    },
  },
  plugins: [require('@tailwindcss/forms'), require('@tailwindcss/container-queries')],
};
