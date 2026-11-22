import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useNavDrawer } from "./use-nav-drawer";

type Listener = (e: { matches: boolean }) => void;
let listeners: Set<Listener>;
let addSpy: ReturnType<typeof vi.fn>;
let removeSpy: ReturnType<typeof vi.fn>;
let queries: string[];

beforeEach(() => {
  listeners = new Set();
  queries = [];
  addSpy = vi.fn((_: string, l: Listener) => listeners.add(l));
  removeSpy = vi.fn((_: string, l: Listener) => listeners.delete(l));
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => {
      queries.push(q);
      return { matches: false, media: q, addEventListener: addSpy, removeEventListener: removeSpy };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let nav: ReturnType<typeof useNavigate>;
let api: ReturnType<typeof useNavDrawer>;
function Probe() {
  api = useNavDrawer();
  nav = useNavigate();
  return <span data-testid="s">{String(api.open)}</span>;
}
const mount = () =>
  render(
    <MemoryRouter initialEntries={["/a"]}>
      <Probe />
    </MemoryRouter>,
  );
const state = () => screen.getByTestId("s").textContent;

describe("useNavDrawer", () => {
  it("по умолчанию закрыта; открытие и закрытие идемпотентны", () => {
    mount();
    expect(state()).toBe("false");
    act(() => api.openDrawer());
    act(() => api.openDrawer());
    expect(state()).toBe("true");
    act(() => api.closeDrawer());
    act(() => api.closeDrawer());
    expect(state()).toBe("false");
  });

  it("закрывается при смене pathname", () => {
    mount();
    act(() => api.openDrawer());
    act(() => void nav("/b"));
    expect(state()).toBe("false");
  });

  it("закрывается при срабатывании matchMedia(min-width: 1024px)", () => {
    mount();
    expect(queries).toContain("(min-width: 1024px)");
    act(() => api.openDrawer());
    act(() => listeners.forEach((l) => l({ matches: true })));
    expect(state()).toBe("false");
  });

  it("снимает подписку при размонтировании", () => {
    const { unmount } = mount();
    expect(listeners.size).toBe(1);
    unmount();
    expect(removeSpy).toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it("отдаёт menuButtonRef", () => {
    mount();
    expect(api.menuButtonRef).toHaveProperty("current");
  });
});
