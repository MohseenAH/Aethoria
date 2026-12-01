export interface CreatorCapability {
  title: string
  detail: string
}

export interface CreatorProfile {
  monogram: string
  fullName: string
  role: string
  kicker: string
  closingLine: string
  primaryStatement: [string, string]
  supportingStatement: string
  capabilities: CreatorCapability[]
  conversion: {
    heading: string
    supporting: string
    ctaLabel: string
    contactHref: string
  }
  restartLabel: string
}

export const CREATOR_PROFILE: CreatorProfile = {
  monogram: 'MAH',
  fullName: 'Mohseen Ali Hawaldar',
  role: 'Creative Developer · World Builder',
  kicker: 'A world created by',
  closingLine: 'This is only the beginning.',
  primaryStatement: [
    "I don't just build websites.",
    'I build experiences.',
  ],
  supportingStatement:
    'Bringing imagination, cinematic storytelling and creative technology together to create digital experiences people remember.',
  capabilities: [
    { title: 'Immersive Websites', detail: 'Scroll-synchronized Canvas stages with 60 FPS pacing.' },
    { title: 'Cinematic Experiences', detail: 'Atmosphere, pacing, and direction-aware media delivery.' },
    { title: 'Interactive Storytelling', detail: 'Connected narrative arcs that respond to every gesture.' },
    { title: 'Creative Web Development', detail: 'Bespoke frontend engineering with bounded memory.' },
  ],
  conversion: {
    heading: 'Your idea. Our next world.',
    supporting: 'Have something extraordinary in mind?',
    ctaLabel: 'Connect on LinkedIn',
    contactHref: 'https://in.linkedin.com/in/mohseenalihawaldar',
  },
  restartLabel: 'Return to the Clouds',
}
