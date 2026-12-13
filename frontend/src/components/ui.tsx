import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { EventStatus } from '../api'
import { PRIORITY_LABELS } from './styles'

type Variant = 'primary' | 'secondary' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-teal-700 text-white hover:bg-teal-800 disabled:bg-teal-700/50',
  secondary:
    'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
}

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={
        'inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm ' +
        'font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ' +
        `focus-visible:outline-teal-600 disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`
      }
      {...props}
    />
  )
}

/** A pill-shaped on/off toggle, used for filter lists. */
export function Chip({
  pressed,
  className = '',
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${
        pressed
          ? 'border-teal-700 bg-teal-700 text-white'
          : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
      } ${className}`}
      {...props}
    />
  )
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string
  htmlFor?: string
  error?: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  )
}

const STATUS_STYLES: Record<EventStatus, string> = {
  scheduled: 'bg-slate-100 text-slate-700 ring-slate-300',
  active: 'bg-teal-50 text-teal-800 ring-teal-600/30',
  late: 'bg-red-50 text-red-700 ring-red-600/30',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/30',
  ignored: 'bg-slate-50 text-slate-500 ring-slate-300',
  backlogged: 'bg-amber-50 text-amber-800 ring-amber-600/30',
}

export function StatusBadge({ status }: { status: EventStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  )
}

const PRIORITY_STYLES: Record<number, string> = {
  1: 'text-red-700',
  2: 'text-orange-700',
  3: 'text-slate-600',
  4: 'text-slate-500',
  5: 'text-slate-400',
}

export function PriorityBadge({ priority }: { priority: number }) {
  return (
    <span className={`text-xs font-medium ${PRIORITY_STYLES[priority] ?? 'text-slate-600'}`}>
      P{priority} · {PRIORITY_LABELS[priority] ?? 'Priority'}
    </span>
  )
}
