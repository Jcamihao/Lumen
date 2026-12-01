import { ListTasksQueryDto } from '../dto/list-tasks-query.dto';

export function buildTaskListWhere(userId: string, query: ListTasksQueryDto) {
  return {
    userId,
    status: query.status,
    priority: query.priority,
    categoryId: query.categoryId,
    title: titleFilter(query.search),
    dueDate: dueDateFilter(query.dueFrom, query.dueTo),
  };
}

function titleFilter(search: string | undefined) {
  return search ? { contains: search, mode: 'insensitive' as const } : undefined;
}

function dueDateFilter(dueFrom: string | undefined, dueTo: string | undefined) {
  if (!dueFrom && !dueTo) return undefined;
  return {
    gte: dueFrom ? new Date(dueFrom) : undefined,
    lte: dueTo ? new Date(dueTo) : undefined,
  };
}
