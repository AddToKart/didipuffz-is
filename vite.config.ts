import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { keyProblem } from './src/lib/key.ts'

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const env = loadEnv(mode, import.meta.dirname, 'VITE_')
    const problem = keyProblem(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_KEY, mode === 'docker' && !process.env.VERCEL)
    // Everything in the build is public, so a secret key must never get into one.
    // On Vercel, wrong settings stop the deploy, so a working site is never replaced by a broken one.
    if (problem?.secret || (problem && (process.env.VERCEL || mode === 'docker'))) throw new Error(problem.text)
    if (problem) console.warn(`\n${problem.text} This build will only show setup instructions.\n`)
  }
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    test: { testTimeout: 60_000, hookTimeout: 60_000 },
  }
})
