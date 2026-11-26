import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Envelope, Prisma, TransactionType } from '@prisma/client';
import { AccessScopeService } from '../access-scope/access-scope.service';
import { lockEnvelopeRow, lockUserRow } from '../access-scope/lock';
import { EntitlementsService } from '../billing/entitlements.service';
import { LifeEngineService } from '../life-engine/life-engine.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEnvelopeDto } from './dto/create-envelope.dto';
import { UpdateEnvelopeDto } from './dto/update-envelope.dto';
import { UpdateEnvelopeSharingDto } from './dto/update-envelope-sharing.dto';
import { EnvelopeAccess, findAccessibleEnvelope } from './envelope-access';
import { monthsBetween, monthStart, nextMonthStart } from './envelope.util';
import { EnvelopeMonthChangedError, EnvelopeWriteReceipt, EnvelopeWriteUncertainError } from './conversation-write.types';

/** Meses seguidos sem abrir o app que ainda geram deposito numa unica leitura. */
export const MAX_TOPUP_CATCH_UP = 36;

const ENVELOPE_NOT_FOUND = 'Envelope nao encontrado.';
const CREATOR_ONLY_MESSAGE = 'So quem criou a reserva pode fazer isso.';
const RECIPIENT_FIELDS_MESSAGE = 'Quem recebeu a reserva nao pode pausar nem reativar.';
const FAMILY_ONLY_CODE = 'FAMILY_ONLY';
const FAMILY_ONLY_MESSAGE = 'Reservas compartilhadas são do plano Família. Veja os planos em Plano.';
const SHARE_TARGET_MESSAGE = 'Escolha so pessoas do seu grupo Familia.';

type TxClient = Prisma.TransactionClient;

export interface Person {
  userId: string;
  firstName: string | null;
}

@Injectable()
export class EnvelopesService {
  private readonly logger = new Logger(EnvelopesService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifeEngineService: LifeEngineService,
    private readonly entitlements: EntitlementsService,
    private readonly accessScope: AccessScopeService,
  ) {}

  async list(userId: string, now = new Date()) {
    const family = await this.accessScope.resolveFamily(userId);
    const sharedOwnerIds = family.memberIds.filter((id) => id !== userId);
    const envelopes = await this.prisma.envelope.findMany({
      where: {
        OR: [
          { userId },
          { userId: { in: sharedOwnerIds }, shares: { some: { memberUserId: userId } } },
        ],
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    // So gera deposito de quem ainda esta ativo; um envelope pausado fica
    // congelado no saldo que tinha. Vale para as proprias e as compartilhadas.
    for (const envelope of envelopes.filter((item) => item.isActive)) {
      await this.catchUpTopUps(envelope, now);
    }

    const ownIds = envelopes.filter((envelope) => envelope.userId === userId).map((envelope) => envelope.id);
    const [sharedWith, ownerNames] = await Promise.all([
      this.sharedWithByEnvelope(ownIds, family.memberIds),
      this.accessScope.firstNamesById(envelopes.map((envelope) => envelope.userId)),
    ]);

    return Promise.all(
      envelopes.map(async (envelope) => {
        const isOwner = envelope.userId === userId;
        const access: EnvelopeAccess = isOwner ? 'OWNER' : 'SHARED';
        return {
          ...(await this.toResponse(envelope, now, userId)),
          access,
          ownerFirstName: isOwner ? null : (ownerNames.get(envelope.userId) ?? null),
          sharedWith: isOwner ? (sharedWith.get(envelope.id) ?? []) : [],
        };
      }),
    );
  }

  async shareCandidates(userId: string): Promise<Person[]> {
    const family = await this.accessScope.resolveFamily(userId);
    return this.namedPeople(family.memberIds.filter((id) => id !== userId));
  }

  async create(userId: string, dto: CreateEnvelopeDto) {
    const { envelope, now } = await this.persistEnvelope(userId, dto);
    await this.refreshAfterCreate(userId);
    return this.toResponse(envelope, now, userId);
  }

  async createForConversation(
    userId: string,
    dto: CreateEnvelopeDto,
    expectedProvisionMonth: string,
  ): Promise<EnvelopeWriteReceipt> {
    const { envelope, now } = await this.persistEnvelope(userId, dto, expectedProvisionMonth);
    const refreshPending = await this.refreshAfterCreate(userId);
    return {
      id: envelope.id,
      name: envelope.name,
      monthlyCents: Math.round(Number(envelope.monthlyAmount) * 100),
      provisionMonth: monthStart(now).toISOString().slice(0, 10),
      refreshPending,
    };
  }

  /** Núcleo compartilhado com a tela: envelope e provisão inicial tornam-se visíveis juntos. */
  private async persistEnvelope(userId: string, dto: CreateEnvelopeDto, expectedMonth?: string) {
    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    if (Array.from(name).length < 2 || Array.from(name).length > 60 || typeof dto.color !== 'string') {
      throw new BadRequestException('Informe um nome de reserva de 2 a 60 caracteres e uma cor.');
    }
    if (!Number.isFinite(dto.monthlyAmount) || dto.monthlyAmount < 0.01 ||
      dto.monthlyAmount > 9_999_999_999 || new Prisma.Decimal(dto.monthlyAmount).decimalPlaces() > 2) {
      throw new BadRequestException('Informe um valor mensal positivo com até duas casas decimais.');
    }
    await this.entitlements.assertCanCreate(userId, 'envelopes');
    let callbackFinished = false;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const month = monthStart(now);
        if (expectedMonth !== undefined && month.toISOString().slice(0, 10) !== expectedMonth) {
          throw new EnvelopeMonthChangedError(month.toISOString().slice(0, 10));
        }
        const envelope = await tx.envelope.create({
          data: { userId, name, color: dto.color, icon: dto.icon, monthlyAmount: new Prisma.Decimal(dto.monthlyAmount) },
        }).catch((error) => { throw this.friendlyDuplicateNameError(error); });
        await tx.envelopeTopUp.create({
          data: { envelopeId: envelope.id, month, amount: envelope.monthlyAmount },
        });
        callbackFinished = true;
        return { envelope, now };
      });
    } catch (error) {
      if (callbackFinished) throw new EnvelopeWriteUncertainError();
      throw error;
    }
  }

