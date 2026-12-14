import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(import.meta.dirname, './env'), '')
  // Where /fa/api/** (Cloud Function `finagentApi`) lives during `vite dev`
  const apiTarget =
    env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:5712/demo-finagent/australia-southeast1/finagentApi'
  return {
    plugins: [react(), tailwindcss()],
    // env files live in env/, keeping the project root clean
    envDir: path.resolve(import.meta.dirname, './env'),
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
        // Pure trading/catalog logic shared with Cloud Functions (no Node/Firebase deps)
        '@core': path.resolve(import.meta.dirname, './firebase/functions/src/core'),
      },
    },
    server: {
      host: true,
      port: 3100,
      proxy: { '/fa/api': { target: apiTarget, changeOrigin: true } },
    },
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('firebase')) return 'firebase'
              return 'vendor'
            }
          },
        },
      },
    },
  }
})
