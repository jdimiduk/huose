// Typed client for the Huose API. Types mirror src/huose/schemas.py.

export type UserRole = 'admin' | 'member'
export type EventStatus = 'scheduled' | 'active' | 'late' | 'completed' | 'ignored' | 'backlogged'

export const EVENT_STATUSES: EventStatus[] = [
  'active',
  'late',
  'scheduled',
  'completed',
  'ignored',
  'backlogged',
]
export const OPEN_STATUSES: EventStatus[] = ['scheduled', 'active', 'late']

export interface User {
  id: number
  name: string
  role: UserRole
  created_at: string
  updated_at: string
  /** Set when the user has a picture; changes whenever it does. */
  image_version: number | null
}

/** URL of a user's picture (versioned, so browsers can cache it forever), or null. */
export function userImageUrl(user: Pick<User, 'id' | 'image_version'>): string | null {
  return user.image_version == null ? null : `/api/users/${user.id}/image?v=${user.image_version}`
}

export interface HuoseEvent {
  id: number
  name: string
  description: string | null
  status: EventStatus
  effective_status: EventStatus
  priority: number
  starts_at: string | null
  active_duration: string | null // ISO-8601 duration
  late_at: string | null
  completed_at: string | null
  schedule_id: number | null
  assignee_id: number | null
  created_by_id: number | null
  created_at: string
  updated_at: string
}

export interface Schedule {
  id: number
  name: string
  description: string | null
  cron_expression: string
  timezone: string
  active_duration: string
  priority: number
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  last_generated_at: string | null
  next_occurrence: string | null // null when paused or finished
  assignee_id: number | null
  created_by_id: number | null
}

/** The shared board's columns, as user ids from left to right. */
export interface Board {
  user_ids: number[]
}

export interface Occurrences {
  schedule_id: number | null
  timezone: string
  occurrences: string[]
}

export interface EventInput {
  name: string
  description?: string | null
  priority?: number
  starts_at?: string | null
  active_duration?: number | null // seconds
  assignee_id?: number | null
  created_by_id?: number | null
}

export interface ScheduleInput {
  name: string
  description?: string | null
  cron_expression: string
  timezone: string
  active_duration: number // seconds
  priority?: number
  assignee_id?: number | null
  created_by_id?: number | null
}

interface ValidationIssue {
  loc: (string | number)[]
  msg: string
}

export class ApiError extends Error {
  status: number
  /** Field name -> message, for 422 validation errors on body/query fields. */
  fieldErrors: Record<string, string>

  constructor(status: number, detail: unknown) {
    const fieldErrors: Record<string, string> = {}
    let message = `Request failed (${status})`
    if (typeof detail === 'string') {
      message = detail
    } else if (Array.isArray(detail)) {
      const issues = detail as ValidationIssue[]
      for (const issue of issues) {
        const field = issue.loc.at(-1)
        const msg = issue.msg.replace(/^Value error, /, '')
        if (typeof field === 'string' && issue.loc.length > 1) fieldErrors[field] = msg
      }
      message = issues.map((i) => i.msg.replace(/^Value error, /, '')).join('; ')
    }
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  // A Blob (e.g. an image file) is sent as-is with its own type; anything else as JSON.
  const raw = body instanceof Blob
  const res = await fetch(`/api${path}`, {
    method,
    headers:
      body === undefined ? undefined : { 'Content-Type': raw ? body.type || 'application/octet-stream' : 'application/json' },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  })
  if (!res.ok) {
    let detail: unknown
    try {
      detail = (await res.json()).detail
    } catch {
      detail = undefined
    }
    throw new ApiError(res.status, detail)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

function query(params: Record<string, string | number | (string | number)[] | undefined>) {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) q.append(key, String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const api = {
  listUsers: () => request<User[]>('GET', `/users${query({ limit: 200 })}`),
  createUser: (body: { name: string; role: UserRole }) => request<User>('POST', '/users', body),
  uploadUserImage: (id: number, image: Blob) => request<User>('PUT', `/users/${id}/image`, image),
  deleteUserImage: (id: number) => request<void>('DELETE', `/users/${id}/image`),

  /** `assigneeIds` omitted means everyone's events. */
  listEvents: (params: { assigneeIds?: number[]; statuses: EventStatus[]; limit?: number }) =>
    request<HuoseEvent[]>(
      'GET',
      `/events${query({ assignee_id: params.assigneeIds, status: params.statuses, limit: params.limit ?? 200 })}`,
    ),
  createEvent: (body: EventInput) => request<HuoseEvent>('POST', '/events', body),
  setEventStatus: (id: number, status: EventStatus) =>
    request<HuoseEvent>('PATCH', `/events/${id}`, { status }),

  listSchedules: (params: { assigneeId?: number } = {}) =>
    request<Schedule[]>('GET', `/schedules${query({ assignee_id: params.assigneeId, limit: 200 })}`),
  getSchedule: (id: number) => request<Schedule>('GET', `/schedules/${id}`),
  createSchedule: (body: ScheduleInput) => request<Schedule>('POST', '/schedules', body),
  updateSchedule: (id: number, patch: Partial<ScheduleInput> & { is_active?: boolean }) =>
    request<Schedule>('PATCH', `/schedules/${id}`, patch),
  deleteSchedule: (id: number) => request<void>('DELETE', `/schedules/${id}`),
  previewSchedule: (cron: string, timezone: string, count = 5) =>
    request<Occurrences>(
      'GET',
      `/schedules/preview${query({ cron_expression: cron, timezone, count })}`,
    ),

  getBoard: () => request<Board>('GET', '/board'),
  setBoard: (userIds: number[]) => request<Board>('PUT', '/board', { user_ids: userIds }),
}
