import { useState } from 'react'
import { useCurrentUser } from '../currentUserContext'
import { inputClass, PRIORITY_LABELS } from './styles'

type Unit = 'minutes' | 'hours' | 'days'
const UNIT_SECONDS: Record<Unit, number> = { minutes: 60, hours: 3600, days: 86400 }

/** Number + unit editor for a duration held in seconds (null = none, when `optional`). */
export function DurationInput({
  id,
  seconds,
  onChange,
  optional = false,
}: {
  id: string
  seconds: number | null
  onChange: (seconds: number | null) => void
  optional?: boolean
}) {
  const [unit, setUnit] = useState<Unit>(() =>
    seconds && seconds % 86400 === 0 ? 'days' : seconds && seconds % 3600 === 0 ? 'hours' : seconds ? 'minutes' : 'hours',
  )
  const amount = seconds == null ? '' : String(seconds / UNIT_SECONDS[unit])

  return (
    <div className="flex gap-2">
      <input
        id={id}
        type="number"
        min={1}
        step="any"
        inputMode="decimal"
        placeholder={optional ? 'No limit' : undefined}
        className={`${inputClass} w-28`}
        value={amount}
        onChange={(e) => {
          const n = Number(e.target.value)
          onChange(e.target.value === '' || !(n > 0) ? null : Math.round(n * UNIT_SECONDS[unit]))
        }}
      />
      <select
        aria-label="Duration unit"
        className={`${inputClass} w-32`}
        value={unit}
        onChange={(e) => {
          const next = e.target.value as Unit
          // Keep the number the person typed; reinterpret it in the new unit.
          if (seconds != null) onChange(Math.round((seconds / UNIT_SECONDS[unit]) * UNIT_SECONDS[next]))
          setUnit(next)
        }}
      >
        <option value="minutes">minutes</option>
        <option value="hours">hours</option>
        <option value="days">days</option>
      </select>
    </div>
  )
}

export function PrioritySelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: number
  onChange: (v: number) => void
}) {
  return (
    <select id={id} className={inputClass} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {[1, 2, 3, 4, 5].map((p) => (
        <option key={p} value={p}>
          {p} · {PRIORITY_LABELS[p]}
        </option>
      ))}
    </select>
  )
}

/** Admins can assign to anyone; members only to themselves (shown as plain text). */
export function AssigneeSelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: number | null
  onChange: (id: number) => void
}) {
  const { users, currentUser, isAdmin } = useCurrentUser()
  if (!isAdmin) {
    return (
      <p id={id} className="py-2 text-sm text-slate-700">
        {currentUser?.name} (you)
      </p>
    )
  }
  return (
    <select id={id} className={inputClass} value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
          {u.id === currentUser?.id ? ' (you)' : ''}
        </option>
      ))}
    </select>
  )
}
