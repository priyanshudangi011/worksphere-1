import { describe, expect, it } from "vitest";
import { getAssignedTasksWithDueDates } from "./task-calendar";

describe("getAssignedTasksWithDueDates", () => {
  it("returns only the user's assigned tasks with due dates in date order", () => {
    const tasks = [
      { id: "later", assigneeId: "user-1", dueAt: "2026-12-20T00:00:00.000Z" },
      { id: "no-date", assigneeId: "user-1", dueAt: null },
      { id: "unassigned", assigneeId: null, dueAt: "2026-12-10T00:00:00.000Z" },
      { id: "earlier", assigneeId: "user-1", dueAt: "2026-12-10T00:00:00.000Z" },
      { id: "other-user", assigneeId: "user-2", dueAt: "2026-12-05T00:00:00.000Z" }
    ];

    const result = getAssignedTasksWithDueDates(tasks, "user-1");

    expect(result.map((task) => task.id)).toEqual(["earlier", "later"]);
    expect(tasks.map((task) => task.id)).toEqual([
      "later",
      "no-date",
      "unassigned",
      "earlier",
      "other-user"
    ]);
  });
});
