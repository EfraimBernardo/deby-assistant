/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        hud: {
          bg: '#0A0E17',
          panel: '#0F1624',
          border: 'rgba(0, 240, 255, 0.18)',
          cyan: '#00F0FF',
          amber: '#F59E0B',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        cyan: '0 0 24px rgba(0, 240, 255, 0.22)',
        amber: '0 0 20px rgba(245, 158, 11, 0.28)',
      },
    },
  },
  plugins: [],
};
