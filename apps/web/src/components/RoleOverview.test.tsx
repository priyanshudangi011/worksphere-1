// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { WorkOverview } from "./RoleOverview";

afterEach(cleanup);

const projects = [{ id: "design", name: "Design", status: "ACTIVE" }];
const tasks = [
  { id: "one", projectId: "design", title: "Check the mockups", status: "BLOCKED", priority: "URGENT",
    assigneeId: "me", assignee: { name: "Dana" }, dueAt: "2026-04-10T00:00:00Z", updatedAt: "2026-04-08T00:00:00Z" },
  { id: "two", projectId: "design", title: "Review the brief", status: "DONE", priority: "HIGH",
    assigneeId: "other", assignee: { name: "Robin" }, dueAt: null, updatedAt: "2026-04-09T00:00:00Z" },
  { id: "three", projectId: "design", title: "Untriaged work", status: "TODO", priority: "MEDIUM",
    assigneeId: null, assignee: null, dueAt: null }
];

it("shows managers authorized projects and counts only open tasks in workload", () => {
  render(<WorkOverview role="PROJECT_MANAGER" userId="manager" projects={projects} tasks={tasks} state="ready" projectsAvailable />);
  const workload = within(screen.getByRole("region", { name: "Team workload" }));
  expect(workload.getByText("Dana")).toBeTruthy();
  expect(workload.getByText("Unassigned")).toBeTruthy();
  expect(workload.queryByText("Robin")).toBeNull();
  expect(within(screen.getByRole("region", { name: "Project portfolio" })).getByText("Design")).toBeTruthy();
});

it("shows only the member’s own assigned tasks, with priority and due date", () => {
  render(<WorkOverview role="TEAM_MEMBER" userId="me" projects={projects} tasks={tasks} state="ready" projectsAvailable />);
  const due = within(screen.getByRole("region", { name: "Next due tasks" }));
  expect(due.getByText("Check the mockups")).toBeTruthy();
  expect(due.getByText(/Urgent priority/)).toBeTruthy();
  expect(due.getByRole("time").getAttribute("datetime")).toBe(tasks[0].dueAt);
  expect(screen.queryByText("Review the brief")).toBeNull();
  expect(screen.queryByText("Untriaged work")).toBeNull();
});

it("distinguishes loading, empty, and unavailable work", () => {
  const props = { role: "PROJECT_MANAGER" as const, userId: "manager", projects, tasks: [], projectsAvailable: true };
  const { rerender } = render(<WorkOverview {...props} state="loading" />);
  const activity = within(screen.getByRole("region", { name: "Recent task updates" }));
  expect(activity.getByRole("status").textContent).toBe("Loading task activity…");
  rerender(<WorkOverview {...props} state="ready" />);
  expect(activity.getByText("No task updates to show.")).toBeTruthy();
  rerender(<WorkOverview {...props} state="error" />);
  expect(activity.getByRole("alert").textContent).toBe("Unable to load task activity.");
  expect(activity.queryByText("No task updates to show.")).toBeNull();
});
