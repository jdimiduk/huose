import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import type { User } from '../api'
import { useCurrentUser } from '../currentUserContext'
import { ADMIN, makeEvent, MEMBER, mockFetch, renderPage } from '../test/utils'
import BoardPage from './BoardPage'

const CY: User = { id: 3, name: 'Cy', role: 'member', created_at: '', updated_at: '', image_version: null }

// BoardPage expects a current user (App only renders it once one is loaded).
function WhenUserLoaded({ children }: { children: ReactElement }) {
  const { currentUser } = useCurrentUser()
  return currentUser ? children : null
}
const page = <WhenUserLoaded><BoardPage /></WhenUserLoaded>

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** A fake server: the board layout is kept between requests, like the real one. */
function fakeServer(initialBoard: number[]) {
  let board = initialBoard
  const fetchMock = mockFetch((url, init) => {
    if (url.pathname === '/api/users') return [ADMIN, MEMBER, CY]
    if (url.pathname === '/api/board') {
      if (init?.method === 'PUT') board = JSON.parse(String(init.body)).user_ids
      return { user_ids: board }
    }
    if (url.pathname.startsWith('/api/events/')) return makeEvent({ status: 'completed', effective_status: 'completed' })
    // Ada has one task, Bo has one, Cy has none.
    const assignee = Number(url.searchParams.get('assignee_id'))
    if (assignee === ADMIN.id) return [makeEvent({ id: 11, name: 'Review budget', assignee_id: ADMIN.id })]
    if (assignee === MEMBER.id) return [makeEvent({ id: 12, name: 'Clean gutters', assignee_id: MEMBER.id })]
    return []
  })
  const requests = () => fetchMock.mock.calls.map(([input, init]) => ({ url: new URL(String(input), 'http://localhost'), init }))
  const puts = () =>
    requests()
      .filter(({ url, init }) => url.pathname === '/api/board' && init?.method === 'PUT')
      .map(({ init }) => JSON.parse(String(init!.body)).user_ids)
  return { requests, puts }
}

const columnNames = () => screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))

