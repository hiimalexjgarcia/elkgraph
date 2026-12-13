import { resolve } from 'path'

export default {
  resolve: {
    alias: [
      { find: /^elkgraph\/styles\.css$/, replacement: resolve(import.meta.dirname, 'src/styles/index.scss') },
      { find: /^elkgraph$/, replacement: resolve(import.meta.dirname, 'src/index.ts') },
    ],
  },
  test: {
    include: ['src/**/*.test.ts', 'demo/**/*.test.ts'],
  },
}
