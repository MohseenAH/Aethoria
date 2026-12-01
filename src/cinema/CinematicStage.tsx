import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { AutoExploreController, nowMs } from './autoExplore'
import type { AutoExploreSpeed, AutoExploreStatus } from './autoExplore'
import { canvasRenderer } from './canvas'
import type { SceneFocalMap } from './canvas'
import { CREATOR_CHAPTER, PRODUCTION_FRAME_COUNT } from './chapters'
import type { ChapterConfig, NarrativeBeat, QualityMode } from './chapters'
import { CREATOR_PROFILE } from './creator'
import { detectDeviceProfile } from './device'
import type { DeviceProfile } from './device'
import {
  activeBoundaryVeil,
  buildJourneyWindows,
  combineScenes,
  epilogueProgressToScroll,
  journeyRenderer,
  sceneProgressToScroll,
  scrollToScenePosition,
} from './journey'
import { emptyDelivery } from './media'
import type { ChapterMedia, Renderer, Settings } from './media'
import { Meter } from './metrics'
import {
  AutoQualityController,
  frameCountForQuality,
  readMotionPreference,
  readQualityPreference,
  writeMotionPreference,
  writeQualityPreference,
} from './quality'
import type { MotionPreference } from './quality'
import SettingsPopover from './SettingsPopover'

gsap.registerPlugin(ScrollTrigger)
ScrollTrigger.config({ ignoreMobileResize: true })
const Lab = import.meta.env.DEV ? lazy(() => import('./Lab')) : null

interface Props {
  media: ChapterMedia[]
  chapters: ChapterConfig[]
  defaultDistance: number
  opening: ReactNode
}

interface AmbientMote {
  x: number
  y: number
  radius: number
  speed: number
  drift: number
  phase: number
  alpha: number
}

function createMotes(count: number): AmbientMote[] {
  let state = 0x51a9c3d7
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  return Array.from({ length: count }, () => {
    const x = next()
    const y = next()
    const size = next()
    const pace = next()
    const phase = next()
    return {
      x,
      y,
      radius: 0.8 + size * 1.7,
      speed: 0.010 + pace * 0.018,
      drift: 0.008 + next() * 0.014,
      phase: phase * Math.PI * 2,
      alpha: 0.14 + size * 0.30,
    }
  })
}

