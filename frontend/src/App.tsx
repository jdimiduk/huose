import { NavLink, Outlet, useMatch } from 'react-router'
import { FirstUserSetup, UserPicker } from './components/UserPicker'
import { useCurrentUser } from './currentUserContext'
import { NewDraftProvider } from './newDraft'

function NavItem({ to, children }: { to: string; children: string }) {
  return (
    <NavLink
      to={to}
      end={to === '/'} // "/schedules" stays highlighted on /schedules/:id/edit
      className={({ isActive }) =>
        `rounded-md px-3 py-1.5 text-sm font-medium ${
          isActive ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:text-slate-900'
        }`
      }
    >
      {children}
    </NavLink>
  )
}

export default function App() {
  const { isLoading, error, currentUser } = useCurrentUser()
  // The board's columns need the full window width; other pages read better narrow.
  const onBoard = useMatch('/board') !== null
  const width = onBoard ? 'max-w-none' : 'max-w-4xl'

  let body
  if (isLoading) body = <p className="mt-16 text-center text-sm text-slate-500">Loading…</p>
  else if (error)
    body = (
      <p className="mt-16 text-center text-sm text-red-600">
        Can't reach the server: {error.message}
      </p>
    )
  else if (!currentUser) body = <FirstUserSetup />
  // Keyed by user so form state resets when switching who you are acting as.
  else
    body = (
      // The draft provider sits outside the per-user Outlet so New-page drafts survive navigation.
      <NewDraftProvider>
        <Outlet key={currentUser.id} />
      </NewDraftProvider>
    )

  return (
    // On the board, the page is a flex column so the board can stretch to the window's bottom.
    <div className={`min-h-screen bg-slate-50 text-slate-900 ${onBoard ? 'flex flex-col' : ''}`}>
      <header className="relative border-b border-slate-200 bg-white">
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-3 px-4 py-3`}>
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-2 font-semibold text-slate-900">
              <img src="/favicon.svg" alt="" className="h-6 w-6" />
              Huose
            </span>
            {currentUser && (
              <nav className="flex gap-1">
                <NavItem to="/">My tasks</NavItem>
                <NavItem to="/board">Board</NavItem>
                <NavItem to="/schedules">Schedules</NavItem>
                <NavItem to="/new">New</NavItem>
                <NavItem to="/profile">Profile</NavItem>
              </nav>
            )}
          </div>
          <UserPicker />
        </div>
      </header>
      <main className={`mx-auto ${width} px-4 py-8 ${onBoard ? 'flex w-full flex-1 flex-col' : ''}`}>{body}</main>
    </div>
  )
}
