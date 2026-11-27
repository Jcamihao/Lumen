import { Envelope, Prisma } from '@prisma/client';
import { AccessScopeService } from '../access-scope/access-scope.service';
import { PrismaService } from '../prisma/prisma.service';

export type EnvelopeAccess = 'OWNER' | 'SHARED';
type Db = Prisma.TransactionClient | PrismaService;

/**
 * Reserva que o usuario pode usar agora: dono, ou destinatario com linha de compartilhamento
 * e plano FAMILY ativo (criador e destinatario no mesmo grupo). Null = sem acesso (o chamador responde 404).
 * Usado pela API de reservas e pela validacao de lancamentos (TransactionsService).
 */
export async function findAccessibleEnvelope(
  access: AccessScopeService,
  db: Db,
  userId: string,
  envelopeId: string,
): Promise<{ envelope: Envelope; access: EnvelopeAccess } | null> {
  const envelope = await db.envelope.findUnique({ where: { id: envelopeId } });
  if (!envelope) return null;
  if (envelope.userId === userId) return { envelope, access: 'OWNER' };

  const family = await access.resolveFamily(userId, db);
  if (!family.memberIds.includes(envelope.userId)) return null;
  const share = await db.envelopeShare.findUnique({
    where: { envelopeId_memberUserId: { envelopeId, memberUserId: userId } },
  });
  return share ? { envelope, access: 'SHARED' } : null;
}
