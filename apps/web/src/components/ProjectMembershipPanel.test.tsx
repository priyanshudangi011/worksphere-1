// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiRequest } from "@/lib/api";
import { ProjectMembershipPanel } from "./ProjectMembershipPanel";

vi.mock("@/lib/api", () => ({ apiRequest: vi.fn(), jsonBody: JSON.stringify }));

const path = "/organizations/org/projects/project/members";
const member = { userId: "first", role: "MEMBER" as const, user: { name: "First", email: "first@example.test" } };
const candidate = { userId: "second", user: { name: "Second", email: "second@example.test" } };
const refresh = vi.fn(async () => {});
const props = { path, members: [member], candidates: [member, candidate], loading: false, failed: false, onRefresh: refresh };

beforeEach(() => { vi.mocked(apiRequest).mockReset(); refresh.mockClear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("shows the roster with no mutation controls for a read-only manager", () => {
  render(<ProjectMembershipPanel {...props} canEdit={false} />);
  expect(screen.getByText("First")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add project member" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  expect(apiRequest).not.toHaveBeenCalled();
});

it("adds only a listed organization member and refreshes the shared roster", async () => {
  const user = userEvent.setup();
  render(<ProjectMembershipPanel {...props} canEdit />);
  expect(screen.queryByRole("option", { name: /First/ })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Organization member"), candidate.userId);
  await user.selectOptions(screen.getByLabelText("Project role"), "PROJECT_MANAGER");
  await user.click(screen.getByRole("button", { name: "Add project member" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(apiRequest).toHaveBeenCalledWith(path, { method: "PUT", body: JSON.stringify({ userId: candidate.userId, role: "PROJECT_MANAGER" }) });
  expect(await screen.findByText("Project member added.")).toBeTruthy();
});

it("shows a scoped retry when the project roster failed to load", async () => {
  const user = userEvent.setup();
  render(<ProjectMembershipPanel {...props} canEdit failed />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add project member" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Retry membership" }));
  expect(refresh).toHaveBeenCalledOnce();
});
