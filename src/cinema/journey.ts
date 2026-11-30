import { videoRenderer } from './video'
import type { ChapterMedia, Renderer, Sequence } from './media'

export function combineScenes(media: ChapterMedia[], counts: number[]): Sequence {
  const sequences = media.map((m, i) => m.sequences.find(s => s.frameCount === counts[i]) ?? m.sequences.at(-1)!)
  const frames = sequences.flatMap((s, scene) => s.frames.map(f => ({
    ...f, scene, localTime: f.timestampSeconds, timestampSeconds: scene * 10 + f.timestampSeconds,
  })))
  return { ...sequences[0], frames, frameCount: frames.length, sizeBytes: sequences.reduce((n, s) => n + s.sizeBytes, 0) }
}

export function journeyRenderer(video: HTMLVideoElement, canvas: HTMLCanvasElement, media: ChapterMedia[]): Renderer {
  let scene = -1
  let active: Renderer | null = null
  const wrapper: Renderer = {
    get stats() { return active!.stats },
    tick(time, now, surface, settings) {
      const index = Math.min(media.length - 1, Math.floor(time / 10))
      if (index !== scene) {
        active?.dispose()
        scene = index
        active = videoRenderer(video, canvas, media[index].video)
      }
      active!.tick(time - scene * 10, now, surface, settings)
      active!.stats.scene = scene
      active!.stats.shownScene = scene
    },
    dispose() { active?.dispose() },
  }
  return wrapper
}
