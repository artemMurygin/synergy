import { createRef } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileTopBar } from "./MobileTopBar";

afterEach(cleanup);

function setup(props: { menuOpen?: boolean; onOpenMenu?: () => void; menuButtonRef?: React.RefObject<HTMLButtonElement | null> } = {}) {
  const { menuOpen = false, onOpenMenu = () => {}, menuButtonRef = createRef<HTMLButtonElement>() } = props;
  return render(
    <MemoryRouter>
      <MobileTopBar onOpenMenu={onOpenMenu} menuOpen={menuOpen} menuButtonRef={menuButtonRef} menuId="nav-drawer" />
    </MemoryRouter>,
  );
}

describe("MobileTopBar", () => {
  it("is a sticky 56px bar", () => {
    const { container } = setup();
    const bar = container.firstElementChild as HTMLElement;
    expect(bar.className).toContain("sticky");
    expect(bar.className).toContain("top-0");
    expect(bar.className).toContain("h-14");
  });

  it("brand link leads to /requests, the product name is hidden below 400px", () => {
    setup();
    const link = screen.getByRole("link", { name: /Портал разработки/ });
    expect(link.getAttribute("href")).toBe("/requests");
    const name = screen.getByText("Портал разработки");
    expect(name.className).toContain("hidden");
    expect(name.className).toContain("min-[400px]:inline");
  });

  it("menu button: visible label, 44px height, aria-expanded and aria-controls", async () => {
    const onOpenMenu = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    const { rerender } = setup({ onOpenMenu, menuButtonRef: ref });
    const button = screen.getByRole("button", { name: "Меню" });
    expect(button.textContent).toBe("Меню");
    expect(button.className).toContain("h-11");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-controls")).toBe("nav-drawer");
    expect(ref.current).toBe(button);
    await userEvent.click(button);
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    rerender(
      <MemoryRouter>
        <MobileTopBar onOpenMenu={onOpenMenu} menuOpen menuButtonRef={ref} menuId="nav-drawer" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Меню" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("has no user name or avatar", () => {
    const { container } = setup();
    expect(container.querySelector("[role=img]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Выйти" })).toBeNull();
    container.querySelectorAll("svg").forEach((s) => expect(s.getAttribute("aria-hidden")).toBe("true"));
  });
});
