import { create } from 'zustand'
import {
  DEFAULT_PROMPTER_CONFIG,
  PrompterConfigSchema,
  VadConfigSchema,
  type PrompterConfig,
  type VadConfig
} from '@shared/contracts'

export interface ConfigBridgeApi {
  config?: {
    load: () => Promise<PrompterConfig>
    save: (config: PrompterConfig) => Promise<PrompterConfig | void>
  }
  prompter?: {
    updateConfig: (config: PrompterConfig) => void
  }
}

function getDefaultBridgeApi(): ConfigBridgeApi | undefined {
  return (globalThis as unknown as { window?: { api?: ConfigBridgeApi } }).window?.api
}

function cloneDefaultConfig(): PrompterConfig {
  return PrompterConfigSchema.parse(DEFAULT_PROMPTER_CONFIG)
}

export interface ConfigStoreState {
  config: PrompterConfig
  isLoaded: boolean
  isSaving: boolean
  error: string | null
  loadConfig: (api?: ConfigBridgeApi) => Promise<PrompterConfig>
  saveConfig: (api?: ConfigBridgeApi) => Promise<void>
  updateConfig: (partial: Partial<PrompterConfig>, api?: ConfigBridgeApi) => void
  updateVadConfig: (partial: Partial<VadConfig>, api?: ConfigBridgeApi) => void
  reset: () => void
}

export const useConfigStore = create<ConfigStoreState>((set, get) => ({
  config: cloneDefaultConfig(),
  isLoaded: false,
  isSaving: false,
  error: null,

  loadConfig: async (api = getDefaultBridgeApi()) => {
    try {
      const raw = api?.config ? await api.config.load() : cloneDefaultConfig()
      const parsed = PrompterConfigSchema.parse(raw)
      set({ config: parsed, isLoaded: true, error: null })
      return parsed
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось загрузить конфигурацию'
      set({ error: message })
      throw err
    }
  },

  saveConfig: async (api = getDefaultBridgeApi()) => {
    set({ isSaving: true, error: null })
    try {
      const validated = PrompterConfigSchema.parse(get().config)
      if (api?.config) {
        const saved = await api.config.save(validated)
        if (saved) {
          set({ config: PrompterConfigSchema.parse(saved) })
        }
      }
      api?.prompter?.updateConfig(validated)
      set({ isSaving: false })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось сохранить конфигурацию'
      set({ isSaving: false, error: message })
      throw err
    }
  },

  updateConfig: (partial, api = getDefaultBridgeApi()) => {
    const candidate = {
      ...get().config,
      ...partial
    }
    const parsed = PrompterConfigSchema.safeParse(candidate)
    if (parsed.success) {
      set({ config: parsed.data, error: null })
      api?.prompter?.updateConfig(parsed.data)
      return
    }
    // Keep draft edits (e.g. clearing an objection field before typing a new value) without crashing;
    // strict schema validation runs on saveConfig.
    set({ config: candidate as PrompterConfig, error: null })
  },

  updateVadConfig: (partial, api = getDefaultBridgeApi()) => {
    const current = get().config
    const nextVad = VadConfigSchema.parse({
      ...current.vadConfig,
      ...partial
    })
    const next = PrompterConfigSchema.parse({
      ...current,
      vadConfig: nextVad
    })
    set({ config: next, error: null })
    api?.prompter?.updateConfig(next)
  },

  reset: () => {
    set({
      config: cloneDefaultConfig(),
      isLoaded: false,
      isSaving: false,
      error: null
    })
  }
}))
