import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, ApiError } from '../api'
import { AssigneeSelect, DurationInput, PrioritySelect } from '../components/fields'
import { inputClass } from '../components/styles'
import { Button, Field } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { DEFAULT_RECURRENCE, describe, toCron, WEEKDAYS, type Frequency, type Recurrence } from '../lib/cron'
import { browserTimezone, formatDateTime, localInputToIso } from '../lib/time'

type Tab = 'event' | 'schedule'

function useDebounced<T>(value: T, ms = 400): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

/** Name / description / priority / assignee, shared by both forms. */
interface Common {
  name: string
  description: string
  priority: number
  assigneeId: number | null
}

function CommonFields({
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

function useCommon(): [Common, (v: Common) => void, () => void] {
  const { currentUser } = useCurrentUser()
  const initial = (): Common => ({ name: '', description: '', priority: 3, assigneeId: currentUser?.id ?? null })
  const [common, setCommon] = useState<Common>(initial)
  return [common, setCommon, () => setCommon(initial())]
}

function SuccessBanner({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) {
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-600/20">
      <span>{children}</span>
      <span className="flex gap-3">
        <Link to="/" className="font-medium underline">
          View tasks
        </Link>
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-emerald-700">
          ✕
        </button>
      </span>
    </div>
  )
}

function EventForm() {
  const { currentUser, isAdmin } = useCurrentUser()
  const queryClient = useQueryClient()
  const [common, setCommon, resetCommon] = useCommon()
  const [startsAt, setStartsAt] = useState('')
  const [duration, setDuration] = useState<number | null>(86400)
  const [created, setCreated] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: api.createEvent,
    onSuccess: (e) => {
      setCreated(e.name)
      resetCommon()
      setStartsAt('')
      queryClient.invalidateQueries({ queryKey: ['events'] })
    },
  })
  const errors = create.error instanceof ApiError ? create.error.fieldErrors : {}

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setCreated(null)
    create.mutate({
      name: common.name.trim(),
      description: common.description.trim() || null,
      priority: common.priority,
      starts_at: localInputToIso(startsAt),
      active_duration: duration,
      assignee_id: isAdmin ? common.assigneeId : currentUser!.id,
      created_by_id: currentUser!.id,
    })
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {created && <SuccessBanner onDismiss={() => setCreated(null)}>Created “{created}”.</SuccessBanner>}
      <CommonFields prefix="event" value={common} onChange={setCommon} errors={errors} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts" htmlFor="event-starts" error={errors.starts_at} hint="Leave blank to make it active right away with no deadline.">
          <input
            id="event-starts"
            type="datetime-local"
            className={inputClass}
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
        </Field>
        <Field label="Active for" htmlFor="event-duration" error={errors.active_duration} hint="Becomes late after this. Blank = never late.">
          <DurationInput id="event-duration" seconds={duration} onChange={setDuration} optional />
        </Field>
      </div>
      {create.error && !Object.keys(errors).length && <p className="text-sm text-red-600">{create.error.message}</p>}
      <Button type="submit" variant="primary" disabled={!common.name.trim() || create.isPending}>
        {create.isPending ? 'Creating…' : 'Create event'}
      </Button>
    </form>
  )
}

