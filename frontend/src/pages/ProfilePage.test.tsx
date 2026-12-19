import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import type { User } from '../api'
import { useCurrentUser } from '../currentUserContext'
import { ADMIN, MEMBER, mockFetch, renderPage } from '../test/utils'
import ProfilePage from './ProfilePage'

// ProfilePage expects a current user (App only renders it once one is loaded).
function WhenUserLoaded({ children }: { children: ReactElement }) {
  const { currentUser } = useCurrentUser()
  return currentUser ? children : null
}
const page = <WhenUserLoaded><ProfilePage /></WhenUserLoaded>

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** A fake server holding each user's picture version. */
function fakeServer(initial: Record<number, number | null> = {}) {
  const versions: Record<number, number | null> = { ...initial }
  const withVersion = (u: User): User => ({ ...u, image_version: versions[u.id] ?? null })
  const fetchMock = mockFetch((url, init) => {
    const m = url.pathname.match(/^\/api\/users\/(\d+)\/image$/)
    if (m) {
      const id = Number(m[1])
      if (init?.method === 'PUT') versions[id] = (versions[id] ?? 0) + 1
      if (init?.method === 'DELETE') {
        versions[id] = null
        return new Response(null, { status: 204 })
      }
      return withVersion([ADMIN, MEMBER].find((u) => u.id === id)!)
    }
    return [ADMIN, MEMBER].map(withVersion)
  })
  const imageRequests = () =>
    fetchMock.mock.calls
      .map(([input, init]) => ({ url: new URL(String(input), 'http://localhost'), init }))
      .filter(({ url }) => url.pathname.endsWith('/image'))
  return { imageRequests }
}

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'me.png', { type: 'image/png' })
const preview = () => screen.getByRole('img', { name: /picture$|^No picture$/ })

describe('ProfilePage', () => {
  it("lets a member upload their own picture, with no way to pick someone else", async () => {
    const server = fakeServer()
    renderPage(page, { actingAs: MEMBER, path: `/?user=${ADMIN.id}` })

    expect(await screen.findByText('No picture — the column stays white.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Person')).not.toBeInTheDocument()
    expect(preview()).toHaveAccessibleName('No picture')

    await userEvent.upload(screen.getByLabelText('Picture file'), png())
    await waitFor(() => expect(server.imageRequests()).toHaveLength(1))
    const [{ url, init }] = server.imageRequests()
    expect(url.pathname).toBe(`/api/users/${MEMBER.id}/image`) // their own, despite ?user=
    expect(init?.method).toBe('PUT')
    expect(new Headers(init!.headers).get('Content-Type')).toBe('image/png')
    expect(init?.body).toBeInstanceOf(Blob)

    expect(await screen.findByRole('button', { name: 'Change picture' })).toBeInTheDocument()
    expect(preview()).toHaveAccessibleName("Bo's picture")
    expect(preview().style.backgroundImage).toContain(`/api/users/${MEMBER.id}/image?v=1`)
  })

  it('removes a picture after confirming', async () => {
    const server = fakeServer({ [MEMBER.id]: 5 })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage(page, { actingAs: MEMBER })

    await userEvent.click(await screen.findByRole('button', { name: 'Remove picture' }))
    await waitFor(() => expect(server.imageRequests().at(-1)?.init?.method).toBe('DELETE'))
    expect(await screen.findByText('No picture — the column stays white.')).toBeInTheDocument()
  })

  it("lets an admin manage someone else's picture", async () => {
    const server = fakeServer()
    renderPage(page, { actingAs: ADMIN })
    await userEvent.selectOptions(await screen.findByLabelText('Person'), 'Bo')
    expect(screen.getByText('How Bo appears on the board.')).toBeInTheDocument()

    await userEvent.upload(screen.getByLabelText('Picture file'), png())
    await waitFor(() => expect(server.imageRequests()[0]?.url.pathname).toBe(`/api/users/${MEMBER.id}/image`))
  })

  it('refuses files that are not supported pictures', async () => {
    const server = fakeServer()
    renderPage(page, { actingAs: MEMBER })
    const input = await screen.findByLabelText('Picture file')
    fireEvent.change(input, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG, JPEG, WebP or GIF image.')
    expect(server.imageRequests()).toHaveLength(0)
  })
})
