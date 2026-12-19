import { EVENT_STATUSES, type EventStatus } from '../api'
import { DEFAULT_STATUSES } from '../lib/statusFilter'
import { Button, Chip } from './ui'

/** Status chips plus All / Reset. Pair with `useStatusFilter()`. */
export function StatusFilter({
  selected,
  setSelected,
}: {
  selected: EventStatus[]
  setSelected: (next: EventStatus[]) => void
}) {
  const toggle = (s: EventStatus) =>
    setSelected(selected.includes(s) ? selected.filter((x) => x !== s) : [...selected, s])
  return (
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
  )
}
