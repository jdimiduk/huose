import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import App from './App'
import { CurrentUserProvider } from './currentUser'
import './index.css'
import BoardPage from './pages/BoardPage'
import CreatePage from './pages/CreatePage'
import EditSchedulePage from './pages/EditSchedulePage'
import ProfilePage from './pages/ProfilePage'
import SchedulesPage from './pages/SchedulesPage'
import TasksPage from './pages/TasksPage'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
})

const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <TasksPage /> },
      { path: 'board', element: <BoardPage /> },
      { path: 'new', element: <CreatePage /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'schedules', element: <SchedulesPage /> },
      { path: 'schedules/:id/edit', element: <EditSchedulePage /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <CurrentUserProvider>
        <RouterProvider router={router} />
      </CurrentUserProvider>
    </QueryClientProvider>
  </StrictMode>,
)
