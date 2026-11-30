import { cover } from './canvas'
import { emptyDelivery } from './media'
import type { Clip, Renderer } from './media'

export function videoRenderer(video: HTMLVideoElement, canvas: HTMLCanvasElement, clip: Clip): Renderer {
  const stats = emptyDelivery()
  const [num, den] = clip.averageFrameRate.split('/').map(Number)
  const fps = num / den
  const hasPresentation = typeof video.requestVideoFrameCallback === 'function'
  let callback = 0, seekStart = 0, issued = -1, retries = 0, retryAt = 0
  let active = true, visible = false
  const events = new AbortController()

  function holdPicture() {
    if (visible && video.readyState >= 2 && video.videoWidth) {
      const ctx = canvas.getContext('2d', { alpha: false })
      if (ctx) {
        if (canvas.style.opacity !== '1') { canvas.width = video.videoWidth; canvas.height = video.videoHeight }
        cover(ctx, video, video.videoWidth, video.videoHeight)
        canvas.style.opacity = '1'
      }
    }
    visible = false
    video.style.opacity = '0'
  }

  function present(time: number) {
    const index = Math.min(clip.frameCount - 1, Math.max(0, Math.round(time * fps)))
    if (index !== stats.displayed) stats.presentations++
    stats.displayed = index
    stats.shownTime = time
    if (!visible && stats.requested !== null && (Math.abs(index - stats.requested) <= 1 || index > 0 && issued >= 0)) {
      visible = true
      video.style.opacity = '1'
    }
  }

  function watch() {
    callback = video.requestVideoFrameCallback((_, metadata) => {
      if (!active) return
      present(metadata.mediaTime)
      watch()
    })
  }
  function retry() {
    if (!retryAt && retries < 2) retryAt = performance.now() + 800 * (retries + 1)
    stats.status = retries < 2 ? 'Retrying video' : 'Video unavailable'
  }
  video.addEventListener('error', retry, { signal: events.signal })
  video.addEventListener('seeked', () => {
    if (seekStart) stats.seekMs = performance.now() - seekStart
    seekStart = 0
    retryAt = 0
    if (!hasPresentation) present(video.currentTime)
  }, { signal: events.signal })
  video.addEventListener('loadeddata', () => {
    if (!hasPresentation) present(video.currentTime)
  }, { signal: events.signal })
  video.preload = 'auto'
  video.src = clip.url
  if (hasPresentation) watch()

  return {
    stats,
    tick(time, now) {
      const target = Math.min(clip.frameCount - 1, Math.max(0, Math.round(time * fps)))
      stats.targetTime = time
      stats.requested = target
      if (retryAt && now >= retryAt) {
        retries++
        retryAt = 0
        issued = -1
        seekStart = 0
        holdPicture()
        stats.displayed = null
        stats.shownTime = null
        video.load()
      }
      if (video.error) return
      if (seekStart && now - seekStart > 3500) { retry(); return }
      if (video.readyState < 1 || video.seeking || seekStart) return
      stats.status = hasPresentation ? 'Video presentation callback' : 'Seeked-time estimate'
      if (!visible && stats.displayed === target) { visible = true; video.style.opacity = '1' }
      if (issued === target) return
      issued = target
      // Seek inside the chosen frame to avoid floating-point boundary ambiguity.
      if (Math.floor(video.currentTime * fps + 1e-6) !== target) {
        seekStart = now
        try { video.currentTime = Math.min((target + 0.25) / fps, clip.videoDurationSeconds) }
        catch { seekStart = 0; retry() }
      }
    },
    dispose() {
      active = false
      events.abort()
      if (hasPresentation) video.cancelVideoFrameCallback(callback)
      holdPicture()
      video.pause()
      video.removeAttribute('src')
      video.load()
    },
  }
}
