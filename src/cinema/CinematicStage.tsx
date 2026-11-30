import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { canvasRenderer } from './canvas'
import { journeyRenderer, combineScenes } from './journey'
import { emptyDelivery } from './media'
import type { ChapterMedia, Renderer, Settings } from './media'
import { Meter } from './metrics'

gsap.registerPlugin(ScrollTrigger)
const Lab = import.meta.env.DEV ? lazy(() => import('./Lab')) : null

interface Props { media: ChapterMedia[]; numeral: string; title: string; opening: ReactNode }

export default function CinematicStage({ media, numeral, title, opening }: Props) {
  const stage = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const secondChapter = useRef<HTMLDivElement>(null)
  const fog = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLSpanElement>(null)
  const chapter = useRef<HTMLDivElement>(null)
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
  const [settings, setSettings] = useState<Settings>(() => {
    const query = import.meta.env.DEV ? new URLSearchParams(location.search).get('renderer') : null
    const selected = media[0].sequences.find(s => s.frameCount === Number(query))
      ?? media[0].sequences.find(s => s.frameCount === 150) ?? media[0].sequences[0]
    return { sceneModes: [selected.frameCount, 150, 150], mode: query === 'video' ? 'video' : selected.frameCount,
      smoothing: 0.25, distance: 12, dpr: 1.5, blend: false, atmosphere: true }
  })
  const [poster] = useState(() => (media[0].sequences.find(s => s.frameCount === settings.mode) ?? media[0].sequences[0]).frames[0].url)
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
    const seq = combineScenes(media, settings.sceneModes)
    meter?.reset(settings.mode === 'video' ? media.map(m => m.video.url) : seq.frames.map(frame => frame.url))
    if (reduced) {
      screen.style.opacity = '0'
      return () => meter?.dispose()
    }
    const engine = settings.mode === 'video' ? journeyRenderer(player, screen, media) : canvasRenderer(screen, seq)
    renderer.current = engine
    return () => {
      renderer.current = null
      engine.dispose()
      meter?.dispose()
    }
  }, [media, settings.mode, settings.sceneModes, meter, reduced])

  useLayoutEffect(() => {
    const element = stage.current!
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
        .to(intro.current, { autoAlpha: 0, y: reduced ? 0 : -36, duration: .10 }, .012)
        .to(cue.current, { autoAlpha: 0, duration: .04 }, .005)
        .fromTo(chapter.current, { autoAlpha: 0, y: reduced ? 0 : 15 }, { autoAlpha: 1, y: 0, duration: .045 }, .20)
        .to(chapter.current, { autoAlpha: 0, y: reduced ? 0 : -12, duration: .045 }, .28)
        .fromTo(secondChapter.current, { autoAlpha: 0, y: reduced ? 0 : 15 }, { autoAlpha: 1, y: 0, duration: .045 }, .71)
        .to(secondChapter.current, { autoAlpha: 0, y: reduced ? 0 : -12, duration: .05 }, .83)
      trigger.current = ScrollTrigger.create({
        trigger: element, pin: element, start: 'top top',
        end: () => '+=' + Math.round(element.clientHeight * live.current.distance),
        anticipatePin: 1,
      })
    }, element)
    const st = trigger.current!
    let playhead = st.progress, previous = performance.now(), label = -1
    const timestamps = media[0].sequences[0].frames
    const firstTime = timestamps[0].timestampSeconds, lastTime = 30 - 1 / 24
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
      renderer.current?.tick(firstTime + playhead * (lastTime - firstTime), now, surface, config)
      const sceneTime = playhead * lastTime
      const scene = Math.min(2, Math.floor(sceneTime / 10))
      element.dataset.scene = String(scene)
      indicator.current!.textContent = scene === 2 ? 'Chapter II' : 'Chapter I'
      const boundary = Math.abs(sceneTime - (20 - 1 / 48))
      fog.current!.style.opacity = reduced ? '0' : String(Math.max(0, 1 - boundary / .22) * .68)
      const percent = Math.round(playhead * 100)
      if (percent !== label) {
        label = percent
        progressText.current!.value = String(label).padStart(2, '0') + '%'
        progressBar.current!.style.transform = 'scaleX(' + playhead + ')'
      }
      meter?.tick(now, renderer.current?.stats ?? staticStats, playhead)
    }
    // GSAP's single requestAnimationFrame ticker drives the scrub, typography and both renderers.
    gsap.ticker.add(tick)
    return () => {
      gsap.ticker.remove(tick)
      resize.disconnect()
      context.revert()
      trigger.current = null
    }
  }, [media, reduced, meter])

  function navigate(progress: number) {
    const st = trigger.current
    if (st) window.scrollTo({ top: st.start + progress * (st.end - st.start), behavior: reduced ? 'instant' : 'smooth' })
  }

  return <>
    <section className="stage" ref={stage} aria-label="Aethoria — Chapters I and II">
      <img className="layer poster" src={poster} alt="" fetchPriority="high"/>
      <canvas className="layer cinematic-canvas" ref={canvas} aria-hidden="true"/>
      <video className="layer cinematic-video" ref={video} muted playsInline preload="none" aria-hidden="true"/>
      <div className="layer shade" aria-hidden="true"/>
      <div className={'layer atmosphere' + (settings.atmosphere ? '' : ' off')} aria-hidden="true"/>
      <div className="layer boundary-fog" ref={fog} aria-hidden="true"/>
      <header className="mast">
        <button className="signature" onClick={() => navigate(0)} aria-label="Aethoria, return to opening">
          <span className="sigil" aria-hidden="true"><i/></span>AETHORIA
        </button>
        <nav className="chapter-nav" aria-label="Chapters"><span ref={indicator}>Chapter I</span><button onClick={() => navigate(0.25)} aria-label="Chapter I">I</button><button onClick={() => navigate(.72)} aria-label="Chapter II">II</button></nav>
      </header>
      <div className="opening" ref={intro}>{opening}</div>
      <div className="chapter-title" ref={chapter}>
        <p className="kicker">Chapter {numeral}</p>
        <h2><span className="sr-only">{numeral} — </span>{title}</h2>
        <div className="divider" aria-hidden="true"><i/></div>
      </div>
      <div className="chapter-title" ref={secondChapter}><p className="kicker">Chapter II</p><h2>Within the Kingdom</h2><div className="divider" aria-hidden="true"><i/></div><p className="tagline">Beyond its walls, a world awaits.</p></div>
      <footer className="stage-footer">
        <button className="discover" ref={cue} onClick={() => navigate(0.25)}>Scroll to discover<span className="needle" aria-hidden="true"/></button>
        <div className="journey" aria-label="Chapter progress"><span className="track"><span ref={progressBar}/></span><output aria-live="off" ref={progressText}>00%</output></div>
      </footer>
    </section>
    {Lab && meter && panel && <Suspense fallback={null}><Lab media={media} meter={meter} settings={settings}
      prefersReduced={prefersReduced} previewMotion={previewMotion} setPreviewMotion={setPreviewMotion}
      change={patch => setSettings(s => ({ ...s, ...patch }))} close={() => setPanel(false)}/></Suspense>}
  </>
}

