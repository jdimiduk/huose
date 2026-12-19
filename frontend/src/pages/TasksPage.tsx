import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { api, type User } from '../api'
import { StatusFilter } from '../components/StatusFilter'
import { TaskCard } from '../components/TaskCard'
import { Button, Chip } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { ALL, useStatusFilter } from '../lib/statusFilter'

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

      <StatusFilter selected={selected} setSelected={setSelected} />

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
