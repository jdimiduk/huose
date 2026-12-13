import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { api, EVENT_STATUSES, OPEN_STATUSES, type EventStatus, type HuoseEvent, type User } from '../api'
import { Button, Chip, PriorityBadge, StatusBadge } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { formatDateTime, relative } from '../lib/time'

const DEFAULT_STATUSES: EventStatus[] = ['active', 'late']
const ALL = 'all'

/** Selected statuses live in the URL (?status=active&status=late, or ?status=all) so a
 * filtered view can be bookmarked; no param means the default "needs doing now" view. */
function useStatusFilter(): [EventStatus[], (next: EventStatus[]) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.getAll('status')
  const selected =
    raw.length === 0
      ? DEFAULT_STATUSES
      : raw.includes(ALL)
        ? []
        : EVENT_STATUSES.filter((s) => raw.includes(s))

  const setSelected = (next: EventStatus[]) => {
    const isDefault =
      next.length === DEFAULT_STATUSES.length && DEFAULT_STATUSES.every((s) => next.includes(s))
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev) // keep the people filter
        p.delete('status')
        if (next.length === 0) p.set('status', ALL)
        else if (!isDefault) EVENT_STATUSES.filter((s) => next.includes(s)).forEach((s) => p.append('status', s))
        return p
      },
      { replace: true },
    )
  }
  return [selected, setSelected]
}

/** Whose tasks to show, as user ids, or null for everyone. Admins choose it (in the URL:
 * ?user=1&user=3 or ?user=all); no param, and always for members, means just the acting user. */
function usePeopleFilter(me: User, users: User[], isAdmin: boolean): [number[] | null, (next: number[] | null) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.getAll('user')
  let selected: number[] | null = [me.id]
  if (isAdmin && raw.includes(ALL)) selected = null
  else if (isAdmin && raw.length > 0) {
    const known = users.filter((u) => raw.includes(String(u.id))).map((u) => u.id)
    if (known.length > 0) selected = known
  }

  const setSelected = (next: number[] | null) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev) // keep the status filter
        p.delete('user')
        if (next === null) p.set('user', ALL)
        else if (!(next.length === 1 && next[0] === me.id)) next.forEach((id) => p.append('user', String(id)))
        return p
      },
      { replace: true },
    )
  return [selected, setSelected]
}

function timing(e: HuoseEvent): string {
  if (e.effective_status === 'completed' && e.completed_at) return `Completed ${relative(e.completed_at)}`
  if (!e.starts_at) return 'No start time'
  switch (e.effective_status) {
    case 'scheduled':
      return `Starts ${relative(e.starts_at)}`
    case 'active':
      return e.late_at
        ? `Started ${relative(e.starts_at)} · late ${relative(e.late_at)}`
        : `Started ${relative(e.starts_at)} · no deadline`
    case 'late':
      return `Late since ${relative(e.late_at ?? e.starts_at)}`
    default:
      return `Was due ${relative(e.starts_at)}`
  }
}

