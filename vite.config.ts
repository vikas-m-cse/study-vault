import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Use deployed response policies in browser tests; HTTPS upgrading only applies on hosted origins.
const config = JSON.parse(readFileSync(new URL('./vercel.json',import.meta.url),'utf8')) as {headers:{source:string;headers:{key:string;value:string}[]}[]}
const previewHeaders=Object.fromEntries(config.headers[0].headers.map(({key,value})=>[key,key==='Content-Security-Policy'?value.replace('; upgrade-insecure-requests',''):value]))
export default defineConfig({
  plugins: [react()],
  build: { manifest: true },
  preview: { headers: previewHeaders },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    clearMocks: true,
    restoreMocks: true,
  },
})
