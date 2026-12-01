export function serializeTask(task: any) {
  return {
    ...task,
    estimatedAmount:
      task.estimatedAmount !== null && task.estimatedAmount !== undefined
        ? Number(task.estimatedAmount)
        : null,
  };
}
