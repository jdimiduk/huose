import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, ApiError, type Schedule, type ScheduleInput } from '../api'
import { useCurrentUser } from '../currentUserContext'
import { describe, fromCron, toCron, WEEKDAYS, type Frequency, type Recurrence } from '../lib/cron'
import { formatDateTime, parseIsoDuration } from '../lib/time'
import { DurationInput } from './fields'
import { useDebounced } from '../lib/formHooks'
import { DEFAULT_DURATION, useNewDraft, type NewDraft } from '../newDraftContext'
import { CommonFields, SuccessBanner } from './formParts'
import { inputClass } from './styles'
import { Button, Field } from './ui'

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

type ScheduleFields = Pick<NewDraft, 'common' | 'duration' | 'recurrence' | 'timezone'>

function fieldsFromSchedule(s: Schedule): ScheduleFields {
  return {
    common: {
      name: s.name,
      description: s.description ?? '',
      priority: s.priority,
      assigneeId: s.assignee_id,
    },
    duration: parseIsoDuration(s.active_duration),
    recurrence: fromCron(s.cron_expression),
    timezone: s.timezone,
  }
}

/** Create a schedule, or edit `initial` when given (only changed fields are sent). */
export default function ScheduleForm({
  initial,
  onSaved,
}: {
  initial?: Schedule
  onSaved?: (schedule: Schedule) => void
}) {
  const { currentUser, isAdmin } = useCurrentUser()
  const queryClient = useQueryClient()
  const editing = initial !== undefined
  // Creating: fields live in the New page's shared draft (survives navigation, shared with the
  // one-off tab). Editing: a private copy prefilled from the schedule, so the draft is untouched.
  const newDraft = useNewDraft()
  const [edited, setEdited] = useState<ScheduleFields | null>(() =>
    initial ? fieldsFromSchedule(initial) : null,
  )
  const fields: ScheduleFields = edited ?? newDraft.draft
  const set = (patch: Partial<ScheduleFields>) =>
    edited ? setEdited({ ...edited, ...patch }) : newDraft.update(patch)
  const { common, recurrence, timezone } = fields
  // A blank shared "Active for" (allowed for one-offs) means the 1-day default here.
  const duration = fields.duration ?? DEFAULT_DURATION
  const [created, setCreated] = useState<string | null>(null)
  const cron = toCron(recurrence)

  const save = useMutation({
    mutationFn: (body: ScheduleInput) => {
      if (!initial) return api.createSchedule(body)
      // Only send what changed, so an untouched schedule keeps its upcoming tasks.
      const original: Record<string, unknown> = {
        ...initial,
        active_duration: parseIsoDuration(initial.active_duration),
      }
      const patch = Object.fromEntries(
        Object.entries(body).filter(([k, v]) => k !== 'created_by_id' && original[k] !== v),
      )
      return Object.keys(patch).length ? api.updateSchedule(initial.id, patch) : Promise.resolve(initial)
    },
    onSuccess: (s) => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] })
      queryClient.invalidateQueries({ queryKey: ['events'] })
      if (!editing) {
        setCreated(s.name)
        newDraft.reset()
      }
      onSaved?.(s)
    },
  })
  const errors = save.error instanceof ApiError ? save.error.fieldErrors : {}

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setCreated(null)
    save.mutate({
      name: common.name.trim(),
      description: common.description.trim() || null,
      priority: common.priority,
      cron_expression: cron,
      timezone: timezone.trim(),
      active_duration: duration,
      // Members can only manage their own schedules; keep the assignee as-is for them.
      assignee_id: isAdmin ? common.assigneeId : (initial?.assignee_id ?? currentUser!.id),
      created_by_id: currentUser!.id,
    })
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {created && (
        <SuccessBanner onDismiss={() => setCreated(null)} to="/schedules" linkLabel="View schedules">
          Created schedule “{created}”. Upcoming tasks appear within a minute.
        </SuccessBanner>
      )}
      <CommonFields prefix="sched" value={common} onChange={(c) => set({ common: c })} errors={errors} />
      <RecurrenceEditor value={recurrence} onChange={(r) => set({ recurrence: r })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Timezone" htmlFor="sched-tz" error={errors.timezone} hint="Times above are in this timezone.">
          <input id="sched-tz" className={inputClass} value={timezone} onChange={(e) => set({ timezone: e.target.value })} />
        </Field>
        <Field label="Active for" htmlFor="sched-duration" error={errors.active_duration} hint="Each task becomes late after this.">
          <DurationInput id="sched-duration" seconds={duration} onChange={(d) => set({ duration: d })} />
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
      {save.error && !Object.keys(errors).length && <p className="text-sm text-red-600">{save.error.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!common.name.trim() || save.isPending}>
          {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create schedule'}
        </Button>
        {!editing && (
          <Button variant="ghost" onClick={newDraft.reset}>
            Clear
          </Button>
        )}
      </div>
    </form>
  )
}
