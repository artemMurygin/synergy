import { describe, expect, it, vi } from 'vitest'
import { OVERLAY_BOUNDS, STUDIO_BOUNDS, WindowManager, type ManagedWindow } from './window-manager'

function createMockWindow(destroyed = false): ManagedWindow {
  return {
    setSize: vi.fn(),
    setMinimumSize: vi.fn(),
    setAlwaysOnTop: vi.fn(),
    isDestroyed: vi.fn(() => destroyed)
  }
}

describe('WindowManager', () => {
  it('switches to overlay mode with compact size and alwaysOnTop=true', () => {
    const win = createMockWindow()
    const manager = new WindowManager(win)

    expect(manager.getMode()).toBe('studio')

    manager.setMode('overlay')

    expect(manager.getMode()).toBe('overlay')
    expect(win.setSize).toHaveBeenCalledWith(OVERLAY_BOUNDS.width, OVERLAY_BOUNDS.height)
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true)
  })

  it('switches back to studio mode with full size and alwaysOnTop=false', () => {
    const win = createMockWindow()
    const manager = new WindowManager(win, 'overlay')

    manager.setMode('studio')

    expect(manager.getMode()).toBe('studio')
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false)
    expect(win.setSize).toHaveBeenCalledWith(STUDIO_BOUNDS.width, STUDIO_BOUNDS.height)
  })

  it('toggles between studio and overlay modes', () => {
    const win = createMockWindow()
    const manager = new WindowManager(win)

    expect(manager.toggleMode()).toBe('overlay')
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true)

    expect(manager.toggleMode()).toBe('studio')
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false)
  })

  it('does nothing on window when BrowserWindow is already destroyed', () => {
    const win = createMockWindow(true)
    const manager = new WindowManager(win)

    manager.setMode('overlay')

    expect(win.setSize).not.toHaveBeenCalled()
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled()
  })
})
