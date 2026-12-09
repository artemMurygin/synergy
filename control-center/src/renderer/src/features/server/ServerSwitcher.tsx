import { ServerAddressDialog, ServerLine } from '@synergy/ui-kit'
import { useState } from 'react'
import { DEFAULT_SERVER_URL } from './server.api'
import { serverErrorText } from './server-messages'
import { useServer } from './use-server'

/** Строка «Сервер: … Изменить» и диалог смены адреса для `footer` экранов авторизации. */
export function ServerSwitcher() {
  const { server, change, reset, pending, errorCode, errorStatus, clearError } = useServer()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')

  if (!server) return null

  const openDialog = (): void => {
    clearError()
    setValue(server.url)
    setOpen(true)
  }

  const finish = (result: { ok: boolean }): void => {
    if (result.ok) setOpen(false)
  }

  return (
    <>
      <ServerLine serverUrl={server.url} onChangeServer={openDialog} />
      <ServerAddressDialog
        open={open}
        value={value}
        defaultUrl={DEFAULT_SERVER_URL}
        pending={pending}
        error={errorCode ? serverErrorText(errorCode, errorStatus) : undefined}
        onChange={setValue}
        onSubmit={() => { void change(value).then(finish) }}
        onReset={() => { void reset().then(finish) }}
        onOpenChange={setOpen}
      />
    </>
  )
}
