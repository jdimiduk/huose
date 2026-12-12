import { createContext, useContext } from 'react'
import type { User } from './api'

export interface CurrentUserContext {
  users: User[]
  isLoading: boolean
  error: Error | null
  currentUser: User | null
  isAdmin: boolean
  setCurrentUserId: (id: number) => void
}

export const Ctx = createContext<CurrentUserContext | null>(null)

export function useCurrentUser(): CurrentUserContext {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useCurrentUser must be used inside CurrentUserProvider')
  return ctx
}
