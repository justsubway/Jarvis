import { ipcMain } from 'electron'
import { IpcChannel } from '@shared/channels'
import type { ClearMemoryResult, MemoryRecord } from '@shared/types'
import { resetContext } from '../ai/context'
import {
  clearAllMemories,
  deleteMemory as dbDeleteMemory,
  getAllMemories,
} from '../memory/db'

/**
 * IPC handlers backing the memory viewer in the Settings panel (step 10).
 * Already plumbed end-to-end so the UI can drop in without touching the main
 * process again.
 */
export function registerMemoryIpc(): void {
  ipcMain.handle(IpcChannel.GetMemories, (): MemoryRecord[] => {
    return getAllMemories().map((m) => ({
      id: m.id,
      content: m.content,
      createdAt: m.createdAt,
      lastUsedAt: m.lastUsedAt,
      source: m.source,
    }))
  })

  ipcMain.handle(IpcChannel.DeleteMemory, (_event, id: number): void => {
    if (typeof id !== 'number' || !Number.isFinite(id)) return
    dbDeleteMemory(id)
  })

  ipcMain.handle(IpcChannel.ClearMemory, (): ClearMemoryResult => {
    const result = clearAllMemories()
    // Drop the in-process active context so the next message starts cleanly.
    resetContext()
    return result
  })
}
