import { WindowModeSchema, type WindowMode } from '../shared/contracts'

export interface WindowBounds {
  width: number
  height: number
  minWidth: number
  minHeight: number
}

export const STUDIO_BOUNDS: WindowBounds = {
  width: 1280,
  height: 860,
  minWidth: 960,
  minHeight: 640
}

export const OVERLAY_BOUNDS: WindowBounds = {
  width: 380,
  height: 540,
  minWidth: 340,
  minHeight: 420
}

/** Structural subset of Electron's BrowserWindow needed for mode switching. */
export interface ManagedWindow {
  setSize(width: number, height: number): void
  setMinimumSize?(width: number, height: number): void
  setAlwaysOnTop(flag: boolean): void
  isDestroyed(): boolean
}

/**
 * Manages BrowserWindow geometry and always-on-top state across `studio` and `overlay` modes.
 */
export class WindowManager {
  private mode: WindowMode

  constructor(
    private readonly window: ManagedWindow,
    initialMode: WindowMode = 'studio'
  ) {
    this.mode = WindowModeSchema.parse(initialMode)
  }

  getMode(): WindowMode {
    return this.mode
  }

  setMode(mode: WindowMode): void {
    const nextMode = WindowModeSchema.parse(mode)
    this.mode = nextMode

    if (this.window.isDestroyed()) {
      return
    }

    const isOverlay = nextMode === 'overlay'
    const bounds = isOverlay ? OVERLAY_BOUNDS : STUDIO_BOUNDS

    // Lower minimum size before shrinking to overlay so setSize is not clamped.
    this.window.setMinimumSize?.(bounds.minWidth, bounds.minHeight)
    this.window.setSize(bounds.width, bounds.height)
    this.window.setAlwaysOnTop(isOverlay)
  }

  toggleMode(): WindowMode {
    const nextMode: WindowMode = this.mode === 'studio' ? 'overlay' : 'studio'
    this.setMode(nextMode)
    return nextMode
  }
}
