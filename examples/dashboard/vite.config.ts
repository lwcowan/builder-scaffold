import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { loadSettings } from './src/node/source'
import type { PageConfig } from './src/web/config'

/**
 * The page reads the same settings as the scripts: the network, the world, the
 * depot's ID, and where to read events. They are read when the dev server
 * starts, so start the local network first, or fill in .env.local.
 */
function pageConfig(): PageConfig {
  const { source, fuelWarningHours } = loadSettings()
  const { network, graphqlUrl, world, depot, reader } = source
  return { network, graphqlUrl, world, depot, reader, fuelWarningHours }
}

export default defineConfig({
  plugins: [react()],
  // Only this computer can open the page.
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  define: { __PAGE_CONFIG__: JSON.stringify(pageConfig()) },
  resolve: {
    // The world SDK's file-reading helpers import Node modules; see src/web/node-stubs.ts.
    alias: Object.fromEntries(
      ['node:fs', 'node:path', 'node:url'].map((m) => [
        m,
        fileURLToPath(new URL('./src/web/node-stubs.ts', import.meta.url)),
      ]),
    ),
  },
})
