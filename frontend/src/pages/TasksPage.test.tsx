import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { User } from '../api'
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

  describe('people filter', () => {
    const CY: User = { id: 3, name: 'Cy', role: 'member', created_at: '', updated_at: '', image_version: null }
    const lastParams = (fetchMock: ReturnType<typeof mockFetch>) => eventRequests(fetchMock).at(-1)!.url.searchParams
    const peopleMock = () =>
      mockFetch((url) =>
        url.pathname === '/api/users'
          ? [ADMIN, MEMBER, CY]
          : [makeEvent({ id: 1, name: 'Ada task', assignee_id: ADMIN.id }), makeEvent({ id: 2, name: 'Bo task', assignee_id: MEMBER.id })],
      )

    it('is not shown to members', async () => {
      const fetchMock = peopleMock()
      renderPage(<Page />, { actingAs: MEMBER, path: '/?user=all' })
      await screen.findByText('Bo task')
      expect(screen.queryByRole('group', { name: 'Show tasks for' })).not.toBeInTheDocument()
      expect(lastParams(fetchMock).getAll('assignee_id')).toEqual([String(MEMBER.id)])
      expect(screen.getByRole('heading', { name: 'My tasks' })).toBeInTheDocument()
    })

    it("lets an admin add other people's tasks", async () => {
      const fetchMock = peopleMock()
      renderPage(<Page />, { actingAs: ADMIN })
      const people = await screen.findByRole('group', { name: 'Show tasks for' })
      expect(within(people).getByRole('button', { name: 'Ada (you)' })).toHaveAttribute('aria-pressed', 'true')
      expect(lastParams(fetchMock).getAll('assignee_id')).toEqual([String(ADMIN.id)])
      expect(screen.queryByText(/Assigned to/)).not.toBeInTheDocument()

      await userEvent.click(within(people).getByRole('button', { name: 'Bo' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['1', '2']))
      expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument()
      expect(await screen.findByText('Assigned to Bo')).toBeInTheDocument()
      expect(screen.getByText('Assigned to Ada')).toBeInTheDocument()

      await userEvent.click(within(people).getByRole('button', { name: 'Ada (you)' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['2']))
    })

    it('has Everyone and Just me shortcuts, and never selects nobody', async () => {
      const fetchMock = peopleMock()
      renderPage(<Page />, { actingAs: ADMIN })
      const people = await screen.findByRole('group', { name: 'Show tasks for' })
      expect(within(people).getByRole('button', { name: 'Ada (you)' })).toBeDisabled()

      await userEvent.click(within(people).getByRole('button', { name: 'Everyone' }))
      await waitFor(() => expect(lastParams(fetchMock).has('assignee_id')).toBe(false))
      for (const name of ['Ada (you)', 'Bo', 'Cy'])
        expect(within(people).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')

      await userEvent.click(within(people).getByRole('button', { name: 'Cy' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['1', '2']))

      await userEvent.click(within(people).getByRole('button', { name: 'Just me' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['1']))
    })

    it('combines with the status filter without resetting it', async () => {
      const fetchMock = peopleMock()
      renderPage(<Page />, { actingAs: ADMIN, path: '/?user=2&status=completed' })
      const people = await screen.findByRole('group', { name: 'Show tasks for' })
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['2']))
      expect(lastParams(fetchMock).getAll('status')).toEqual(['completed'])

      await userEvent.click(within(people).getByRole('button', { name: 'Cy' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['2', '3']))
      expect(lastParams(fetchMock).getAll('status')).toEqual(['completed'])

      await userEvent.click(screen.getByRole('button', { name: 'ignored' }))
      await waitFor(() => expect(lastParams(fetchMock).getAll('status')).toEqual(['completed', 'ignored']))
      expect(lastParams(fetchMock).getAll('assignee_id')).toEqual(['2', '3'])
    })
  })
})
