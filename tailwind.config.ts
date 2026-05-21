import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/renderer/index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        jarvis: {
          bg: '#020617',
          surface: '#0b1325',
          border: '#1e293b',
          accent: '#22d3ee',
          'accent-glow': 'rgba(34, 211, 238, 0.35)',
          'accent-gold': '#fbbf24',
          text: '#e2e8f0',
          muted: '#64748b',
          success: '#22c55e',
          warning: '#f59e0b',
          danger: '#ef4444',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          'Inter',
          'SF Pro Text',
          'Segoe UI',
          'sans-serif',
        ],
        mono: ['SF Mono', 'JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      animation: {
        'pulse-soft': 'pulseSoft 2.4s ease-in-out infinite',
        'orb-listen': 'orbListen 1.4s ease-in-out infinite',
        'fade-in': 'fadeIn 180ms ease-out',
      },
      keyframes: {
        pulseSoft: {
          '0%, 100%': { opacity: '0.7', transform: 'scale(1)' },
          '50%': { opacity: '1', transform: 'scale(1.04)' },
        },
        orbListen: {
          '0%, 100%': {
            boxShadow: '0 0 16px 2px rgba(34,211,238,0.45), inset 0 0 12px rgba(34,211,238,0.35)',
          },
          '50%': {
            boxShadow: '0 0 28px 6px rgba(34,211,238,0.75), inset 0 0 18px rgba(34,211,238,0.55)',
          },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}

export default config
