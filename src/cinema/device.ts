export type DeviceTier = 'constrained-mobile' | 'capable-mobile' | 'desktop'

export interface DeviceProfile {
  tier: DeviceTier
  isMobile: boolean
  isPortrait: boolean
  isTouch: boolean
  cacheBudgetBytes: number
  maxCachedFrames: number
  maxConcurrent: number
  prefetchAhead: number
  prefetchBehind: number
  canvasMaxPixels: number
  dprCap: number
}

interface DeviceHints {
  deviceMemory?: number
  hardwareConcurrency?: number
  connection?: {
    saveData?: boolean
    effectiveType?: string
  }
}

export function detectDeviceProfile(width = window.innerWidth, height = window.innerHeight): DeviceProfile {
  const nav = navigator as Navigator & DeviceHints
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const isPortrait = height > width
  const minDim = Math.min(width, height)
  const isMobile = minDim < 768 || (coarse && width < 1024)

  if (!isMobile) {
    return {
      tier: 'desktop',
      isMobile: false,
      isPortrait,
      isTouch: coarse,
      cacheBudgetBytes: 56 * 1024 * 1024,
      maxCachedFrames: 16,
      maxConcurrent: 3,
      prefetchAhead: 8,
      prefetchBehind: 2,
      canvasMaxPixels: 3_000_000,
      dprCap: 1.5,
    }
  }

  const mem = nav.deviceMemory
  const cores = nav.hardwareConcurrency
  const conn = nav.connection
  const slowNet = Boolean(conn?.saveData || conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g' || conn?.effectiveType === '3g')
  const lowHardware = (mem !== undefined && mem <= 4) || (cores !== undefined && cores <= 4)
  const constrained = slowNet || lowHardware || minDim <= 380

  if (constrained) {
    return {
      tier: 'constrained-mobile',
      isMobile: true,
      isPortrait,
      isTouch: true,
      cacheBudgetBytes: 20 * 1024 * 1024,
      maxCachedFrames: 6,
      maxConcurrent: 2,
      prefetchAhead: 4,
      prefetchBehind: 2,
      canvasMaxPixels: 1_000_000,
      dprCap: 1.25,
    }
  }

  return {
    tier: 'capable-mobile',
    isMobile: true,
    isPortrait,
    isTouch: true,
    cacheBudgetBytes: 32 * 1024 * 1024,
    maxCachedFrames: 10,
    maxConcurrent: 3,
    prefetchAhead: 6,
    prefetchBehind: 2,
    canvasMaxPixels: 1_800_000,
    dprCap: 1.5,
  }
}
