import type { DeviceProfile } from './device'
import { emptyDelivery, upperFrame } from './media'
import type { Renderer, Sequence, Settings, Surface } from './media'

export interface SceneFocalMap {
  desktop: [number, number][]
  portrait: [number, number][]
}

type Decoded = ImageBitmap | HTMLImageElement
const release = (image: Decoded) => { if ('close' in image) image.close(); else image.removeAttribute('src') }

async function decode(blob: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob) } catch { /* Try the image decoder. */ }
  }
  const url = URL.createObjectURL(blob)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    return image
  } finally { URL.revokeObjectURL(url) }
}

export function cover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  w: number,
  h: number,
  focalX = 0.5,
  focalY = 0.5,
) {
  const { width, height } = ctx.canvas
  const scale = Math.max(width / w, height / h)
  const dw = w * scale
  const dh = h * scale
  ctx.drawImage(image, (width - dw) * focalX, (height - dh) * focalY, dw, dh)
}

const DEFAULT_DEVICE_PROFILE: DeviceProfile = {
  tier: 'desktop',
  isMobile: false,
  isPortrait: false,
  isTouch: false,
  cacheBudgetBytes: 56 * 1024 * 1024,
  maxCachedFrames: 16,
  maxConcurrent: 3,
  prefetchAhead: 8,
  prefetchBehind: 2,
  canvasMaxPixels: 3_000_000,
  dprCap: 1.5,
}

