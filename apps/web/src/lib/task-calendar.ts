type TaskWithAssigneeAndDueDate = {
  assigneeId: string | null;
  dueAt: string | null;
};

export function getAssignedTasksWithDueDates<T extends TaskWithAssigneeAndDueDate>(
  tasks: readonly T[],
  userId: string
): Array<T & { assigneeId: string; dueAt: string }> {
  return tasks
    .filter(
      (task): task is T & { assigneeId: string; dueAt: string } =>
        task.assigneeId === userId && task.dueAt !== null
    )
    .sort((left, right) => Date.parse(left.dueAt) - Date.parse(right.dueAt));
}

const utf8 = new TextEncoder();

function foldCalendarLine(line: string) {
  let folded = "";
  let bytes = 0;
  for (const character of line) {
    const size = utf8.encode(character).length;
    if (bytes + size > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}

function calendarDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function buildTaskCalendar<T extends TaskWithAssigneeAndDueDate & { id: string; title: string }>(
  tasks: readonly T[],
  userId: string,
  exportedAt = new Date()
) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WorkSphere//Task deadlines//EN"];
  const seen = new Set<string>();
  for (const task of getAssignedTasksWithDueDates(tasks, userId)) {
    const dueAt = new Date(task.dueAt);
    if (!Number.isFinite(dueAt.getTime()) || seen.has(task.id)) {
      continue;
    }
    seen.add(task.id);
    const title = task.title.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/([,;])/g, "\\$1");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${encodeURIComponent(task.id)}@worksphere.local`,
      `DTSTAMP:${calendarDate(exportedAt)}`,
      `DTSTART:${calendarDate(dueAt)}`,
      `SUMMARY:${title}`,
      "CLASS:PRIVATE",
      "TRANSP:TRANSPARENT",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldCalendarLine).join("\r\n")}\r\n`;
}
