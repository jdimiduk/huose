import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useCurrentUser } from '../currentUserContext'
import { ADMIN, makeEvent, MEMBER, mockFetch, renderPage } from '../test/utils'
import TasksPage from './TasksPage'

// TasksPage expects a current user (App only renders it once one is loaded).
function Page() {
  const { currentUser } = useCurrentUser()
  return currentUser ? <TasksPage /> : null
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function eventRequests(fetchMock: ReturnType<typeof mockFetch>) {
  return fetchMock.mock.calls
    .map(([input, init]) => ({ url: new URL(String(input), 'http://localhost'), init }))
    .filter(({ url }) => url.pathname.startsWith('/api/events'))
}

describe('TasksPage', () => {
  it('defaults to active + late tasks for the current user', async () => {
    const fetchMock = mockFetch((url) =>
      url.pathname === '/api/users'
        ? [ADMIN, MEMBER]
        : [makeEvent({ name: 'Late one', status: 'late', effective_status: 'late' }), makeEvent({ id: 2 })],
    )
    renderPage(<Page />, { actingAs: MEMBER })

    expect(await screen.findByText('Late one')).toBeInTheDocument()
    const [{ url }] = eventRequests(fetchMock)
    expect(url.searchParams.get('assignee_id')).toBe(String(MEMBER.id))
    expect(url.searchParams.getAll('status')).toEqual(['active', 'late'])
    const filters = screen.getByRole('group', { name: 'Filter by status' })
    expect(within(filters).getByRole('button', { name: 'active' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(filters).getByRole('button', { name: 'completed' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('refetches with other statuses when filters are toggled', async () => {
    const fetchMock = mockFetch((url) => (url.pathname === '/api/users' ? [ADMIN] : []))
    renderPage(<Page />)
    await screen.findByText('Nothing here with these statuses.')

    await userEvent.click(screen.getByRole('button', { name: 'completed' }))
    await waitFor(() =>
      expect(eventRequests(fetchMock).at(-1)!.url.searchParams.getAll('status')).toEqual([
        'active',
        'late',
        'completed',
      ]),
    )
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    await waitFor(() => expect(eventRequests(fetchMock).at(-1)!.url.searchParams.getAll('status')).toEqual([]))
  })

  it('quick actions PATCH the event status', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url.pathname === '/api/users') return [ADMIN]
      if (init?.method === 'PATCH') return makeEvent({ status: 'completed', effective_status: 'completed' })
      return [makeEvent({ id: 7, name: 'Dishes' })]
    })
    renderPage(<Page />)
    const card = (await screen.findByText('Dishes')).closest('li')!

    await userEvent.click(within(card).getByRole('button', { name: 'Complete' }))
    await waitFor(() => {
      const patch = eventRequests(fetchMock).find(({ init }) => init?.method === 'PATCH')
      expect(patch?.url.pathname).toBe('/api/events/7')
      expect(JSON.parse(String(patch?.init?.body))).toEqual({ status: 'completed' })
    })
  })

  it('offers Reopen for finished tasks', async () => {
    mockFetch((url) =>
      url.pathname === '/api/users'
        ? [ADMIN]
        : [makeEvent({ status: 'completed', effective_status: 'completed', completed_at: new Date().toISOString() })],
    )
    renderPage(<Page />, { path: '/?status=completed' })
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument()
  })
})
