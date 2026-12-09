export interface BackendUrlStorePort {
  // null when nothing is saved or the stored data is corrupted
  load(): Promise<string | null>
  save(url: string): Promise<void>
  // no saved address is not an error
  clear(): Promise<void>
}
