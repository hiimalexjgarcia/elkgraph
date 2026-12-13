import { resolve } from 'path'

export default {
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      name: 'ElkGraph',
      fileName: 'index',
      formats: ['es'],
    },
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      external: (id) => id === 'elkjs' || id.startsWith('elkjs/'),
    },
  },
}
