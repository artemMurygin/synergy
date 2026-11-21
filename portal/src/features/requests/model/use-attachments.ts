import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '@/lib/errors'
import { kindOfFile, precheck, type RejectedFile } from './attachments'
import { deleteFile, uploadFile } from './requests.api'
import { uploadFileError, type AttachmentKind } from './requests.errors'

export interface AttachmentItem {
  localId: string
  name: string
  sizeBytes: number
  kind: AttachmentKind
  /** 0..1 */
  progress: number
  /** Object URL for an image thumbnail; null for documents. */
  previewUrl: string | null
  state: 'uploading' | 'uploaded' | 'error'
  fileId?: string
  error?: string
}

export interface UseAttachments {
  items: AttachmentItem[]
  rejected: RejectedFile[]
  add: (files: readonly File[]) => void
  remove: (localId: string) => void
  markUnavailable: (fileId: string, message: string) => void
  isUploading: boolean
  uploadedFileIds: string[]
  reset: () => void
}

function typeLabel(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? 'файл' : name.slice(dot + 1).toUpperCase()
}

/** Files of the idea form: uploaded ahead of the request, one row per file. */
export function useAttachments(): UseAttachments {
  const [items, setItems] = useState<AttachmentItem[]>([])
  const [rejected, setRejected] = useState<RejectedFile[]>([])
  // mirror of `items` so that two add() calls in one tick see the real count
  const itemsRef = useRef<AttachmentItem[]>([])
  const controllers = useRef(new Map<string, AbortController>())
  const counter = useRef(0)

  const commit = useCallback((update: (current: AttachmentItem[]) => AttachmentItem[]) => {
    itemsRef.current = update(itemsRef.current)
    setItems(itemsRef.current)
  }, [])

  const patch = useCallback(
    (localId: string, changes: Partial<AttachmentItem>) =>
      commit((current) => current.map((item) => (item.localId === localId ? { ...item, ...changes } : item))),
    [commit]
  )

  const revoke = (item: AttachmentItem) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
  }

  const add = useCallback(
    (files: readonly File[]) => {
      const result = precheck(files, itemsRef.current.length)
      setRejected(result.rejected)
      const added: AttachmentItem[] = []
      for (const file of result.accepted) {
        const kind = kindOfFile(file.name) ?? 'document'
        counter.current += 1
        const localId = `att-${String(counter.current)}`
        const controller = new AbortController()
        controllers.current.set(localId, controller)
        added.push({
          localId,
          name: file.name,
          sizeBytes: file.size,
          kind,
          progress: 0,
          previewUrl: kind === 'image' ? URL.createObjectURL(file) : null,
          state: 'uploading'
        })
        uploadFile(file, {
          signal: controller.signal,
          onProgress: (fraction) => {
            if (controllers.current.has(localId)) patch(localId, { progress: fraction })
          }
        }).then(
          (stored) => {
            if (!controllers.current.delete(localId)) return
            patch(localId, { state: 'uploaded', fileId: stored.id, progress: 1 })
          },
          (error: unknown) => {
            if (!controllers.current.delete(localId)) return
            const message =
              error instanceof ApiError
                ? uploadFileError(error, { kind, typeLabel: typeLabel(file.name) })
                : 'Не удалось загрузить файл'
            patch(localId, { state: 'error', error: message })
          }
        )
      }
      if (added.length > 0) commit((current) => [...current, ...added])
    },
    [commit, patch]
  )

  const remove = useCallback(
    (localId: string) => {
      const item = itemsRef.current.find((candidate) => candidate.localId === localId)
      if (!item) return
      const controller = controllers.current.get(localId)
      if (controller) {
        controllers.current.delete(localId)
        controller.abort()
      } else if (item.fileId) {
        // best effort: an orphan file expires on its own
        deleteFile(item.fileId).catch(() => undefined)
      }
      revoke(item)
      commit((current) => current.filter((candidate) => candidate.localId !== localId))
    },
    [commit]
  )

  const markUnavailable = useCallback(
    (fileId: string, message: string) =>
      commit((current) =>
        current.map((item) => (item.fileId === fileId ? { ...item, state: 'error', error: message } : item))
      ),
    [commit]
  )

  const reset = useCallback(() => {
    for (const controller of controllers.current.values()) controller.abort()
    controllers.current.clear()
    itemsRef.current.forEach(revoke)
    commit(() => [])
    setRejected([])
  }, [commit])

  useEffect(() => {
    const active = controllers.current
    return () => {
      for (const controller of active.values()) controller.abort()
      itemsRef.current.forEach(revoke)
    }
  }, [])

  const isUploading = items.some((item) => item.state === 'uploading')
  const uploadedFileIds = useMemo(
    () => items.flatMap((item) => (item.state === 'uploaded' && item.fileId ? [item.fileId] : [])),
    [items]
  )

  return { items, rejected, add, remove, markUnavailable, isUploading, uploadedFileIds, reset }
}
