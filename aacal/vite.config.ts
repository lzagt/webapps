import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(import.meta.dirname, './env'), '')
  // Where /aac/** (Cloud Function API) lives during `vite dev`
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:5702/demo-aacal/australia-southeast1/api'
  return {
  plugins: [
    react(),
    tailwindcss()
  ],
  // env files live in env/, keeping the project root clean
  envDir: path.resolve(import.meta.dirname, './env'),
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src')
    }
  },
  server: {
    host: true,
    port: 3000,
    proxy: { '/aac/api': { target: apiTarget, changeOrigin: true } }
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('firebase')) {
              return 'firebase';
            }
            return 'vendor';
          }
        }
      }
    }
  }
  }
})
