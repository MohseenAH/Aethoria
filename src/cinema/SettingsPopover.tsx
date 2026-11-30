import type { QualityMode } from './chapters'
import type { MotionPreference } from './quality'

interface Props {
  quality: QualityMode
  motion: MotionPreference
  prefersReduced: boolean
  onQualityChange: (mode: QualityMode) => void
  onMotionChange: (pref: MotionPreference) => void
  onReset: () => void
  onClose: () => void
}

const QUALITY_OPTIONS: { value: QualityMode; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'Recommended' },
  { value: 'performance', label: 'Performance', hint: 'Faster loading' },
  { value: 'cinematic', label: 'Cinematic', hint: 'Refined motion' },
]

export default function SettingsPopover({
  quality,
  motion,
  prefersReduced,
  onQualityChange,
  onMotionChange,
  onReset,
  onClose,
}: Props) {
  const effectiveReduced = motion === 'system' ? prefersReduced : motion === 'reduced'

  return (
    <aside id="visitor-settings" className="visitor-settings" aria-label="Experience settings">
      <header className="settings-header">
        <h2>Experience</h2>
        <button type="button" onClick={onClose} aria-label="Close settings">×</button>
      </header>

      <div className="settings-group" role="radiogroup" aria-label="Visual quality">
        <span className="settings-label">Visual quality</span>
        <div className="settings-options">
          {QUALITY_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={quality === opt.value}
              data-selected={quality === opt.value}
              onClick={() => onQualityChange(opt.value)}
            >
              <strong>{opt.label}</strong>
              <span>{opt.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-group" role="radiogroup" aria-label="Motion">
        <span className="settings-label">Motion</span>
        <div className="settings-options two-col">
          <button
            type="button"
            role="radio"
            aria-checked={!effectiveReduced}
            data-selected={!effectiveReduced}
            onClick={() => onMotionChange('full')}
          >
            <strong>Full motion</strong>
            <span>Cinematic</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={effectiveReduced}
            data-selected={effectiveReduced}
            onClick={() => onMotionChange('reduced')}
          >
            <strong>Reduced</strong>
            <span>Static scenes</span>
          </button>
        </div>
      </div>

      <div className="settings-footer">
        <button type="button" className="settings-reset" onClick={onReset}>
          Reset to defaults
        </button>
      </div>
    </aside>
  )
}
