import { cachedClientRequest } from '@/lib/clientRequestCache'

/** Ids served by the backend `GET /api/tutorial-videos` (fixera-server src/constants/tutorialVideos.ts). */
export type TutorialVideoId = 'onboardingIntro' | 'projectStep1' | 'projectStep2' | 'projectStep3'

export type TutorialVideo = { videoUrl: string; posterUrl: string | null }
export type TutorialVideoMap = Partial<Record<TutorialVideoId, TutorialVideo | null>>

const CACHE_KEY = 'tutorial-videos'
/** The backend presigns for 24h and caches for 6h; 1h here keeps URLs fresh on long sessions. */
const CACHE_TTL_MS = 60 * 60 * 1000

const isVideo = (value: unknown): value is TutorialVideo => {
  const v = value as TutorialVideo | null
  return !!v && typeof v.videoUrl === 'string' && v.videoUrl.length > 0
    && (v.posterUrl === null || v.posterUrl === undefined || typeof v.posterUrl === 'string')
}

/**
 * One shared request for every card on the page. Never rejects: an outage or a
 * malformed body resolves to an empty map, so the cards simply stay hidden.
 */
export function loadTutorialVideos(): Promise<TutorialVideoMap> {
  return cachedClientRequest<TutorialVideoMap>(CACHE_KEY, async () => {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/tutorial-videos`)
      if (!res.ok) return {}
      const json = await res.json()
      const videos = json?.videos
      if (!videos || typeof videos !== 'object') return {}
      const result: TutorialVideoMap = {}
      for (const [id, value] of Object.entries(videos)) {
        result[id as TutorialVideoId] = isVideo(value)
          ? { videoUrl: value.videoUrl, posterUrl: value.posterUrl ?? null }
          : null
      }
      return result
    } catch {
      return {}
    }
  }, CACHE_TTL_MS)
}

export const tutorialVideoHiddenKey = (id: TutorialVideoId) => `fixera-tutorial-video-hidden:${id}`
