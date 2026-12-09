import { UpdateAvailableDialog, UpdateProgressToast } from '@synergy/ui-kit'
import {
  acceptUpdate,
  dismissUpdateError,
  postponeUpdate,
  restartNow,
  retryUpdate,
  type UpdateStateView
} from './update.api'
import { useCountdown } from './use-countdown'
import { useUpdateState } from './use-update-state'

const BYTES_IN_MB = 1024 * 1024

const toMb = (bytes: number): number => Math.round(bytes / BYTES_IN_MB)

/** «29 из 85 МБ»: единица измерения общая для обеих величин. */
export function formatSize(transferred: number, total: number): string {
  return `${String(toMb(transferred))} из ${String(toMb(total))} МБ`
}

function ReadyToast({ restartAt }: { restartAt: number }) {
  const seconds = useCountdown(restartAt)
  return (
    <UpdateProgressToast
      variant="ready"
      title="Обновление загружено"
      description={`Перезапуск через ${String(seconds)} с`}
      actionLabel="Перезапустить сейчас"
      onAction={() => void restartNow()}
    />
  )
}

function renderState(state: UpdateStateView) {
  switch (state.status) {
    case 'idle':
      return null
    case 'available':
      return (
        <UpdateAvailableDialog
          open
          version={state.version}
          currentVersion={state.currentVersion}
          onAccept={() => void acceptUpdate()}
          onPostpone={() => void postponeUpdate()}
        />
      )
    case 'downloading':
      return (
        <UpdateProgressToast
          variant="downloading"
          title={`Загрузка обновления ${state.version}`}
          description={`${String(state.percent)}% · ${formatSize(state.transferred, state.total)}`}
          percent={state.percent}
        />
      )
    case 'ready':
      return <ReadyToast restartAt={state.restartAt} />
    case 'failed':
      return (
        <UpdateProgressToast
          variant="error"
          title="Не удалось загрузить обновление"
          description="Проверьте подключение к интернету."
          actionLabel="Повторить"
          onAction={() => void retryUpdate()}
          onClose={() => void dismissUpdateError()}
        />
      )
  }
}

/** Контейнер обновления: состояние из main -> окно предложения или тост. */
export function UpdateGate() {
  return renderState(useUpdateState())
}
