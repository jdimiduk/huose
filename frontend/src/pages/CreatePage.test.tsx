import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { useCurrentUser } from '../currentUserContext'
import { Link } from 'react-router'
import { ADMIN, makeEvent, makeSchedule, MEMBER, mockFetch, renderPage, renderRoutes } from '../test/utils'
import EditSchedulePage from './EditSchedulePage'
import CreatePage from './CreatePage'

// App only renders pages once the current user is known; mirror that.
function WhenUserLoaded({ children }: { children: ReactElement }) {
  const { currentUser } = useCurrentUser()
  return currentUser ? children : null
}

function Page() {
  return (
    <WhenUserLoaded>
      <CreatePage />
    </WhenUserLoaded>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function handler(url: URL, init?: RequestInit) {
  if (url.pathname === '/api/users') return [ADMIN, MEMBER]
  if (url.pathname === '/api/schedules/preview')
    return { schedule_id: null, timezone: 'UTC', occurrences: ['2026-03-07T14:00:00Z'] }
  if (init?.method === 'POST') return { ...makeEvent(), ...JSON.parse(String(init.body)) }
  return []
}

function posted(fetchMock: ReturnType<typeof mockFetch>, path: string) {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => init?.method === 'POST' && new URL(String(input), 'http://localhost').pathname === path,
  )
  return call ? JSON.parse(String(call[1]!.body)) : undefined
}

describe('CreatePage', () => {
  it('members can only create for themselves', async () => {
    const fetchMock = mockFetch(handler)
    renderPage(<Page />, { actingAs: MEMBER })
    await userEvent.type(await screen.findByLabelText('Name'), 'Laundry')

    expect(screen.queryByRole('combobox', { name: 'Assigned to' })).not.toBeInTheDocument()
    expect(screen.getByText('Bo (you)')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Create event' }))
    await waitFor(() =>
      expect(posted(fetchMock, '/api/events')).toMatchObject({ name: 'Laundry', assignee_id: 2, created_by_id: 2 }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Created “Laundry”')
  })

  it('admins can assign to others', async () => {
    const fetchMock = mockFetch(handler)
    renderPage(<Page />, { actingAs: ADMIN })
    await userEvent.type(await screen.findByLabelText('Name'), 'Mow lawn')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assigned to' }), 'Bo')
    await userEvent.click(screen.getByRole('button', { name: 'Create event' }))
    await waitFor(() =>
      expect(posted(fetchMock, '/api/events')).toMatchObject({ assignee_id: 2, created_by_id: 1 }),
    )
  })

  it('creates a weekly schedule from the recurrence builder', async () => {
    const fetchMock = mockFetch(handler)
    renderPage(<Page />, { actingAs: ADMIN })
    await userEvent.click(await screen.findByRole('tab', { name: 'Recurring schedule' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Bins')
    await userEvent.selectOptions(screen.getByLabelText('Repeats'), 'weekly')
    await userEvent.click(screen.getByRole('button', { name: 'Thu' })) // Mon is preselected
    expect(screen.getByText('Every Mon, Thu at 09:00')).toBeInTheDocument()
    expect(await screen.findByText(/Mar 7/)).toBeInTheDocument() // preview rendered

    await userEvent.click(screen.getByRole('button', { name: 'Create schedule' }))
    await waitFor(() =>
      expect(posted(fetchMock, '/api/schedules')).toMatchObject({
        name: 'Bins',
        cron_expression: '0 9 * * 1,4',
        active_duration: 86400,
        assignee_id: 1,
      }),
    )
  })
})

describe('CreatePage draft', () => {
  // Routes so we can leave the page and come back, plus a way to switch acting-as user.
  function Elsewhere() {
    const { setCurrentUserId } = useCurrentUser()
    return (
      <div>
        <p>Elsewhere</p>
        <Link to="/new">Back to New</Link>
        <button type="button" onClick={() => setCurrentUserId(MEMBER.id)}>
          Act as Bo
        </button>
        <button type="button" onClick={() => setCurrentUserId(ADMIN.id)}>
          Act as Ada
        </button>
      </div>
    )
  }
  const routes = [
    { path: '/new', element: <><Page /><Link to="/elsewhere">Leave</Link></> },
    { path: '/elsewhere', element: <Elsewhere /> },
    { path: '/schedules/:id/edit', element: <WhenUserLoaded><EditSchedulePage /></WhenUserLoaded> },
  ]

  afterEach(() => sessionStorage.clear())

  it('carries shared fields between the one-off and recurring tabs', async () => {
    mockFetch(handler)
    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    await userEvent.type(await screen.findByLabelText('Name'), 'Mow lawn')
    await userEvent.type(screen.getByLabelText('Description'), 'Front and back')
    await userEvent.selectOptions(screen.getByLabelText('Priority'), '1')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assigned to' }), 'Bo')

    await userEvent.click(screen.getByRole('tab', { name: 'Recurring schedule' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Mow lawn')
    expect(screen.getByLabelText('Description')).toHaveValue('Front and back')
    expect(screen.getByLabelText('Priority')).toHaveValue('1')
    expect(screen.getByRole('combobox', { name: 'Assigned to' })).toHaveValue('2')

    await userEvent.type(screen.getByLabelText('Name'), ' weekly')
    await userEvent.click(screen.getByRole('tab', { name: 'One-off event' }))
    expect(screen.getByLabelText('Name')).toHaveValue('Mow lawn weekly')
  })

  it('keeps the draft when leaving the page and coming back', async () => {
    mockFetch(handler)
    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    await userEvent.click(await screen.findByRole('tab', { name: 'Recurring schedule' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Bins')
    await userEvent.selectOptions(screen.getByLabelText('Repeats'), 'weekly')
    await userEvent.click(screen.getByRole('button', { name: 'Thu' }))

    await userEvent.click(screen.getByRole('link', { name: 'Leave' }))
    await screen.findByText('Elsewhere')
    await userEvent.click(screen.getByRole('link', { name: 'Back to New' }))

    expect(await screen.findByRole('tab', { name: 'Recurring schedule' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Name')).toHaveValue('Bins')
    expect(screen.getByText('Every Mon, Thu at 09:00')).toBeInTheDocument()
  })

  it('clears after a successful create, and on Clear', async () => {
    mockFetch(handler)
    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    await userEvent.type(await screen.findByLabelText('Name'), 'Call plumber')
    await userEvent.click(screen.getByRole('button', { name: 'Create event' }))
    await screen.findByRole('status')
    expect(screen.getByLabelText('Name')).toHaveValue('')

    await userEvent.type(screen.getByLabelText('Name'), 'Oops')
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })

  it('keeps a separate draft per acting-as user', async () => {
    mockFetch(handler)
    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    await userEvent.type(await screen.findByLabelText('Name'), "Ada's task")

    await userEvent.click(screen.getByRole('link', { name: 'Leave' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Act as Bo' }))
    await userEvent.click(screen.getByRole('link', { name: 'Back to New' }))
    expect(await screen.findByLabelText('Name')).toHaveValue('')

    await userEvent.click(screen.getByRole('link', { name: 'Leave' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Act as Ada' }))
    await userEvent.click(screen.getByRole('link', { name: 'Back to New' }))
    expect(await screen.findByLabelText('Name')).toHaveValue("Ada's task")
  })

  it('editing a schedule neither shows nor changes the New draft', async () => {
    mockFetch((url, init) =>
      url.pathname === '/api/schedules/1' ? makeSchedule({ name: 'Existing', assignee_id: ADMIN.id }) : handler(url, init),
    )
    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    await userEvent.type(await screen.findByLabelText('Name'), 'Draft name')
    cleanup()

    renderRoutes(routes, { path: '/schedules/1/edit', actingAs: ADMIN })
    const name = await screen.findByLabelText('Name')
    expect(name).toHaveValue('Existing')
    await userEvent.type(name, ' edited')
    cleanup()

    renderRoutes(routes, { path: '/new', actingAs: ADMIN })
    expect(await screen.findByLabelText('Name')).toHaveValue('Draft name')
  })
})