export default function CinematicStage({ media, chapters, defaultDistance, opening }: Props) {
  const stage = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const chapterRefs = useRef<(HTMLDivElement | null)[]>([])
  const narrativeRefs = useRef<(HTMLParagraphElement | null)[]>([])
  const navButtons = useRef<(HTMLButtonElement | null)[]>([])
  const creatorBackdrop = useRef<HTMLDivElement>(null)
  const creatorSection = useRef<HTMLDivElement>(null)
  const ambientCanvas = useRef<HTMLCanvasElement>(null)
  const creatorLines = useRef<(HTMLParagraphElement | null)[]>([])
  const creatorSignature = useRef<HTMLDivElement>(null)
  const creatorShowcase = useRef<HTMLDivElement>(null)
  const fog = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLSpanElement>(null)
  const cue = useRef<HTMLButtonElement>(null)
  const progressText = useRef<HTMLOutputElement>(null)
  const progressBar = useRef<HTMLSpanElement>(null)
  const trigger = useRef<ScrollTrigger | null>(null)
  const renderer = useRef<Renderer | null>(null)

  const [meter] = useState(() => import.meta.env.DEV ? new Meter() : null)
  const [panel, setPanel] = useState(() => import.meta.env.DEV && new URLSearchParams(location.search).has('lab'))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [prefersReduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [motionPref, setMotionPref] = useState<MotionPreference>(() => readMotionPreference())
  const [previewMotion, setPreviewMotion] = useState(false)
  const [qualityMode, setQualityMode] = useState<QualityMode>(() => readQualityPreference())
  const [autoTier, setAutoTier] = useState<'performance' | 'cinematic'>('performance')
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>(() => detectDeviceProfile())
  const [autoStatus, setAutoStatus] = useState<AutoExploreStatus>('idle')
  const [autoSpeed, setAutoSpeed] = useState<AutoExploreSpeed>(1)
  const [activeChapterIdx, setActiveChapterIdx] = useState(0)
  const autoController = useMemo(() => new AutoQualityController(), [])

  const devRendererQuery = import.meta.env.DEV ? new URLSearchParams(location.search).get('renderer') : null
  const reduced = (motionPref === 'system' ? prefersReduced : motionPref === 'reduced') && !(import.meta.env.DEV && previewMotion)
  const windows = useMemo(() => buildJourneyWindows(media), [media])
  const narrativeBeats = useMemo<NarrativeBeat[]>(
    () => chapters.flatMap(ch => ch.narrative ?? []),
    [chapters],
  )
  const autoExplore = useMemo(
    () => new AutoExploreController(windows, chapters, narrativeBeats),
    [windows, chapters, narrativeBeats],
  )
  const sceneFocals = useMemo<SceneFocalMap>(() => ({
    desktop: media.map(m => m.config.focalPoint?.desktop ?? [0.5, 0.5]),
    portrait: media.map(m => m.config.focalPoint?.portrait ?? [0.5, 0.5]),
  }), [media])

  const [settings, setSettings] = useState<Settings>(() => {
    const requested = devRendererQuery && devRendererQuery !== 'video' ? Number(devRendererQuery) : null
    const initialTier = qualityMode === 'cinematic' ? 'cinematic' : 'performance'
    const initialCount = frameCountForQuality(initialTier)
    const sceneModes = media.map((m, i) => {
      if (i === 0 && requested) {
        return (m.sequences.find(s => s.frameCount === requested)
          ?? m.sequences.find(s => s.frameCount === initialCount)
          ?? m.sequences[0]).frameCount
      }
      return (m.sequences.find(s => s.frameCount === initialCount)
        ?? m.sequences.find(s => s.frameCount === PRODUCTION_FRAME_COUNT)
        ?? m.sequences.at(-1)!).frameCount
    })
    const initialDistance = deviceProfile.isMobile ? Math.round(defaultDistance * 0.52) : defaultDistance
    return {
      sceneModes,
      mode: devRendererQuery === 'video' ? 'video' : sceneModes[0],
      smoothing: 0.22,
      distance: initialDistance,
      dpr: deviceProfile.dprCap,
      blend: true,
      atmosphere: true,
    }
  })

  const effectiveTier: 'performance' | 'cinematic' =
    qualityMode === 'auto' ? autoTier : qualityMode

  const [poster] = useState(() => (
    media[0].sequences.find(s => s.frameCount === settings.mode) ?? media[0].sequences[0]
  ).frames[0].url)

  const live = useRef(settings)
  const liveQualityMode = useRef(qualityMode)
  const liveEffectiveTier = useRef(effectiveTier)
  const liveDevOverride = useRef(Boolean(devRendererQuery))
  const liveDevice = useRef(deviceProfile)
  const touchInput = useRef(deviceProfile.isTouch)
  const liveAutoStatus = useRef<AutoExploreStatus>('idle')
  const programmaticScrollUntil = useRef(0)
  const lastAutoScrollY = useRef(-1)

  function syncAutoStatus(next: AutoExploreStatus) {
    if (liveAutoStatus.current !== next) {
      liveAutoStatus.current = next
      setAutoStatus(next)
    }
  }

  useLayoutEffect(() => {
    const distanceChanged = live.current.distance !== settings.distance
    live.current = settings
    liveQualityMode.current = qualityMode
    liveEffectiveTier.current = effectiveTier
    liveDevice.current = deviceProfile
    const st = trigger.current
    if (distanceChanged && st) {
      const position = st.progress
      programmaticScrollUntil.current = performance.now() + 250
      ScrollTrigger.refresh()
      const nextY = Math.round(st.start + position * (st.end - st.start))
      lastAutoScrollY.current = nextY
      st.scroll(nextY)
      st.update()
    }
  }, [settings, qualityMode, effectiveTier, deviceProfile])

  useEffect(() => {
    if (reduced && liveAutoStatus.current !== 'idle') {
      syncAutoStatus(autoExplore.stop())
    }
  }, [reduced, autoExplore])

  // Sync sceneModes whenever qualityMode or autoTier changes (unless dev ?renderer= override is active).
  useEffect(() => {
    if (liveDevOverride.current) return
    const targetCount = frameCountForQuality(effectiveTier)
    setSettings(prev => {
      if (prev.mode === 'video') return prev
      const nextModes = media.map(m =>
        (m.sequences.find(s => s.frameCount === targetCount)
          ?? m.sequences.find(s => s.frameCount === PRODUCTION_FRAME_COUNT)
          ?? m.sequences.at(-1)!).frameCount,
      )
      const changed = nextModes.some((count, i) => count !== prev.sceneModes[i])
      return changed ? { ...prev, mode: targetCount, sceneModes: nextModes } : prev
    })
  }, [effectiveTier, media])

  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [])

  const fullscreenSupported = typeof document !== 'undefined'
    && Boolean(document.fullscreenEnabled && document.documentElement?.requestFullscreen)

  useEffect(() => {
    let raf = 0
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
      const st = trigger.current
      if (!st) return
      const progress = st.progress
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        programmaticScrollUntil.current = performance.now() + 250
        ScrollTrigger.refresh()
        const refreshed = trigger.current
        if (refreshed) {
          const nextY = Math.round(refreshed.start + progress * (refreshed.end - refreshed.start))
          lastAutoScrollY.current = nextY
          refreshed.scroll(nextY)
          refreshed.update()
        }
      })
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && e.target.isContentEditable)) return
      if (import.meta.env.DEV && e.key.toLowerCase() === 'p') setPanel(p => !p)
      if (e.key === 'Escape') {
        if (import.meta.env.DEV) setPanel(false)
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  useLayoutEffect(() => {
    const screen = canvas.current!, player = video.current!
    const seq = combineScenes(media, settings.sceneModes, windows, deviceProfile.isMobile ? 960 : 1280)
    meter?.reset(settings.mode === 'video' ? media.map(m => m.video.url) : seq.frames.map(frame => frame.url))
    if (reduced) {
      screen.style.opacity = '0'
      return () => meter?.dispose()
    }
    const engine = settings.mode === 'video'
      ? journeyRenderer(player, screen, media, windows)
      : canvasRenderer(screen, seq, deviceProfile, sceneFocals)
    renderer.current = engine
    return () => {
      renderer.current = null
      engine.dispose()
      meter?.dispose()
    }
  }, [media, windows, settings.mode, settings.sceneModes, deviceProfile, sceneFocals, meter, reduced])

  useLayoutEffect(() => {
    const element = stage.current!
    const viewportEl = viewport.current!
    const moteCanvas = ambientCanvas.current!
    const moteCtx = moteCanvas.getContext('2d')
    const motes = createMotes(28)
    let motesCleared = true
    const surface = { width: viewportEl.clientWidth, height: viewportEl.clientHeight, pixelRatio: devicePixelRatio }
    const resize = new ResizeObserver(([entry]) => {
      const nextW = Math.max(1, entry.contentRect.width)
      const nextH = Math.max(1, entry.contentRect.height)
      const widthChanged = Math.abs(nextW - surface.width) > 1
      const bigHeightChange = Math.abs(nextH - surface.height) >= 120
      surface.width = nextW
      surface.height = nextH
      surface.pixelRatio = devicePixelRatio
      // Ignore small height-only mobile toolbar shifts; re-evaluate device profile on orientation/width changes.
      if (widthChanged || bigHeightChange) {
        const nextProfile = detectDeviceProfile(nextW, nextH)
        if (nextProfile.tier !== liveDevice.current.tier || nextProfile.isMobile !== liveDevice.current.isMobile) {
          setDeviceProfile(nextProfile)
        }
      }
    })
    resize.observe(viewportEl)

    const pauseOnUserInput = () => {
      if (liveAutoStatus.current === 'priming' || liveAutoStatus.current === 'playing' || liveAutoStatus.current === 'buffering') {
        syncAutoStatus(autoExplore.pause())
      }
    }
    const isInteractivePanel = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('.visitor-settings, .lab, .auto-pill'))

    const onTouchStart = () => { touchInput.current = true }
    const onTouchMove = (e: TouchEvent) => {
      touchInput.current = true
      if (!isInteractivePanel(e.target)) pauseOnUserInput()
    }
    const onWheel = (e: WheelEvent) => {
      touchInput.current = false
      if (!isInteractivePanel(e.target)) pauseOnUserInput()
    }
    const onManualKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (!['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(e.key)) return
      if (e.target instanceof Element && e.target.closest('button, select, input, a, .auto-pill, .visitor-settings, .lab')) return
      pauseOnUserInput()
    }
    const onManualScroll = () => {
      if (performance.now() <= programmaticScrollUntil.current) return
      if (lastAutoScrollY.current >= 0 && Math.abs(window.scrollY - lastAutoScrollY.current) <= 4) return
      pauseOnUserInput()
    }
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('wheel', onWheel, { passive: true })
    window.addEventListener('keydown', onManualKey)
    window.addEventListener('scroll', onManualScroll, { passive: true })

    let timeline!: gsap.core.Timeline
    const context = gsap.context(() => {
      timeline = gsap.timeline({ paused: true, defaults: { ease: 'none' } })
        .to({}, { duration: 1 }, 0)

      const cueFadeStart = sceneProgressToScroll(0, 0.015, windows)
      const cueFadeEnd = sceneProgressToScroll(0, 0.135, windows)
      const introFadeStart = sceneProgressToScroll(0, 0.036, windows)
      const introFadeEnd = sceneProgressToScroll(0, 0.34, windows)

      timeline
        .to(cue.current, { autoAlpha: 0, duration: Math.max(0.002, cueFadeEnd - cueFadeStart) }, cueFadeStart)
        .to(intro.current, { autoAlpha: 0, y: reduced ? 0 : -36, duration: Math.max(0.002, introFadeEnd - introFadeStart) }, introFadeStart)

      chapters.forEach((ch, idx) => {
        const el = chapterRefs.current[idx]
        if (!el || !ch.overlay) return
        const enter = sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.enterAt, windows)
        const hold = sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.holdAt, windows)
        const exitStart = sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.exitStart, windows)
        const exitEnd = sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.exitEnd, windows)
        timeline
          .fromTo(el, { autoAlpha: 0, y: reduced ? 0 : 15 }, { autoAlpha: 1, y: 0, duration: Math.max(0.002, hold - enter) }, enter)
          .to(el, { autoAlpha: 0, y: reduced ? 0 : -12, duration: Math.max(0.002, exitEnd - exitStart) }, exitStart)
      })

      narrativeBeats.forEach((beat, idx) => {
        const el = narrativeRefs.current[idx]
        if (!el) return
        const s0 = sceneProgressToScroll(beat.sceneIndex, beat.enterAt, windows)
        const s1 = sceneProgressToScroll(beat.sceneIndex, beat.holdAt, windows)
        const s2 = sceneProgressToScroll(beat.sceneIndex, beat.exitStart, windows)
        const s3 = sceneProgressToScroll(beat.sceneIndex, beat.exitEnd, windows)
        timeline
          .fromTo(el, { autoAlpha: 0, y: reduced ? 0 : 12 }, { autoAlpha: 1, y: 0, duration: Math.max(0.002, s1 - s0) }, s0)
          .to(el, { autoAlpha: 0, y: reduced ? 0 : -8, duration: Math.max(0.002, s3 - s2) }, s2)
      })

      // Chapter VI — Controlled exposure fade into obsidian space, progressive lines, MAH reveal, and creator showcase.
      const e0 = epilogueProgressToScroll(0, windows)
      const eVeilEnd = epilogueProgressToScroll(0.16, windows)
      const eShow = epilogueProgressToScroll(0.12, windows)
      timeline
        .fromTo(creatorBackdrop.current, { opacity: 0 }, { opacity: 1, duration: Math.max(0.002, eVeilEnd - e0) }, e0)
        .fromTo(creatorSection.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: Math.max(0.002, eVeilEnd - eShow) }, eShow)

      const lineSlots = [
        [0.16, 0.21, 0.25, 0.29],
        [0.29, 0.34, 0.38, 0.42],
        [0.42, 0.47, 0.51, 0.55],
      ]
      lineSlots.forEach(([inAt, holdAt, outAt, endAt], i) => {
        const lineEl = creatorLines.current[i]
        if (!lineEl) return
        const s0 = epilogueProgressToScroll(inAt, windows)
        const s1 = epilogueProgressToScroll(holdAt, windows)
        const s2 = epilogueProgressToScroll(outAt, windows)
        const s3 = epilogueProgressToScroll(endAt, windows)
        timeline
          .fromTo(lineEl, { autoAlpha: 0, y: reduced ? 0 : 14 }, { autoAlpha: 1, y: 0, duration: Math.max(0.002, s1 - s0) }, s0)
          .to(lineEl, { autoAlpha: 0, y: reduced ? 0 : -10, duration: Math.max(0.002, s3 - s2) }, s2)
      })

      const sigIn = epilogueProgressToScroll(0.56, windows)
      const sigHold = epilogueProgressToScroll(0.62, windows)
      const sigOut = epilogueProgressToScroll(0.69, windows)
      const sigEnd = epilogueProgressToScroll(0.74, windows)
      if (creatorSignature.current) {
        timeline
          .fromTo(creatorSignature.current, { autoAlpha: 0, y: reduced ? 0 : 16 }, { autoAlpha: 1, y: 0, duration: Math.max(0.002, sigHold - sigIn) }, sigIn)
          .to(creatorSignature.current, { autoAlpha: 0, y: reduced ? 0 : -14, duration: Math.max(0.002, sigEnd - sigOut) }, sigOut)
      }

      const showIn = epilogueProgressToScroll(0.75, windows)
      const showHold = epilogueProgressToScroll(0.83, windows)
      if (creatorShowcase.current) {
        timeline.fromTo(
          creatorShowcase.current,
          { autoAlpha: 0, y: reduced ? 0 : 16 },
          { autoAlpha: 1, y: 0, duration: Math.max(0.002, showHold - showIn) },
          showIn,
        )
      }

      trigger.current = ScrollTrigger.create({
        trigger: element,
        pin: element,
        start: 'top top',
        end: () => '+=' + Math.round(element.clientHeight * live.current.distance),
        anticipatePin: 1,
      })
    }, element)

    const st = trigger.current!
    let playhead = st.progress, previous = performance.now(), label = -1, lastChapter = -1, lastVeilKind = ''
    const staticStats = emptyDelivery()
    staticStats.status = 'Reduced motion · poster'

    const onVisibility = () => {
      if (document.hidden) pauseOnUserInput()
      else previous = performance.now()
    }
    document.addEventListener('visibilitychange', onVisibility)

    function tick() {
      if (document.hidden) return
      const now = performance.now()
      const dt = Math.min(0.25, (now - previous) / 1000)
      previous = now
      const config = live.current
      const isAutoRunning = !reduced && (
        liveAutoStatus.current === 'priming'
        || liveAutoStatus.current === 'playing'
        || liveAutoStatus.current === 'buffering'
      )

      if (isAutoRunning && renderer.current) {
        const step = autoExplore.step(
          now,
          dt,
          st.progress,
          renderer.current.stats,
          liveDevice.current,
          liveEffectiveTier.current,
          config.mode === 'video',
        )
        syncAutoStatus(step.status)
        if (step.nextProgress !== null) {
          const nextY = Math.round(st.start + step.nextProgress * (st.end - st.start))
          programmaticScrollUntil.current = now + 180
          lastAutoScrollY.current = nextY
          st.scroll(nextY)
          st.update()
        }
      }

      const target = st.progress
      const delta = target - playhead
      const activeSmoothing = touchInput.current ? Math.min(config.smoothing, 0.08) : config.smoothing
      if (reduced || activeSmoothing === 0 || Math.abs(delta) < 0.00005 || isAutoRunning) playhead = target
      else playhead += delta * -Math.expm1(-3 * dt / activeSmoothing)

      timeline.progress(playhead)
      const pos = scrollToScenePosition(playhead, windows)
      const effectiveConfig = autoController.isUnderStrain && config.blend
        ? { ...config, blend: false }
        : config
      renderer.current?.tick(pos.journeyTime, now, surface, effectiveConfig)

      // Adaptive quality evaluation in Auto mode (when no dev ?renderer= override is active).
      if (!reduced && !liveDevOverride.current && liveQualityMode.current === 'auto' && renderer.current) {
        const nearBoundary = (renderer.current.stats.readiness?.currentSceneRemaining ?? 99) <= 10
        const nextTier = autoController.evaluate(
          now,
          dt,
          renderer.current.stats,
          delta,
          liveDevice.current,
          renderer.current.stats.avgFetchMs ?? 0,
          nearBoundary,
        )
        if (nextTier !== (config.mode === 150 ? 'cinematic' : 'performance')) {
          setAutoTier(nextTier)
        }
      }

      element.dataset.scene = String(pos.window.sceneIndex)
      const chapterIndex = pos.chapterIndex
      if (chapterIndex !== lastChapter) {
        lastChapter = chapterIndex
        setActiveChapterIdx(chapterIndex)
        indicator.current!.textContent = 'Chapter ' + chapters[chapterIndex].numeral
        navButtons.current.forEach((btn, i) => {
          if (!btn) return
          if (i === chapterIndex) {
            btn.dataset.active = 'true'
            btn.setAttribute('aria-current', 'step')
            const rail = btn.parentElement
            if (rail && rail.scrollWidth > rail.clientWidth) {
              rail.scrollTo({
                left: btn.offsetLeft - (rail.clientWidth - btn.offsetWidth) / 2,
                behavior: reduced ? 'auto' : 'smooth',
              })
            }
          } else {
            delete btn.dataset.active
            btn.removeAttribute('aria-current')
          }
        })
      }

      const veil = activeBoundaryVeil(pos.journeyTime, media, windows)
      if (veil.kind !== lastVeilKind) {
        lastVeilKind = veil.kind
        if (veil.kind) fog.current!.dataset.transition = veil.kind
        else delete fog.current!.dataset.transition
      }
      fog.current!.style.opacity = reduced ? '0' : String(veil.opacity)

      // Lightweight procedural ambient motes: desert dust (Ch IV) & gold dust (Ch VI). Disabled in reduced motion, strained state, & Performance desert.
      const inCreator = pos.epilogueProgress > 0.12
      const inDesert = !inCreator && liveQualityMode.current !== 'performance' && !liveDevice.current.isMobile && (pos.window.sceneIndex === 5 || pos.window.sceneIndex === 6)
      const moteAlpha = reduced || autoController.isUnderStrain ? 0 : inCreator
        ? Math.min(1, (pos.epilogueProgress - 0.12) / 0.16) * (liveQualityMode.current === 'performance' ? 0.55 : 1)
        : (inDesert && config.atmosphere ? 0.45 : 0)

      if (moteCtx) {
        if (moteAlpha > 0) {
          const dpr = Math.min(surface.pixelRatio, 1.5)
          const pw = Math.max(1, Math.round(surface.width * dpr))
          const ph = Math.max(1, Math.round(surface.height * dpr))
          if (moteCanvas.width !== pw) moteCanvas.width = pw
          if (moteCanvas.height !== ph) moteCanvas.height = ph
          moteCtx.clearRect(0, 0, pw, ph)
          const tint = inCreator ? '232, 203, 134' : '236, 206, 152'
          for (const mote of motes) {
            mote.y = (mote.y - mote.speed * dt + 1) % 1
            const mx = (mote.x + Math.sin(now * 0.0004 + mote.phase) * mote.drift) * pw
            const my = mote.y * ph
            moteCtx.fillStyle = `rgba(${tint}, ${(mote.alpha * moteAlpha).toFixed(3)})`
            moteCtx.beginPath()
            moteCtx.arc(mx, my, mote.radius * dpr, 0, Math.PI * 2)
            moteCtx.fill()
          }
          motesCleared = false
        } else if (!motesCleared) {
          moteCtx.clearRect(0, 0, moteCanvas.width, moteCanvas.height)
          motesCleared = true
        }
      }

      const percent = Math.round(playhead * 100)
      if (percent !== label) {
        label = percent
        progressText.current!.value = String(label).padStart(2, '0') + '%'
        progressBar.current!.style.transform = 'scaleX(' + playhead + ')'
      }
      meter?.tick(now, renderer.current?.stats ?? staticStats, playhead)
    }

    // GSAP's single requestAnimationFrame ticker drives the scrub, typography, ambient motes and both renderers.
    gsap.ticker.add(tick)
    return () => {
      gsap.ticker.remove(tick)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onManualKey)
      window.removeEventListener('scroll', onManualScroll)
      resize.disconnect()
      context.revert()
      trigger.current = null
    }
  }, [media, chapters, narrativeBeats, windows, reduced, meter, autoController, autoExplore])

  function chapterTargetProgress(ch: ChapterConfig): number {
    if (ch.overlay) return sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.navAt, windows)
    if (ch.navEpilogueProgress != null) return epilogueProgressToScroll(ch.navEpilogueProgress, windows)
    return 0
  }

  function navigate(progress: number, manual = true) {
    if (manual) syncAutoStatus(autoExplore.pause())
    const st = trigger.current
    if (!st) return
    const nextY = Math.round(st.start + progress * (st.end - st.start))
    if (manual) {
      window.scrollTo({ top: nextY, behavior: reduced ? 'instant' : 'smooth' })
    } else {
      programmaticScrollUntil.current = nowMs() + 250
      lastAutoScrollY.current = nextY
      st.scroll(nextY)
      st.update()
    }
  }

  function navigateChapter(ch: ChapterConfig) {
    navigate(chapterTargetProgress(ch), true)
  }

  function handleAutoToggle() {
    if (reduced) return
    const st = trigger.current
    if (st && st.progress >= 0.995 && (autoStatus === 'idle' || autoStatus === 'completed')) {
      navigate(0, false)
    }
    if (autoStatus === 'priming' || autoStatus === 'playing' || autoStatus === 'buffering') {
      syncAutoStatus(autoExplore.pause())
    } else if (autoStatus === 'paused') {
      syncAutoStatus(autoExplore.resume())
    } else {
      setSettingsOpen(false)
      syncAutoStatus(autoExplore.start())
    }
  }

  function handleAutoStepChapter(deltaChapter: -1 | 1) {
    const targetIdx = Math.max(0, Math.min(chapters.length - 1, activeChapterIdx + deltaChapter))
    const targetProgress = deltaChapter < 0 && targetIdx === 0 && activeChapterIdx === 0
      ? 0
      : chapterTargetProgress(chapters[targetIdx])
    navigate(targetProgress, false)
    if (autoStatus === 'playing' || autoStatus === 'buffering') {
      syncAutoStatus(autoExplore.start())
    }
  }

  function handleAutoSpeed(speed: AutoExploreSpeed) {
    autoExplore.setSpeed(speed)
    setAutoSpeed(speed)
  }

  function handleAutoClose() {
    syncAutoStatus(autoExplore.stop())
  }

  function handleQualityChange(mode: QualityMode) {
    liveDevOverride.current = false
    setQualityMode(mode)
    writeQualityPreference(mode)
    if (mode === 'auto') {
      autoController.reset('performance')
      setAutoTier('performance')
    }
  }

  function handleMotionChange(pref: MotionPreference) {
    setMotionPref(pref)
    writeMotionPreference(pref)
  }

  function handleResetDefaults() {
    handleQualityChange('auto')
    handleMotionChange('system')
  }

  function toggleFullscreen() {
    if (!fullscreenSupported) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen().catch(() => {})
  }

  const isAutoPlaying = autoStatus === 'priming' || autoStatus === 'playing' || autoStatus === 'buffering'
  const showAutoBar = !reduced && autoStatus !== 'idle' && autoStatus !== 'completed'

  return <>
    <section className="stage" ref={stage} aria-label="Aethoria — Chapters I through VI">
      <div className="stage-viewport" ref={viewport}>
      <img className="layer poster" src={poster} alt="" fetchPriority="high"/>
      <canvas className="layer cinematic-canvas" ref={canvas} aria-hidden="true"/>
      <video className="layer cinematic-video" ref={video} muted playsInline preload="none" aria-hidden="true"/>
      <div className="layer shade" aria-hidden="true"/>
      <div className={'layer atmosphere' + (settings.atmosphere ? '' : ' off')} aria-hidden="true"/>
      <div className="layer boundary-fog" ref={fog} aria-hidden="true"/>
      <div className="layer creator-veil" ref={creatorBackdrop} aria-hidden="true"/>
      <canvas className="layer creator-particles" ref={ambientCanvas} aria-hidden="true"/>

      <header className="mast">
        <button className="signature" onClick={() => navigate(0)} aria-label="Aethoria, return to opening">
          <span className="sigil" aria-hidden="true"><i/></span>AETHORIA
        </button>
        <div className="mast-controls">
          <nav className="chapter-nav" aria-label="Chapters">
            <span className="chapter-indicator" ref={indicator}>Chapter {chapters[0].numeral}</span>
            <div className="chapter-rail">
              {chapters.map((ch, idx) => (
                <button
                  key={ch.id}
                  ref={el => { navButtons.current[idx] = el }}
                  onClick={() => navigateChapter(ch)}
                  aria-label={`Chapter ${ch.numeral} — ${ch.title}`}
                >
                  {ch.numeral}
                </button>
              ))}
            </div>
          </nav>
          <div className="mast-actions">
            <button
              type="button"
              className="icon-btn auto-toggle"
              data-active={isAutoPlaying ? 'true' : undefined}
              disabled={reduced}
              onClick={handleAutoToggle}
              aria-pressed={isAutoPlaying}
              aria-label={reduced
                ? 'Auto Explore unavailable in reduced motion'
                : isAutoPlaying ? 'Pause Auto Explore' : 'Start Auto Explore'}
              title={reduced
                ? 'Unavailable in reduced motion'
                : isAutoPlaying ? 'Pause Auto Explore' : 'Auto Explore'}
            >
              <svg viewBox="0 0 18 18" aria-hidden="true">
                {isAutoPlaying
                  ? <path fill="currentColor" stroke="none" d="M5 3.5h2.6v11H5zM10.4 3.5H13v11h-2.6z"/>
                  : <path fill="currentColor" stroke="none" d="M5.5 3.6l8.6 5.4-8.6 5.4z"/>}
              </svg>
            </button>
            {fullscreenSupported && (
              <button
                type="button"
                className="icon-btn"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              >
                <svg viewBox="0 0 18 18" aria-hidden="true">
                  {isFullscreen
                    ? <path d="M6 2v4H2M12 2v4h4M6 16v-4H2M12 16v-4h4"/>
                    : <path d="M2 6V2h4M16 6V2h-4M2 12v4h4M16 12v4h-4"/>}
                </svg>
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-expanded={settingsOpen}
              aria-controls="visitor-settings"
              aria-label="Experience settings"
              title="Settings"
              onClick={() => setSettingsOpen(o => {
                const next = !o
                if (next && isAutoPlaying) syncAutoStatus(autoExplore.pause())
                return next
              })}
            >
              <svg viewBox="0 0 18 18" aria-hidden="true">
                <circle cx="9" cy="9" r="2.6"/>
                <path d="M9 1.8v1.7M9 14.5v1.7M3.9 3.9l1.2 1.2M12.9 12.9l1.2 1.2M1.8 9h1.7M14.5 9h1.7M3.9 14.1l1.2-1.2M12.9 5.1l1.2-1.2"/>
              </svg>
            </button>
          </div>
        </div>
      </header>

      {showAutoBar && (
        <div className="auto-pill" role="region" aria-label="Auto Explore playback controls">
          <button
            type="button"
            className="auto-play-btn"
            onClick={handleAutoToggle}
            aria-label={isAutoPlaying ? 'Pause Auto Explore' : 'Resume Auto Explore'}
          >
            <svg viewBox="0 0 18 18" aria-hidden="true">
              {isAutoPlaying
                ? <path fill="currentColor" d="M5 3.5h2.6v11H5zM10.4 3.5H13v11h-2.6z"/>
                : <path fill="currentColor" d="M5.5 3.6l8.6 5.4-8.6 5.4z"/>}
            </svg>
            <span>
              {autoStatus === 'buffering' || autoStatus === 'priming'
                ? 'Buffering…'
                : isAutoPlaying ? 'Pause' : 'Resume'}
            </span>
          </button>
          <span className="sr-only" aria-live="polite">
            {autoStatus === 'buffering' || autoStatus === 'priming' ? 'Buffering cinematic frames' : ''}
          </span>
          <div className="auto-step" role="group" aria-label="Chapter step">
            <button
              type="button"
              onClick={() => handleAutoStepChapter(-1)}
              disabled={activeChapterIdx <= 0}
              aria-label="Previous chapter"
              title="Previous chapter"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => handleAutoStepChapter(1)}
              disabled={activeChapterIdx >= chapters.length - 1}
              aria-label="Next chapter"
              title="Next chapter"
            >
              ›
            </button>
          </div>
          <div className="auto-speeds" role="group" aria-label="Playback speed">
            {([0.75, 1, 1.5] as const).map(s => (
              <button
                key={s}
                type="button"
                aria-pressed={autoSpeed === s}
                aria-label={`Playback speed ${s}x`}
                onClick={() => handleAutoSpeed(s)}
              >
                {s}×
              </button>
            ))}
          </div>
          <button
            type="button"
            className="auto-close"
            onClick={handleAutoClose}
            aria-label="Exit Auto Explore"
            title="Exit Auto Explore"
          >
            ×
          </button>
        </div>
      )}

      {settingsOpen && (
        <SettingsPopover
          quality={qualityMode}
          motion={motionPref}
          prefersReduced={prefersReduced}
          onQualityChange={handleQualityChange}
          onMotionChange={handleMotionChange}
          onReset={handleResetDefaults}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      <div className="opening" ref={intro}>{opening}</div>

      {chapters.map((ch, idx) => ch.overlay && (
        <div className="chapter-title" key={ch.id} ref={el => { chapterRefs.current[idx] = el }}>
          <p className="kicker">Chapter {ch.numeral}</p>
          <h2><span className="sr-only">{ch.numeral} — </span>{ch.title}</h2>
          <div className="divider" aria-hidden="true"><i/></div>
          {ch.supportingText && <p className="tagline">{ch.supportingText}</p>}
        </div>
      ))}

      {narrativeBeats.map((beat, idx) => (
        <p
          key={`${beat.sceneIndex}-${beat.enterAt}`}
          className={'narrative-beat ' + beat.variant}
          ref={el => { narrativeRefs.current[idx] = el }}
        >
          {beat.text}
        </p>
      ))}

      <div className="creator-stage" ref={creatorSection}>
        {CREATOR_CHAPTER.lines.map((line, i) => (
          <p className="creator-line" key={line} ref={el => { creatorLines.current[i] = el }}>
            {line}
          </p>
        ))}

        <div className="creator-signature" ref={creatorSignature}>
          <div className="creator-crest" aria-hidden="true"><span className="creator-diamond"/></div>
          <p className="kicker">{CREATOR_PROFILE.kicker}</p>
          <h2 className="creator-monogram">{CREATOR_PROFILE.monogram}</h2>
          <p className="creator-name">{CREATOR_PROFILE.fullName}</p>
          <p className="creator-role">{CREATOR_PROFILE.role}</p>
          <div className="divider" aria-hidden="true"><i/></div>
          <p className="creator-closing">{CREATOR_PROFILE.closingLine}</p>
        </div>

        <div className="creator-showcase" ref={creatorShowcase}>
          <div className="creator-eyebrow">
            <span>{CREATOR_PROFILE.monogram}</span>
            <i aria-hidden="true"/>
            <span>{CREATOR_PROFILE.fullName}</span>
          </div>
          <h2 className="creator-statement">
            <span>{CREATOR_PROFILE.primaryStatement[0]}</span>
            <span>{CREATOR_PROFILE.primaryStatement[1]}</span>
          </h2>
          <p className="creator-support">{CREATOR_PROFILE.supportingStatement}</p>

          <ul className="capabilities-list" aria-label="Creative capabilities">
            {CREATOR_PROFILE.capabilities.map(cap => (
              <li key={cap.title}>
                <span className="cap-marker" aria-hidden="true"/>
                <div>
                  <h3>{cap.title}</h3>
                  <p>{cap.detail}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="conversion-block">
            <h3 className="conversion-heading">{CREATOR_PROFILE.conversion.heading}</h3>
            <p className="conversion-support">{CREATOR_PROFILE.conversion.supporting}</p>
            <div className="conversion-actions">
              <a
                className="cta-primary"
                href={CREATOR_PROFILE.conversion.contactHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="currentColor" d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77Z"/>
                </svg>
                <span>{CREATOR_PROFILE.conversion.ctaLabel}</span>
                <svg className="cta-arrow" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" d="M7 17L17 7M9 7h8v8"/>
                </svg>
              </a>
              <button className="restart-link" onClick={() => navigate(0)} aria-label="Return to the opening of Aethoria">
                {CREATOR_PROFILE.restartLabel}
              </button>
            </div>
          </div>
        </div>
      </div>

      <footer className="stage-footer">
        <button className="discover" ref={cue} onClick={() => navigateChapter(chapters[0])}>
          Scroll to discover<span className="needle" aria-hidden="true"/>
        </button>
        <div className="journey" aria-label="Chapter progress"><span className="track"><span ref={progressBar}/></span><output aria-live="off" ref={progressText}>00%</output></div>
      </footer>
      </div>
    </section>
    {Lab && meter && panel && <Suspense fallback={null}><Lab media={media} meter={meter} settings={settings}
      prefersReduced={prefersReduced} previewMotion={previewMotion} setPreviewMotion={setPreviewMotion}
      change={patch => setSettings(s => ({ ...s, ...patch }))} close={() => setPanel(false)}/></Suspense>}
  </>
}
