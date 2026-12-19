import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, OPEN_STATUSES, type EventStatus, type HuoseEvent } from '../api'
import { formatDateTime, relative } from '../lib/time'
import { Button, PriorityBadge, StatusBadge } from './ui'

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

/** One task with its quick actions. `compact` stacks the actions under the text, for narrow
 * board columns. */
export function TaskCard({
  event,
  assignee,
  compact = false,
}: {
  event: HuoseEvent
  assignee?: string
  compact?: boolean
}) {
  const queryClient = useQueryClient()
  const update = useMutation({
    mutationFn: (status: EventStatus) => api.setEventStatus(event.id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['events'] }),
  })
  const open = OPEN_STATUSES.includes(event.status)
  const late = event.effective_status === 'late'

  return (
    <li
      className={
        compact
          ? // Flush: the board column's dividers separate cards.
            `p-3 ${late ? 'border-l-4 border-l-red-500 bg-red-50/50' : 'bg-white'}`
          : `rounded-lg border bg-white p-4 shadow-xs ${
              late ? 'border-red-200 border-l-4 border-l-red-500' : 'border-slate-200'
            }`
      }
    >
      <div className={compact ? 'space-y-3' : 'flex flex-wrap items-start justify-between gap-3'}>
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
        <div className={`flex shrink-0 gap-1.5 ${compact ? 'flex-wrap' : ''}`}>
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
