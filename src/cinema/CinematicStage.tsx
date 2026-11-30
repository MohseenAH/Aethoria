import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { canvasRenderer } from './canvas'
import { CREATOR_CHAPTER, PRODUCTION_FRAME_COUNT } from './chapters'
import type { ChapterConfig } from './chapters'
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

gsap.registerPlugin(ScrollTrigger)
const Lab = import.meta.env.DEV ? lazy(() => import('./Lab')) : null

interface Props {
  media: ChapterMedia[]
  chapters: ChapterConfig[]
  defaultDistance: number
  opening: ReactNode
}

interface GoldMote {
  x: number
  y: number
  radius: number
  speed: number
  drift: number
  phase: number
  alpha: number
}

function createMotes(count: number): GoldMote[] {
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
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const chapterRefs = useRef<(HTMLDivElement | null)[]>([])
  const navButtons = useRef<(HTMLButtonElement | null)[]>([])
  const creatorBackdrop = useRef<HTMLDivElement>(null)
  const creatorSection = useRef<HTMLDivElement>(null)
  const creatorParticles = useRef<HTMLCanvasElement>(null)
  const creatorLines = useRef<(HTMLParagraphElement | null)[]>([])
  const creatorSignature = useRef<HTMLDivElement>(null)
  const fog = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLSpanElement>(null)
  const cue = useRef<HTMLButtonElement>(null)
  const progressText = useRef<HTMLOutputElement>(null)
  const progressBar = useRef<HTMLSpanElement>(null)
  const trigger = useRef<ScrollTrigger | null>(null)
  const renderer = useRef<Renderer | null>(null)
  const [meter] = useState(() => import.meta.env.DEV ? new Meter() : null)
  const [panel, setPanel] = useState(() => import.meta.env.DEV && new URLSearchParams(location.search).has('lab'))
  const [prefersReduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [previewMotion, setPreviewMotion] = useState(false)
  const reduced = prefersReduced && !(import.meta.env.DEV && previewMotion)
  const windows = useMemo(() => buildJourneyWindows(media), [media])

  const [settings, setSettings] = useState<Settings>(() => {
    const query = import.meta.env.DEV ? new URLSearchParams(location.search).get('renderer') : null
    const requested = query && query !== 'video' ? Number(query) : null
    const sceneModes = media.map((m, i) => {
      if (i === 0 && requested) {
        return (m.sequences.find(s => s.frameCount === requested)
          ?? m.sequences.find(s => s.frameCount === m.config.defaultFrameCount)
          ?? m.sequences[0]).frameCount
      }
      return (m.sequences.find(s => s.frameCount === m.config.defaultFrameCount)
        ?? m.sequences.find(s => s.frameCount === PRODUCTION_FRAME_COUNT)
        ?? m.sequences.at(-1)!).frameCount
    })
    return {
      sceneModes,
      mode: query === 'video' ? 'video' : sceneModes[0],
      smoothing: 0.28,
      distance: defaultDistance,
      dpr: 1.5,
      blend: true,
      atmosphere: true,
    }
  })

  const [poster] = useState(() => (
    media[0].sequences.find(s => s.frameCount === settings.mode) ?? media[0].sequences[0]
  ).frames[0].url)

  const live = useRef(settings)
  useLayoutEffect(() => {
    const distanceChanged = live.current.distance !== settings.distance
    live.current = settings
    const st = trigger.current
    if (distanceChanged && st) {
      const position = st.progress
      ScrollTrigger.refresh()
      st.scroll(st.start + position * (st.end - st.start))
      st.update()
    }
  }, [settings])

  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setReduced(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && e.target.isContentEditable)) return
      if (e.key.toLowerCase() === 'p') setPanel(p => !p)
      if (e.key === 'Escape') setPanel(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  useLayoutEffect(() => {
    const screen = canvas.current!, player = video.current!
    const seq = combineScenes(media, settings.sceneModes, windows)
    meter?.reset(settings.mode === 'video' ? media.map(m => m.video.url) : seq.frames.map(frame => frame.url))
    if (reduced) {
      screen.style.opacity = '0'
      return () => meter?.dispose()
    }
    const engine = settings.mode === 'video'
      ? journeyRenderer(player, screen, media, windows)
      : canvasRenderer(screen, seq)
    renderer.current = engine
    return () => {
      renderer.current = null
      engine.dispose()
      meter?.dispose()
    }
  }, [media, windows, settings.mode, settings.sceneModes, meter, reduced])

  useLayoutEffect(() => {
    const element = stage.current!
    const particleCanvas = creatorParticles.current!
    const particleCtx = particleCanvas.getContext('2d')
    const motes = createMotes(28)
    let particlesCleared = true
    const surface = { width: element.clientWidth, height: element.clientHeight, pixelRatio: devicePixelRatio }
    const resize = new ResizeObserver(([entry]) => {
      surface.width = Math.max(1, entry.contentRect.width)
      surface.height = Math.max(1, entry.contentRect.height)
      surface.pixelRatio = devicePixelRatio
    })
    resize.observe(element)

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

      // Chapter VI — Controlled exposure reduction into obsidian space and progressive MAH reveal.
      const e0 = epilogueProgressToScroll(0, windows)
      const eVeilEnd = epilogueProgressToScroll(0.22, windows)
      const eShow = epilogueProgressToScroll(0.16, windows)
      timeline
        .fromTo(creatorBackdrop.current, { opacity: 0 }, { opacity: 1, duration: Math.max(0.002, eVeilEnd - e0) }, e0)
        .fromTo(creatorSection.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: Math.max(0.002, eVeilEnd - eShow) }, eShow)

      const lineSlots = [
        [0.22, 0.27, 0.33, 0.38],
        [0.38, 0.43, 0.49, 0.54],
        [0.54, 0.59, 0.65, 0.70],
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

      const sigStart = epilogueProgressToScroll(0.72, windows)
      const sigEnd = epilogueProgressToScroll(0.84, windows)
      if (creatorSignature.current) {
        timeline.fromTo(
          creatorSignature.current,
          { autoAlpha: 0, y: reduced ? 0 : 16 },
          { autoAlpha: 1, y: 0, duration: Math.max(0.002, sigEnd - sigStart) },
          sigStart,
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

    function tick() {
      const now = performance.now()
      const dt = Math.min(0.25, (now - previous) / 1000)
      previous = now
      const config = live.current, target = st.progress
      const delta = target - playhead
      if (reduced || config.smoothing === 0 || Math.abs(delta) < 0.00005) playhead = target
      else playhead += delta * -Math.expm1(-3 * dt / config.smoothing)

      timeline.progress(playhead)
      const pos = scrollToScenePosition(playhead, windows)
      renderer.current?.tick(pos.journeyTime, now, surface, config)

      element.dataset.scene = String(pos.window.sceneIndex)
      const chapterIndex = pos.chapterIndex
      if (chapterIndex !== lastChapter) {
        lastChapter = chapterIndex
        indicator.current!.textContent = 'Chapter ' + chapters[chapterIndex].numeral
        navButtons.current.forEach((btn, i) => {
          if (!btn) return
          if (i === chapterIndex) {
            btn.dataset.active = 'true'
            btn.setAttribute('aria-current', 'step')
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

      // Only animate subtle gold dust motes while Chapter VI is active and motion is enabled.
      const particleAlpha = !reduced && pos.epilogueProgress > 0.14
        ? Math.min(1, (pos.epilogueProgress - 0.14) / 0.18)
        : 0
      if (particleCtx) {
        if (particleAlpha > 0) {
          const dpr = Math.min(surface.pixelRatio, 1.5)
          const pw = Math.max(1, Math.round(surface.width * dpr))
          const ph = Math.max(1, Math.round(surface.height * dpr))
          if (particleCanvas.width !== pw) particleCanvas.width = pw
          if (particleCanvas.height !== ph) particleCanvas.height = ph
          particleCtx.clearRect(0, 0, pw, ph)
          for (const mote of motes) {
            mote.y = (mote.y - mote.speed * dt + 1) % 1
            const mx = ((mote.x + Math.sin(now * 0.0004 + mote.phase) * mote.drift) * pw)
            const my = mote.y * ph
            particleCtx.fillStyle = `rgba(232, 203, 134, ${(mote.alpha * particleAlpha).toFixed(3)})`
            particleCtx.beginPath()
            particleCtx.arc(mx, my, mote.radius * dpr, 0, Math.PI * 2)
            particleCtx.fill()
          }
          particlesCleared = false
        } else if (!particlesCleared) {
          particleCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height)
          particlesCleared = true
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

    // GSAP's single requestAnimationFrame ticker drives the scrub, typography, particles and both renderers.
    gsap.ticker.add(tick)
    return () => {
      gsap.ticker.remove(tick)
      resize.disconnect()
      context.revert()
      trigger.current = null
    }
  }, [media, chapters, windows, reduced, meter])

  function navigate(progress: number) {
    const st = trigger.current
    if (st) window.scrollTo({ top: st.start + progress * (st.end - st.start), behavior: reduced ? 'instant' : 'smooth' })
  }

  function navigateChapter(ch: ChapterConfig) {
    if (ch.overlay) navigate(sceneProgressToScroll(ch.overlay.sceneIndex, ch.overlay.navAt, windows))
    else if (ch.navEpilogueProgress != null) navigate(epilogueProgressToScroll(ch.navEpilogueProgress, windows))
  }

  return <>
    <section className="stage" ref={stage} aria-label="Aethoria — Chapters I through VI">
      <img className="layer poster" src={poster} alt="" fetchPriority="high"/>
      <canvas className="layer cinematic-canvas" ref={canvas} aria-hidden="true"/>
      <video className="layer cinematic-video" ref={video} muted playsInline preload="none" aria-hidden="true"/>
      <div className="layer shade" aria-hidden="true"/>
      <div className={'layer atmosphere' + (settings.atmosphere ? '' : ' off')} aria-hidden="true"/>
      <div className="layer boundary-fog" ref={fog} aria-hidden="true"/>
      <div className="layer creator-veil" ref={creatorBackdrop} aria-hidden="true"/>
      <canvas className="layer creator-particles" ref={creatorParticles} aria-hidden="true"/>
      <header className="mast">
        <button className="signature" onClick={() => navigate(0)} aria-label="Aethoria, return to opening">
          <span className="sigil" aria-hidden="true"><i/></span>AETHORIA
        </button>
        <nav className="chapter-nav" aria-label="Chapters">
          <span ref={indicator}>Chapter {chapters[0].numeral}</span>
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
        </nav>
      </header>
      <div className="opening" ref={intro}>{opening}</div>
      {chapters.map((ch, idx) => ch.overlay && (
        <div className="chapter-title" key={ch.id} ref={el => { chapterRefs.current[idx] = el }}>
          <p className="kicker">Chapter {ch.numeral}</p>
          <h2><span className="sr-only">{ch.numeral} — </span>{ch.title}</h2>
          <div className="divider" aria-hidden="true"><i/></div>
          {ch.supportingText && <p className="tagline">{ch.supportingText}</p>}
        </div>
      ))}
      <div className="creator-stage" ref={creatorSection}>
        {CREATOR_CHAPTER.lines.map((line, i) => (
          <p className="creator-line" key={line} ref={el => { creatorLines.current[i] = el }}>
            {line}
          </p>
        ))}
        <div className="creator-signature" ref={creatorSignature}>
          <div className="creator-crest" aria-hidden="true"><span className="creator-diamond"/></div>
          <p className="kicker">{CREATOR_CHAPTER.kicker}</p>
          <h2 className="creator-monogram">{CREATOR_CHAPTER.monogram}</h2>
          <p className="creator-name">{CREATOR_CHAPTER.fullName}</p>
          <p className="creator-role">{CREATOR_CHAPTER.role}</p>
          <div className="divider" aria-hidden="true"><i/></div>
          <p className="creator-closing">{CREATOR_CHAPTER.closingLine}</p>
          <button className="restart-link" onClick={() => navigate(0)} aria-label="Return to the opening of Aethoria">
            {CREATOR_CHAPTER.restartLabel}
          </button>
        </div>
      </div>
      <footer className="stage-footer">
        <button className="discover" ref={cue} onClick={() => navigateChapter(chapters[0])}>
          Scroll to discover<span className="needle" aria-hidden="true"/>
        </button>
        <div className="journey" aria-label="Chapter progress"><span className="track"><span ref={progressBar}/></span><output aria-live="off" ref={progressText}>00%</output></div>
      </footer>
    </section>
    {Lab && meter && panel && <Suspense fallback={null}><Lab media={media} meter={meter} settings={settings}
      prefersReduced={prefersReduced} previewMotion={previewMotion} setPreviewMotion={setPreviewMotion}
      change={patch => setSettings(s => ({ ...s, ...patch }))} close={() => setPanel(false)}/></Suspense>}
  </>
}

