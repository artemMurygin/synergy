import { app, BrowserWindow, ipcMain, nativeImage, net, safeStorage, shell } from 'electron'
import { join } from 'path'
import type { AuthService } from './auth/application/auth-service'
import { createAuthService } from './auth/auth-composition'
import { TokenVault } from './auth/infrastructure/token-vault'
import { registerAuthIpc } from './auth/interface/auth-ipc'
import { registerAppInfoIpc } from './app-info/app-info-ipc'
import { installAutoUpdateForApp } from './auto-update/auto-update-composition'
import { getPortalUrl } from './backend-config'
import { createBackendEndpointModule } from './backend-endpoint/backend-endpoint-composition'
import { registerServerIpc } from './backend-endpoint/interface/server-ipc'
import { installMediaPermissions } from './media-permissions'
import { install as installCcApi, registerScheme as registerCcApiScheme } from './cc-api-protocol'
import { createNotificationsConnection } from './notifications/notifications-composition'
import { createSwitchableNotifications } from './notifications/switchable-notifications'
import { registerNotificationsIpc } from './notifications/notifications-ipc'
import { registerPortalIpc } from './portal/portal-ipc'

registerCcApiScheme()

function isSafeExternalUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

// electron-builder embeds the OS icon in the packaged app itself; in `npm run dev`
// the app runs unpacked, so Electron falls back to its own default icon unless we
// set it explicitly from the same source file used to build the real icon.
const devIconPath = app.isPackaged ? undefined : join(app.getAppPath(), 'build/icon.png')

function createWindow(): void {
  const win = new BrowserWindow({
    // tasks list + 480px details panel need room; below 1280 the title column collapses
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    icon: devIconPath,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  })

  installMediaPermissions(win.webContents.session, process.env['ELECTRON_RENDERER_URL'])

  win.on('ready-to-show', () => { win.show(); })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // Block navigation away from the app (dev server or bundled file)
  win.webContents.on('will-navigate', (event, url) => {
    const appUrl = process.env['ELECTRON_RENDERER_URL']
    if (!appUrl || new URL(url).origin !== new URL(appUrl).origin) event.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(async () => {
  // On macOS BrowserWindow's `icon` option is ignored — the Dock icon must be set directly.
  if (devIconPath && process.platform === 'darwin') app.dock?.setIcon(nativeImage.createFromPath(devIconPath))
  registerAppInfoIpc({ ipcMain, getVersion: () => app.getVersion() })
  const { endpoint, createServer } = await createBackendEndpointModule({
    userDataPath: app.getPath('userData'),
    env: process.env['CC_BACKEND_URL'],
    fetchFn: (url, init) => net.fetch(url, init)
  })
  const auth: AuthService = createAuthService({
    getBaseUrl: () => endpoint.get(),
    fetchFn: (url, init) => net.fetch(url, init),
    vault: new TokenVault(safeStorage, join(app.getPath('userData'), 'refresh-token.bin'))
  })
  registerAuthIpc({ ipcMain, auth, getWindows: () => BrowserWindow.getAllWindows() })
  registerServerIpc({ ipcMain, server: createServer(auth) })
  installCcApi(() => endpoint.get(), auth)
  const notifications = createSwitchableNotifications({
    endpoint,
    create: (url) => createNotificationsConnection(url, auth)
  })
  registerNotificationsIpc({ ipcMain, socket: notifications, getWindows: () => BrowserWindow.getAllWindows() })
  registerPortalIpc({ ipcMain, portalUrl: getPortalUrl(), openExternal: (url) => shell.openExternal(url) })
  app.on('before-quit', () => { notifications.dispose(); })
  createWindow()
  auth.restore().catch(() => undefined)
  installAutoUpdateForApp({ ipcMain, getWindows: () => BrowserWindow.getAllWindows() })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
