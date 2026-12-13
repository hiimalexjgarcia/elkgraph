import { resolve } from 'path'

export default {
  root: resolve(import.meta.dirname, 'demo'),
  cacheDir: resolve(import.meta.dirname, 'node_modules/.vite'),
  resolve: {
    alias: [
      { find: /^elkgraph\/styles\.css$/, replacement: resolve(import.meta.dirname, 'src/styles/index.scss') },
      { find: /^elkgraph$/, replacement: resolve(import.meta.dirname, 'src/index.ts') },
    ],
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-demo'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    fs: {
      allow: [import.meta.dirname],
    },
  },
}
