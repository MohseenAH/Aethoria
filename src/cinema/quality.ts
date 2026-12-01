import type { QualityMode } from './chapters'
import { CINEMATIC_FRAME_COUNT, PRODUCTION_FRAME_COUNT } from './chapters'
import type { DeviceProfile } from './device'
import type { Delivery } from './media'

export type MotionPreference = 'system' | 'full' | 'reduced'

const QUALITY_KEY = 'aethoria.quality'
const MOTION_KEY = 'aethoria.motion'

export function readQualityPreference(): QualityMode {
  try {
    const raw = localStorage.getItem(QUALITY_KEY)
    if (raw === 'auto' || raw === 'performance' || raw === 'cinematic') return raw
  } catch { /* Ignore storage access restrictions. */ }
  return 'auto'
}

export function writeQualityPreference(mode: QualityMode) {
  try { localStorage.setItem(QUALITY_KEY, mode) } catch { /* Ignore storage access restrictions. */ }
}

export function readMotionPreference(): MotionPreference {
  try {
    const raw = localStorage.getItem(MOTION_KEY)
    if (raw === 'system' || raw === 'full' || raw === 'reduced') return raw
  } catch { /* Ignore storage access restrictions. */ }
  return 'system'
}

export function writeMotionPreference(pref: MotionPreference) {
  try { localStorage.setItem(MOTION_KEY, pref) } catch { /* Ignore storage access restrictions. */ }
}

interface NetworkInfo {
  saveData?: boolean
  effectiveType?: string
}

export function networkAllowsCinematic(): boolean {
  const nav = navigator as Navigator & { connection?: NetworkInfo }
  const conn = nav.connection
  if (!conn) return true
  if (conn.saveData) return false
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g' || conn.effectiveType === '3g') return false
  return true
}

export function frameCountForQuality(tier: 'performance' | 'cinematic'): number {
  return tier === 'cinematic' ? CINEMATIC_FRAME_COUNT : PRODUCTION_FRAME_COUNT
}

export class AutoQualityController {
  private tier: 'performance' | 'cinematic' = 'performance'
  private lastSwitchAt = 0
  private lastStarveAt = 0
  private healthySince = 0
  private strainedSince = 0
  private activeScrollTicks = 0
  private underStrain = false

  get currentTier() {
    return this.tier
  }

  get isUnderStrain() {
    return this.underStrain
  }

  reset(initial: 'performance' | 'cinematic' = 'performance') {
    this.tier = initial
    this.lastSwitchAt = 0
    this.lastStarveAt = 0
    this.healthySince = 0
    this.strainedSince = 0
    this.activeScrollTicks = 0
    this.underStrain = false
  }

  evaluate(
    now: number,
    dtSeconds: number,
    stats: Delivery,
    scrollDelta: number,
    device: DeviceProfile,
    avgFetchMs = 0,
    nearBoundary = false,
  ): 'performance' | 'cinematic' {
    const isSlowFrame = dtSeconds > 0.034
    const isLagging = stats.requested !== null && stats.displayed !== null && stats.requested !== stats.displayed
    const isStrained =
      stats.status === 'Retrying frame' ||
      isLagging ||
      (stats.status === 'Loading frame' && stats.pending !== undefined && stats.pending >= 2) ||
      isSlowFrame

    if (isStrained) {
      this.lastStarveAt = now
      if (!this.strainedSince) this.strainedSince = now
      if (now - this.strainedSince >= 1000) this.underStrain = true
    } else {
      this.strainedSince = 0
      this.underStrain = false
    }

    if (this.lastSwitchAt && now - this.lastSwitchAt < 12000) return this.tier

    // Never upgrade over high-latency connections (> 75ms average RTT+download) or on mobile/constrained devices.
    const fastNet = avgFetchMs === 0 || avgFetchMs <= 75
    const canUpgrade = networkAllowsCinematic() && !device.isMobile && fastNet

    if (this.tier === 'performance') {
      if (!canUpgrade || nearBoundary || isStrained || (this.lastStarveAt && now - this.lastStarveAt < 5000)) {
        this.healthySince = 0
        if (isStrained) this.activeScrollTicks = 0
        return this.tier
      }
      if (Math.abs(scrollDelta) > 0.0002 && stats.status === 'Ready' && !isLagging) {
        this.activeScrollTicks++
      }
      if (this.activeScrollTicks >= 12 && stats.status === 'Ready' && stats.displayed !== null) {
        if (!this.healthySince) this.healthySince = now
        else if (now - this.healthySince >= 3000 && Math.abs(scrollDelta) < 0.001) {
          this.tier = 'cinematic'
          this.lastSwitchAt = now
          this.healthySince = 0
          this.activeScrollTicks = 0
          this.strainedSince = 0
        }
      }
      return this.tier
    }

    // Currently in 'cinematic' (150f): fall back on sustained starvation or high network latency.
    if (!canUpgrade || (isStrained && this.strainedSince && now - this.strainedSince >= 1200)) {
      this.tier = 'performance'
      this.lastSwitchAt = now
      this.strainedSince = 0
      this.healthySince = 0
      this.activeScrollTicks = 0
    }
    return this.tier
  }
}
