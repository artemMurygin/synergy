import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { NavItem } from "../model/nav-items";
import { SectionLink } from "./SectionLink";

afterEach(cleanup);

const support: NavItem = { to: "/bugs", label: "Поддержка", icon: "life-buoy", excludePath: "/bugs/queue" };
const cls = (active: boolean) => (active ? "is-active" : "is-idle");

function renderAt(path: string, item: NavItem = support) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SectionLink item={item} className={cls}>
        {item.label}
      </SectionLink>
    </MemoryRouter>,
  );
  return screen.getByRole("link", { name: item.label });
}

describe("SectionLink", () => {
  it("opens an external item in a new tab and never marks it current", () => {
    const external: NavItem = { to: "http://localhost:3000/catalog-editor", label: "Ценовая политика", icon: "table", external: true };
    const link = renderAt("/catalog", external);
    expect(link.getAttribute("href")).toBe("http://localhost:3000/catalog-editor");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("aria-current")).toBeNull();
    expect(link.className).toBe("is-idle");
  });

  it("marks the exact path as current", () => {
    const link = renderAt("/bugs");
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.className).toBe("is-active");
  });

  it("marks a nested path as current", () => {
    expect(renderAt("/bugs/42").getAttribute("aria-current")).toBe("page");
  });

  it("is a plain inactive link on the excluded path", () => {
    const link = renderAt("/bugs/queue");
    expect(link.getAttribute("aria-current")).toBeNull();
    expect(link.className).toBe("is-idle");
    expect(link.getAttribute("href")).toBe("/bugs");
  });

  it("is inactive on an unrelated path", () => {
    const link = renderAt("/catalog");
    expect(link.getAttribute("aria-current")).toBeNull();
    expect(link.className).toBe("is-idle");
  });
});