  private async refreshAfterCreate(userId: string): Promise<boolean> {
    try {
      await this.lifeEngineService.touchUserData(userId);
      return false;
    } catch (error) {
      this.logger.warn({ operation: 'create.refresh', errorName: error instanceof Error ? error.name : 'Unknown' });
      return true;
    }
  }

  async update(userId: string, id: string, dto: UpdateEnvelopeDto) {
    const { before, updated, recipientIds } = await this.prisma.$transaction(async (tx) => {
      await lockEnvelopeRow(tx, id);
      const { envelope, access } = await this.findAccessibleOrFail(userId, id, tx);
      this.assertRecipientEditsOnly(access, dto);
      await this.assertReactivationFits(envelope, dto);

      const updated = await tx.envelope
        .update({ where: { id }, data: this.updateData(dto) })
        .catch((error) => { throw this.friendlyDuplicateNameError(error); });
      if (updated.isActive) {
        await this.ensureTopUps(tx, updated, new Date());
      }
      const recipientIds = await this.recipientIdsOf(tx, id);
      return { before: envelope, updated, recipientIds };
    });

    await this.touchUsers([userId, before.userId, ...recipientIds]);
    return this.toResponse(updated, new Date(), userId);
  }

  async remove(userId: string, id: string) {
    const recipientIds = await this.prisma.$transaction(async (tx) => {
      await lockEnvelopeRow(tx, id);
      const { access } = await this.findAccessibleOrFail(userId, id, tx);
      this.assertCreator(access);
      const recipientIds = await this.recipientIdsOf(tx, id);
      // As transacoes ja marcadas com este envelope ficam (SetNull no schema);
      // so o "cofre" em si deixa de existir.
      await tx.envelope.delete({ where: { id } });
      return recipientIds;
    });

    await this.touchUsers([userId, ...recipientIds]);
    return { success: true };
  }

  /** Quem o criador escolheu para receber a reserva (0 a 3, do grupo FAMILY). Lista vazia = deixa de compartilhar. */
  async setSharing(userId: string, id: string, dto: UpdateEnvelopeSharingDto) {
    const touchedIds = await this.prisma.$transaction(async (tx) => {
      await lockEnvelopeRow(tx, id);
      const { access } = await this.findAccessibleOrFail(userId, id, tx);
      this.assertCreator(access);
      await this.lockSharingUsers(tx, userId, dto.memberUserIds);
      await this.assertSharesAllowed(tx, userId, dto.memberUserIds);

      const previousIds = await this.recipientIdsOf(tx, id);
      await this.replaceShares(tx, id, dto.memberUserIds);
      return [userId, ...previousIds, ...dto.memberUserIds];
    });

    await this.touchUsers(touchedIds);
    return { sharedWith: await this.namedPeople(dto.memberUserIds) };
  }

  /** Trava criador e destinatarios em ordem de id, sem repetir (mesma ordem em qualquer transacao que os trave). */
  private async lockSharingUsers(tx: TxClient, creatorId: string, memberUserIds: string[]): Promise<void> {
    for (const memberId of [...new Set([creatorId, ...memberUserIds])].sort()) {
      await lockUserRow(tx, memberId);
    }
  }

