import type { UpdateStateView } from '../../../../preload/update-bridge'

export type { UpdateStateView }

export function getUpdateState(): Promise<UpdateStateView> {
  return window.api.update.getState()
}

export function onUpdateStateChanged(listener: (state: UpdateStateView) => void): () => void {
  return window.api.update.onStateChanged(listener)
}

export const acceptUpdate = (): Promise<void> => window.api.update.accept()
export const postponeUpdate = (): Promise<void> => window.api.update.postpone()
export const retryUpdate = (): Promise<void> => window.api.update.retry()
export const dismissUpdateError = (): Promise<void> => window.api.update.dismissError()
export const restartNow = (): Promise<void> => window.api.update.restartNow()
