// The New page's in-progress form, kept outside the page so it survives navigating away and
// is shared by the one-off and recurring tabs (in case someone starts on the wrong one).
import { createContext, useContext } from 'react'
import { DEFAULT_RECURRENCE, type Recurrence } from './lib/cron'
import type { Common } from './lib/formHooks'
import { browserTimezone } from './lib/time'

export type NewTab = 'event' | 'schedule'

export interface NewDraft {
  tab: NewTab
  // Shared by both tabs.
  common: Common
  duration: number | null // "Active for", in seconds; null = no limit (one-off only)
  // One-off only.
  startsAt: string // <input type="datetime-local"> value
  // Recurring only.
  recurrence: Recurrence
  timezone: string
}

export const DEFAULT_DURATION = 86400

export function emptyDraft(userId: number | null, tab: NewTab = 'event'): NewDraft {
  return {
    tab,
    common: { name: '', description: '', priority: 3, assigneeId: userId },
    duration: DEFAULT_DURATION,
    startsAt: '',
    recurrence: DEFAULT_RECURRENCE,
    timezone: browserTimezone(),
  }
}

export interface NewDraftContext {
  draft: NewDraft
  update: (patch: Partial<NewDraft>) => void
  /** Clear the form (keeps the selected tab). */
  reset: () => void
}

export const DraftCtx = createContext<NewDraftContext | null>(null)

export function useNewDraft(): NewDraftContext {
  const ctx = useContext(DraftCtx)
  if (!ctx) throw new Error('useNewDraft must be used inside NewDraftProvider')
  return ctx
}
