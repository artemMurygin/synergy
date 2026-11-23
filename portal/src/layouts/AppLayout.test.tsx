import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppLayout } from "./AppLayout";

afterEach(cleanup);

describe("AppLayout", () => {
  it("renders the nav slot and the body slot, the body inside main", () => {
    render(<AppLayout nav={<p>nav-slot</p>} body={<p>body-slot</p>} navCollapsed={false} />);
    expect(screen.getByText("nav-slot")).toBeTruthy();
    expect(within(screen.getByRole("main")).getByText("body-slot")).toBeTruthy();
    expect(within(screen.getByRole("main")).queryByText("nav-slot")).toBeNull();
  });

  it("makes the aside 240 px wide when expanded and 72 px when collapsed", () => {
    const { rerender } = render(<AppLayout nav={<p>nav</p>} body={<p>b</p>} navCollapsed={false} />);
    const aside = () => screen.getByText("nav").closest("aside") as HTMLElement;
    expect(aside().className).toContain("lg:w-60");
    expect(aside().className).not.toContain("lg:w-[72px]");
    rerender(<AppLayout nav={<p>nav</p>} body={<p>b</p>} navCollapsed />);
    expect(aside().className).toContain("lg:w-[72px]");
    expect(aside().className).not.toContain("lg:w-60");
  });

  it("keeps the aside sticky at the full viewport height on lg+", () => {
    render(<AppLayout nav={<p>nav</p>} body={<p>b</p>} navCollapsed={false} />);
    const cls = (screen.getByText("nav").closest("aside") as HTMLElement).className;
    expect(cls).toContain("lg:sticky");
    expect(cls).toContain("lg:top-0");
    expect(cls).toContain("lg:h-dvh");
  });

  it("does not limit the width of main", () => {
    render(<AppLayout nav={<p>nav</p>} body={<p>b</p>} navCollapsed={false} />);
    const cls = screen.getByRole("main").className;
    expect(cls).toContain("w-full");
    expect(cls).toContain("min-w-0");
    expect(cls).not.toContain("max-w-");
    expect(cls).not.toContain("mx-auto");
  });

  it("has no banner slot any more", () => {
    render(<AppLayout nav={<p>nav</p>} body={<p>b</p>} navCollapsed={false} />);
    expect(screen.queryByRole("banner")).toBeNull();
  });
});
