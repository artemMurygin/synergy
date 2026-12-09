import { contextBridge, ipcRenderer } from 'electron'
import { createAppInfoBridge } from './app-info-bridge-impl'
import { createAuthBridge } from './auth-bridge-impl'
import { createNotificationsBridge } from './notifications-bridge-impl'
import { createPortalBridge } from './portal-bridge-impl'
import { createServerBridge } from './server-bridge-impl'
import { createUpdateBridge } from './update-bridge-impl'

const api = {
  platform: process.platform,
  appInfo: createAppInfoBridge(ipcRenderer),
  auth: createAuthBridge(ipcRenderer),
  notifications: createNotificationsBridge(ipcRenderer),
  portal: createPortalBridge(ipcRenderer),
  server: createServerBridge(ipcRenderer),
  update: createUpdateBridge(ipcRenderer)
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
