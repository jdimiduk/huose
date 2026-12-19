import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ButtonHTMLAttributes, type DragEvent } from 'react'
import { Link } from 'react-router'
import { api, userImageUrl, type Board, type EventStatus, type User } from '../api'
import { StatusFilter } from '../components/StatusFilter'
import { TaskCard } from '../components/TaskCard'
import { Button } from '../components/ui'
import { useCurrentUser } from '../currentUserContext'
import { useStatusFilter } from '../lib/statusFilter'

const COLUMN_LIMIT = 200

/** The shared board layout, with optimistic saves (rolled back if the server refuses). */
function useBoard() {
  const queryClient = useQueryClient()
  const board = useQuery({
    queryKey: ['board'],
    queryFn: api.getBoard,
    refetchInterval: 60_000, // pick up layout changes made on other devices
  })
  const save = useMutation({
    mutationFn: (userIds: number[]) => api.setBoard(userIds),
    onMutate: async (userIds) => {
      await queryClient.cancelQueries({ queryKey: ['board'] })
      const previous = queryClient.getQueryData<Board>(['board'])
      queryClient.setQueryData<Board>(['board'], { user_ids: userIds })
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (context?.previous) queryClient.setQueryData(['board'], context.previous)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['board'] }),
  })
  return { board, save }
}

interface ColumnControls {
  index: number
  count: number
  move: (from: number, to: number) => void
  remove: () => void
  dragging: number | null
  setDragging: (index: number | null) => void
}

