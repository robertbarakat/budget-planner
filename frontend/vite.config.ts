import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vitest/config'

// Scrive in sw.js un id di build (il file cambia a ogni build e il browser rileva la nuova versione)
// e l'elenco dei file JS e CSS da scaricare subito.
function swBuildId(): Plugin {
  return {
    name: 'sw-build-id',
    apply: 'build',
    closeBundle() {
      const file = 'dist/sw.js'
      const assets = readdirSync('dist/assets')
        .filter((name) => /\.(js|css)$/.test(name))
        .map((name) => `/assets/${name}`)
      const sw = readFileSync(file, 'utf8')
        .replace('__BUILD_ID__', Date.now().toString(36))
        .replace('[] /* __ASSETS__ */', JSON.stringify(assets))
      writeFileSync(file, sw)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), swBuildId()],
  // Un solo CSS: l'ordine delle regole non dipende da quali pagine si sono già aperte.
  build: { cssCodeSplit: false },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    // I test non parlano mai con il vero Supabase: indirizzo locale inesistente, chiave finta.
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:9', VITE_SUPABASE_ANON_KEY: 'test-anon-key' },
  },
})
