/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { parseProperties } from './src/properties.ts'

// The app's name lives in one place for the website and the app: config/app.properties.
const appConfig = parseProperties(
  readFileSync(fileURLToPath(new URL('../config/app.properties', import.meta.url)), 'utf8'),
)
const appName = appConfig.APP_NAME
if (!appName) throw new Error('APP_NAME is missing from config/app.properties')

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'app-name-in-html',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', appName),
    },
  ],
  define: {
    __APP_NAME__: JSON.stringify(appName),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
})
