import { CREATOR_CHAPTER } from './chapters'
import { videoRenderer } from './video'
import type { ChapterMedia, Renderer, Sequence } from './media'

export interface SceneWindow {
  sceneIndex: number
  chapterIndex: number
  startTime: number
  endTime: number
  duration: number
  firstFrameTime: number
  lastFrameTime: number
  scrollStart: number
  scrollEnd: number
  holdRatio: number
}

export function buildJourneyWindows(media: ChapterMedia[]): SceneWindow[] {
  const totalWeight = media.reduce((sum, item) => sum + item.config.scrollWeight, 0) + CREATOR_CHAPTER.scrollWeight
  let timeCursor = 0
  let scrollCursor = 0
  return media.map((item, sceneIndex) => {
    const refSequence = item.sequences.find(s => s.frameCount === item.config.defaultFrameCount) ?? item.sequences.at(-1)!
    const firstFrameTime = refSequence.frames[0]?.timestampSeconds ?? 0
    const lastFrameTime = refSequence.frames.at(-1)?.timestampSeconds ?? item.video.videoDurationSeconds
    const duration = item.video.videoDurationSeconds
    const startTime = timeCursor
    const endTime = startTime + duration
    timeCursor = endTime
    const scrollSpan = item.config.scrollWeight / totalWeight
    const scrollStart = scrollCursor
    const scrollEnd = scrollStart + scrollSpan
    scrollCursor = scrollEnd
    return {
      sceneIndex,
      chapterIndex: item.config.chapterIndex,
      startTime,
      endTime,
      duration,
      firstFrameTime,
      lastFrameTime,
      scrollStart,
      scrollEnd,
      holdRatio: item.config.endHoldRatio ?? 0,
    }
  })
}

export function scrollToScenePosition(playhead: number, windows: SceneWindow[]) {
  const clamped = Math.min(1, Math.max(0, playhead))
  const lastWindow = windows[windows.length - 1]
  if (clamped > lastWindow.scrollEnd) {
    const epilogueSpan = Math.max(0.001, 1 - lastWindow.scrollEnd)
    const epilogueProgress = Math.min(1, Math.max(0, (clamped - lastWindow.scrollEnd) / epilogueSpan))
    return {
      window: lastWindow,
      rawFraction: 1,
      motionFraction: 1,
      localTime: lastWindow.lastFrameTime,
      journeyTime: lastWindow.startTime + lastWindow.lastFrameTime,
      epilogueProgress,
      chapterIndex: epilogueProgress >= 0.08 ? CREATOR_CHAPTER.chapterIndex : lastWindow.chapterIndex,
    }
  }
  const w = windows.find((win, i) => clamped <= win.scrollEnd || i === windows.length - 1)!
  const span = w.scrollEnd - w.scrollStart
  const rawFraction = span > 0 ? Math.min(1, Math.max(0, (clamped - w.scrollStart) / span)) : 0
  const activeSpan = Math.max(0.001, 1 - w.holdRatio)
  const motionFraction = Math.min(1, rawFraction / activeSpan)
  const localTime = w.firstFrameTime + motionFraction * (w.lastFrameTime - w.firstFrameTime)
  return {
    window: w,
    rawFraction,
    motionFraction,
    localTime,
    journeyTime: w.startTime + localTime,
    epilogueProgress: 0,
    chapterIndex: w.chapterIndex,
  }
}

export function sceneProgressToScroll(sceneIndex: number, localFraction: number, windows: SceneWindow[]) {
  const w = windows[Math.min(windows.length - 1, Math.max(0, sceneIndex))]
  const activeSpan = Math.max(0.001, 1 - w.holdRatio)
  const clamped = Math.min(1, Math.max(0, localFraction))
  return w.scrollStart + clamped * activeSpan * (w.scrollEnd - w.scrollStart)
}

export function epilogueProgressToScroll(epilogueFraction: number, windows: SceneWindow[]) {
  const epilogueStart = windows[windows.length - 1].scrollEnd
  const clamped = Math.min(1, Math.max(0, epilogueFraction))
  return epilogueStart + clamped * (1 - epilogueStart)
}

export function activeBoundaryVeil(journeyTime: number, media: ChapterMedia[], windows: SceneWindow[]) {
  let strongestKind = ''
  let strongestOpacity = 0
  for (let i = 1; i < media.length; i++) {
    const transition = media[i].config.transitionIn
    if (!transition || transition.kind === 'cut' || transition.halfWidthSeconds <= 0) continue
    const boundaryTime = windows[i - 1].startTime + (windows[i - 1].lastFrameTime + windows[i - 1].duration) * 0.5
    const distance = Math.abs(journeyTime - boundaryTime)
    if (distance >= transition.halfWidthSeconds) continue
    const strength = (1 - distance / transition.halfWidthSeconds) * transition.peakOpacity
    if (strength > strongestOpacity) {
      strongestOpacity = strength
      strongestKind = transition.kind
    }
  }
  return { kind: strongestKind, opacity: strongestOpacity }
}

export function combineScenes(media: ChapterMedia[], counts: number[], windows: SceneWindow[], preferMaxWidth = 1280): Sequence {
  const sequences = media.map((m, i) => {
    const matching = m.sequences.filter(s => s.frameCount === counts[i])
    if (matching.length > 1) {
      const mobileFit = matching.find(s => s.width <= preferMaxWidth)
      if (mobileFit && preferMaxWidth < 1280) return mobileFit
      return matching.at(-1)!
    }
    return matching[0] ?? m.sequences.at(-1)!
  })
  const frames = sequences.flatMap((s, scene) => {
    const startTime = windows[scene].startTime
    return s.frames.map(f => ({
      ...f, scene, localTime: f.timestampSeconds, timestampSeconds: startTime + f.timestampSeconds,
    }))
  })
  return { ...sequences[0], frames, frameCount: frames.length, sizeBytes: sequences.reduce((n, s) => n + s.sizeBytes, 0) }
}

export function journeyRenderer(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  media: ChapterMedia[],
  windows: SceneWindow[],
): Renderer {
  let scene = -1
  let active: Renderer | null = null
  const wrapper: Renderer = {
    get stats() { return active!.stats },
    tick(time, now, surface, settings) {
      let index = windows.findIndex(w => time < w.endTime)
      if (index < 0) index = windows.length - 1
      if (index !== scene) {
        active?.dispose()
        scene = index
        active = videoRenderer(video, canvas, media[index].video)
      }
      active!.tick(Math.max(0, time - windows[scene].startTime), now, surface, settings)
      active!.stats.scene = scene
      active!.stats.shownScene = scene
    },
    dispose() { active?.dispose() },
  }
  return wrapper
}
