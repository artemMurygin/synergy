import { LayoutModeProvider, ToastProvider } from '@synergy/ui-kit'
import { UpdateGate } from '@/features/app-update'
import { AuthGate } from '@/features/auth'
import { ChatsScreen } from '@/features/chat'
import { TasksPage } from '@/features/tasks'
import { AppShell } from '@/layouts/AppShell'

export default function App() {
  return (
    <LayoutModeProvider mode="desktop">
      <ToastProvider>
        <UpdateGate />
        <AuthGate>
          <AppShell chats={<ChatsScreen />} tasks={<TasksPage />} />
        </AuthGate>
      </ToastProvider>
    </LayoutModeProvider>
  )
}
