// Ends the current session before the backend address is switched (AuthService.endSessionForServerChange)
export interface SessionTerminatorPort {
  endSessionForServerChange(): Promise<void>
}
