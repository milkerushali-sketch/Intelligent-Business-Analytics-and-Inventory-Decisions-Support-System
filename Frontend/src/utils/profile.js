import { BriefcaseBusiness, Store, UserRound } from 'lucide-react'

export const PROFILE_STORAGE_KEY = 'business-analytics-profile-v1'
export const MAX_PROFILE_IMAGE_BYTES = 2 * 1024 * 1024

const MAX_PROFILE_IMAGE_DATA_URL_LENGTH =
  Math.ceil((MAX_PROFILE_IMAGE_BYTES * 4) / 3) + 128

export const AVATAR_COLORS = [
  {
    id: 'blue',
    label: 'Blue',
    swatch: 'bg-brand-600',
    surface: 'bg-brand-100 text-brand-800 ring-brand-200',
  },
  {
    id: 'teal',
    label: 'Teal',
    swatch: 'bg-accent-500',
    surface: 'bg-accent-100 text-accent-700 ring-accent-200',
  },
  {
    id: 'slate',
    label: 'Slate',
    swatch: 'bg-slate-600',
    surface: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: 'bg-violet-600',
    surface: 'bg-violet-100 text-violet-800 ring-violet-200',
  },
]

export const AVATAR_STYLES = [
  { id: 'initials', label: 'Initials', mode: 'initials' },
  {
    id: 'person',
    label: 'Person',
    mode: 'symbol',
    icon: UserRound,
  },
  {
    id: 'business',
    label: 'Business',
    mode: 'symbol',
    icon: BriefcaseBusiness,
  },
  {
    id: 'store',
    label: 'Store',
    mode: 'symbol',
    icon: Store,
  },
]

const DEFAULT_PROFILE = {
  displayName: 'Business Owner',
  avatar: {
    mode: 'initials',
    color: 'blue',
    style: 'person',
    imageDataUrl: '',
  },
}

export const isProfileImageDataUrl = (value) =>
  typeof value === 'string' &&
  value.length <= MAX_PROFILE_IMAGE_DATA_URL_LENGTH &&
  /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)

export function getInitials(displayName) {
  const words =
    typeof displayName === 'string'
      ? displayName.trim().split(/\s+/).filter(Boolean)
      : []

  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()

  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
}

export function normalizeProfile(value) {
  const source = value && typeof value === 'object' ? value : {}
  const sourceAvatar =
    source.avatar && typeof source.avatar === 'object' ? source.avatar : {}
  const displayName =
    typeof source.displayName === 'string' && source.displayName.trim()
      ? source.displayName.trim().slice(0, 40)
      : DEFAULT_PROFILE.displayName
  const color = AVATAR_COLORS.some((option) => option.id === sourceAvatar.color)
    ? sourceAvatar.color
    : DEFAULT_PROFILE.avatar.color
  const style = AVATAR_STYLES.some((option) => option.id === sourceAvatar.style)
    ? sourceAvatar.style
    : DEFAULT_PROFILE.avatar.style
  const imageDataUrl = isProfileImageDataUrl(sourceAvatar.imageDataUrl)
    ? sourceAvatar.imageDataUrl
    : ''
  const mode = ['initials', 'symbol', 'image'].includes(sourceAvatar.mode)
    ? sourceAvatar.mode
    : DEFAULT_PROFILE.avatar.mode

  return {
    displayName,
    avatar: {
      mode: mode === 'image' && !imageDataUrl ? 'initials' : mode,
      color,
      style,
      imageDataUrl,
    },
  }
}

export function createDefaultProfile() {
  return {
    displayName: DEFAULT_PROFILE.displayName,
    avatar: { ...DEFAULT_PROFILE.avatar },
  }
}
