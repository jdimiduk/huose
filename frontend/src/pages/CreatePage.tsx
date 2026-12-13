import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import { DurationInput } from '../components/fields'
import { CommonFields, SuccessBanner } from '../components/formParts'
import ScheduleForm from '../components/ScheduleForm'
import { inputClass } from '../components/styles'
import { Button, Field } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { useNewDraft, type NewTab } from '../newDraftContext'
import { localInputToIso } from '../lib/time'

function EventForm() {
  const { currentUser, isAdmin } = useCurrentUser()
  const queryClient = useQueryClient()
  const { draft, update, reset } = useNewDraft()
  const { common, startsAt, duration } = draft
  const [created, setCreated] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: api.createEvent,
    onSuccess: (e) => {
      setCreated(e.name)
      reset()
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
      <CommonFields prefix="event" value={common} onChange={(c) => update({ common: c })} errors={errors} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts" htmlFor="event-starts" error={errors.starts_at} hint="Leave blank to make it active right away with no deadline.">
          <input
            id="event-starts"
            type="datetime-local"
            className={inputClass}
            value={startsAt}
            onChange={(e) => update({ startsAt: e.target.value })}
          />
        </Field>
        <Field label="Active for" htmlFor="event-duration" error={errors.active_duration} hint="Becomes late after this. Blank = never late.">
          <DurationInput id="event-duration" seconds={duration} onChange={(d) => update({ duration: d })} optional />
        </Field>
      </div>
      {create.error && !Object.keys(errors).length && <p className="text-sm text-red-600">{create.error.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!common.name.trim() || create.isPending}>
          {create.isPending ? 'Creating…' : 'Create event'}
        </Button>
        <Button variant="ghost" onClick={reset}>
          Clear
        </Button>
      </div>
    </form>
  )
}

export default function CreatePage() {
  // The draft (tab + fields) outlives this page, and is shared by both tabs.
  const { draft, update } = useNewDraft()
  const tab = draft.tab
  const setTab = (t: NewTab) => update({ tab: t })
  const tabClass = (t: NewTab) =>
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

