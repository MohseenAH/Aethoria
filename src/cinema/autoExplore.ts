import type { ChapterConfig, NarrativeBeat } from './chapters'
import type { DeviceProfile } from './device'
import { epilogueProgressToScroll, sceneProgressToScroll } from './journey'
import type { SceneWindow } from './journey'
import type { Delivery } from './media'

export type AutoExploreSpeed = 0.75 | 1 | 1.5
export type AutoExploreStatus = 'idle' | 'priming' | 'playing' | 'buffering' | 'paused' | 'completed'

export interface AutoExploreTimingConfig {
  /** Base target duration in seconds at 1x speed (excluding buffering pauses) per chapter I..VI. */
  chapterDurationsSeconds: [number, number, number, number, number, number]
}

export const DEFAULT_AUTO_EXPLORE_TIMING: AutoExploreTimingConfig = {
  chapterDurationsSeconds: [18, 10, 18, 18, 20, 16],
}

export const nowMs = () => performance.now()

interface ChapterSegment {
  chapterIndex: number
  start: number
  end: number
  durationSeconds: number
  normalization: number
}

interface HoldWindow {
  start: number
  end: number
  factor: number
}

export interface AutoExploreStepResult {
  nextProgress: number | null
  status: AutoExploreStatus
  bufferFactor: number
}

/**
 * Pure buffer-aware scroll-pacing engine driven from GSAP's existing ticker.
 * Keeps window.scrollY / ScrollTrigger.progress as the single source of truth.
 */
export class AutoExploreController {
  private segments: ChapterSegment[] = []
  private holds: HoldWindow[] = []
  private epilogueStart = 1
  private status: AutoExploreStatus = 'idle'
  private speed: AutoExploreSpeed = 1
  private bufferingSince = 0
  private lastResumedAt = 0

  constructor(
    windows: SceneWindow[],
    chapters: ChapterConfig[],
    narrativeBeats: NarrativeBeat[],
    timing: AutoExploreTimingConfig = DEFAULT_AUTO_EXPLORE_TIMING,
  ) {
    this.configure(windows, chapters, narrativeBeats, timing)
  }

