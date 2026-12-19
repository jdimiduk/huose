import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type ChangeEvent } from 'react'
import { useSearchParams } from 'react-router'
import { api, userImageUrl, type User } from '../api'
import { inputClass } from '../components/styles'
import { Button, Field, StatusBadge } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES, shrinkImage } from '../lib/image'

/** A board column as it will look with this picture, with one example card on top. */
function ColumnPreview({ user }: { user: User }) {
  const image = userImageUrl(user)
  return (
    <div className="flex h-80 w-64 shrink-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
      <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-900">{user.name}</div>
      <div
        role="img"
        aria-label={image ? `${user.name}'s picture` : 'No picture'}
        className="flex-1 bg-cover bg-center"
        style={image ? { backgroundImage: `url("${image}")` } : undefined}
      >
        <div className="border-b border-slate-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-slate-900">Example task</span>
            <StatusBadge status="active" />
          </div>
          <p className="mt-1 text-xs text-slate-500">Cards cover the picture</p>
        </div>
      </div>
    </div>
  )
}

export default function ProfilePage() {
  const { currentUser, users, isAdmin } = useCurrentUser()
  const me = currentUser!
  const [params, setParams] = useSearchParams()
  // Admins can manage anyone's profile (?user=<id>); members only their own.
  const requested = Number(params.get('user'))
  const person = (isAdmin && users.find((u) => u.id === requested)) || me
  const isMe = person.id === me.id

  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ['users'] })

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const image = await shrinkImage(file)
      if (image.size > MAX_IMAGE_BYTES) throw new Error('That picture is too large (the limit is 5 MB).')
      return api.uploadUserImage(person.id, image)
    },
    onSuccess,
  })
  const remove = useMutation({ mutationFn: () => api.deleteUserImage(person.id), onSuccess })
  const busy = upload.isPending || remove.isPending
  const error = problem ?? (upload.error ?? remove.error)?.message ?? null

  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still triggers a change
    if (!file) return
    setProblem(null)
    upload.reset()
    remove.reset()
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setProblem('Choose a PNG, JPEG, WebP or GIF image.')
      return
    }
    upload.mutate(file)
  }

  const confirmRemove = () => {
    const whose = isMe ? 'your' : `${person.name}'s`
    if (window.confirm(`Remove ${whose} picture? The board column goes back to plain white.`)) {
      setProblem(null)
      upload.reset()
      remove.mutate()
    }
  }

  const hasPicture = person.image_version != null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Profile</h1>
        <p className="text-sm text-slate-500">{isMe ? 'How you appear on the board.' : `How ${person.name} appears on the board.`}</p>
      </div>

      {isAdmin && (
        <div className="max-w-xs">
          <Field label="Person" htmlFor="profile-person">
            <select
              id="profile-person"
              className={inputClass}
              value={person.id}
              onChange={(e) => {
                const id = Number(e.target.value)
                setProblem(null)
                upload.reset()
                remove.reset()
                setParams(id === me.id ? {} : { user: String(id) }, { replace: true })
              }}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === me.id ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="font-medium text-slate-900">Board picture</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">
          Optional. It fills {isMe ? 'your' : `${person.name}'s`} column on the Board, showing wherever tasks
          don't cover it, and in full once everything is done. Without one, the column stays white.
        </p>

        <div className="mt-5 flex flex-wrap items-start gap-6">
          <ColumnPreview user={person} />
          <div className="space-y-3">
            {!hasPicture && <p className="text-sm text-slate-500">No picture — the column stays white.</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
                {upload.isPending ? 'Uploading…' : hasPicture ? 'Change picture' : 'Upload picture'}
              </Button>
              {hasPicture && (
                <Button variant="ghost" disabled={busy} onClick={confirmRemove} className="hover:text-red-700">
                  Remove picture
                </Button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(',')}
              aria-label="Picture file"
              className="hidden"
              onChange={choose}
            />
            <p className="text-xs text-slate-500">PNG, JPEG, WebP or GIF. Large pictures are scaled down.</p>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
