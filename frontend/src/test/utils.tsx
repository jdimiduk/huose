import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { HuoseEvent, Schedule, User } from '../api'
import { CurrentUserProvider } from '../currentUser'
import { NewDraftProvider } from '../newDraft'

export const ADMIN: User = { id: 1, name: 'Ada', role: 'admin', created_at: '', updated_at: '', image_version: null }
export const MEMBER: User = { id: 2, name: 'Bo', role: 'member', created_at: '', updated_at: '', image_version: null }

export function makeEvent(overrides: Partial<HuoseEvent> = {}): HuoseEvent {
  return {
    id: 1,
    name: 'Water plants',
    description: null,
    status: 'active',
    effective_status: 'active',
    priority: 3,
    starts_at: new Date(Date.now() - 3600_000).toISOString(),
    active_duration: 'P1D',
    late_at: new Date(Date.now() + 23 * 3600_000).toISOString(),
    completed_at: null,
    schedule_id: null,
    assignee_id: 1,
    created_by_id: 1,
    created_at: '',
    updated_at: '',
    ...overrides,
  }
}

type Handler = (url: URL, init: RequestInit | undefined) => unknown

/** Stub fetch: `handler` returns a JSON body (or a Response) for each request. */
export function mockFetch(handler: Handler) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const result = handler(url, init)
    return result instanceof Response
      ? result
      : new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export function renderPage(element: ReactElement, { path = '/', actingAs }: { path?: string; actingAs?: User } = {}) {
  if (actingAs) localStorage.setItem('huose.currentUserId', String(actingAs.id))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] })
  return render(
    <QueryClientProvider client={client}>
      <CurrentUserProvider>
        <NewDraftProvider>
          <RouterProvider router={router} />
        </NewDraftProvider>
      </CurrentUserProvider>
    </QueryClientProvider>,
  )
}

export function makeSchedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: 1,
    name: 'Bins',
    description: null,
    cron_expression: '0 9 * * 1,4',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    active_duration: 'PT12H',
    priority: 3,
    is_active: true,
    starts_at: null,
    ends_at: null,
    last_generated_at: null,
    next_occurrence: new Date(Date.now() + 3 * 3600_000).toISOString(),
    assignee_id: 2,
    created_by_id: 1,
    ...overrides,
  }
}

/** Render with real routes so links/navigation between pages work. */
export function renderRoutes(
  routes: { path: string; element: ReactElement }[],
  { path = '/', actingAs }: { path?: string; actingAs?: User } = {},
) {
  if (actingAs) localStorage.setItem('huose.currentUserId', String(actingAs.id))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={client}>
      <CurrentUserProvider>
        <NewDraftProvider>
          <RouterProvider router={router} />
        </NewDraftProvider>
      </CurrentUserProvider>
    </QueryClientProvider>,
  )
  return router
}
