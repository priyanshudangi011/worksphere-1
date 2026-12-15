import { describe, expect, it } from "vitest";
import { buildTaskCalendar, getAssignedTasksWithDueDates } from "./task-calendar";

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

describe("task calendar export", () => {
  const exportedAt = new Date("2026-12-12T09:15:00Z");
  const task = { id: "task-1", title: "Deadline", assigneeId: "member-a", dueAt: "2026-12-13T12:00:00+05:30" };

  it("exports only unique assigned tasks with a valid deadline and a stable ID", () => {
    const calendar = buildTaskCalendar([
      task, task,
      { ...task, id: "other-member", assigneeId: "member-b" },
      { ...task, id: "invalid", dueAt: "invalid" },
      { ...task, id: "no-date", dueAt: null }
    ], "member-a", exportedAt);

    expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(calendar).toContain("UID:task-1@worksphere.local\r\n");
    expect(calendar).toContain("DTSTAMP:20261212T091500Z\r\n");
    expect(calendar).toContain("DTSTART:20261213T063000Z\r\n");
  });

  it("escapes injected property lines and folds multibyte titles", () => {
    const calendar = buildTaskCalendar([
      { ...task, title: `a,b;c \r\nATTENDEE:outside@example.test ${"界".repeat(80)}` }
    ], "member-a", exportedAt);
    expect(calendar).not.toContain("\r\nATTENDEE:");
    expect(calendar).toContain("SUMMARY:a\\,b\\;c \\nATTENDEE:");
    expect(calendar.replace(/\r\n /g, "")).toContain("界".repeat(80));
    expect(calendar.split("\r\n").every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
  });
});
