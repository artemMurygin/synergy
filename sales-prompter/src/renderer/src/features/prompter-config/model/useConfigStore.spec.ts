import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useConfigStore } from './useConfigStore'

describe('useConfigStore', () => {
  beforeEach(() => {
    useConfigStore.getState().reset()
  })

  it('allows clearing objection trigger or response during editing without throwing ZodError', () => {
    const updatePrompterConfig = vi.fn()
    const api = { prompter: { updateConfig: updatePrompterConfig } }

    const initialObjections = useConfigStore.getState().config.objections
    expect(initialObjections.length).toBeGreaterThan(0)

    expect(() => {
      useConfigStore.getState().updateConfig(
        {
          objections: initialObjections.map((item, idx) =>
            idx === 0 ? { ...item, trigger: '' } : item
          )
        },
        api
      )
    }).not.toThrow()

    expect(useConfigStore.getState().config.objections[0].trigger).toBe('')
    expect(updatePrompterConfig).not.toHaveBeenCalled()

    // Once filled again, it validates and pushes updateConfig to prompter backend
    useConfigStore.getState().updateConfig(
      {
        objections: useConfigStore
          .getState()
          .config.objections.map((item, idx) =>
            idx === 0 ? { ...item, trigger: 'Слишком дорого' } : item
          )
      },
      api
    )

    expect(useConfigStore.getState().config.objections[0].trigger).toBe('Слишком дорого')
    expect(updatePrompterConfig).toHaveBeenCalledTimes(1)
  })

  it('sets store error when saveConfig is called with invalid draft objection', async () => {
    const initialObjections = useConfigStore.getState().config.objections
    useConfigStore.getState().updateConfig({
      objections: initialObjections.map((item, idx) =>
        idx === 0 ? { ...item, response: '' } : item
      )
    })

    await expect(useConfigStore.getState().saveConfig({})).rejects.toThrow()
    expect(useConfigStore.getState().isSaving).toBe(false)
    expect(useConfigStore.getState().error).toBeTruthy()
  })
})
