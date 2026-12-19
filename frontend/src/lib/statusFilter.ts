import { useSearchParams } from 'react-router'
import { EVENT_STATUSES, type EventStatus } from '../api'

export const DEFAULT_STATUSES: EventStatus[] = ['active', 'late']
/** URL value meaning "every status" (and, for the people filter, "everyone"). */
export const ALL = 'all'

/** Selected statuses live in the URL (?status=active&status=late, or ?status=all) so a
 * filtered view can be bookmarked; no param means the default "needs doing now" view. */
export function useStatusFilter(): [EventStatus[], (next: EventStatus[]) => void] {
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

