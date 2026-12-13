import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Lightning CSS adds vendor prefixes (-webkit-backdrop-filter for older
// Safari) and lowers newer syntax such as `inset` for these browsers.
const version = (major: number, minor = 0) => (major << 16) | (minor << 8)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  css: {
    transformer: 'lightningcss',
    lightningcss: {
      targets: {
        safari: version(14),
        ios_saf: version(14),
        chrome: version(87),
        android: version(87),
        firefox: version(85),
        samsung: version(14),
        edge: version(87),
      },
    },
  },
  build: {
    cssMinify: 'lightningcss',
  },
})
