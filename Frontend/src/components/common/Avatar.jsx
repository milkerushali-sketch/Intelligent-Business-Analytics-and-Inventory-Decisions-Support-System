import { useState } from 'react'
import { AVATAR_COLORS, AVATAR_STYLES, getInitials } from '../../utils/profile.js'

function Avatar({ profile, className = '' }) {
  const [failedImage, setFailedImage] = useState('')
  const displayName = profile?.displayName || 'Business Owner'
  const avatar = profile?.avatar ?? {}
  const color =
    AVATAR_COLORS.find((option) => option.id === avatar.color) ??
    AVATAR_COLORS[0]
  const style = AVATAR_STYLES.find((option) => option.id === avatar.style)
  const Icon = style?.icon
  const canShowImage =
    avatar.mode === 'image' &&
    avatar.imageDataUrl &&
    avatar.imageDataUrl !== failedImage

  return (
    <span
      aria-label={`${displayName} profile picture`}
      className={`inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold ring-1 ring-inset ${color.surface} ${className}`}
      role="img"
    >
      {canShowImage ? (
        <img
          alt=""
          className="size-full object-cover"
          onError={() => setFailedImage(avatar.imageDataUrl)}
          src={avatar.imageDataUrl}
        />
      ) : avatar.mode === 'symbol' && Icon ? (
        <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
      ) : (
        getInitials(displayName)
      )}
    </span>
  )
}

export default Avatar
