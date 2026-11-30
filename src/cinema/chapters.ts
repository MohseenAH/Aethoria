export type TransitionKind = 'cut' | 'mist' | 'shadow' | 'dust' | 'veil'

export interface SceneTransition {
  kind: TransitionKind
  halfWidthSeconds: number
  peakOpacity: number
}

export interface SceneConfig {
  id: string
  chapterId: string
  chapterIndex: number
  label: string
  videoUrl: string
  posterPath?: string
  defaultFrameCount: number
  scrollWeight: number
  endHoldRatio?: number
  transitionIn?: SceneTransition
}

export interface ChapterTitleOverlay {
  sceneIndex: number
  enterAt: number
  holdAt: number
  exitStart: number
  exitEnd: number
  navAt: number
}

export interface ChapterConfig {
  id: string
  numeral: string
  title: string
  supportingText?: string
  overlay?: ChapterTitleOverlay
  navEpilogueProgress?: number
}

export interface CreatorConfig {
  chapterIndex: number
  scrollWeight: number
  kicker: string
  monogram: string
  fullName: string
  role: string
  closingLine: string
  restartLabel: string
  lines: string[]
}

export const PRODUCTION_FRAME_COUNT = 60
export const DEFAULT_VIEWPORTS_PER_UNIT = 4

export const CHAPTERS: ChapterConfig[] = [
  {
    id: 'chapter-1',
    numeral: 'I',
    title: 'Beyond the Clouds',
    overlay: { sceneIndex: 0, enterAt: 0.60, holdAt: 0.735, exitStart: 0.84, exitEnd: 0.975, navAt: 0.75 },
  },
  {
    id: 'chapter-2',
    numeral: 'II',
    title: 'Within the Kingdom',
    supportingText: 'Beyond its walls, a world awaits.',
    overlay: { sceneIndex: 2, enterAt: 0.13, holdAt: 0.265, exitStart: 0.49, exitEnd: 0.64, navAt: 0.28 },
  },
  {
    id: 'chapter-3',
    numeral: 'III',
    title: 'The Royal Palace',
    supportingText: 'At the heart of the empire.',
    overlay: { sceneIndex: 3, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
  },
  {
    id: 'chapter-4',
    numeral: 'IV',
    title: 'The Forgotten Sands',
    supportingText: 'Even the greatest empires become dust.',
    overlay: { sceneIndex: 5, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
  },
  {
    id: 'chapter-5',
    numeral: 'V',
    title: 'The Eternal Waters',
    supportingText: 'Beyond the sands, life endures.',
    overlay: { sceneIndex: 7, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
  },
  {
    id: 'chapter-6',
    numeral: 'VI',
    title: 'The Creator',
    navEpilogueProgress: 0.86,
  },
]

export const CREATOR_CHAPTER: CreatorConfig = {
  chapterIndex: 5,
  scrollWeight: 1.25,
  kicker: 'A world created by',
  monogram: 'MAH',
  fullName: 'Mohseen Ali Hawaldar',
  role: 'Creative Developer · World Builder',
  closingLine: 'This is only the beginning.',
  restartLabel: 'Return to the Clouds',
  lines: [
    'Every world begins with imagination.',
    'What you witnessed was once only a thought.',
    'And every world has a creator.',
  ],
}

export const SCENES: SceneConfig[] = [
  {
    id: 'reveal',
    chapterId: 'chapter-1',
    chapterIndex: 0,
    label: '01 · Reveal',
    videoUrl: '/assets/chapter1/videos/01-reveal.mp4',
    posterPath: 'assets-source/chapter1/images/01-clouds.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
  },
  {
    id: 'approach',
    chapterId: 'chapter-1',
    chapterIndex: 0,
    label: '02 · Approach',
    videoUrl: '/assets/chapter1/videos/02-approach.mp4',
    posterPath: 'assets-source/chapter1/images/02-kingdom-aerial.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'cut', halfWidthSeconds: 0, peakOpacity: 0 },
  },
  {
    id: 'interior',
    chapterId: 'chapter-2',
    chapterIndex: 1,
    label: '03 · Interior',
    videoUrl: '/assets/chapter2/videos/03-interior.mp4',
    posterPath: 'assets-source/chapter2/images/01-gate-interior.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'mist', halfWidthSeconds: 0.22, peakOpacity: 0.68 },
  },
  {
    id: 'palace-approach',
    chapterId: 'chapter-3',
    chapterIndex: 2,
    label: '04 · Palace Approach',
    videoUrl: '/assets/chapter3/videos/01-palace-approach.mp4',
    posterPath: 'public/assets/chapter3/images/01-palace-master.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'mist', halfWidthSeconds: 0.28, peakOpacity: 0.78 },
  },
  {
    id: 'throne-approach',
    chapterId: 'chapter-3',
    chapterIndex: 2,
    label: '05 · Throne Hall',
    videoUrl: '/assets/chapter3/videos/02-throne-approach.mp4',
    posterPath: 'public/assets/chapter3/images/03-throne-hall-master.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'shadow', halfWidthSeconds: 0.26, peakOpacity: 0.88 },
  },
  {
    id: 'desert-journey',
    chapterId: 'chapter-4',
    chapterIndex: 3,
    label: '06 · Desert Journey',
    videoUrl: '/assets/chapter4/videos/01-desert-journey.mp4',
    posterPath: 'public/assets/chapter4/images/01-desert-master.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'dust', halfWidthSeconds: 0.32, peakOpacity: 0.86 },
  },
  {
    id: 'desert-relic-approach',
    chapterId: 'chapter-4',
    chapterIndex: 3,
    label: '07 · Desert Relic',
    videoUrl: '/assets/chapter4/videos/02-desert-relic-approach.mp4',
    posterPath: 'public/assets/chapter4/images/03-desert-sanctuary.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'shadow', halfWidthSeconds: 0.26, peakOpacity: 0.88 },
  },
  {
    id: 'water-journey',
    chapterId: 'chapter-5',
    chapterIndex: 4,
    label: '08 · Water Journey',
    videoUrl: '/assets/chapter5/videos/01-water-journey.mp4',
    posterPath: 'public/assets/chapter5/images/01-water-master.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1,
    transitionIn: { kind: 'mist', halfWidthSeconds: 0.34, peakOpacity: 0.86 },
  },
  {
    id: 'final-horizon',
    chapterId: 'chapter-5',
    chapterIndex: 4,
    label: '09 · Final Horizon',
    videoUrl: '/assets/chapter5/videos/02-final-horizon.mp4',
    posterPath: 'public/assets/chapter5/images/04-final-horizon.png',
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    scrollWeight: 1.25,
    endHoldRatio: 0.20,
    transitionIn: { kind: 'veil', halfWidthSeconds: 0.22, peakOpacity: 0.72 },
  },
]

export const DEFAULT_JOURNEY_DISTANCE =
  (SCENES.reduce((sum, s) => sum + s.scrollWeight, 0) + CREATOR_CHAPTER.scrollWeight) * DEFAULT_VIEWPORTS_PER_UNIT
