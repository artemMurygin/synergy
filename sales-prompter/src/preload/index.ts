import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { PROMPTER_IPC_CHANNELS } from '../shared/ipc-channels'
import type {
  PrompterConfig,
  PrompterEvent,
  SpeakerChannel,
  VadEvent,
  WindowMode
} from '../shared/contracts'

export interface PushAudioPayload {
  channel: SpeakerChannel
  pcm16: Uint8Array
  vadEvent?: VadEvent
  t0Ms?: number
  t1Ms?: number
}

export interface PrompterWindowApi {
  prompter: {
    start: (config: PrompterConfig) => Promise<void>
    stop: () => Promise<void>
    pushAudio: (payload: PushAudioPayload) => void
    updateConfig: (config: PrompterConfig) => Promise<void>
    onEvent: (listener: (event: PrompterEvent) => void) => () => void
  }
  config: {
    load: () => Promise<PrompterConfig>
    save: (config: PrompterConfig) => Promise<PrompterConfig>
  }
  window: {
    setMode: (mode: WindowMode) => Promise<WindowMode>
    getMode: () => Promise<WindowMode>
    onModeChanged: (listener: (mode: WindowMode) => void) => () => void
  }
}

declare global {
  interface Window {
    api: PrompterWindowApi
  }
}

const api: PrompterWindowApi = {
  prompter: {
    start: (config) => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.START, config),
    stop: () => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.STOP),
    pushAudio: (payload) => ipcRenderer.send(PROMPTER_IPC_CHANNELS.PUSH_AUDIO, payload),
    updateConfig: (config) => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.UPDATE_CONFIG, config),
    onEvent: (listener) => {
      const wrapped = (_event: IpcRendererEvent, payload: PrompterEvent) => {
        listener(payload)
      }
      ipcRenderer.on(PROMPTER_IPC_CHANNELS.EVENT, wrapped)
      return () => {
        ipcRenderer.removeListener(PROMPTER_IPC_CHANNELS.EVENT, wrapped)
      }
    }
  },
  config: {
    load: () => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.CONFIG_LOAD),
    save: (config) => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.CONFIG_SAVE, config)
  },
  window: {
    setMode: (mode) => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.WINDOW_SET_MODE, mode),
    getMode: () => ipcRenderer.invoke(PROMPTER_IPC_CHANNELS.WINDOW_GET_MODE),
    onModeChanged: (listener) => {
      const wrapped = (_event: IpcRendererEvent, mode: WindowMode) => {
        listener(mode)
      }
      ipcRenderer.on(PROMPTER_IPC_CHANNELS.WINDOW_MODE_CHANGED, wrapped)
      return () => {
        ipcRenderer.removeListener(PROMPTER_IPC_CHANNELS.WINDOW_MODE_CHANGED, wrapped)
      }
    }
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('api', api)
} else {
  window.api = api
}
