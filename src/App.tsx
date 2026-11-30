import { useEffect, useState } from 'react'
import CinematicStage from './cinema/CinematicStage'
import { CHAPTERS, DEFAULT_JOURNEY_DISTANCE, SCENES } from './cinema/chapters'
import { loadJourney } from './cinema/media'
import type { ChapterMedia } from './cinema/media'
import './App.css'

export default function App() {
  const [media, setMedia] = useState<ChapterMedia[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    loadJourney(SCENES, controller.signal)
      .then(value => { if (!controller.signal.aborted) setMedia(value) })
      .catch(err => {
        if (!controller.signal.aborted && err?.name !== 'AbortError') setError(true)
      })
    return () => controller.abort()
  }, [attempt])
  return <main>{media
    ? <CinematicStage media={media} chapters={CHAPTERS} defaultDistance={DEFAULT_JOURNEY_DISTANCE} opening={<>
      <div className="horizon-mark" aria-hidden="true"><span className="compass"><i/></span></div>
      <p className="kicker">A world beyond imagination</p>
      <h1>AETHORIA</h1>
      <div className="divider" aria-hidden="true"><i/></div>
      <p className="tagline">Beyond the known world.</p>
    </>}/>
    : <div className="loading" role="status">{error
      ? <><p>The opening could not load.</p><button onClick={() => { setError(false); setAttempt(n => n + 1) }}>Try again</button></>
      : 'AETHORIA'}</div>}</main>
}
