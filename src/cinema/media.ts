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

export interface ChapterMedia {
  video: Clip
  sequences: Sequence[]
}

export async function loadChapter(videoUrl: string, signal: AbortSignal): Promise<ChapterMedia> {
  const response = await fetch(import.meta.env.BASE_URL + 'assets/asset-manifest.json', { signal })
  if (!response.ok) throw new Error('The asset manifest is unavailable.')
  const manifest: { videos: Clip[]; sequences: Sequence[] } = await response.json()
  const video = manifest.videos.find(v => v.url === videoUrl)
  const sequences = manifest.sequences.filter(s => s.sourceUrl === videoUrl).sort((a, b) => a.frameCount - b.frameCount)
  if (!video || !sequences.length || !sequences.every(s => s.frames.length && s.frames.length === s.frameCount)) {
    throw new Error('The chapter media is incomplete.')
  }
  return { video, sequences }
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
  seekMs: number | null
  status: string
}

export const emptyDelivery = (): Delivery => ({
  requested: null, displayed: null, targetTime: 0, shownTime: null, presentations: 0,
  loaded: 0, cached: 0, decodedBytes: 0, seekMs: null, status: 'Loading',
})

export interface Surface { width: number; height: number; pixelRatio: number }
export interface Renderer {
  stats: Delivery
  tick(time: number, now: number, surface: Surface, settings: Settings): void
  dispose(): void
}
