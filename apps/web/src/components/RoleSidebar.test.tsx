// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { RoleSidebar } from "./RoleSidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/AUDITOR" }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it("places focus inside the open drawer, wraps Tab in both directions, and handles Escape", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<RoleSidebar role="AUDITOR" organizationId="local-org" open onClose={onClose} />);

  const drawer = within(screen.getByRole("dialog", { name: "Workspace navigation menu" }));
  const close = drawer.getByRole("button", { name: "Close navigation menu" });
  const reports = drawer.getByRole("link", { name: "Reports" });
  expect(document.activeElement).toBe(close);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(reports);
  await user.tab();
  expect(document.activeElement).toBe(close);
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledExactlyOnceWith();
});

it("hands focus to the selected section when a keyboard user activates a link", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<>
    <RoleSidebar role="AUDITOR" organizationId="local-org" open onClose={onClose} />
    <section id="audit-logs"><h2>Audit activity</h2></section>
  </>);

  const target = screen.getByRole("heading", { name: "Audit activity" }).parentElement!;
  target.scrollIntoView = vi.fn();
  const nav = within(screen.getByRole("navigation", { name: "Auditor navigation" }));
  expect(nav.queryByRole("link", { name: "Invitations" })).toBeNull();
  nav.getByRole("link", { name: "Audit logs" }).focus();
  await user.keyboard("{Enter}");
  expect(onClose).toHaveBeenCalledExactlyOnceWith(target);
  expect(target.tabIndex).toBe(-1);
  expect(window.location.hash).toBe("#audit-logs");
});
