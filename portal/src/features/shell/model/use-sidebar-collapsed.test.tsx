import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSidebarCollapsed } from "./use-sidebar-collapsed";

const KEY = "portal.sidebar.collapsed";

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("useSidebarCollapsed", () => {
  it("первое открытие (ключа нет) -> false", () => {
    const { result } = renderHook(() => useSidebarCollapsed());
    expect(result.current[0]).toBe(false);
  });

  it("читает сохранённое значение синхронно в первом рендере", () => {
    localStorage.setItem(KEY, "1");
    const seen: boolean[] = [];
    function Probe() {
      const [c] = useSidebarCollapsed();
      seen.push(c);
      return <span>{String(c)}</span>;
    }
    render(<Probe />);
    expect(seen[0]).toBe(true);
    expect(screen.getByText("true")).toBeTruthy();
  });

  it("setCollapsed пишет ключ 1/0", () => {
    const { result } = renderHook(() => useSidebarCollapsed());
    act(() => result.current[1](true));
    expect(localStorage.getItem(KEY)).toBe("1");
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(localStorage.getItem(KEY)).toBe("0");
    expect(result.current[0]).toBe(false);
  });

  it("обновляет все подписанные компоненты", () => {
    const a = renderHook(() => useSidebarCollapsed());
    const b = renderHook(() => useSidebarCollapsed());
    act(() => a.result.current[1](true));
    expect(b.result.current[0]).toBe(true);
  });

  it("недоступное хранилище -> false без ошибки, состояние живёт в памяти", async () => {
    vi.resetModules();
    const { useSidebarCollapsed } = await import("./use-sidebar-collapsed");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = renderHook(() => useSidebarCollapsed());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
  });
});
