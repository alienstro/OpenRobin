import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve('src/main/index.ts') },
        // Native modules load their binary by path: they must stay in node_modules.
        external: ['@nut-tree-fork/libnut-linux', '@nut-tree-fork/libnut-darwin', 'uiohook-napi']
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
        // Sandboxed preload scripts must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          settings: resolve('src/renderer/settings.html'),
          panel: resolve('src/renderer/panel.html'),
          jobs: resolve('src/renderer/jobs.html'),
          onboarding: resolve('src/renderer/onboarding.html')
        }
      }
    }
  }
})
