import { useCallback, useSyncExternalStore } from "react";

const KEY = "portal.sidebar.collapsed";

const listeners = new Set<() => void>();
// Резерв на случай недоступного localStorage: состояние живёт до перезагрузки.
let memory: boolean | null = null;

function read(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return memory ?? false;
  } catch {
    return memory ?? false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(value: boolean): void {
  memory = value;
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    // хранилище недоступно — остаётся состояние в памяти
  }
  listeners.forEach((l) => l());
}

export function useSidebarCollapsed(): [boolean, (value: boolean) => void] {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const setCollapsed = useCallback((value: boolean) => write(value), []);
  return [collapsed, setCollapsed];
}
