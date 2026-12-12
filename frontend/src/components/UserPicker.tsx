import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, ApiError, type UserRole } from '../api'
import { useCurrentUser } from '../currentUserContext'
import { inputClass } from './styles'
import { Button, Field } from './ui'

function NewUserForm({
  defaultRole,
  allowRoleChoice,
  submitLabel,
  onDone,
  onCancel,
}: {
  defaultRole: UserRole
  allowRoleChoice: boolean
  submitLabel: string
  onDone: (id: number) => void
  onCancel?: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [role, setRole] = useState<UserRole>(defaultRole)
  const create = useMutation({
    mutationFn: api.createUser,
    onSuccess: async (user) => {
      await queryClient.invalidateQueries({ queryKey: ['users'] })
      onDone(user.id)
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) create.mutate({ name: name.trim(), role })
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="min-w-40 flex-1">
        <Field label="Name" htmlFor="new-user-name">
          <input
            id="new-user-name"
            className={inputClass}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      </div>
      {allowRoleChoice && (
        <Field label="Role" htmlFor="new-user-role">
          <select
            id="new-user-role"
            className={inputClass}
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
      )}
      <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>
        {submitLabel}
      </Button>
      {onCancel && (
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
      {create.error && (
        <p className="w-full text-sm text-red-600">
          {create.error instanceof ApiError ? create.error.message : 'Could not create user'}
        </p>
      )}
    </form>
  )
}

/** First-run screen when the database has no users yet. */
export function FirstUserSetup() {
  const { setCurrentUserId } = useCurrentUser()
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">Welcome to Huose</h1>
      <p className="mt-1 mb-5 text-sm text-slate-600">
        Create the first user to get started. They'll be an admin, so they can add other people
        and assign tasks to them.
      </p>
      <NewUserForm defaultRole="admin" allowRoleChoice={false} submitLabel="Create" onDone={setCurrentUserId} />
    </div>
  )
}

/** Header control: who the page is acting as (stand-in for login), plus "Add user" for admins. */
export function UserPicker() {
  const { users, currentUser, isAdmin, setCurrentUserId } = useCurrentUser()
  const [adding, setAdding] = useState(false)
  if (!currentUser) return null

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="acting-as" className="text-sm text-slate-500">
        Acting as
      </label>
      <select
        id="acting-as"
        className="rounded-md border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-sm font-medium text-slate-800"
        value={currentUser.id}
        onChange={(e) => setCurrentUserId(Number(e.target.value))}
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
            {u.role === 'admin' ? ' · admin' : ''}
          </option>
        ))}
      </select>
      {isAdmin && (
        <Button variant="ghost" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          + Add user
        </Button>
      )}
      {adding && (
        <div className="absolute top-full right-4 z-10 mt-2 w-[26rem] rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
          <NewUserForm
            defaultRole="member"
            allowRoleChoice
            submitLabel="Add"
            onDone={() => setAdding(false)}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}
    </div>
  )
}
