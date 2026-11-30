import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Trash2, X } from 'lucide-react'
import Avatar from '../common/Avatar.jsx'
import Button from '../common/Button.jsx'
import { useProfile } from '../../hooks/useProfile.js'
import {
  AVATAR_COLORS,
  AVATAR_STYLES,
  isProfileImageDataUrl,
  MAX_PROFILE_IMAGE_BYTES,
} from '../../utils/profile.js'

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('The selected image could not be read.'))
    reader.onabort = () => reject(new Error('Reading the selected image was cancelled.'))
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !isProfileImageDataUrl(reader.result)) {
        reject(new Error('The selected image is not a supported image file.'))
        return
      }

      const image = new Image()
      image.onload = () => resolve(reader.result)
      image.onerror = () =>
        reject(new Error('The selected file is not a valid image.'))
      image.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

function ProfileSettingsModal({ onClose }) {
  const { persistenceError, profile, updateProfile } = useProfile()
  const dialogRef = useRef(null)
  const fileInputRef = useRef(null)
  const [displayName, setDisplayName] = useState(profile.displayName)
  const [avatar, setAvatar] = useState({ ...profile.avatar })
  const [formError, setFormError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()

    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])

  const previewProfile = {
    displayName: displayName.trim() || 'Your name',
    avatar,
  }

  async function handleImageChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const extension = file.name.split('.').pop()?.toLowerCase()
    const supportedExtension = ['jpg', 'jpeg', 'png', 'webp'].includes(extension)
    if (!supportedExtension || !ALLOWED_IMAGE_TYPES.has(file.type)) {
      setFormError('Choose a JPG, JPEG, PNG, or WEBP image.')
      setSaved(false)
      return
    }

    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      setFormError('Images must be 2 MB or smaller.')
      setSaved(false)
      return
    }

    try {
      const imageDataUrl = await readImageFile(file)
      setAvatar((current) => ({
        ...current,
        mode: 'image',
        imageDataUrl,
      }))
      setFormError('')
      setSaved(false)
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'The selected image could not be read.',
      )
      setSaved(false)
    }
  }

  function handleSave(event) {
    event.preventDefault()
    const normalizedName = displayName.trim()
    if (!normalizedName) {
      setFormError('Enter a display name before saving.')
      setSaved(false)
      return
    }

    updateProfile({
      displayName: normalizedName.slice(0, 40),
      avatar,
    })
    setFormError('')
    setSaved(true)
  }

  function selectAvatarStyle(option) {
    setAvatar((current) => ({
      ...current,
      mode: option.mode,
      style: option.mode === 'initials' ? 'person' : option.id,
      imageDataUrl: '',
    }))
    setFormError('')
    setSaved(false)
  }

  function selectAvatarColor(color) {
    setAvatar((current) => ({ ...current, color }))
    setSaved(false)
  }

  function removePhoto() {
    setAvatar((current) => ({
      ...current,
      mode: 'initials',
      imageDataUrl: '',
    }))
    setFormError('')
    setSaved(false)
  }

  return (
    <dialog
      aria-labelledby="profile-dialog-title"
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-[560px] overflow-hidden rounded-card border border-border bg-white p-0 text-ink shadow-popover backdrop:bg-slate-950/45"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
      ref={dialogRef}
    >
      <div className="max-h-[90vh] overflow-y-auto">
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div>
            <h2
              className="text-lg font-semibold tracking-tight text-slate-900"
              id="profile-dialog-title"
            >
              Edit profile
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Personalize how you appear in this workspace.
            </p>
          </div>
          <button
            aria-label="Close profile editor"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-control text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>

        <form className="space-y-6 px-5 py-5 sm:px-6" onSubmit={handleSave}>
          <div>
            <label
              className="mb-2 block text-sm font-medium text-slate-700"
              htmlFor="profile-display-name"
            >
              Display name
            </label>
            <input
              autoComplete="nickname"
              autoFocus
              className="h-10 w-full rounded-control border border-border bg-white px-3 text-sm text-ink placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
              id="profile-display-name"
              maxLength={40}
              onChange={(event) => {
                setDisplayName(event.target.value)
                setFormError('')
                setSaved(false)
              }}
              placeholder="Your name"
              value={displayName}
            />
            <p className="mt-1.5 text-xs text-slate-500">
              This name appears in the sidebar and profile menu.
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-control border border-border bg-slate-50 p-3">
            <Avatar className="size-12 text-sm" profile={previewProfile} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-800">
                {displayName.trim() || 'Your name'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Profile preview</p>
            </div>
          </div>

          <section aria-labelledby="profile-picture-title">
            <div className="mb-2">
              <h3
                className="text-sm font-medium text-slate-700"
                id="profile-picture-title"
              >
                Profile picture
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                JPG, JPEG, PNG, or WEBP. Maximum file size: 2 MB.
              </p>
            </div>
            <input
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={handleImageChange}
              ref={fileInputRef}
              type="file"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                icon={ImagePlus}
                onClick={() => fileInputRef.current?.click()}
                type="button"
                variant="secondary"
              >
                {avatar.mode === 'image' ? 'Change photo' : 'Upload photo'}
              </Button>
              {avatar.mode === 'image' && (
                <Button
                  className="text-rose-700 hover:bg-rose-50"
                  icon={Trash2}
                  onClick={removePhoto}
                  type="button"
                  variant="ghost"
                >
                  Remove photo
                </Button>
              )}
            </div>
          </section>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Avatar style
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {AVATAR_STYLES.map((option) => {
                const selected =
                  avatar.mode === option.mode &&
                  (option.mode === 'initials' || avatar.style === option.id)
                const optionProfile = {
                  ...previewProfile,
                  avatar: {
                    ...avatar,
                    mode: option.mode,
                    style: option.mode === 'initials' ? 'person' : option.id,
                    imageDataUrl: '',
                  },
                }

                return (
                  <label
                    className={`flex cursor-pointer items-center gap-2 rounded-control border p-2 transition-colors ${
                      selected
                        ? 'border-brand-300 bg-brand-50'
                        : 'border-border hover:bg-slate-50'
                    }`}
                    key={option.id}
                  >
                    <input
                      checked={selected}
                      className="size-3.5 accent-brand-700"
                      name="avatar-style"
                      onChange={() => selectAvatarStyle(option)}
                      type="radio"
                    />
                    <Avatar className="size-8 text-[10px]" profile={optionProfile} />
                    <span className="text-xs font-medium text-slate-700">
                      {option.label}
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Avatar color
            </legend>
            <div className="flex flex-wrap gap-2">
              {AVATAR_COLORS.map((color) => (
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-control border px-3 py-2 transition-colors ${
                    avatar.color === color.id
                      ? 'border-brand-300 bg-brand-50'
                      : 'border-border hover:bg-slate-50'
                  }`}
                  key={color.id}
                >
                  <input
                    checked={avatar.color === color.id}
                    className="size-3.5 accent-brand-700"
                    name="avatar-color"
                    onChange={() => selectAvatarColor(color.id)}
                    type="radio"
                  />
                  <span
                    aria-hidden="true"
                    className={`size-4 rounded-full ${color.swatch}`}
                  />
                  <span className="text-xs font-medium text-slate-700">
                    {color.label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {formError && (
            <p className="rounded-control border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
              {formError}
            </p>
          )}
          {persistenceError ? (
            <p className="rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
              {persistenceError}
            </p>
          ) : saved ? (
            <p className="text-sm font-medium text-accent-700" role="status">
              Profile updated on this device.
            </p>
          ) : (
            <p className="text-xs leading-5 text-slate-500">
              Profile changes are stored in this browser only. They are not
              sent to a server.
            </p>
          )}

          <footer className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button onClick={onClose} type="button" variant="secondary">
              Cancel
            </Button>
            <Button type="submit">Save changes</Button>
          </footer>
        </form>
      </div>
    </dialog>
  )
}

export default ProfileSettingsModal
