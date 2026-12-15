import { existsSync, readFileSync } from 'fs'
import { extname, resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'

function sileroVadAssetsPlugin(): Plugin {
  const vadDistDir = resolve('node_modules/@ricky0123/vad-web/dist')
  const ortDistDir = resolve('node_modules/onnxruntime-web/dist')
  const assetSources: Array<{ fileName: string; fullPath: string }> = [
    { fileName: 'silero_vad_legacy.onnx', fullPath: resolve(vadDistDir, 'silero_vad_legacy.onnx') },
    ...[
      'ort-wasm.wasm',
      'ort-wasm-simd.wasm',
      'ort-wasm-threaded.wasm',
      'ort-wasm-simd-threaded.wasm',
      'ort-wasm-threaded.js',
      'ort-wasm-threaded.worker.js'
    ].map((fileName) => ({ fileName, fullPath: resolve(ortDistDir, fileName) }))
  ]

  const contentTypes: Record<string, string> = {
    '.wasm': 'application/wasm',
    '.onnx': 'application/octet-stream',
    '.js': 'application/javascript'
  }

  return {
    name: 'silero-vad-assets',
    configureServer(server) {
      server.middlewares.use('/vad-assets', (req, res, next) => {
        const reqPath = (req.url ?? '').split('?')[0].replace(/^\/+/, '')
        const match = assetSources.find((asset) => asset.fileName === reqPath)
        if (!match || !existsSync(match.fullPath)) {
          next()
          return
        }
        res.setHeader('Content-Type', contentTypes[extname(match.fileName)] ?? 'application/octet-stream')
        res.end(readFileSync(match.fullPath))
      })
    },
    generateBundle() {
      for (const asset of assetSources) {
        if (!existsSync(asset.fullPath)) continue
        this.emitFile({
          type: 'asset',
          fileName: `vad-assets/${asset.fileName}`,
          source: readFileSync(asset.fullPath)
        })
      }
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), tailwindcss(), sileroVadAssetsPlugin()]
  }
})
