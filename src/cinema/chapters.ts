export type TransitionKind = 'cut' | 'mist' | 'shadow' | 'dust' | 'veil'
export type QualityMode = 'auto' | 'performance' | 'cinematic'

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
  focalPoint?: {
    desktop?: [number, number]
    portrait?: [number, number]
  }
  defaultFrameCount: number
  cinematicFrameCount: number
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

export interface NarrativeBeat {
  sceneIndex: number
  text: string
  enterAt: number
  holdAt: number
  exitStart: number
  exitEnd: number
  variant: 'story' | 'transition'
}

export interface ChapterConfig {
  id: string
  numeral: string
  title: string
  supportingText?: string
  overlay?: ChapterTitleOverlay
  narrative?: NarrativeBeat[]
  navEpilogueProgress?: number
}

export interface CreatorChapterConfig {
  chapterIndex: number
  scrollWeight: number
  lines: string[]
}

export const PRODUCTION_FRAME_COUNT = 60
export const CINEMATIC_FRAME_COUNT = 150
export const DEFAULT_VIEWPORTS_PER_UNIT = 4

export const CHAPTERS: ChapterConfig[] = [
  {
    id: 'chapter-1',
    numeral: 'I',
    title: 'Beyond the Clouds',
    overlay: { sceneIndex: 0, enterAt: 0.60, holdAt: 0.735, exitStart: 0.84, exitEnd: 0.975, navAt: 0.75 },
    narrative: [
      { sceneIndex: 1, text: 'Beyond the reach of maps, a forgotten world awaits.', enterAt: 0.14, holdAt: 0.28, exitStart: 0.56, exitEnd: 0.70, variant: 'story' },
      { sceneIndex: 1, text: 'Yet every legend begins somewhere.', enterAt: 0.74, holdAt: 0.84, exitStart: 0.92, exitEnd: 0.99, variant: 'transition' },
    ],
  },
  {
    id: 'chapter-2',
    numeral: 'II',
    title: 'Within the Kingdom',
    supportingText: 'Beyond its walls, a world awaits.',
    overlay: { sceneIndex: 2, enterAt: 0.13, holdAt: 0.265, exitStart: 0.44, exitEnd: 0.56, navAt: 0.28 },
    narrative: [
      { sceneIndex: 2, text: 'Through ancient gates, a civilization carved its dreams into stone.', enterAt: 0.58, holdAt: 0.68, exitStart: 0.80, exitEnd: 0.88, variant: 'story' },
      { sceneIndex: 2, text: 'And at its heart stood a symbol of power.', enterAt: 0.88, holdAt: 0.93, exitStart: 0.96, exitEnd: 1.00, variant: 'transition' },
    ],
  },
  {
    id: 'chapter-3',
    numeral: 'III',
    title: 'The Royal Palace',
    supportingText: 'At the heart of the empire.',
    overlay: { sceneIndex: 3, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
    narrative: [
      { sceneIndex: 4, text: 'Here, ambition became architecture, and power became legacy.', enterAt: 0.16, holdAt: 0.30, exitStart: 0.56, exitEnd: 0.70, variant: 'story' },
      { sceneIndex: 4, text: 'But even the greatest empires cannot command time.', enterAt: 0.74, holdAt: 0.84, exitStart: 0.92, exitEnd: 0.99, variant: 'transition' },
    ],
  },
  {
    id: 'chapter-4',
    numeral: 'IV',
    title: 'The Forgotten Sands',
    supportingText: 'Even the greatest empires become dust.',
    overlay: { sceneIndex: 5, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
    narrative: [
      { sceneIndex: 6, text: 'What once stood eternal now whispers beneath the sands.', enterAt: 0.16, holdAt: 0.30, exitStart: 0.56, exitEnd: 0.70, variant: 'story' },
      { sceneIndex: 6, text: 'Yet beyond the ruins, life finds another beginning.', enterAt: 0.74, holdAt: 0.84, exitStart: 0.92, exitEnd: 0.99, variant: 'transition' },
    ],
  },
  {
    id: 'chapter-5',
    numeral: 'V',
    title: 'The Eternal Waters',
    supportingText: 'Beyond the sands, life endures.',
    overlay: { sceneIndex: 7, enterAt: 0.18, holdAt: 0.30, exitStart: 0.50, exitEnd: 0.65, navAt: 0.33 },
    narrative: [
      { sceneIndex: 8, text: 'Where the world grows quiet, beauty remains untouched by time.', enterAt: 0.16, holdAt: 0.30, exitStart: 0.56, exitEnd: 0.70, variant: 'story' },
      { sceneIndex: 8, text: 'And beyond every horizon lies the imagination that created it.', enterAt: 0.74, holdAt: 0.86, exitStart: 0.94, exitEnd: 1.00, variant: 'transition' },
    ],
  },
  {
    id: 'chapter-6',
    numeral: 'VI',
    title: 'The Creator',
    navEpilogueProgress: 0.62,
  },
]

export const CREATOR_CHAPTER: CreatorChapterConfig = {
  chapterIndex: 5,
  scrollWeight: 1.75,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.48] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
    scrollWeight: 1,
  },
  {
    id: 'approach',
    chapterId: 'chapter-1',
    chapterIndex: 0,
    label: '02 · Approach',
    videoUrl: '/assets/chapter1/videos/02-approach.mp4',
    posterPath: 'assets-source/chapter1/images/02-kingdom-aerial.png',
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.52, 0.45] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.44] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.46] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.52] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.48] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.52] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.5, 0.48] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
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
    focalPoint: { desktop: [0.5, 0.5], portrait: [0.60, 0.48] },
    defaultFrameCount: PRODUCTION_FRAME_COUNT,
    cinematicFrameCount: CINEMATIC_FRAME_COUNT,
    scrollWeight: 1.25,
    endHoldRatio: 0.20,
    transitionIn: { kind: 'veil', halfWidthSeconds: 0.22, peakOpacity: 0.72 },
  },
]

export const DEFAULT_JOURNEY_DISTANCE =
  (SCENES.reduce((sum, s) => sum + s.scrollWeight, 0) + CREATOR_CHAPTER.scrollWeight) * DEFAULT_VIEWPORTS_PER_UNIT
