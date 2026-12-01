type SubtaskInput = { title: string; isCompleted?: boolean };

export function buildSubtaskRows(subtasks: SubtaskInput[]) {
  return subtasks.map((subtask, index) => ({
    title: subtask.title,
    isCompleted: subtask.isCompleted ?? false,
    completedAt: subtask.isCompleted ? new Date() : null,
    sortOrder: index,
  }));
}
