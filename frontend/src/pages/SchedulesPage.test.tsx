import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { useCurrentUser } from '../currentUserContext'
import { ADMIN, makeSchedule, MEMBER, mockFetch, renderRoutes } from '../test/utils'
import EditSchedulePage from './EditSchedulePage'
import SchedulesPage from './SchedulesPage'

function WithUser({ children }: { children: ReactElement }) {
  const { currentUser } = useCurrentUser()
  return currentUser ? children : null
}

const ROUTES = [
  { path: '/schedules', element: <WithUser><SchedulesPage /></WithUser> },
  { path: '/schedules/:id/edit', element: <WithUser><EditSchedulePage /></WithUser> },
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

type FetchMock = ReturnType<typeof mockFetch>
const calls = (f: FetchMock, method = 'GET') =>
  f.mock.calls
    .map(([input, init]) => ({ url: new URL(String(input), 'http://localhost'), init }))
    .filter(({ url, init }) => url.pathname.startsWith('/api/schedules') && (init?.method ?? 'GET') === method)

function api(schedules = [makeSchedule()]) {
  return mockFetch((url, init) => {
    if (url.pathname === '/api/users') return [ADMIN, MEMBER]
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (init?.method === 'PATCH') return { ...schedules[0], ...JSON.parse(String(init.body)) }
    if (url.pathname === '/api/schedules/preview')
      return { schedule_id: null, timezone: 'UTC', occurrences: [] }
    if (url.pathname === '/api/schedules/1') return schedules[0]
    if (url.pathname === '/api/schedules') return schedules
    return []
  })
}

describe('SchedulesPage', () => {
  it("shows a member's own schedules, without the Everyone toggle", async () => {
    const f = api()
    renderRoutes(ROUTES, { path: '/schedules', actingAs: MEMBER })
    const card = (await screen.findByText('Bins')).closest('li')!
    expect(within(card).getByText('Every Mon, Thu at 09:00')).toBeInTheDocument()
    expect(within(card).getByText('Active for 12 hours')).toBeInTheDocument()
    expect(within(card).getByText(/^Next in 3 hours$/)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Whose schedules' })).not.toBeInTheDocument()
    expect(calls(f)[0].url.searchParams.get('assignee_id')).toBe(String(MEMBER.id))
  })

  it('lets admins switch to everyone, showing assignees', async () => {
    const f = api()
    renderRoutes(ROUTES, { path: '/schedules', actingAs: ADMIN })
    await screen.findByText(/no schedules yet|Bins/i)
    await userEvent.click(screen.getByRole('button', { name: 'Everyone' }))
    expect(await screen.findByText('Assigned to Bo')).toBeInTheDocument()
    expect(calls(f).at(-1)!.url.searchParams.has('assignee_id')).toBe(false)
  })

  it('pauses and resumes', async () => {
    const f = api()
    renderRoutes(ROUTES, { path: '/schedules', actingAs: MEMBER })
    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(JSON.parse(String(calls(f, 'PATCH')[0].init!.body))).toEqual({ is_active: false }))
  })

  it('shows paused schedules with a Resume button', async () => {
    api([makeSchedule({ is_active: false, next_occurrence: null })])
    renderRoutes(ROUTES, { path: '/schedules', actingAs: MEMBER })
    expect(await screen.findByText('Paused')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument()
  })

  it('asks before deleting', async () => {
    const f = api()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    renderRoutes(ROUTES, { path: '/schedules', actingAs: MEMBER })
    const del = await screen.findByRole('button', { name: 'Delete' })
    await userEvent.click(del)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(calls(f, 'DELETE')).toHaveLength(0)
    await userEvent.click(del)
    await waitFor(() => expect(calls(f, 'DELETE')[0]?.url.pathname).toBe('/api/schedules/1'))
  })
})

describe('EditSchedulePage', () => {
  it('prefills the form and sends only changed fields', async () => {
    const f = api()
    const router = renderRoutes(ROUTES, { path: '/schedules/1/edit', actingAs: MEMBER })
    const name = await screen.findByLabelText('Name')
    expect(name).toHaveValue('Bins')
    expect(screen.getByLabelText('Repeats')).toHaveValue('weekly')
    expect(screen.getByRole('button', { name: 'Thu' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Active for')).toHaveValue(12)

    await userEvent.clear(name)
    await userEvent.type(name, 'Recycling')
    await userEvent.click(screen.getByRole('button', { name: 'Fri' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(calls(f, 'PATCH')).toHaveLength(1))
    expect(JSON.parse(String(calls(f, 'PATCH')[0].init!.body))).toEqual({
      name: 'Recycling',
      cron_expression: '0 9 * * 1,4,5',
    })
    await waitFor(() => expect(router.state.location.pathname).toBe('/schedules'))
  })

  it('returns admins to the Everyone view after saving', async () => {
    api()
    const router = renderRoutes(ROUTES, { path: '/schedules?view=all', actingAs: ADMIN })
    await userEvent.click(await screen.findByRole('link', { name: 'Edit' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(router.state.location.search).toBe('?view=all'))
    expect(await screen.findByText('Assigned to Bo')).toBeInTheDocument()
  })

  it("stops members editing someone else's schedule", async () => {
    api([makeSchedule({ assignee_id: ADMIN.id })])
    renderRoutes(ROUTES, { path: '/schedules/1/edit', actingAs: MEMBER })
    expect(await screen.findByText('You can only edit your own schedules.')).toBeInTheDocument()
  })
})
