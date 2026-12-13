import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useCurrentUser } from './currentUserContext'
import { DraftCtx, emptyDraft, type NewDraft, type NewDraftContext } from './newDraftContext'

// Per acting-as user, so switching users doesn't hand one person's half-typed task to another.
// sessionStorage keeps drafts across reloads in this tab and drops them when the tab closes.
const STORAGE_KEY = 'huose.newDrafts'
type Drafts = Record<string, NewDraft>

function load(): Drafts {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function NewDraftProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useCurrentUser()
  const userId = currentUser?.id ?? null
  const key = String(userId)
  const [drafts, setDrafts] = useState<Drafts>(load)

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(drafts))
  }, [drafts])

  // Fill in any fields missing from an older stored draft.
  const current = useCallback(
    (all: Drafts): NewDraft => ({ ...emptyDraft(userId), ...all[key] }),
    [key, userId],
  )

  const update = useCallback(
    (patch: Partial<NewDraft>) => setDrafts((all) => ({ ...all, [key]: { ...current(all), ...patch } })),
    [key, current],
  )
  const reset = useCallback(
    () => setDrafts((all) => ({ ...all, [key]: emptyDraft(userId, current(all).tab) })),
    [key, userId, current],
  )

  const value = useMemo<NewDraftContext>(
    () => ({ draft: current(drafts), update, reset }),
    [drafts, current, update, reset],
  )
  return <DraftCtx.Provider value={value}>{children}</DraftCtx.Provider>
}
