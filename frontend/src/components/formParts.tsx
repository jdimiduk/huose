// Pieces shared by the event and schedule forms.
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Common } from '../lib/formHooks'
import { AssigneeSelect, PrioritySelect } from './fields'
import { inputClass } from './styles'
import { Field } from './ui'

export function CommonFields({
  prefix,
  value,
  onChange,
  errors,
}: {
  prefix: string
  value: Common
  onChange: (v: Common) => void
  errors: Record<string, string>
}) {
  const set = <K extends keyof Common>(k: K, v: Common[K]) => onChange({ ...value, [k]: v })
  return (
    <>
      <Field label="Name" htmlFor={`${prefix}-name`} error={errors.name}>
        <input
          id={`${prefix}-name`}
          className={inputClass}
          value={value.name}
          required
          maxLength={200}
          placeholder="e.g. Take out the recycling"
          onChange={(e) => set('name', e.target.value)}
        />
      </Field>
      <Field label="Description" htmlFor={`${prefix}-description`} hint="Optional">
        <textarea
          id={`${prefix}-description`}
          className={inputClass}
          rows={2}
          value={value.description}
          onChange={(e) => set('description', e.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Priority" htmlFor={`${prefix}-priority`} error={errors.priority}>
          <PrioritySelect id={`${prefix}-priority`} value={value.priority} onChange={(v) => set('priority', v)} />
        </Field>
        <Field label="Assigned to" htmlFor={`${prefix}-assignee`} error={errors.assignee_id}>
          <AssigneeSelect id={`${prefix}-assignee`} value={value.assigneeId} onChange={(v) => set('assigneeId', v)} />
        </Field>
      </div>
    </>
  )
}

export function SuccessBanner({
  children,
  onDismiss,
  to = '/',
  linkLabel = 'View tasks',
}: {
  children: ReactNode
  onDismiss: () => void
  to?: string
  linkLabel?: string
}) {
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-600/20">
      <span>{children}</span>
      <span className="flex gap-3">
        <Link to={to} className="font-medium underline">
          {linkLabel}
        </Link>
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-emerald-700">
          ✕
        </button>
      </span>
    </div>
  )
}
