import { ipcMain } from 'electron'
import { IpcChannel } from '@shared/channels'
import type { OverlayMode } from '@shared/types'
import { getOverlayMode, toggleOverlayMode } from '../window'

/**
 * Renderer ↔ main glue for overlay-mode (fullscreen / compact). The window
 * itself owns the source of truth — we just expose handlers so the HUD's
 * mode-toggle button can call into it.
 */
export function registerOverlayIpc(): void {
  ipcMain.handle(IpcChannel.ToggleOverlayMode, (): OverlayMode => {
    return toggleOverlayMode()
  })
  // Also expose a read for diagnostics — the renderer normally learns mode
  // via the `OverlayMode` event pushed from window.ts.
  ipcMain.handle(IpcChannel.OverlayMode, (): OverlayMode => getOverlayMode())
}
