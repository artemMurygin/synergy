export const PROMPTER_IPC_CHANNELS = {
  START: 'prompter:start',
  STOP: 'prompter:stop',
  PUSH_AUDIO: 'prompter:push-audio',
  UPDATE_CONFIG: 'prompter:update-config',
  EVENT: 'prompter:event',
  CONFIG_LOAD: 'config:load',
  CONFIG_SAVE: 'config:save',
  WINDOW_SET_MODE: 'window:set-mode',
  WINDOW_GET_MODE: 'window:get-mode',
  WINDOW_MODE_CHANGED: 'window:mode-changed'
} as const
