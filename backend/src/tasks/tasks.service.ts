import { Injectable, NotFoundException } from '@nestjs/common';
import { Task } from '@prisma/client';
import { LifeEngineService } from '../life-engine/life-engine.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { ListTasksQueryDto } from './dto/list-tasks-query.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TASK_INCLUDE } from './task-include';
import { buildSubtaskRows } from './subtask-rows';
import { buildNextOccurrence } from './recurrence/next-occurrence';
import { isCompletingNow, habitStreakFields } from './update/completion';
import { buildUpdateData } from './update/update-task.data';
import { serializeTask } from './serialize-task';
import { assertOwnedRelationships } from './relationships/assert-owned-relationships';
import { buildTaskListWhere } from './list/task-list-where';
import { buildCreateTaskData } from './create/create-task.data';

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifeEngineService: LifeEngineService,
  ) {}

  async list(userId: string, query: ListTasksQueryDto) {
    const tasks = await this.prisma.task.findMany({
      where: buildTaskListWhere(userId, query),
      include: TASK_INCLUDE,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    return tasks.map((task) => serializeTask(task));
  }

  async get(userId: string, id: string) {
    const task = await this.findTask(userId, id);
    return serializeTask(task);
  }

  async create(userId: string, dto: CreateTaskDto) {
    await assertOwnedRelationships(this.prisma, userId, dto);

    const task = await this.prisma.task.create({
      data: buildCreateTaskData(userId, dto),
      include: TASK_INCLUDE,
    });

    await this.lifeEngineService.touchUserData(userId);
    return serializeTask(task);
  }

  async update(userId: string, id: string, dto: UpdateTaskDto) {
    const existingTask = await this.findTask(userId, id);
    await assertOwnedRelationships(this.prisma, userId, dto);

    const task = await this.prisma.task.update({
      where: { id },
      data: buildUpdateData(dto, habitStreakFields(existingTask, dto)),
      include: TASK_INCLUDE,
    });

    await this.lifeEngineService.touchUserData(userId);

    // So na transicao pra DONE: concluir de novo (duplo clique, outra aba) nao pode
    // gerar mais uma proxima ocorrencia.
    if (isCompletingNow(existingTask, dto) && task.isRecurring && task.recurrenceRule) {
      await this.spawnNextRecurrence(userId, task);
    }

    return serializeTask(task);
  }

  async remove(userId: string, id: string) {
    await this.findTask(userId, id);
    await this.prisma.task.delete({
      where: { id },
    });

    await this.lifeEngineService.touchUserData(userId);
    return { success: true };
  }

  private async findTask(userId: string, id: string) {
    const task = await this.prisma.task.findFirst({
      where: { id, userId },
      include: TASK_INCLUDE,
    });

    if (!task) {
      throw new NotFoundException('Tarefa nao encontrada.');
    }

    return task;
  }

  private async spawnNextRecurrence(userId: string, completedTask: Task) {
    await this.prisma.task.create({
      data: buildNextOccurrence(userId, completedTask),
    });
  }
}