  configure(
    windows: SceneWindow[],
    chapters: ChapterConfig[],
    narrativeBeats: NarrativeBeat[],
    timing: AutoExploreTimingConfig = DEFAULT_AUTO_EXPLORE_TIMING,
  ) {
    if (!windows.length) return
    const lastWindow = windows[windows.length - 1]
    this.epilogueStart = lastWindow.scrollEnd

    this.holds = []
    for (const ch of chapters) {
      if (ch.overlay) {
        this.holds.push({
          start: sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.enterAt, windows),
          end: sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.exitStart, windows),
          factor: 0.72,
        })
      }
    }
    for (const beat of narrativeBeats) {
      this.holds.push({
        start: sceneProgressToScroll(beat.sceneIndex, beat.holdAt, windows),
        end: sceneProgressToScroll(beat.sceneIndex, beat.exitStart, windows),
        factor: 0.68,
      })
    }
    // Natural pause at the end of Chapter V and during the Chapter VI MAH reveal lines.
    this.holds.push(
      {
        start: sceneProgressToScroll(windows.length - 1, 0.85, windows),
        end: lastWindow.scrollEnd,
        factor: 0.65,
      },
      {
        start: epilogueProgressToScroll(0.54, windows),
        end: epilogueProgressToScroll(0.72, windows),
        factor: 0.62,
      },
    )

    const grouped = new Map<number, { start: number; end: number }>()
    for (const w of windows) {
      const existing = grouped.get(w.chapterIndex)
      if (!existing) grouped.set(w.chapterIndex, { start: w.scrollStart, end: w.scrollEnd })
      else existing.end = w.scrollEnd
    }
    grouped.set(chapters.length - 1, { start: lastWindow.scrollEnd, end: 1 })

    const rawSegments: ChapterSegment[] = []
    for (let c = 0; c < chapters.length; c++) {
      const bounds = grouped.get(c)
      if (!bounds) continue
      const durationSeconds = timing.chapterDurationsSeconds[c] ?? 16
      // Normalize so integrating dp / (baseRate * normalization * holdFactor(p)) over [start, end] == durationSeconds.
      const samples = 40
      let weightSum = 0
      for (let i = 0; i < samples; i++) {
        const p = bounds.start + ((i + 0.5) / samples) * (bounds.end - bounds.start)
        weightSum += 1 / this.holdFactorAt(p)
      }
      rawSegments.push({
        chapterIndex: c,
        start: bounds.start,
        end: bounds.end,
        durationSeconds,
        normalization: weightSum / samples,
      })
    }
    this.segments = rawSegments
  }

  get currentStatus(): AutoExploreStatus {
    return this.status
  }

  get currentSpeed(): AutoExploreSpeed {
    return this.speed
  }

  setSpeed(speed: AutoExploreSpeed) {
    this.speed = speed
  }

  start(now = performance.now()): AutoExploreStatus {
    this.status = 'priming'
    this.bufferingSince = now
    return this.status
  }

  pause(): AutoExploreStatus {
    if (this.status === 'priming' || this.status === 'playing' || this.status === 'buffering') {
      this.status = 'paused'
    }
    return this.status
  }

  resume(now = performance.now()): AutoExploreStatus {
    if (this.status === 'paused' || this.status === 'idle' || this.status === 'completed') {
      this.status = 'priming'
      this.bufferingSince = now
    }
    return this.status
  }

  stop(): AutoExploreStatus {
    this.status = 'idle'
    return this.status
  }

  private holdFactorAt(progress: number): number {
    let factor = 1
    for (const h of this.holds) {
      if (progress >= h.start && progress <= h.end) {
        factor = Math.min(factor, h.factor)
      }
    }
    return factor
  }

  private segmentFor(progress: number): ChapterSegment {
    for (const seg of this.segments) {
      if (progress <= seg.end) return seg
    }
    return this.segments[this.segments.length - 1]
  }

  private evaluateBuffer(
    now: number,
    playhead: number,
    stats: Delivery,
    device: DeviceProfile,
    qualityTier: 'performance' | 'cinematic',
    isVideo: boolean,
  ): { canAdvance: boolean; throttle: number } {
    if (isVideo || playhead >= this.epilogueStart) {
      return { canAdvance: true, throttle: 1 }
    }
    const r = stats.readiness
    if (!r) {
      const ready = stats.status === 'Ready'
      return { canAdvance: ready, throttle: ready ? 1 : 0 }
    }

    const maxDecoded = Math.max(1, r.capacity - 1)
    const densityBoost = qualityTier === 'cinematic' ? 1.3 : 1
    const netMs = stats.avgFetchMs ?? 0
    const decodeMs = stats.avgDecodeMs ?? 0
    const netPressure = netMs > 110 || decodeMs > 28 ? 1.25 : 1

    const baseDecoded = (device.isMobile ? 2 : 3) * this.speed * (qualityTier === 'cinematic' ? 1.15 : 1)
    const resumeDecoded = Math.min(
      maxDecoded,
      Math.max(1, r.currentSceneRemaining > 0 ? Math.min(Math.round(baseDecoded), r.currentSceneRemaining + 1) : 1),
    )
    const resumeCompressed = Math.min(
      r.capacity + 4,
      Math.max(resumeDecoded + 1, Math.round(4 * this.speed * densityBoost * netPressure)),
    )

    const exactReady = stats.status === 'Ready' || r.decodedAhead >= 1
    const boundaryBlocked = r.currentSceneRemaining <= 1 && !r.upcomingSceneReady && playhead < this.epilogueStart - 0.01

    if (this.status === 'priming' || this.status === 'buffering') {
      const enoughDecoded = r.decodedAhead >= resumeDecoded
      const enoughCompressed = r.compressedAhead >= resumeCompressed || r.currentSceneRemaining <= 2
      const boundaryReady = r.currentSceneRemaining > 4 || r.upcomingSceneReady
      // Avoid indefinite stall if we waited > 6s and at least 1 decoded + 2 compressed frames are buffered.
      const fallbackReady = (now - this.bufferingSince > 6000) && r.decodedAhead >= 1 && (r.compressedAhead >= 2 || r.currentSceneRemaining <= 1)
      if ((exactReady && enoughDecoded && enoughCompressed && boundaryReady) || (exactReady && fallbackReady && !boundaryBlocked)) {
        this.lastResumedAt = now
        return { canAdvance: true, throttle: 0.75 }
      }
      return { canAdvance: false, throttle: 0 }
    }

    // Playing state: stricter starvation threshold for hysteresis so playback never chatters between pause/resume.
    const starved =
      (!exactReady && r.decodedAhead === 0) ||
      (r.compressedAhead < 2 && r.currentSceneRemaining > 2 && (stats.pending ?? 0) > 0) ||
      boundaryBlocked

    // Brief 350ms hysteresis window right after resuming before re-entering buffering on minor blips.
    if (starved && now - this.lastResumedAt > 350) {
      return { canAdvance: false, throttle: 0 }
    }

    let throttle = 1
    if (r.decodedAhead <= 1 || r.compressedAhead <= Math.max(3, Math.floor(resumeCompressed * 0.75))) {
      throttle = 0.48
    } else if (r.currentSceneRemaining <= 10 && !r.upcomingSceneReady) {
      throttle = 0.62
    } else if (!exactReady) {
      throttle = 0.5
    }
    return { canAdvance: true, throttle }
  }

  step(
    now: number,
    dtSeconds: number,
    playhead: number,
    stats: Delivery,
    device: DeviceProfile,
    qualityTier: 'performance' | 'cinematic',
    isVideo: boolean,
  ): AutoExploreStepResult {
    if (this.status === 'idle' || this.status === 'paused' || this.status === 'completed') {
      return { nextProgress: null, status: this.status, bufferFactor: 0 }
    }

    if (playhead >= 0.9985) {
      this.status = 'completed'
      return { nextProgress: 1, status: this.status, bufferFactor: 1 }
    }

    const { canAdvance, throttle } = this.evaluateBuffer(now, playhead, stats, device, qualityTier, isVideo)
    if (!canAdvance) {
      if (this.status === 'playing') {
        this.status = 'buffering'
        this.bufferingSince = now
      }
      return { nextProgress: null, status: this.status, bufferFactor: 0 }
    }

    if (this.status === 'priming' || this.status === 'buffering') {
      this.status = 'playing'
    }

    const seg = this.segmentFor(playhead)
    const span = Math.max(0.0001, seg.end - seg.start)
    const baseRate = span / Math.max(1, seg.durationSeconds)
    const hold = this.holdFactorAt(playhead)
    const dProgress = baseRate * seg.normalization * hold * this.speed * throttle * dtSeconds
    const nextProgress = Math.min(1, playhead + dProgress)

    if (nextProgress >= 0.9985) {
      this.status = 'completed'
      return { nextProgress: 1, status: this.status, bufferFactor: throttle }
    }
    return { nextProgress, status: this.status, bufferFactor: throttle }
  }
}