function Column({
  user,
  isMe,
  statuses,
  controls,
}: {
  user: User
  isMe: boolean
  statuses: EventStatus[]
  controls: ColumnControls | null // null: the viewer can't change the layout
}) {
  const [dropHere, setDropHere] = useState(false)
  const events = useQuery({
    queryKey: ['events', [user.id], statuses],
    queryFn: () => api.listEvents({ assigneeIds: [user.id], statuses, limit: COLUMN_LIMIT }),
    refetchInterval: 60_000,
  })
  const name = isMe ? `${user.name} (you)` : user.name
  const image = userImageUrl(user)

  // Dragging a header onto another column moves it to that column's place.
  const dragging = controls?.dragging ?? null
  const canDrop = controls !== null && dragging !== null && dragging !== controls.index
  const dropProps = controls && {
    onDragOver: (e: DragEvent) => {
      if (!canDrop) return
      e.preventDefault()
      setDropHere(true)
    },
    onDragLeave: () => setDropHere(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setDropHere(false)
      if (canDrop) controls.move(dragging, controls.index)
      controls.setDragging(null)
    },
  }

  return (
    <section
      aria-label={user.name}
      {...dropProps}
      className={`flex min-w-64 flex-1 flex-col ring-2 ring-inset transition-shadow ${
        dropHere ? 'ring-teal-500' : 'ring-transparent'
      } ${controls && dragging === controls.index ? 'opacity-50' : ''}`}
    >
      <header
        draggable={controls !== null}
        onDragStart={(e) => {
          e.dataTransfer?.setData('text/plain', user.name) // Firefox won't start a drag without data
          controls?.setDragging(controls.index)
        }}
        onDragEnd={() => controls?.setDragging(null)}
        className={`flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-3 py-2 ${
          controls ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        title={controls ? 'Drag to reorder' : undefined}
      >
        <h2 className="min-w-0 flex-1 truncate font-medium text-slate-900">{name}</h2>
        <span className="rounded-full bg-white px-2 text-xs text-slate-500 ring-1 ring-slate-200" aria-label="Task count">
          {events.data ? events.data.length : '…'}
        </span>
        {controls && (
          <span className="flex">
            <IconButton
              label={`Move ${user.name} left`}
              disabled={controls.index === 0}
              onClick={() => controls.move(controls.index, controls.index - 1)}
            >
              ←
            </IconButton>
            <IconButton
              label={`Move ${user.name} right`}
              disabled={controls.index === controls.count - 1}
              onClick={() => controls.move(controls.index, controls.index + 1)}
            >
              →
            </IconButton>
            <IconButton label={`Remove ${user.name} from board`} onClick={controls.remove} className="hover:text-red-700">
              ×
            </IconButton>
          </span>
        )}
      </header>

      {/* The person's picture fills the column; opaque cards cover it, so it shows through
          only below them, and in full once everything is done. */}
      <div
        data-testid="column-body"
        className="flex-1 bg-cover bg-center"
        style={image ? { backgroundImage: `url("${image}")` } : undefined}
      >
        {events.isLoading ? (
          <p className="bg-white p-3 text-sm text-slate-500">Loading…</p>
        ) : events.error ? (
          <p className="bg-white p-3 text-sm text-red-600">Couldn't load tasks: {events.error.message}</p>
        ) : events.data!.length === 0 ? (
          !image && <p className="p-6 text-center text-sm text-slate-400">Nothing here</p>
        ) : (
          <ul className="divide-y divide-slate-200 border-b border-slate-200">
            {events.data!.map((e) => (
              <TaskCard key={e.id} event={e} compact />
            ))}
          </ul>
        )}
        {events.data && events.data.length >= COLUMN_LIMIT && (
          <p className="border-b border-slate-200 bg-white p-2 text-center text-xs text-slate-500">
            Showing the first {COLUMN_LIMIT}.
          </p>
        )}
      </div>
    </section>
  )
}

function IconButton({
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`h-7 w-7 rounded text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30 disabled:hover:bg-transparent ${className}`}
      {...props}
    />
  )
}

function AddPerson({ options, onAdd }: { options: User[]; onAdd: (id: number) => void }) {
  if (options.length === 0) return null
  return (
    <select
      aria-label="Add person to board"
      value=""
      onChange={(e) => e.target.value && onAdd(Number(e.target.value))}
      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
    >
      <option value="">+ Add person…</option>
      {options.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </select>
  )
}

export default function BoardPage() {
  const { currentUser, users, isAdmin } = useCurrentUser()
  const me = currentUser!
  const [statuses, setStatuses] = useStatusFilter()
  const { board, save } = useBoard()
  const [dragging, setDragging] = useState<number | null>(null)

  const byId = new Map(users.map((u) => [u.id, u]))
  const columns = (board.data?.user_ids ?? []).filter((id) => byId.has(id)) // skip deleted users
  const notOnBoard = users.filter((u) => !columns.includes(u.id)).sort((a, b) => a.name.localeCompare(b.name))

  const move = (from: number, to: number) => {
    const next = [...columns]
    const [id] = next.splice(from, 1)
    next.splice(to, 0, id)
    save.mutate(next)
  }

  return (
    // Fills the window's height (App makes <main> a flex column here) so pictures have room.
    <div className="flex flex-1 flex-col space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Board</h1>
          <p className="text-sm text-slate-500">
            Everyone's tasks side by side.{isAdmin && ' Drag a name, or use the arrows, to reorder.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isAdmin && columns.length > 0 && (
            <AddPerson options={notOnBoard} onAdd={(id) => save.mutate([...columns, id])} />
          )}
          <Link to="/new" className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800">
            + New
          </Link>
        </div>
      </div>

      <StatusFilter selected={statuses} setSelected={setStatuses} />
      {save.error && <p className="text-sm text-red-600">Couldn't save the board: {save.error.message}</p>}

      {board.isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : board.error ? (
        <p className="text-sm text-red-600">Couldn't load the board: {board.error.message}</p>
      ) : columns.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">No one is on the board yet.</p>
          {isAdmin ? (
            <div className="mt-3 flex items-center justify-center gap-3">
              <Button variant="primary" onClick={() => save.mutate([me.id, ...notOnBoard.filter((u) => u.id !== me.id).map((u) => u.id)])}>
                Add everyone
              </Button>
              <AddPerson options={notOnBoard} onAdd={(id) => save.mutate([id])} />
            </div>
          ) : (
            <p className="mt-1 text-sm text-slate-500">An admin can choose who appears here.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-1 divide-x divide-slate-200 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
          {columns.map((id, index) => (
            <Column
              key={id}
              user={byId.get(id)!}
              isMe={id === me.id}
              statuses={statuses}
              controls={
                isAdmin
                  ? {
                      index,
                      count: columns.length,
                      move,
                      remove: () => save.mutate(columns.filter((x) => x !== id)),
                      dragging,
                      setDragging,
                    }
                  : null
              }
            />
          ))}
        </div>
      )}
    </div>
  )
}
