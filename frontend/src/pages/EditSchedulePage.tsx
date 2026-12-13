import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { api, ApiError } from '../api'
import ScheduleForm from '../components/ScheduleForm'
import { useCurrentUser } from '../currentUserContext'

function Message({ children, back }: { children: string; back: string }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">{children}</p>
      <Link to={back} className="text-sm font-medium text-teal-700 hover:underline">
        ← Back to schedules
      </Link>
    </div>
  )
}

export default function EditSchedulePage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  // Where to go after saving/cancelling: the list view we came from, if known.
  const from = (useLocation().state as { back?: unknown } | null)?.back
  const back = typeof from === 'string' && /^\/schedules(\?|$)/.test(from) ? from : '/schedules'
  const { currentUser, isAdmin } = useCurrentUser()
  const schedule = useQuery({
    queryKey: ['schedules', 'one', id],
    queryFn: () => api.getSchedule(id),
    enabled: Number.isInteger(id),
  })

  let body
  if (!Number.isInteger(id) || (schedule.error instanceof ApiError && schedule.error.status === 404)) {
    body = <Message back={back}>Schedule not found.</Message>
  } else if (schedule.error) {
    body = <Message back={back}>{`Couldn't load the schedule: ${schedule.error.message}`}</Message>
  } else if (!schedule.data) {
    body = <p className="text-sm text-slate-500">Loading…</p>
  } else if (!isAdmin && schedule.data.assignee_id !== currentUser!.id) {
    body = <Message back={back}>You can only edit your own schedules.</Message>
  } else {
    body = (
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <ScheduleForm initial={schedule.data} onSaved={() => navigate(back)} />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-900">Edit schedule</h1>
        <Link to={back} className="text-sm text-slate-600 hover:text-slate-900">
          Cancel
        </Link>
      </div>
      <p className="-mt-3 text-sm text-slate-500">
        Saving replaces upcoming tasks that haven't started yet; past and in-progress tasks stay as they are.
      </p>
      {body}
    </div>
  )
}
