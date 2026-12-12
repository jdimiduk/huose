import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useCurrentUser } from '../currentUserContext'
import { ADMIN, makeEvent, MEMBER, mockFetch, renderPage } from '../test/utils'
import CreatePage from './CreatePage'

function Page() {
  const { currentUser } = useCurrentUser()
  return currentUser ? <CreatePage /> : null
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