  /** Reconfere o grupo depois dos locks (a saida de um membro pode ter acontecido antes). Lista vazia nao exige FAMILY. */
  private async assertSharesAllowed(tx: TxClient, userId: string, memberUserIds: string[]): Promise<void> {
    if (memberUserIds.length === 0) return;
    const family = await this.accessScope.resolveFamily(userId, tx);
    this.assertCreatorIsFamily(family.groupOwnerId);
    this.assertSharesAreGroupMembers(family.memberIds, userId, memberUserIds);
  }

  /**
   * Meses (primeiro dia, UTC) que ainda nao tem deposito, do ultimo registrado (ou da criacao) ate `now`.
   * Leitura sem lock: serve para decidir se vale abrir a transacao. Quem grava refaz a conta sob o lock.
   */
  private async pendingTopUpMonths(db: TxClient | PrismaService, envelope: Envelope, now: Date): Promise<Date[]> {
    const latest = await db.envelopeTopUp.findFirst({
      where: { envelopeId: envelope.id },
      orderBy: { month: 'desc' },
    });

    const from = latest ? nextMonthStart(latest.month) : envelope.createdAt;
    return monthsBetween(from, now).slice(0, MAX_TOPUP_CATCH_UP);
  }

  /**
   * Cria os depositos que faltam entre o ultimo registrado (ou a criacao do
   * envelope) e o mes de `now`, usando o monthlyAmount vigente em cada
   * chamada — depositos ja criados ficam congelados (mudar o valor so afeta
   * os proximos). Idempotente: rodar de novo no mesmo mes nao duplica.
   * Chamado sempre sob o lock da reserva (lockEnvelopeRow), entao nao ha corrida de criacao.
   */
  private async ensureTopUps(db: TxClient, envelope: Envelope, now: Date) {
    for (const month of await this.pendingTopUpMonths(db, envelope, now)) {
      await db.envelopeTopUp.create({ data: { envelopeId: envelope.id, month, amount: envelope.monthlyAmount } });
    }
  }

  /**
   * Sem mes faltando nao abre transacao nem trava. Com mes faltando: trava a reserva, relê a linha
   * (pausa concorrente conta) e so entao gera os depositos.
   */
  private async catchUpTopUps(envelope: Envelope, now: Date): Promise<void> {
    if ((await this.pendingTopUpMonths(this.prisma, envelope, now)).length === 0) return;
    await this.prisma.$transaction(async (tx) => {
      await lockEnvelopeRow(tx, envelope.id);
      const fresh = await tx.envelope.findUnique({ where: { id: envelope.id } });
      if (fresh?.isActive) {
        await this.ensureTopUps(tx, fresh, now);
      }
    });
  }

  private async toResponse(envelope: Envelope, now: Date, viewerId: string) {
    const [topUpAggregate, spentRows] = await Promise.all([
      this.prisma.envelopeTopUp.aggregate({
        where: { envelopeId: envelope.id, month: { lte: monthStart(now) } },
        _sum: { amount: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['userId'],
        where: { envelopeId: envelope.id, type: TransactionType.EXPENSE },
        _sum: { amount: true },
      }),
    ]);

    const deposited = Number(topUpAggregate._sum.amount ?? 0);
    const spentByPerson = await this.spentByPerson(spentRows, viewerId);
    const spent = spentByPerson.reduce((total, person) => total + person.spent, 0);

    return {
      id: envelope.id,
      name: envelope.name,
      color: envelope.color,
      icon: envelope.icon,
      monthlyAmount: Number(envelope.monthlyAmount),
      isActive: envelope.isActive,
      deposited,
      spent,
      available: deposited - spent,
      spentByPerson,
    };
  }

  /** Gasto (EXPENSE) de cada pessoa que tem lancamento ligado a reserva, maior primeiro. Sem id interno. */
  private async spentByPerson(
    rows: Array<{ userId: string; _sum: { amount: Prisma.Decimal | null } }>,
    viewerId: string,
  ) {
    const names = await this.accessScope.firstNamesById(rows.map((row) => row.userId));
    return rows
      .map((row) => ({
        firstName: names.get(row.userId) ?? null,
        spent: Number(row._sum.amount ?? 0),
        mine: row.userId === viewerId,
      }))
      .sort((a, b) => b.spent - a.spent || (a.firstName ?? '').localeCompare(b.firstName ?? ''));
  }

  private updateData(dto: UpdateEnvelopeDto): Prisma.EnvelopeUpdateInput {
    const data: Prisma.EnvelopeUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.color !== undefined) data.color = dto.color;
    if (dto.icon !== undefined) data.icon = dto.icon;
    if (dto.monthlyAmount !== undefined) data.monthlyAmount = new Prisma.Decimal(dto.monthlyAmount);
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    return data;
  }