describe('BoardPage', () => {
  it('shows a column per person in board order, keeping empty ones', async () => {
    const server = fakeServer([CY.id, ADMIN.id, MEMBER.id])
    renderPage(page, { actingAs: MEMBER })

    expect(await screen.findByText('Review budget')).toBeInTheDocument()
    expect(columnNames()).toEqual(['Cy', 'Ada', 'Bo'])
    const cy = screen.getByRole('region', { name: 'Cy' })
    expect(await within(cy).findByText('Nothing here')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Bo' })).getByRole('heading', { level: 2 })).toHaveTextContent('Bo (you)')

    const asked = server
      .requests()
      .filter(({ url }) => url.pathname === '/api/events')
      .map(({ url }) => url.searchParams.getAll('assignee_id'))
    expect(asked).toEqual(expect.arrayContaining([['3'], ['1'], ['2']]))
  })

  it('lets anyone act on tasks, but only admins change the layout', async () => {
    const server = fakeServer([ADMIN.id, MEMBER.id])
    renderPage(page, { actingAs: MEMBER })
    const ada = await screen.findByRole('region', { name: 'Ada' })
    await userEvent.click(await within(ada).findByRole('button', { name: 'Complete' }))
    await waitFor(() => {
      const patch = server.requests().find(({ init }) => init?.method === 'PATCH')
      expect(patch?.url.pathname).toBe('/api/events/11')
    })

    expect(screen.queryByRole('button', { name: /^Move / })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Add person to board' })).not.toBeInTheDocument()
    expect(within(ada).getByRole('heading', { level: 2 }).closest('header')).not.toHaveAttribute('draggable', 'true')
  })

  it('lets an admin add, remove and reorder people', async () => {
    const server = fakeServer([ADMIN.id, MEMBER.id])
    renderPage(page, { actingAs: ADMIN })
    await screen.findByRole('region', { name: 'Bo' })

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Add person to board' }), 'Cy')
    await waitFor(() => expect(columnNames()).toEqual(['Ada', 'Bo', 'Cy']))
    expect(server.puts().at(-1)).toEqual([1, 2, 3])
    expect(screen.queryByRole('combobox', { name: 'Add person to board' })).not.toBeInTheDocument() // everyone's on

    expect(screen.getByRole('button', { name: 'Move Ada left' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Cy right' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Move Cy left' }))
    await waitFor(() => expect(columnNames()).toEqual(['Ada', 'Cy', 'Bo']))
    await userEvent.click(screen.getByRole('button', { name: 'Move Ada right' }))
    await waitFor(() => expect(columnNames()).toEqual(['Cy', 'Ada', 'Bo']))
    expect(server.puts().at(-1)).toEqual([3, 1, 2])

    await userEvent.click(screen.getByRole('button', { name: 'Remove Ada from board' }))
    await waitFor(() => expect(columnNames()).toEqual(['Cy', 'Bo']))
    expect(server.puts().at(-1)).toEqual([3, 2])
  })

  it('reorders by dragging a column header onto another column', async () => {
    const server = fakeServer([ADMIN.id, MEMBER.id, CY.id])
    renderPage(page, { actingAs: ADMIN })
    const ada = await screen.findByRole('region', { name: 'Ada' })
    const cy = screen.getByRole('region', { name: 'Cy' })

    fireEvent.dragStart(within(ada).getByRole('heading', { level: 2 }).closest('header')!)
    fireEvent.dragOver(cy)
    fireEvent.drop(cy)
    await waitFor(() => expect(columnNames()).toEqual(['Bo', 'Cy', 'Ada']))
    expect(server.puts().at(-1)).toEqual([2, 3, 1])
  })

  it('offers an admin "Add everyone" on an empty board', async () => {
    const server = fakeServer([])
    renderPage(page, { actingAs: ADMIN })
    await userEvent.click(await screen.findByRole('button', { name: 'Add everyone' }))
    await waitFor(() => expect(columnNames()).toEqual(['Ada', 'Bo', 'Cy']))
    expect(server.puts().at(-1)).toEqual([1, 2, 3])
  })

  it('tells members when no one is on the board', async () => {
    fakeServer([])
    renderPage(page, { actingAs: MEMBER })
    expect(await screen.findByText('An admin can choose who appears here.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add everyone' })).not.toBeInTheDocument()
  })

  it("shows each person's picture behind their column, in place of the empty message", async () => {
    mockFetch((url) => {
      if (url.pathname === '/api/users') return [{ ...ADMIN, image_version: 42 }, MEMBER]
      if (url.pathname === '/api/board') return { user_ids: [ADMIN.id, MEMBER.id] }
      return []
    })
    renderPage(page, { actingAs: ADMIN })
    const adaBody = within(await screen.findByRole('region', { name: 'Ada' })).getByTestId('column-body')
    const boBody = within(screen.getByRole('region', { name: 'Bo' })).getByTestId('column-body')

    expect(adaBody.style.backgroundImage).toBe('url("/api/users/1/image?v=42")')
    expect(boBody.style.backgroundImage).toBe('')
    expect(await within(boBody).findByText('Nothing here')).toBeInTheDocument()
    expect(within(adaBody).queryByText('Nothing here')).not.toBeInTheDocument()
  })

  it('applies the status filter to every column', async () => {
    const server = fakeServer([ADMIN.id, MEMBER.id])
    renderPage(page, { actingAs: ADMIN })
    await screen.findByText('Clean gutters')
    await userEvent.click(screen.getByRole('button', { name: 'backlogged' }))
    await waitFor(() => {
      const latest = server
        .requests()
        .filter(({ url }) => url.pathname === '/api/events' && url.searchParams.getAll('status').includes('backlogged'))
        .map(({ url }) => url.searchParams.get('assignee_id'))
      expect(new Set(latest)).toEqual(new Set(['1', '2']))
    })
  })
})
