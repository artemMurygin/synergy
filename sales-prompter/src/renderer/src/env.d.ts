import type { PrompterWindowApi } from '../../preload/index'

declare global {
  interface Window {
    api: PrompterWindowApi
  }
}
