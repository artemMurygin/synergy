import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserBlock } from "./UserBlock";

afterEach(cleanup);

const user = { fullName: "Иванов Иван Иванович", role: "разработчик, администратор", initials: "ИИ" };

describe("UserBlock", () => {
  it("shows the avatar, the name with a full-name title and the role", () => {
    const { container } = render(<UserBlock user={user} onLogout={() => {}} />);
    const name = screen.getByText(user.fullName);
    expect(name.getAttribute("title")).toBe(user.fullName);
    expect(name.className).toContain("truncate");
    expect(screen.getByText(user.role)).toBeTruthy();
    const avatar = container.querySelector("span[aria-hidden=true]");
    expect(avatar?.className).toContain("size-8");
    expect(avatar?.textContent).toBe("ИИ");
  });

  it("shows a login as the name for a user without a full name", () => {
    render(<UserBlock user={{ fullName: "user10", role: "сотрудник", initials: "U" }} onLogout={() => {}} />);
    expect(screen.getByText("user10").getAttribute("title")).toBe("user10");
  });

  it("logs out with the 40x40 button", async () => {
    const onLogout = vi.fn();
    render(<UserBlock user={user} onLogout={onLogout} />);
    const button = screen.getByRole("button", { name: "Выйти" });
    expect(button.className).toContain("size-10");
    await userEvent.click(button);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("collapsed: only the avatar with the full name and the logout icon", async () => {
    const onLogout = vi.fn();
    const { container } = render(<UserBlock user={user} collapsed onLogout={onLogout} />);
    expect(screen.queryByText(user.role)).toBeNull();
    expect(screen.queryByText(user.fullName)).toBeNull();
    const avatar = screen.getByRole("img", { name: user.fullName });
    expect(avatar.getAttribute("title")).toBe(user.fullName);
    container.querySelectorAll("svg").forEach((s) => expect(s.getAttribute("aria-hidden")).toBe("true"));
    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
