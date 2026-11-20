import { useEffect, useState } from 'react'
import { fetchAvatar } from '../api/users'

type Props = {
  avatarUrl?: string | null
  cacheKey: string
  initials: string
  alt: string
  className: string
}

export default function UserAvatar({ avatarUrl, cacheKey, initials, alt, className }: Props) {
  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [imageFailed, setImageFailed] = useState(false)

  useEffect(() => {
    setImageSrc(null)
    setImageFailed(false)
    if (!avatarUrl) return
    const token = localStorage.getItem('access_token')
    if (!token) return
    const controller = new AbortController()
    let objectUrl: string | null = null
    fetchAvatar(avatarUrl, token, controller.signal).then((blob) => {
      if (controller.signal.aborted) return
      if (!blob.type.startsWith('image/')) throw new Error('Invalid avatar response')
      objectUrl = URL.createObjectURL(blob)
      setImageSrc(objectUrl)
    }).catch(() => {
      if (!controller.signal.aborted) setImageFailed(true)
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [avatarUrl, cacheKey])

  if (imageSrc && !imageFailed) {
    return <img className={className} src={imageSrc} alt={alt} onError={() => { URL.revokeObjectURL(imageSrc); setImageSrc(null); setImageFailed(true) }} />
  }
  return <span className={className} role="img" aria-label={alt}>{initials}</span>
}
