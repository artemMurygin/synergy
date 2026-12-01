import { useEffect, useState } from 'react'

/** Текущая версия приложения (package.json через app.getVersion() в main-процессе). */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    window.api.appInfo.getVersion().then(
      (value) => {
        if (active) setVersion(value)
      },
      () => undefined
    )
    return () => {
      active = false
    }
  }, [])

  return version
}