  /** Quem recebeu edita nome, cor, icone e valor mensal; pausar/reativar e so do criador. */
  private assertRecipientEditsOnly(access: EnvelopeAccess, dto: UpdateEnvelopeDto): void {
    if (access === 'OWNER' || dto.isActive === undefined) return;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: 'RECIPIENT_FIELDS_RESTRICTED',
      message: RECIPIENT_FIELDS_MESSAGE,
    });
  }

  /** Reativar (inativa -> ativa) ocupa vaga do CRIADOR; senao bastaria pausar e recriar para burlar o limite. */
  private async assertReactivationFits(envelope: Envelope, dto: UpdateEnvelopeDto): Promise<void> {
    if (dto.isActive === true && !envelope.isActive) {
      await this.entitlements.assertCanCreate(envelope.userId, 'envelopes');
    }
  }

  private async findAccessibleOrFail(userId: string, id: string, db: TxClient | PrismaService) {
    const found = await findAccessibleEnvelope(this.accessScope, db, userId, id);
    if (!found) {
      throw new NotFoundException(ENVELOPE_NOT_FOUND);
    }
    return found;
  }

  private assertCreator(access: EnvelopeAccess): void {
    if (access === 'OWNER') return;
    throw new ForbiddenException(CREATOR_ONLY_MESSAGE);
  }

  private assertCreatorIsFamily(groupOwnerId: string | null): void {
    if (groupOwnerId !== null) return;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: FAMILY_ONLY_CODE,
      message: FAMILY_ONLY_MESSAGE,
    });
  }

  private assertSharesAreGroupMembers(memberIds: string[], userId: string, shareIds: string[]): void {
    const candidates = memberIds.filter((memberId) => memberId !== userId);
    if (shareIds.some((memberId) => !candidates.includes(memberId))) {
      throw new BadRequestException(SHARE_TARGET_MESSAGE);
    }
  }

  private async recipientIdsOf(tx: TxClient, envelopeId: string): Promise<string[]> {
    const shares = await tx.envelopeShare.findMany({
      where: { envelopeId },
      select: { memberUserId: true },
    });
    return shares.map((share) => share.memberUserId);
  }

  private async replaceShares(tx: TxClient, envelopeId: string, memberUserIds: string[]): Promise<void> {
    await tx.envelopeShare.deleteMany({
      where: { envelopeId, memberUserId: { notIn: memberUserIds } },
    });
    if (memberUserIds.length === 0) return;
    await tx.envelopeShare.createMany({
      data: memberUserIds.map((memberUserId) => ({ envelopeId, memberUserId })),
      skipDuplicates: true,
    });
  }

  /** So membros que ainda tem plano FAMILY no grupo: linha de plano caido fica dormente. */
  private async sharedWithByEnvelope(
    envelopeIds: string[],
    activeMemberIds: string[],
  ): Promise<Map<string, Person[]>> {
    const byEnvelope = new Map<string, Person[]>();
    if (envelopeIds.length === 0) return byEnvelope;

    const shares = await this.prisma.envelopeShare.findMany({
      where: { envelopeId: { in: envelopeIds }, memberUserId: { in: activeMemberIds } },
      select: { envelopeId: true, memberUserId: true },
    });
    const names = await this.accessScope.firstNamesById(shares.map((share) => share.memberUserId));
    for (const share of shares) {
      const people = byEnvelope.get(share.envelopeId) ?? [];
      people.push({ userId: share.memberUserId, firstName: names.get(share.memberUserId) ?? null });
      byEnvelope.set(share.envelopeId, people);
    }
    return byEnvelope;
  }

  private async namedPeople(userIds: string[]): Promise<Person[]> {
    const names = await this.accessScope.firstNamesById(userIds);
    return userIds.map((userId) => ({ userId, firstName: names.get(userId) ?? null }));
  }

  private async touchUsers(userIds: string[]): Promise<void> {
    for (const userId of [...new Set(userIds)]) {
      await this.afterPersistence('touch', () => this.lifeEngineService.touchUserData(userId));
    }
  }

  /** Efeito auxiliar nao pode transformar uma gravacao concluida em falha nem induzir nova tentativa. */
  private async afterPersistence(operation: string, effect: () => Promise<unknown>): Promise<void> {
    try {
      await effect();
    } catch (error) {
      this.logger.warn({
        operation,
        errorName: error instanceof Error ? error.name : 'Unknown',
      });
    }
  }

  /** Indice unico (userId, name): mensagem legivel em vez do 500 cru do Prisma. */
  private friendlyDuplicateNameError(error: unknown) {
    if ((error as { code?: string } | null)?.code === 'P2002') {
      return new BadRequestException('Você já tem um envelope com este nome.');
    }

    return error;
  }
}
