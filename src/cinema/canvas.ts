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
  compressedBudgetBytes: 36 * 1024 * 1024,
  maxCachedFrames: 16,
  maxConcurrent: 6,
  maxDecodeConcurrent: 2,
  prefetchAhead: 12,
  prefetchBehind: 4,
  canvasMaxPixels: 3_000_000,
  dprCap: 1.5,
}

export interface CanvasRendererHandle extends Renderer {
  avgFetchMs(): number
  openingReady(): boolean
}

export function canvasRenderer(
  canvas: HTMLCanvasElement,
  sequence: Sequence,
  profile: DeviceProfile = DEFAULT_DEVICE_PROFILE,
  focals?: SceneFocalMap,
): CanvasRendererHandle {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const stats = emptyDelivery()
  const { frames, width, height } = sequence

  // Two-tier buffering: compressed WebP Blobs (cheap, high capacity) + decoded ImageBitmaps (bounded GPU/RAM).
  const compressed = new Map<number, Blob>()
  let compressedBytes = 0
  const decoded = new Map<number, Decoded>()
  const fetching = new Map<number, AbortController>()
  const decoding = new Set<number>()
  const retryAfter = new Map<number, number>()
  const everLoaded = new Set<number>()

  const capacity = Math.max(2, Math.min(profile.maxCachedFrames, Math.floor(profile.cacheBudgetBytes / (width * height * 4))))
  const sceneLast = new Map<number, number>()
  for (let i = 0; i < frames.length; i++) sceneLast.set(frames[i].scene ?? 0, i)
  let wanted: number[] = []
  let alive = true, previous = -1, direction = 1, drawn = -1, lastMix = -1, lastPartner = -1
  let lastFocalX = 0.5, lastFocalY = 0.5, lastTickAt = 0
  let ewmaFetchMs = 0, ewmaDecodeMs = 0

  function evictCompressed(anchor: number) {
    while (compressedBytes > profile.compressedBudgetBytes && compressed.size > capacity) {
      let victim = -1
      let worstDist = -1
      for (const k of compressed.keys()) {
        if (wanted.includes(k)) continue
        const dist = Math.abs(k - anchor)
        if (dist > worstDist) { worstDist = dist; victim = k }
      }
      if (victim < 0) break
      const blob = compressed.get(victim)!
      compressedBytes -= blob.size
      compressed.delete(victim)
    }
  }

  function evictDecoded(anchor: number, keep: number) {
    while (decoded.size > capacity) {
      let victim = -1
      let worstScore = -1
      for (const k of decoded.keys()) {
        if (k === drawn || k === keep) continue
        const inWanted = wanted.includes(k)
        const dist = Math.abs(k - anchor) + (inWanted ? 0 : 1000)
        if (dist > worstScore) { worstScore = dist; victim = k }
      }
      if (victim < 0) break
      release(decoded.get(victim)!)
      decoded.delete(victim)
    }
  }

  async function download(index: number) {
    const controller = new AbortController()
    fetching.set(index, controller)
    const t0 = performance.now()
    try {
      const response = await fetch(frames[index].url, { signal: controller.signal })
      if (!response.ok) throw new Error(String(response.status))
      const blob = await response.blob()
      if (!alive || controller.signal.aborted) return
      const elapsed = performance.now() - t0
      ewmaFetchMs = ewmaFetchMs ? ewmaFetchMs * 0.75 + elapsed * 0.25 : elapsed
      if (!compressed.has(index)) {
        compressed.set(index, blob)
        compressedBytes += blob.size
      }
      everLoaded.add(index)
      retryAfter.delete(index)
      evictCompressed(previous >= 0 ? previous : index)
      pumpQueues()
    } catch {
      if (alive && !controller.signal.aborted) retryAfter.set(index, performance.now() + 1200)
    } finally {
      fetching.delete(index)
    }
  }

  async function decodeFromBuffer(index: number) {
    const blob = compressed.get(index)
    if (!blob || decoding.has(index) || decoded.has(index)) return
    decoding.add(index)
    const d0 = performance.now()
    try {
      const image = await decode(blob)
      if (!alive) { release(image); return }
      const dElapsed = performance.now() - d0
      ewmaDecodeMs = ewmaDecodeMs ? ewmaDecodeMs * 0.75 + dElapsed * 0.25 : dElapsed
      decoded.set(index, image)
      evictDecoded(previous >= 0 ? previous : index, index)
    } catch {
      compressedBytes -= blob.size
      compressed.delete(index)
      if (alive) retryAfter.set(index, performance.now() + 1200)
    } finally {
      decoding.delete(index)
      pumpQueues()
    }
  }

  function pumpQueues() {
    if (!alive) return
    const now = performance.now()
    for (const key of wanted) {
      if (decoding.size >= profile.maxDecodeConcurrent) break
      if (!decoded.has(key) && compressed.has(key) && !decoding.has(key)) {
        void decodeFromBuffer(key)
      }
    }
    // If decoder slots are still free and exact wanted frames aren't downloaded yet,
    // decode the nearest buffered frame in compressed so the canvas keeps advancing smoothly.
    if (decoding.size < profile.maxDecodeConcurrent && previous >= 0) {
      let nearestKey = -1
      let nearestDist = 45
      for (const key of compressed.keys()) {
        if (decoded.has(key) || decoding.has(key)) continue
        const dist = Math.abs(key - previous)
        if (dist < nearestDist) { nearestDist = dist; nearestKey = key }
      }
      if (nearestKey >= 0) void decodeFromBuffer(nearestKey)
    }
    for (const key of wanted) {
      if (fetching.size >= profile.maxConcurrent) break
      if (!decoded.has(key) && !compressed.has(key) && !fetching.has(key) && now >= (retryAfter.get(key) ?? 0)) {
        void download(key)
      }
    }
  }

  function prioritize(target: number, partner: number, aheadCount: number, velocity: number) {
    const next = [target, partner]
    const stride = velocity > 24 || ewmaFetchMs > 90 ? 2 : 1
    const span = Math.max(aheadCount, profile.prefetchBehind)
    for (let i = 1; i <= span; i++) {
      if (i <= aheadCount) next.push(target + direction * i * stride)
      if (i <= profile.prefetchBehind) next.push(target - direction * i)
    }
    if (stride > 1) {
      for (let i = 1; i <= aheadCount; i++) next.push(target + direction * i)
    }
    const sceneEnd = sceneLast.get(frames[target]?.scene ?? 0) ?? target
    if (direction >= 0 && sceneEnd - target <= 14 && sceneEnd + 1 < frames.length) {
      next.push(sceneEnd + 1)
      if (sceneEnd + 2 < frames.length) next.push(sceneEnd + 2)
    }
    // Keep wanted bounded to compressed buffer reach, never preloading all 9 scenes.
    wanted = [...new Set(next)].filter(i => i >= 0 && i < frames.length).slice(0, Math.max(capacity + 6, aheadCount + profile.prefetchBehind + 2))
  }

  function findNearestDecoded(target: number): number {
    if (decoded.has(target)) return target
    let best = -1
    let bestDist = 48
    const targetScene = frames[target].scene
    for (const k of decoded.keys()) {
      const dist = Math.abs(k - target) + (frames[k].scene === targetScene ? 0 : 12)
      if (dist > bestDist) continue
      // Prevent out-of-order regression opposite to active scroll direction when drawn is already closer/aligned.
      if (drawn >= 0) {
        if (direction > 0 && k < drawn && drawn <= target) continue
        if (direction < 0 && k > drawn && drawn >= target) continue
      }
      if (dist < bestDist) {
        bestDist = dist
        best = k
      }
    }
    return best
  }

  // Prime a small opening playable buffer (first 6 frames) without blocking UI.
  prioritize(0, 0, Math.min(6, profile.prefetchAhead), 0)
  pumpQueues()

  return {
    stats,
    avgFetchMs: () => ewmaFetchMs,
    openingReady: () => {
      let ready = 0
      for (let i = 0; i < Math.min(4, frames.length); i++) {
        if (decoded.has(i) || compressed.has(i)) ready++
      }
      return decoded.has(0) && ready >= Math.min(3, frames.length)
    },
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

      const dtSec = lastTickAt ? Math.max(0.008, (now - lastTickAt) / 1000) : 0.016
      lastTickAt = now
      const velocity = previous >= 0 ? Math.abs(index - previous) / dtSec : 0
      const latencyBoost = ewmaFetchMs > 70 ? 4 : 0
      const velocityBoost = velocity > 18 ? 6 : velocity > 8 ? 3 : 0
      const maxAhead = profile.tier === 'constrained-mobile' ? 10 : profile.tier === 'capable-mobile' ? 14 : 20
      const ahead = Math.min(maxAhead, profile.prefetchAhead + latencyBoost + velocityBoost)

      if (index !== previous || dir !== direction || (wanted[1] !== partner && mix >= 0)) {
        direction = dir
        previous = index
        prioritize(index, partner, ahead, velocity)
      }
      pumpQueues()

      stats.scene = frames[index].scene
      stats.pending = fetching.size
      stats.requested = frames[index].sourceFrameIndex
      stats.targetTime = time - (frames[index].timestampSeconds - (frames[index].localTime ?? frames[index].timestampSeconds))
      stats.loaded = everLoaded.size
      stats.cached = decoded.size
      stats.decodedBytes = decoded.size * width * height * 4
      stats.compressedBytes = compressedBytes
      stats.avgFetchMs = ewmaFetchMs || null
      stats.avgDecodeMs = ewmaDecodeMs || null

      const maxCompressedScan = Math.max(capacity + 6, 18)
      let decodedAhead = 0
      while (decodedAhead < capacity && index + decodedAhead < frames.length && decoded.has(index + decodedAhead)) {
        decodedAhead++
      }
      let compressedAhead = 0
      while (
        compressedAhead < maxCompressedScan &&
        index + compressedAhead < frames.length &&
        (decoded.has(index + compressedAhead) || compressed.has(index + compressedAhead))
      ) {
        compressedAhead++
      }
      const curSceneEnd = sceneLast.get(frames[index].scene ?? 0) ?? index
      const currentSceneRemaining = Math.max(0, curSceneEnd - index)
      const nextSceneFirst = curSceneEnd + 1
      const upcomingSceneReady = currentSceneRemaining > 12
        || nextSceneFirst >= frames.length
        || decoded.has(nextSceneFirst)
        || compressed.has(nextSceneFirst)
      stats.readiness = {
        decodedAhead,
        compressedAhead,
        capacity,
        currentSceneRemaining,
        upcomingSceneReady,
      }

      const exact = decoded.get(index)
      const displayIdx = exact ? index : findNearestDecoded(index)
      const displayImage = displayIdx >= 0 ? decoded.get(displayIdx) : undefined
      stats.status = exact ? 'Ready' : retryAfter.has(index) ? 'Retrying frame' : displayImage ? 'Buffering frame' : 'Loading frame'

      if (!displayImage) return // Keep last valid canvas backing store until a suitable frame is decoded.

      const dprLimit = profile.isMobile ? Math.min(settings.dpr, profile.dprCap) : settings.dpr
      const pixelRatio = Math.min(surface.pixelRatio, dprLimit, Math.sqrt(profile.canvasMaxPixels / (surface.width * surface.height)))
      const w = Math.max(1, Math.round(surface.width * pixelRatio)), h = Math.max(1, Math.round(surface.height * pixelRatio))
      const sceneIdx = frames[displayIdx].scene ?? 0
      const [focalX, focalY] = (h > w ? focals?.portrait[sceneIdx] : focals?.desktop[sceneIdx]) ?? [0.5, 0.5]
      const actualMix = exact && mix >= 0 && decoded.has(partner) ? mix : -1

      if (w === canvas.width && h === canvas.height && drawn === displayIdx && actualMix === lastMix &&
        focalX === lastFocalX && focalY === lastFocalY &&
        (actualMix < 0 || lastPartner === partner)) return

      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      cover(ctx, actualMix >= 0 ? decoded.get(lo)! : displayImage, width, height, focalX, focalY)
      if (actualMix >= 0) {
        ctx.globalAlpha = actualMix
        cover(ctx, decoded.get(hi)!, width, height, focalX, focalY)
        ctx.globalAlpha = 1
      }
      if (drawn !== displayIdx) stats.presentations++
      drawn = displayIdx
      lastMix = actualMix
      lastPartner = partner
      lastFocalX = focalX
      lastFocalY = focalY
      stats.shownScene = frames[displayIdx].scene
      stats.displayed = frames[displayIdx].sourceFrameIndex
      stats.shownTime = frames[displayIdx].localTime ?? frames[displayIdx].timestampSeconds
      canvas.style.opacity = '1'
    },
    dispose() {
      alive = false
      for (const controller of fetching.values()) controller.abort()
      fetching.clear()
      compressed.clear()
      compressedBytes = 0
      for (const image of decoded.values()) release(image)
      decoded.clear()
    },
  }
}
