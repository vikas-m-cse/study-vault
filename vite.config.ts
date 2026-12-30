import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Use deployed response policies in browser tests; HTTPS upgrading only applies on hosted origins.
const config = JSON.parse(readFileSync(new URL('./vercel.json',import.meta.url),'utf8')) as {headers:{source:string;headers:{key:string;value:string}[]}[]}
const previewHeaders=Object.fromEntries(config.headers[0].headers.map(({key,value})=>[key,key==='Content-Security-Policy'?value.replace('; upgrade-insecure-requests',''):value]))
const packageInfo = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {version:string}
let revision = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || ''
if (!revision) {
  try { revision = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim() } catch { /* Source archive without Git metadata */ }
}
const shortRevision = /^[0-9a-f]{7,64}$/i.test(revision) ? revision.slice(0, 12) : 'unknown'
export default defineConfig({
  define: { __SV_VERSION__: JSON.stringify(packageInfo.version), __SV_REVISION__: JSON.stringify(shortRevision) },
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