export function canvasRenderer(
  canvas: HTMLCanvasElement,
  sequence: Sequence,
  profile: DeviceProfile = DEFAULT_DEVICE_PROFILE,
  focals?: SceneFocalMap,
): Renderer {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const stats = emptyDelivery()
  const { frames, width, height } = sequence
  const cache = new Map<number, Decoded>()
  const pending = new Map<number, AbortController>()
  const retryAfter = new Map<number, number>()
  const everLoaded = new Set<number>()
  const capacity = Math.max(2, Math.min(profile.maxCachedFrames, Math.floor(profile.cacheBudgetBytes / (width * height * 4))))
  let wanted: number[] = []
  let alive = true, previous = -1, direction = 1, drawn = -1, lastMix = -1, lastPartner = -1
  let lastFocalX = 0.5, lastFocalY = 0.5

  async function load(index: number) {
    const controller = new AbortController()
    pending.set(index, controller)
    try {
      const response = await fetch(frames[index].url, { signal: controller.signal })
      if (!response.ok) throw new Error(String(response.status))
      const image = await decode(await response.blob())
      if (!alive || controller.signal.aborted || !wanted.includes(index)) { release(image); return }
      cache.set(index, image)
      everLoaded.add(index)
      retryAfter.delete(index)
      if (cache.size > capacity) {
        const keys = [...cache.keys()].reverse()
        const victim = keys.find(key => !wanted.includes(key) && key !== drawn)
          ?? [...wanted].reverse().find(key => cache.has(key) && key !== drawn && key !== index)
        if (victim !== undefined) { release(cache.get(victim)!); cache.delete(victim) }
      }
    } catch {
      if (alive && !controller.signal.aborted) retryAfter.set(index, performance.now() + 1500)
    } finally {
      pending.delete(index)
    }
  }

  function prioritize(target: number, partner: number) {
    const next = [target, partner]
    const span = Math.max(profile.prefetchAhead, profile.prefetchBehind)
    for (let i = 1; i <= span; i++) {
      if (i <= profile.prefetchAhead) next.push(target + direction * i)
      if (i <= profile.prefetchBehind) next.push(target - direction * i)
    }
    wanted = [...new Set(next)].filter(i => i >= 0 && i < frames.length).slice(0, capacity - 1)
    for (const [i, controller] of pending) if (!wanted.includes(i)) controller.abort()
    if (!cache.has(target) && !pending.has(target) && pending.size >= profile.maxConcurrent &&
      ![...pending.values()].some(controller => controller.signal.aborted)) {
      const prefetch = [...wanted].reverse().find(i => pending.has(i))
      if (prefetch !== undefined) pending.get(prefetch)!.abort()
    }
  }

  return {
    stats,
    tick(time: number, now: number, surface: Surface, settings: Settings) {
      const hi = upperFrame(frames, time), lo = Math.max(0, hi - 1)
      const span = frames[hi].timestampSeconds - frames[lo].timestampSeconds
      const fraction = span ? (time - frames[lo].timestampSeconds) / span : 0
      const index = fraction < 0.5 ? lo : hi
      const blendSpan = frames.length >= 1000 ? 0.14 : 0.22
      const blendStart = 0.5 - blendSpan * 0.5
      const blendEnd = 0.5 + blendSpan * 0.5
      const mix = settings.blend && frames[lo].scene === frames[hi].scene && fraction > blendStart && fraction < blendEnd
        ? Math.round((fraction - blendStart) / blendSpan * 8) / 8 : -1
      const partner = mix < 0 ? index : (index === lo ? hi : lo)
      const dir = index === previous ? direction : Math.sign(index - previous)
      if (index !== previous || dir !== direction || wanted[1] !== partner && mix >= 0) {
        direction = dir
        previous = index
        prioritize(index, partner)
      }
      for (const key of wanted) {
        if (pending.size >= profile.maxConcurrent) break
        if (!cache.has(key) && !pending.has(key) && now >= (retryAfter.get(key) ?? 0)) void load(key)
      }
      stats.scene = frames[index].scene
      stats.pending = pending.size
      stats.requested = frames[index].sourceFrameIndex
      stats.targetTime = time - (frames[index].timestampSeconds - (frames[index].localTime ?? frames[index].timestampSeconds))
      stats.loaded = everLoaded.size
      stats.cached = cache.size
      stats.decodedBytes = cache.size * width * height * 4
      const current = cache.get(index)
      stats.status = current ? 'Ready' : retryAfter.has(index) ? 'Retrying frame' : 'Loading frame'
      if (!current) return // Keep the previous canvas backing store, even during resize.
      const dprLimit = profile.isMobile ? Math.min(settings.dpr, profile.dprCap) : settings.dpr
      const pixelRatio = Math.min(surface.pixelRatio, dprLimit, Math.sqrt(profile.canvasMaxPixels / (surface.width * surface.height)))
      const w = Math.max(1, Math.round(surface.width * pixelRatio)), h = Math.max(1, Math.round(surface.height * pixelRatio))
      const sceneIdx = frames[index].scene ?? 0
      const [focalX, focalY] = (h > w ? focals?.portrait[sceneIdx] : focals?.desktop[sceneIdx]) ?? [0.5, 0.5]
      const actualMix = mix >= 0 && cache.has(partner) ? mix : -1
      if (w === canvas.width && h === canvas.height && drawn === index && actualMix === lastMix &&
        focalX === lastFocalX && focalY === lastFocalY &&
        (actualMix < 0 || lastPartner === partner)) return
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      cover(ctx, actualMix >= 0 ? cache.get(lo)! : current, width, height, focalX, focalY)
      if (actualMix >= 0) {
        ctx.globalAlpha = actualMix
        cover(ctx, cache.get(hi)!, width, height, focalX, focalY)
        ctx.globalAlpha = 1
      }
      if (drawn !== index) stats.presentations++
      drawn = index
      lastMix = actualMix
      lastPartner = partner
      lastFocalX = focalX
      lastFocalY = focalY
      stats.shownScene = frames[index].scene
      stats.displayed = frames[index].sourceFrameIndex
      stats.shownTime = frames[index].localTime ?? frames[index].timestampSeconds
      canvas.style.opacity = '1'
    },
    dispose() {
      alive = false
      for (const controller of pending.values()) controller.abort()
      for (const image of cache.values()) release(image)
      cache.clear()
    },
  }
}
