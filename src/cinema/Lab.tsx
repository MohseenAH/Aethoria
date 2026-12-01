import { useEffect, useState } from 'react'
import type { ChapterMedia, Settings } from './media'
import type { Meter } from './metrics'
import './Lab.css'

interface Props {
  settings: Settings
  media: ChapterMedia[]
  meter: Meter
  change: (value: Partial<Settings>) => void
  close: () => void
  prefersReduced: boolean
  previewMotion: boolean
  setPreviewMotion: (value: boolean) => void
}
const mib = (n: number) => (n / 1048576).toFixed(2) + ' MiB'

export default function Lab({ settings, media, meter, change, close, prefersReduced, previewMotion, setPreviewMotion }: Props) {
  const [reading, setReading] = useState(meter.reading)
  useEffect(() => {
    const update = () => setReading(meter.reading)
    meter.listeners.add(update)
    return () => { meter.listeners.delete(update) }
  }, [meter])
  const d = reading?.delivery
  const native = settings.mode === 'video'
  const scene = d?.scene ?? 0
  const current = media[scene]
  const payload = native ? current.video.sizeBytes : current.sequences.find(s => s.frameCount === settings.sceneModes[scene])!.sizeBytes
  const row = (title: string, value: string | number) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>
  return <aside className="lab" aria-label="Performance laboratory">
    <header><h2>Performance laboratory</h2><button onClick={close} aria-label="Close performance panel">×</button></header>
    <label>Renderer<select value={native ? 'video' : settings.sceneModes[scene]} onChange={e => change({ mode: e.target.value === 'video' ? 'video' : Number(e.target.value), sceneModes: settings.sceneModes.map((n, i) => i === scene && e.target.value !== 'video' ? Number(e.target.value) : n) })}>
      {current.sequences.filter((s, i, arr) => arr.findIndex(x => x.frameCount === s.frameCount) === i).map(s => (
        <option value={s.frameCount} key={s.frameCount}>Canvas · {s.frameCount} frames</option>
      ))}
      <option value="video">Native MP4</option>
    </select></label>
    {prefersReduced && <label className="check"><input type="checkbox" checked={previewMotion}
      onChange={e => setPreviewMotion(e.target.checked)}/>Preview motion for this session</label>}
    <label>Smoothing <output>{settings.smoothing.toFixed(2)} s</output><input type="range" min="0" max="1" step=".05" value={settings.smoothing} onChange={e => change({ smoothing: +e.target.value })}/></label>
    <label>Scroll distance <output>{settings.distance} viewports</output><input type="range" min="1" max={Math.max(48, Math.ceil(media.length * 6))} step=".5" value={settings.distance} onChange={e => change({ distance: +e.target.value })}/></label>
    <label>Canvas DPR cap <output>{settings.dpr}×</output><input disabled={native} type="range" min=".5" max="2" step=".25" value={settings.dpr} onChange={e => change({ dpr: +e.target.value })}/></label>
    <label className="check"><input disabled={native} type="checkbox" checked={settings.blend} onChange={e => change({ blend: e.target.checked })}/>Adjacent-frame blending</label>
    <label className="check"><input type="checkbox" checked={settings.atmosphere} onChange={e => change({ atmosphere: e.target.checked })}/>Atmospheric overlays</label>
    <dl>
      {row('Active scene', current.config.label)}
      {row('Displayed scene', d?.shownScene == null ? '—' : d.shownScene + 1)}
      {row('Pending image requests', d?.pending ?? '—')}
      {row('Scroll progress', ((reading?.progress ?? 0) * 100).toFixed(1) + '%')}
      {row('Animation clock', reading ? reading.fps.toFixed(1) + ' fps' : '—')}
      {row('Clock interval · avg / p95', reading ? reading.mean.toFixed(1) + ' / ' + reading.p95.toFixed(1) + ' ms' : '—')}
      {row('Intervals > 33.3 ms', reading ? reading.long + ' / ' + reading.count : '—')}
      {row('Source changes · last 1 s', reading?.updates ?? '—')}
      {row('Source frame · target / shown', (d?.requested ?? '—') + ' / ' + (d?.displayed ?? '—'))}
      {row('Time · target / shown', (d?.targetTime.toFixed(3) ?? '—') + ' / ' + (d?.shownTime?.toFixed(3) ?? '—') + ' s')}
      {native && row('Last seek → seeked', d?.seekMs != null ? d.seekMs.toFixed(1) + ' ms' : '—')}
      {row('Unique loaded / decoded', native ? 'Browser managed' : (d?.loaded ?? 0) + ' / ' + (d?.cached ?? 0))}
      {row('Decoded RGBA · estimate', native ? 'Unavailable' : mib(d?.decodedBytes ?? 0))}
      {row('Observed transfer', reading?.transfer != null ? mib(reading.transfer) : 'Awaiting timing')}
      {row('Full asset · manifest', mib(payload))}
      {row('Delivery', d?.status ?? 'Starting')}
    </dl>
  </aside>
}
