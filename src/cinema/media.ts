import type { SceneConfig } from './chapters'

export interface SourceFrame {
  url: string
  scene?: number
  localTime?: number
  sourceFrameIndex: number
  timestampSeconds: number
}

export interface Sequence {
  frames: SourceFrame[]
  frameCount: number
  width: number
  height: number
  sourceUrl: string
  sizeBytes: number
}

export interface Clip {
  url: string
  frameCount: number
  averageFrameRate: string
  videoDurationSeconds: number
  sizeBytes: number
}

export interface StillImage {
  sourcePath: string
  originalPath: string
  width: number
  height: number
  optimized: {
    url: string
    width: number
    height: number
    sizeBytes: number
  }
}

export interface AssetManifest {
  version: number
  images: StillImage[]
  videos: Clip[]
  sequences: Sequence[]
}

export interface ChapterMedia {
  config: SceneConfig
  video: Clip
  sequences: Sequence[]
  posterUrl: string
}

let cachedManifest: Promise<AssetManifest> | null = null

export function loadManifest(signal?: AbortSignal): Promise<AssetManifest> {
  if (!cachedManifest) {
    cachedManifest = fetch(import.meta.env.BASE_URL + 'assets/asset-manifest.json')
      .then(async response => {
        if (!response.ok) throw new Error('The asset manifest is unavailable.')
        return response.json() as Promise<AssetManifest>
      })
      .catch(error => {
        cachedManifest = null
        throw error
      })
  }
  if (!signal) return cachedManifest
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return new Promise<AssetManifest>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    cachedManifest!.then(
      manifest => { signal.removeEventListener('abort', onAbort); resolve(manifest) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

export function resolveChapter(manifest: AssetManifest, config: SceneConfig): ChapterMedia {
  const video = manifest.videos.find(v => v.url === config.videoUrl)
  const sequences = manifest.sequences.filter(s => s.sourceUrl === config.videoUrl).sort((a, b) => a.frameCount - b.frameCount)
  if (!video || !sequences.length || !sequences.every(s => s.frames.length && s.frames.length === s.frameCount)) {
    throw new Error('The chapter media is incomplete: ' + config.videoUrl)
  }
  const still = config.posterPath
    ? manifest.images.find(i => i.sourcePath === config.posterPath || i.originalPath === config.posterPath)
    : undefined
  const defaultSequence = sequences.find(s => s.frameCount === config.defaultFrameCount) ?? sequences.at(-1)!
  const posterUrl = still?.optimized.url ?? defaultSequence.frames[0].url
  return { config, video, sequences, posterUrl }
}

export async function loadJourney(scenes: SceneConfig[], signal?: AbortSignal): Promise<ChapterMedia[]> {
  const manifest = await loadManifest(signal)
  return scenes.map(scene => resolveChapter(manifest, scene))
}

// Return the first frame at or after the target presentation time.
export function upperFrame(frames: SourceFrame[], time: number) {
  let lo = 0, hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (frames[mid].timestampSeconds < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

export interface Settings {
  sceneModes: number[]
  mode: number | 'video'
  smoothing: number
  distance: number
  dpr: number
  blend: boolean
  atmosphere: boolean
}

export interface RendererReadiness {
  decodedAhead: number
  compressedAhead: number
  capacity: number
  currentSceneRemaining: number
  upcomingSceneReady: boolean
}

export interface Delivery {
  scene?: number
  shownScene?: number
  pending?: number
  requested: number | null
  displayed: number | null
  targetTime: number
  shownTime: number | null
  presentations: number
  loaded: number
  cached: number
  decodedBytes: number
  compressedBytes: number
  avgFetchMs: number | null
  avgDecodeMs?: number | null
  seekMs: number | null
  status: string
  readiness?: RendererReadiness
}

export const emptyDelivery = (): Delivery => ({
  requested: null, displayed: null, targetTime: 0, shownTime: null, presentations: 0,
  loaded: 0, cached: 0, decodedBytes: 0, compressedBytes: 0, avgFetchMs: null, avgDecodeMs: null, seekMs: null, status: 'Loading',
})

export interface Surface { width: number; height: number; pixelRatio: number }
export interface Renderer {
  stats: Delivery
  tick(time: number, now: number, surface: Surface, settings: Settings): void
  dispose(): void
}
