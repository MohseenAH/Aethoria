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
  ): 'performance' | 'cinematic' {
    const isSlowFrame = dtSeconds > 0.034
    const isStrained =
      stats.status === 'Retrying frame' ||
      (stats.status === 'Loading frame' && stats.pending !== undefined && stats.pending >= 2) ||
      isSlowFrame

    if (isStrained) {
      if (!this.strainedSince) this.strainedSince = now
      if (now - this.strainedSince >= 1200) this.underStrain = true
    } else {
      this.strainedSince = 0
      this.underStrain = false
    }

    if (this.lastSwitchAt && now - this.lastSwitchAt < 8000) return this.tier

    const canUpgrade = networkAllowsCinematic() && device.tier !== 'constrained-mobile'

    if (this.tier === 'performance') {
      if (!canUpgrade || isStrained) {
        this.healthySince = 0
        this.activeScrollTicks = 0
        return this.tier
      }
      // Mobile Auto mode requires evidence of healthy active-scroll rendering rather than idle time.
      if (Math.abs(scrollDelta) > 0.0002 && stats.status === 'Ready') {
        this.activeScrollTicks++
      }
      const scrollEvidenceMet = !device.isMobile || this.activeScrollTicks >= 6
      if (stats.status === 'Ready' && stats.displayed !== null && scrollEvidenceMet) {
        if (!this.healthySince) this.healthySince = now
        else if (now - this.healthySince >= 2600 && Math.abs(scrollDelta) < 0.0025) {
          this.tier = 'cinematic'
          this.lastSwitchAt = now
          this.healthySince = 0
          this.activeScrollTicks = 0
          this.strainedSince = 0
        }
      }
      return this.tier
    }

    // Currently in 'cinematic' (150f): fall back on sustained loading/decoding/frame-time strain.
    if (!canUpgrade || (isStrained && this.strainedSince && now - this.strainedSince >= 1600 && Math.abs(scrollDelta) < 0.004)) {
      this.tier = 'performance'
      this.lastSwitchAt = now
      this.strainedSince = 0
      this.healthySince = 0
      this.activeScrollTicks = 0
    }
    return this.tier
  }
}
