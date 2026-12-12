import { useQuery } from '@tanstack/react-query'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { api } from './api'
import { Ctx, type CurrentUserContext } from './currentUserContext'

// Stand-in for real authentication: the person picks who they are acting as.
const STORAGE_KEY = 'huose.currentUserId'

function storedId(): number | null {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? Number(raw) : null
}

export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: api.listUsers })
  const [selectedId, setSelectedId] = useState<number | null>(storedId)

  const setCurrentUserId = useCallback((id: number) => {
    localStorage.setItem(STORAGE_KEY, String(id))
    setSelectedId(id)
  }, [])

  const value = useMemo<CurrentUserContext>(() => {
    const users = usersQuery.data ?? []
    // Fall back to the first user if nothing (or a since-deleted user) is selected.
    const currentUser = users.find((u) => u.id === selectedId) ?? users[0] ?? null
    return {
      users,
      isLoading: usersQuery.isLoading,
      error: usersQuery.error,
      currentUser,
      isAdmin: currentUser?.role === 'admin',
      setCurrentUserId,
    }
  }, [usersQuery.data, usersQuery.isLoading, usersQuery.error, selectedId, setCurrentUserId])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
