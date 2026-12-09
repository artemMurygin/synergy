import { UPDATE_CHANNELS, type UpdateStateView } from '../../../preload/update-bridge'
import type { IpcMainPort, WindowPort } from '../../auth/interface/auth-ipc'
import type { ClockPort, TimerHandle } from '../application/clock.port'
import type { UpdateController } from '../application/update-controller'
import { toView, type UpdateState } from '../domain/update-state'

export const PROGRESS_THROTTLE_MS = 250

export type UpdateControllerPort = Pick<
  UpdateController,
  'getState' | 'accept' | 'postpone' | 'retry' | 'dismissError' | 'restartNow' | 'onChange'
>

interface UpdateIpcDependencies {
  ipcMain: IpcMainPort
  controller: UpdateControllerPort
  getWindows: () => readonly WindowPort[]
  getVersion: () => string
  clock: ClockPort
}

/** IPC обновления: команды renderer -> контроллер, смена состояния -> `update:stateChanged` во все окна. */
export function registerUpdateIpc({ ipcMain, controller, getWindows, getVersion, clock }: UpdateIpcDependencies): () => void {
  ipcMain.handle(UPDATE_CHANNELS.getState, () => toView(controller.getState(), getVersion()))
  ipcMain.handle(UPDATE_CHANNELS.accept, () => { controller.accept(); })
  ipcMain.handle(UPDATE_CHANNELS.postpone, () => { controller.postpone(); })
  ipcMain.handle(UPDATE_CHANNELS.retry, () => { controller.retry(); })
  ipcMain.handle(UPDATE_CHANNELS.dismissError, () => { controller.dismissError(); })
  ipcMain.handle(UPDATE_CHANNELS.restartNow, () => { controller.restartNow(); })

  let lastView: UpdateStateView | undefined
  let lastSentAt = 0
  let pending: UpdateStateView | undefined
  let timer: TimerHandle | undefined

  const send = (view: UpdateStateView): void => {
    lastView = view
    lastSentAt = clock.now()
    for (const window of getWindows()) window.webContents.send(UPDATE_CHANNELS.stateChanged, view)
  }

  const cancelPending = (): void => {
    if (timer !== undefined) clock.clear(timer)
    timer = undefined
    pending = undefined
  }

  const handleChange = (state: UpdateState): void => {
    const view = toView(state, getVersion())
    if (lastView && JSON.stringify(lastView) === JSON.stringify(view)) {
      cancelPending()
      return
    }
    const progressOnly = view.status === 'downloading' && lastView?.status === 'downloading'
    if (!progressOnly) {
      cancelPending()
      send(view)
      return
    }
    const elapsed = clock.now() - lastSentAt
    if (elapsed >= PROGRESS_THROTTLE_MS) {
      cancelPending()
      send(view)
      return
    }
    pending = view
    timer ??= clock.setTimeout(() => {
      const next = pending
      timer = undefined
      pending = undefined
      if (next) send(next)
    }, PROGRESS_THROTTLE_MS - elapsed)
  }

  const unsubscribe = controller.onChange(handleChange)

  return () => {
    unsubscribe()
    cancelPending()
  }
}
