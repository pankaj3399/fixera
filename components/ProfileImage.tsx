'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A user's profile picture with the letter/icon fallback (FT4-4.2).
 *
 * Every place that shows someone's uploaded picture renders through this:
 * when there is no picture, or the browser cannot load it (an expired or
 * unsigned private-bucket URL, a deleted object, offline), the fallback is
 * shown instead of a broken-image icon. The failure is remembered per URL, so
 * a new picture (new URL) is tried again.
 */
export function shouldShowProfileImage(src: string | null | undefined, failedSrc: string | null): src is string {
  return typeof src === 'string' && src.trim() !== '' && src !== failedSrc
}

export default function ProfileImage({
  src,
  fallback,
  alt = '',
  className,
}: {
  src?: string | null
  fallback: ReactNode
  alt?: string
  className?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const imgRef = useRef<HTMLImageElement>(null)

  // An image that already failed before hydration attached onError.
  useEffect(() => {
    const img = imgRef.current
    if (img && src && img.complete && img.naturalWidth === 0) setFailedSrc(src)
  }, [src])

  if (!shouldShowProfileImage(src, failedSrc)) return <>{fallback}</>
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      className={className}
      onError={() => setFailedSrc(src)}
    />
  )
}
