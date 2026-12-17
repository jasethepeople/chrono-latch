import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cl: {
          bg: '#060807',
          panel: '#0c0f0d',
          panel2: '#111512',
          line: '#1e2620',
          linebright: '#33413a',
          text: '#d8e4dc',
          dim: '#6b7a70',
          acid: '#b8ff2e',
          amber: '#ffb020',
          red: '#ff4b3a',
          cyan: '#37e5c8',
        },
      },
      fontFamily: {
        mono: ['IBM Plex Mono', 'JetBrains Mono', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
