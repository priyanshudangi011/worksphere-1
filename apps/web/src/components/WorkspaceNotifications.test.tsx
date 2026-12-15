// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceNotifications, type WorkspaceNotification } from "./WorkspaceNotifications";

afterEach(cleanup);

const unread: WorkspaceNotification = {
  id: "new", title: "Task assigned", body: "Review the release plan.", type: "TASK_ASSIGNED",
  readAt: null, createdAt: "2026-12-10T10:00:00Z"
};
const read = { ...unread, id: "old", title: "Review complete", readAt: "2026-12-11T10:00:00Z" };

it("filters read items and reports a failed mark-read request", async () => {
  const onToggle = vi.fn().mockRejectedValue(new Error("Unable to update notification."));
  render(<WorkspaceNotifications notifications={[unread, read]} available readOnly={false}
    onRetry={vi.fn()} onToggle={onToggle} />);
  fireEvent.click(screen.getByLabelText("Unread only"));
  expect(screen.queryByText(read.title)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
  expect(onToggle).toHaveBeenCalledWith(unread);
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to update notification.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mark read" }).disabled).toBe(false);
});

it("keeps an auditor read-only and offers retry when the list is unavailable", () => {
  const onRetry = vi.fn();
  const onToggle = vi.fn();
  const { rerender } = render(<WorkspaceNotifications notifications={[unread]} available readOnly
    onRetry={onRetry} onToggle={onToggle} />);
  expect(screen.getByText(unread.title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Mark read" })).toBeNull();
  rerender(<WorkspaceNotifications notifications={[unread]} available={false} readOnly
    onRetry={onRetry} onToggle={onToggle} />);
  expect(screen.queryByText(unread.title)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry notifications" }));
  expect(onRetry).toHaveBeenCalledOnce();
  expect(onToggle).not.toHaveBeenCalled();
});
