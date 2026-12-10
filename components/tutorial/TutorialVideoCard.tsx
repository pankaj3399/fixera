'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronUp, PlayCircle } from 'lucide-react'
import {
  loadTutorialVideos,
  TUTORIAL_CAPTION_LOCALES,
  tutorialCaptionPath,
  tutorialVideoHiddenKey,
  type TutorialVideo,
  type TutorialVideoId,
} from '@/lib/tutorialVideos'

const readHidden = (id: TutorialVideoId): boolean => {
  try {
    return window.localStorage.getItem(tutorialVideoHiddenKey(id)) === '1'
  } catch {
    return false
  }
}

const writeHidden = (id: TutorialVideoId, hidden: boolean) => {
  try {
    if (hidden) window.localStorage.setItem(tutorialVideoHiddenKey(id), '1')
    else window.localStorage.removeItem(tutorialVideoHiddenKey(id))
  } catch {
    // Storage blocked (private mode, quota): the toggle still works for this visit.
  }
}

/**
 * Tutorial video at the top of a wizard step. Renders nothing while loading or
 * when the video is not uploaded yet (API returns null). Hiding collapses it to
 * a slim bar and is remembered per video in localStorage. Subtitles come in
 * every app locale; the one matching the page language shows by default.
 */
export default function TutorialVideoCard({ videoId, className = '' }: { videoId: TutorialVideoId; className?: string }) {
  const t = useTranslations('proArea.tutorialVideo')
  const locale = useLocale()
  const [video, setVideo] = useState<TutorialVideo | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let active = true
    setHidden(readHidden(videoId))
    loadTutorialVideos()
      .then((videos) => { if (active) setVideo(videos[videoId] ?? null) })
      .catch(() => { if (active) setVideo(null) })
    return () => { active = false }
  }, [videoId])

  if (!video) return null

  const toggle = (next: boolean) => {
    setHidden(next)
    writeHidden(videoId, next)
  }
  const title = t(`titles.${videoId}`)

  if (hidden) {
    return (
      <button
        type="button"
        onClick={() => toggle(false)}
        className={`flex w-full min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-left text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 ${className}`}
        aria-expanded={false}
        data-testid="tutorial-video-show"
      >
        <PlayCircle className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
        <span className="truncate">{t('show')}</span>
      </button>
    )
  }

  return (
    <section
      className={`w-full min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${className}`}
      aria-label={title}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-gray-900 sm:text-base">
          <PlayCircle className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden="true" />
          <span className="truncate">{title}</span>
        </h3>
        <button
          type="button"
          onClick={() => toggle(true)}
          className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
          aria-expanded={true}
          data-testid="tutorial-video-hide"
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
          {t('hide')}
        </button>
      </div>
      <div className="aspect-video w-full bg-black">
        <video
          key={video.videoUrl}
          className="h-full w-full"
          src={video.videoUrl}
          poster={video.posterUrl ?? undefined}
          controls
          preload="metadata"
          playsInline
        >
          {/* Subtitles in the page language are on by default; the others stay in the player menu. */}
          {TUTORIAL_CAPTION_LOCALES.map((caption) => (
            <track
              key={caption.locale}
              kind="subtitles"
              src={tutorialCaptionPath(videoId, caption.locale)}
              srcLang={caption.locale}
              label={caption.label}
              default={caption.locale === locale}
            />
          ))}
          {t('unsupported')}
        </video>
      </div>
    </section>
  )
}
