import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { ChangeServerResult, ServerInfo } from '../../../../preload/server-bridge'
import { changeServer, resetServer, serverQueryOptions, SERVER_QUERY_KEY } from './server.api'
import type { ServerErrorCode } from './server-messages'

export interface UseServer {
  server: ServerInfo | undefined
  change: (url: string) => Promise<ChangeServerResult>
  reset: () => Promise<ChangeServerResult>
  pending: boolean
  errorCode: ServerErrorCode | undefined
  errorStatus: number | undefined
  clearError: () => void
}

export function useServer(): UseServer {
  const client = useQueryClient()
  const query = useQuery(serverQueryOptions())
  const [failure, setFailure] = useState<{ code: ServerErrorCode; status?: number } | null>(null)
  const mutation = useMutation<ChangeServerResult, Error, () => Promise<ChangeServerResult>>({
    mutationFn: (op) => op(),
    onSuccess: async (result) => {
      if (result.ok) {
        setFailure(null)
        await client.invalidateQueries({ queryKey: SERVER_QUERY_KEY })
      } else {
        setFailure({ code: result.code, status: result.status })
      }
    }
  })
  return {
    server: query.data,
    change: (url) => mutation.mutateAsync(() => changeServer(url)),
    reset: () => mutation.mutateAsync(() => resetServer()),
    pending: mutation.isPending,
    errorCode: failure?.code,
    errorStatus: failure?.status,
    clearError: () => { setFailure(null) }
  }
}