function RecurrenceEditor({ value, onChange }: { value: Recurrence; onChange: (r: Recurrence) => void }) {
  const set = <K extends keyof Recurrence>(k: K, v: Recurrence[K]) => onChange({ ...value, [k]: v })
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Repeats" htmlFor="sched-frequency">
          <select
            id="sched-frequency"
            className={inputClass}
            value={value.frequency}
            onChange={(e) => {
              const frequency = e.target.value as Frequency
              // Seed the custom field with what the preset currently means.
              onChange({ ...value, frequency, custom: frequency === 'custom' ? toCron(value) : value.custom })
            }}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="custom">Custom (cron)</option>
          </select>
        </Field>
        {value.frequency === 'monthly' && (
          <Field label="Day of month" htmlFor="sched-monthday">
            <input
              id="sched-monthday"
              type="number"
              min={1}
              max={31}
              className={`${inputClass} w-24`}
              value={value.monthDay}
              onChange={(e) => set('monthDay', Math.min(31, Math.max(1, Number(e.target.value) || 1)))}
            />
          </Field>
        )}
        {value.frequency !== 'custom' && (
          <Field label="At" htmlFor="sched-time">
            <input
              id="sched-time"
              type="time"
              className={`${inputClass} w-32`}
              value={value.time}
              onChange={(e) => set('time', e.target.value || '00:00')}
            />
          </Field>
        )}
      </div>
      {value.frequency === 'weekly' && (
        <div role="group" aria-label="Days of week" className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((label, d) => {
            const on = value.weekdays.includes(d)
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => set('weekdays', on ? value.weekdays.filter((x) => x !== d) : [...value.weekdays, d])}
                className={`w-12 rounded-md border py-1.5 text-sm ${
                  on ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
      )}
      {value.frequency === 'custom' && (
        <Field
          label="Cron expression"
          htmlFor="sched-cron"
          hint="minute hour day-of-month month day-of-week, e.g. 30 18 * * 1-5"
        >
          <input
            id="sched-cron"
            className={`${inputClass} font-mono`}
            value={value.custom}
            onChange={(e) => set('custom', e.target.value)}
          />
        </Field>
      )}
    </div>
  )
}

function OccurrencePreview({ cron, timezone }: { cron: string; timezone: string }) {
  const debounced = useDebounced({ cron, timezone })
  const preview = useQuery({
    queryKey: ['schedule-preview', debounced.cron, debounced.timezone],
    queryFn: () => api.previewSchedule(debounced.cron, debounced.timezone),
    enabled: debounced.cron.trim() !== '' && debounced.timezone.trim() !== '',
    retry: false,
  })
  return (
    <div className="text-sm">
      <p className="mb-1 font-medium text-slate-700">Next occurrences</p>
      {preview.error ? (
        <p className="text-red-600">{preview.error.message}</p>
      ) : preview.data ? (
        <ul className="space-y-0.5 text-slate-600">
          {preview.data.occurrences.map((o) => (
            <li key={o}>{formatDateTime(o)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-slate-400">…</p>
      )}
    </div>
  )
}

function ScheduleForm() {
  const { currentUser, isAdmin } = useCurrentUser()
  const queryClient = useQueryClient()
  const [common, setCommon, resetCommon] = useCommon()
  const [recurrence, setRecurrence] = useState<Recurrence>(DEFAULT_RECURRENCE)
  const [timezone, setTimezone] = useState(browserTimezone)
  const [duration, setDuration] = useState<number | null>(86400)
  const [created, setCreated] = useState<string | null>(null)
  const cron = toCron(recurrence)

  const create = useMutation({
    mutationFn: api.createSchedule,
    onSuccess: (s) => {
      setCreated(s.name)
      resetCommon()
      queryClient.invalidateQueries({ queryKey: ['events'] })
    },
  })
  const errors = create.error instanceof ApiError ? create.error.fieldErrors : {}

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setCreated(null)
    create.mutate({
      name: common.name.trim(),
      description: common.description.trim() || null,
      priority: common.priority,
      cron_expression: cron,
      timezone: timezone.trim(),
      active_duration: duration ?? 86400,
      assignee_id: isAdmin ? common.assigneeId : currentUser!.id,
      created_by_id: currentUser!.id,
    })
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {created && (
        <SuccessBanner onDismiss={() => setCreated(null)}>
          Created schedule “{created}”. Upcoming tasks appear within a minute.
        </SuccessBanner>
      )}
      <CommonFields prefix="sched" value={common} onChange={setCommon} errors={errors} />
      <RecurrenceEditor value={recurrence} onChange={setRecurrence} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Timezone" htmlFor="sched-tz" error={errors.timezone} hint="Times above are in this timezone.">
          <input id="sched-tz" className={inputClass} value={timezone} onChange={(e) => setTimezone(e.target.value)} />
        </Field>
        <Field label="Active for" htmlFor="sched-duration" error={errors.active_duration} hint="Each task becomes late after this.">
          <DurationInput id="sched-duration" seconds={duration} onChange={setDuration} />
        </Field>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg bg-white p-4 ring-1 ring-slate-200">
        <div>
          <p className="text-sm font-medium text-slate-700">{describe(recurrence)}</p>
          <p className="font-mono text-xs text-slate-500">{cron}</p>
          {errors.cron_expression && <p className="mt-1 text-sm text-red-600">{errors.cron_expression}</p>}
        </div>
        <OccurrencePreview cron={cron} timezone={timezone} />
      </div>
      {create.error && !Object.keys(errors).length && <p className="text-sm text-red-600">{create.error.message}</p>}
      <Button type="submit" variant="primary" disabled={!common.name.trim() || create.isPending}>
        {create.isPending ? 'Creating…' : 'Create schedule'}
      </Button>
    </form>
  )
}

export default function CreatePage() {
  const [tab, setTab] = useState<Tab>('event')
  const tabClass = (t: Tab) =>
    `px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
      tab === t ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
    }`
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-slate-900">New</h1>
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div role="tablist" className="flex border-b border-slate-200 px-2">
          <button type="button" role="tab" aria-selected={tab === 'event'} className={tabClass('event')} onClick={() => setTab('event')}>
            One-off event
          </button>
          <button type="button" role="tab" aria-selected={tab === 'schedule'} className={tabClass('schedule')} onClick={() => setTab('schedule')}>
            Recurring schedule
          </button>
        </div>
        <div className="p-6" role="tabpanel">
          {tab === 'event' ? <EventForm /> : <ScheduleForm />}
        </div>
      </div>
    </div>
  )
}