function TaskCard({ event, assignee }: { event: HuoseEvent; assignee?: string }) {
  const queryClient = useQueryClient()
  const update = useMutation({
    mutationFn: (status: EventStatus) => api.setEventStatus(event.id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['events'] }),
  })
  const open = OPEN_STATUSES.includes(event.status)
  const late = event.effective_status === 'late'

  return (
    <li
      className={`rounded-lg border bg-white p-4 shadow-xs ${
        late ? 'border-red-200 border-l-4 border-l-red-500' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-slate-900">{event.name}</h3>
            <StatusBadge status={event.effective_status} />
            {event.schedule_id != null && (
              <span className="text-xs text-slate-500" title="Generated from a recurring schedule">
                ↻ recurring
              </span>
            )}
          </div>
          {event.description && <p className="mt-1 text-sm text-slate-600">{event.description}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <PriorityBadge priority={event.priority} />
            <span title={event.starts_at ? formatDateTime(event.starts_at) : undefined}>{timing(event)}</span>
            {assignee !== undefined && <span>Assigned to {assignee}</span>}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {open ? (
            <>
              <Button variant="primary" disabled={update.isPending} onClick={() => update.mutate('completed')}>
                Complete
              </Button>
              <Button disabled={update.isPending} onClick={() => update.mutate('backlogged')}>
                Backlog
              </Button>
              <Button variant="ghost" disabled={update.isPending} onClick={() => update.mutate('ignored')}>
                Ignore
              </Button>
            </>
          ) : (
            <Button disabled={update.isPending} onClick={() => update.mutate('active')}>
              Reopen
            </Button>
          )}
        </div>
      </div>
      {update.error && <p className="mt-2 text-sm text-red-600">{update.error.message}</p>}
    </li>
  )
}

const PAGE_LIMIT = 200

export default function TasksPage() {
  const { currentUser, users, isAdmin } = useCurrentUser()
  const me = currentUser!
  const [selected, setSelected] = useStatusFilter()
  const [people, setPeople] = usePeopleFilter(me, users, isAdmin)
  const justMe = people !== null && people.length === 1 && people[0] === me.id
  // The acting user first, then everyone else by name.
  const peopleOptions = [me, ...users.filter((u) => u.id !== me.id).sort((a, b) => a.name.localeCompare(b.name))]
  const nameOf = (id: number | null) => users.find((u) => u.id === id)?.name ?? 'nobody'

  const events = useQuery({
    queryKey: ['events', people ?? ALL, selected],
    queryFn: () => api.listEvents({ assigneeIds: people ?? undefined, statuses: selected, limit: PAGE_LIMIT }),
    refetchInterval: 60_000, // pick up newly generated / newly late tasks
  })

  const toggle = (s: EventStatus) =>
    setSelected(selected.includes(s) ? selected.filter((x) => x !== s) : [...selected, s])
  const shown = people ?? peopleOptions.map((u) => u.id) // "everyone" shows every chip as on
  const togglePerson = (id: number) =>
    setPeople(shown.includes(id) ? shown.filter((x) => x !== id) : [...shown, id])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{justMe ? 'My tasks' : 'Tasks'}</h1>
          <p className="text-sm text-slate-500">Highest priority first, then soonest.</p>
        </div>
        <Link to="/new" className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800">
          + New
        </Link>
      </div>

      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show tasks for">
          <span className="mr-1 text-sm text-slate-500">Show tasks for</span>
          {peopleOptions.map((u) => {
            const on = shown.includes(u.id)
            const last = on && shown.length === 1
            return (
              <Chip
                key={u.id}
                pressed={on}
                disabled={last}
                title={last ? 'At least one person must be selected' : undefined}
                onClick={() => togglePerson(u.id)}
                className="disabled:cursor-default"
              >
                {u.id === me.id ? `${u.name} (you)` : u.name}
              </Chip>
            )
          })}
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <Button variant="ghost" onClick={() => setPeople(null)} aria-pressed={people === null}>
            Everyone
          </Button>
          <Button variant="ghost" onClick={() => setPeople([me.id])}>
            Just me
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {EVENT_STATUSES.map((s) => (
          <Chip key={s} pressed={selected.includes(s)} onClick={() => toggle(s)} className="capitalize">
            {s}
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <Button variant="ghost" onClick={() => setSelected([])} aria-pressed={selected.length === 0}>
          All
        </Button>
        <Button variant="ghost" onClick={() => setSelected(DEFAULT_STATUSES)}>
          Reset
        </Button>
      </div>

      {events.isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : events.error ? (
        <p className="text-sm text-red-600">Couldn't load tasks: {events.error.message}</p>
      ) : events.data!.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">
            {selected.length === 0 ? 'No tasks yet.' : 'Nothing here with these statuses.'}
          </p>
          <Link to="/new" className="mt-2 inline-block text-sm font-medium text-teal-700 hover:underline">
            Create a task or schedule
          </Link>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {events.data!.map((e) => (
              <TaskCard key={e.id} event={e} assignee={justMe ? undefined : nameOf(e.assignee_id)} />
            ))}
          </ul>
          {events.data!.length >= PAGE_LIMIT && (
            <p className="text-center text-sm text-slate-500">
              Showing the first {PAGE_LIMIT} tasks. Narrow the status filter to see others.
            </p>
          )}
        </>
      )}
    </div>
  )
}
