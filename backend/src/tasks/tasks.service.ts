import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Task, TaskStatus } from '@prisma/client';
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

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifeEngineService: LifeEngineService,
  ) {}

  async list(userId: string, query: ListTasksQueryDto) {
    const tasks = await this.prisma.task.findMany({
      where: {
        userId,
        status: query.status,
        priority: query.priority,
        categoryId: query.categoryId,
        title: query.search
          ? {
              contains: query.search,
              mode: 'insensitive',
            }
          : undefined,
        dueDate:
          query.dueFrom || query.dueTo
            ? {
                gte: query.dueFrom ? new Date(query.dueFrom) : undefined,
                lte: query.dueTo ? new Date(query.dueTo) : undefined,
              }
            : undefined,
      },
      include: TASK_INCLUDE,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    return tasks.map((task) => this.serializeTask(task));
  }

  async get(userId: string, id: string) {
    const task = await this.findTask(userId, id);
    return this.serializeTask(task);
  }

  async create(userId: string, dto: CreateTaskDto) {
    await this.validateRelationships(userId, dto);

    const task = await this.prisma.task.create({
      data: {
        userId,
        title: dto.title,
        description: dto.description,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        status: dto.status ?? TaskStatus.PENDING,
        priority: dto.priority,
        categoryId: dto.categoryId,
        isRecurring: dto.isRecurring ?? false,
        recurrenceRule: dto.recurrenceRule,
        hasFinancialImpact: dto.hasFinancialImpact ?? false,
        estimatedAmount:
          dto.estimatedAmount !== undefined
            ? new Prisma.Decimal(dto.estimatedAmount)
            : undefined,
        linkedGoalId: dto.linkedGoalId,
        completedAt: dto.status === TaskStatus.DONE ? new Date() : null,
        subtasks: dto.subtasks?.length
          ? { create: buildSubtaskRows(dto.subtasks) }
          : undefined,
      },
      include: TASK_INCLUDE,
    });

    await this.lifeEngineService.touchUserData(userId);
    return this.serializeTask(task);
  }

  async update(userId: string, id: string, dto: UpdateTaskDto) {
    const existingTask = await this.findTask(userId, id);
    await this.validateRelationships(userId, dto);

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

    return this.serializeTask(task);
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

  private async validateRelationships(
    userId: string,
    dto: { categoryId?: string | null; linkedGoalId?: string | null },
  ) {
    if (dto.categoryId) {
      const category = await this.prisma.taskCategory.findFirst({
        where: { id: dto.categoryId, userId },
      });

      if (!category) {
        throw new NotFoundException('Categoria de tarefa invalida.');
      }
    }

    if (dto.linkedGoalId) {
      const goal = await this.prisma.goal.findFirst({
        where: { id: dto.linkedGoalId, userId },
      });

      if (!goal) {
        throw new NotFoundException('Meta vinculada nao encontrada.');
      }
    }
  }

  private async spawnNextRecurrence(userId: string, completedTask: Task) {
    await this.prisma.task.create({
      data: buildNextOccurrence(userId, completedTask),
    });
  }

  private serializeTask(task: any) {
    return {
      ...task,
      estimatedAmount:
        task.estimatedAmount !== null && task.estimatedAmount !== undefined
          ? Number(task.estimatedAmount)
          : null,
    };
  }
}
