import { app, BrowserWindow, ipcMain, type IpcMainEvent } from 'electron'
import { join } from 'path'
import {
  PROMPTER_IPC_CHANNELS,
  PrompterConfigSchema,
  WindowModeSchema,
  type PrompterEvent
} from '../shared/contracts'
import { handlePushAudioPayload } from './ipc-handlers'
import type { PrompterBackend } from './prompter/backend-port'
import { TsCloudPrompterBackend } from './prompter/ts-cloud-backend'
import { ConfigStore } from './storage/config-store'
import { STUDIO_BOUNDS, WindowManager } from './window-manager'

let mainWindow: BrowserWindow | null = null
let windowManager: WindowManager | null = null
let configStore: ConfigStore | null = null
const backend: PrompterBackend = new TsCloudPrompterBackend()

function sendToRenderer<T>(channel: string, payload: T): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send(channel, payload)
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: STUDIO_BOUNDS.width,
    height: STUDIO_BOUNDS.height,
    minWidth: STUDIO_BOUNDS.minWidth,
    minHeight: STUDIO_BOUNDS.minHeight,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
      windowManager = null
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

function registerIpcHandlers(): void {
  backend.onEvent((event: PrompterEvent) => {
    sendToRenderer(PROMPTER_IPC_CHANNELS.EVENT, event)
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.START, async (_event, rawConfig: unknown) => {
    const config = PrompterConfigSchema.parse(rawConfig)
    await backend.start(config)
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.STOP, async () => {
    await backend.stop()
  })

  ipcMain.on(
    PROMPTER_IPC_CHANNELS.PUSH_AUDIO,
    (_event: IpcMainEvent, payload: unknown) => {
      handlePushAudioPayload(payload, backend, (errorEvent) => {
        sendToRenderer(PROMPTER_IPC_CHANNELS.EVENT, errorEvent)
      })
    }
  )

  ipcMain.handle(PROMPTER_IPC_CHANNELS.UPDATE_CONFIG, (_event, rawConfig: unknown) => {
    const config = PrompterConfigSchema.parse(rawConfig)
    backend.updateConfig(config)
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.CONFIG_LOAD, () => {
    if (!configStore) {
      return PrompterConfigSchema.parse({})
    }
    return configStore.load()
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.CONFIG_SAVE, (_event, rawConfig: unknown) => {
    const config = PrompterConfigSchema.parse(rawConfig)
    if (!configStore) {
      return config
    }
    return configStore.save(config)
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.WINDOW_SET_MODE, (_event, rawMode: unknown) => {
    const mode = WindowModeSchema.parse(rawMode)
    windowManager?.setMode(mode)
    sendToRenderer(PROMPTER_IPC_CHANNELS.WINDOW_MODE_CHANGED, mode)
    return mode
  })

  ipcMain.handle(PROMPTER_IPC_CHANNELS.WINDOW_GET_MODE, () => {
    return windowManager?.getMode() ?? 'studio'
  })
}

app.whenReady().then(() => {
  configStore = new ConfigStore(app.getPath('userData'))
  mainWindow = createMainWindow()
  windowManager = new WindowManager(mainWindow, 'studio')

  registerIpcHandlers()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
      windowManager = new WindowManager(mainWindow, 'studio')
    }
  })
})

app.on('before-quit', () => {
  void backend.stop()
})

app.on('window-all-closed', () => {
  void backend.stop()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
