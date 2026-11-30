import { existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

function excludeRawSourceImages() {
  return {
    name: 'exclude-raw-source-images',
    closeBundle() {
      const assetsDir = path.resolve('dist/assets')
      if (!existsSync(assetsDir)) return
      for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'prepared') continue
        const imagesDir = path.join(assetsDir, entry.name, 'images')
        if (existsSync(imagesDir)) rmSync(imagesDir, { recursive: true, force: true })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), excludeRawSourceImages()],
})
