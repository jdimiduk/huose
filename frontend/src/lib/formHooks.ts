import { useEffect, useState } from 'react'

export function useDebounced<T>(value: T, ms = 400): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

/** Name / description / priority / assignee, shared by the event and schedule forms. */
export interface Common {
  name: string
  description: string
  priority: number
  assigneeId: number | null
}
