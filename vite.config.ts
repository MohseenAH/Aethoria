import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { PRODUCTION_FRAME_COUNT, CINEMATIC_FRAME_COUNT, SCENES } from './src/cinema/chapters.ts'

function pruneEmptyDirs(dir: string): boolean {
  if (!existsSync(dir)) return true
  let empty = true
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!pruneEmptyDirs(full)) empty = false
    } else {
      empty = false
    }
  }
  if (empty) rmSync(dir, { recursive: true, force: true })
  return empty
}

function prepareLeanDist() {
  return {
    name: 'prepare-lean-dist',
    closeBundle() {
      const distDir = path.resolve('dist')
      const assetsDir = path.join(distDir, 'assets')
      const manifestFile = path.join(assetsDir, 'asset-manifest.json')
      if (!existsSync(manifestFile)) return

      // Remove unused template artifacts and raw source PNG/MP4 directories from dist/.
      for (const stale of ['favicon.svg', 'icons.svg']) {
        const p = path.join(distDir, stale)
        if (existsSync(p)) rmSync(p, { force: true })
      }
      for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'prepared') continue
        for (const sub of ['images', 'videos']) {
          const dir = path.join(assetsDir, entry.name, sub)
          if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
        }
        pruneEmptyDirs(path.join(assetsDir, entry.name))
      }

      // Filter production asset-manifest.json to 60-frame (Performance) and 150-frame (Cinematic) sequences and referenced posters.
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
      const activeUrls = new Set(SCENES.map(s => s.videoUrl))
      const posterSources = new Set(SCENES.map(s => s.posterPath).filter(Boolean))
      const allowedFrameCounts = new Set([PRODUCTION_FRAME_COUNT, CINEMATIC_FRAME_COUNT])
      const sequences = manifest.sequences.filter(
        (s: { sourceUrl: string; frameCount: number }) =>
          activeUrls.has(s.sourceUrl) && allowedFrameCounts.has(s.frameCount),
      )
      const images = manifest.images.filter(
        (i: { sourcePath: string; originalPath: string }) =>
          posterSources.has(i.sourcePath) || posterSources.has(i.originalPath),
      )
      const productionManifest = {
        ...manifest,
        images,
        sequences,
      }
      writeFileSync(manifestFile, JSON.stringify(productionManifest, null, 2) + '\n')

      // Delete any file under dist/assets/prepared/ not referenced by the production manifest.
      const keepRelPaths = new Set<string>()
      for (const img of images) {
        if (img.optimized?.url) keepRelPaths.add(img.optimized.url.replace(/^\/+/, ''))
      }
      for (const seq of sequences) {
        for (const frame of seq.frames) {
          if (frame.url) keepRelPaths.add(frame.url.replace(/^\/+/, ''))
        }
      }
      const preparedDir = path.join(assetsDir, 'prepared')
      function sweep(dir: string) {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            sweep(full)
          } else {
            const rel = path.relative(distDir, full).replace(/\\/g, '/')
            if (!keepRelPaths.has(rel)) rmSync(full, { force: true })
          }
        }
      }
      if (existsSync(preparedDir)) {
        sweep(preparedDir)
        pruneEmptyDirs(preparedDir)
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), prepareLeanDist()],
})
