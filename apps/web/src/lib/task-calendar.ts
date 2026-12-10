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
