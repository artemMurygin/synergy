export interface AppInfoBridge {
  getVersion(): Promise<string>
}

export const APP_INFO_CHANNELS = {
  getVersion: 'appInfo:getVersion'
} as const
