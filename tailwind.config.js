/** @type {import('tailwindcss').Config} */
export default {
    darkMode: 'class',
    content: [
        "./index.html",
        "./components/**/*.{js,ts,jsx,tsx}",
        "./services/**/*.{js,ts,jsx,tsx}",
        "./*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                cream: 'var(--color-cream)',
                'cream-alt': 'var(--color-cream-alt)',
                ink: 'var(--color-ink)',
                muted: 'var(--color-muted)',
                line: 'var(--color-line)',
                accent: 'var(--color-accent)',
                'accent-dark': 'var(--color-accent-dark)',
                'accent-ink': 'var(--color-accent-ink)',
                'accent-soft': 'var(--color-accent-soft)',
                dark: 'var(--color-dark)',
                panel: 'var(--color-panel)',
                'panel-line': 'var(--color-panel-line)',
                'panel-ink': 'var(--color-panel-ink)',
                'panel-muted': 'var(--color-panel-muted)',
                surface: 'var(--color-surface)',
                'surface-alt': 'var(--color-surface-alt)',
                gold: '#C9A227',
                'gold-light': '#D4AF37',
            },
            maxWidth: {
                page: '1120px',
            },
            // Deliberately tight corners. The black/gold identity is editorial,
            // so panels sit near-square; pills (rounded-full) stay fully round
            // on purpose so CTAs read as buttons, not cards.
            borderRadius: {
                none: '0px',
                sm: '2px',
                DEFAULT: '2px',
                md: '3px',
                lg: '4px',
                xl: '5px',
                '2xl': '6px',
                '3xl': '8px',
            },
        },
    },
    plugins: [],
}