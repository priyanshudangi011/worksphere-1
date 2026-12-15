// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentPropsWithRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiRequest, ApiRequestError } from "@/lib/api";
import AcceptInvitationPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn(), search: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: router.replace }),
  useSearchParams: () => router.search()
}));
vi.mock("next/link", () => ({
  default: ({ onNavigate, ...props }: ComponentPropsWithRef<"a"> & { onNavigate?: () => void }) =>
    <a {...props} onClick={(event) => {
      event.preventDefault();
      onNavigate?.();
    }} />
}));
vi.mock("@/lib/api", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  apiRequest: vi.fn()
}));

beforeEach(() => {
  vi.resetAllMocks();
  router.search.mockReturnValue(new URLSearchParams({ token: "synthetic-token" }));
});
afterEach(cleanup);

it("focuses sign-in on 401 and retains acceptance when returning from sign-in", async () => {
  const user = userEvent.setup();
  vi.mocked(apiRequest)
    .mockRejectedValueOnce(new ApiRequestError("Authentication required.", 401))
    .mockResolvedValueOnce({ organization: { id: "local-org" }, role: "TEAM_MEMBER" });
  render(<AcceptInvitationPage />);

  await user.click(screen.getByRole("button", { name: "Accept invitation" }));
  const signIn = await screen.findByRole("link", { name: "Sign in to accept" });
  expect(document.activeElement).toBe(signIn);
  const href = new URL(signIn.getAttribute("href")!, "http://localhost");
  expect(href.searchParams.get("next")).toBe("/accept-invitation?token=synthetic-token");
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("link", { name: "Sign in to accept" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Accept invitation" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith(
    "/dashboard/TEAM_MEMBER?organizationId=local-org"
  ));
  expect(apiRequest).toHaveBeenLastCalledWith("/invitations/accept", {
    method: "POST", body: JSON.stringify({ token: "synthetic-token" })
  });
});

it("announces rejection without offering sign-in or navigating", async () => {
  const user = userEvent.setup();
  vi.mocked(apiRequest).mockRejectedValueOnce(new ApiRequestError("Invitation is invalid or unavailable.", 404));
  render(<AcceptInvitationPage />);

  await user.click(screen.getByRole("button", { name: "Accept invitation" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Invitation is invalid or unavailable.");
  expect(screen.queryByRole("link", { name: "Sign in to accept" })).toBeNull();
  expect(router.replace).not.toHaveBeenCalled();
});

it("reports a missing token without submitting a request", () => {
  router.search.mockReturnValue(new URLSearchParams());
  render(<AcceptInvitationPage />);

  expect(screen.getByRole("alert").textContent).toBe("Invitation token is missing.");
  expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
  expect(apiRequest).not.toHaveBeenCalled();
});
