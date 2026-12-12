import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { HuoseEvent, User } from '../api'
import { CurrentUserProvider } from '../currentUser'

export const ADMIN: User = { id: 1, name: 'Ada', role: 'admin', created_at: '', updated_at: '' }
export const MEMBER: User = { id: 2, name: 'Bo', role: 'member', created_at: '', updated_at: '' }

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
        <RouterProvider router={router} />
      </CurrentUserProvider>
    </QueryClientProvider>,
  )
}
