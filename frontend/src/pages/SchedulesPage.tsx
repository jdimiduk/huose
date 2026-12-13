import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router'
import { api, type Schedule } from '../api'
import { Button, PriorityBadge } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { describe, fromCron } from '../lib/cron'
import { browserTimezone, formatDateTime, formatDuration, parseIsoDuration, relative } from '../lib/time'

function ScheduleCard({ schedule, showAssignee }: { schedule: Schedule; showAssignee: boolean }) {
  const queryClient = useQueryClient()
  const { users } = useCurrentUser()
  const { search } = useLocation()
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['schedules'] })
    queryClient.invalidateQueries({ queryKey: ['events'] })
  }
  const toggle = useMutation({
    mutationFn: () => api.updateSchedule(schedule.id, { is_active: !schedule.is_active }),
    onSuccess: refresh,
  })
  const remove = useMutation({ mutationFn: () => api.deleteSchedule(schedule.id), onSuccess: refresh })
  const busy = toggle.isPending || remove.isPending

  const confirmDelete = () => {
    const ok = window.confirm(
      `Delete the schedule “${schedule.name}”?\n\nUpcoming tasks it created will be removed. ` +
        'Tasks that already started or were completed are kept.',
    )
    if (ok) remove.mutate()
  }

  const assignee = users.find((u) => u.id === schedule.assignee_id)
  const activeFor = parseIsoDuration(schedule.active_duration)
  const otherTz = schedule.timezone !== browserTimezone()

  return (
    <li className={`rounded-lg border border-slate-200 bg-white p-4 shadow-xs ${schedule.is_active ? '' : 'opacity-75'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-slate-900">{schedule.name}</h3>
            {!schedule.is_active && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-600/30 ring-inset">
                Paused
              </span>
            )}
          </div>
          {schedule.description && <p className="mt-1 text-sm text-slate-600">{schedule.description}</p>}
          <p className="mt-2 text-sm text-slate-700">
            {describe(fromCron(schedule.cron_expression))}
            {otherTz && <span className="text-slate-500"> ({schedule.timezone})</span>}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <PriorityBadge priority={schedule.priority} />
            {activeFor != null && <span>Active for {formatDuration(activeFor)}</span>}
            {schedule.next_occurrence ? (
              <span title={formatDateTime(schedule.next_occurrence)}>
                Next {relative(schedule.next_occurrence)}
              </span>
            ) : schedule.is_active ? (
              <span>No upcoming runs</span>
            ) : null}
            {showAssignee && <span>Assigned to {assignee?.name ?? 'nobody'}</span>}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <Link
            to={`/schedules/${schedule.id}/edit`}
            state={{ back: `/schedules${search}` }} // return to the same Mine/Everyone view
            className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Edit
          </Link>
          <Button disabled={busy} onClick={() => toggle.mutate()}>
            {schedule.is_active ? 'Pause' : 'Resume'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={confirmDelete} className="hover:text-red-700">
            Delete
          </Button>
        </div>
      </div>
      {(toggle.error || remove.error) && (
        <p className="mt-2 text-sm text-red-600">{(toggle.error ?? remove.error)!.message}</p>
      )}
    </li>
  )
}

export default function SchedulesPage() {
  const { currentUser, isAdmin } = useCurrentUser()
  const [params, setParams] = useSearchParams()
  // Admins can switch to everyone's schedules (?view=all); members only ever see their own.
  const viewAll = isAdmin && params.get('view') === 'all'
  const userId = currentUser!.id

  const schedules = useQuery({
    queryKey: ['schedules', viewAll ? 'all' : userId],
    queryFn: () => api.listSchedules(viewAll ? {} : { assigneeId: userId }),
  })

  const viewButton = (all: boolean, label: string) => (
    <button
      type="button"
      aria-pressed={viewAll === all}
      onClick={() => setParams(all ? { view: 'all' } : {}, { replace: true })}
      className={`px-3 py-1 text-sm ${
        viewAll === all ? 'bg-teal-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Schedules</h1>
          <p className="text-sm text-slate-500">Recurring tasks and when they next come up.</p>
        </div>
        <div className="flex items-center gap-3">
          {isAdmin && (
            <div role="group" aria-label="Whose schedules" className="flex overflow-hidden rounded-md border border-slate-300">
              {viewButton(false, 'Mine')}
              {viewButton(true, 'Everyone')}
            </div>
          )}
          <Link to="/new" className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800">
            + New
          </Link>
        </div>
      </div>

      {schedules.isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : schedules.error ? (
        <p className="text-sm text-red-600">Couldn't load schedules: {schedules.error.message}</p>
      ) : schedules.data!.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">{viewAll ? 'No schedules yet.' : 'You have no schedules yet.'}</p>
          <Link to="/new" className="mt-2 inline-block text-sm font-medium text-teal-700 hover:underline">
            Create a recurring schedule
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {schedules.data!.map((s) => (
            <ScheduleCard key={s.id} schedule={s} showAssignee={viewAll} />
          ))}
        </ul>
      )}
    </div>
  )
}
