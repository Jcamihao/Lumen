import { PrismaService } from '../../prisma/prisma.service';
import { localToday } from '../recurrence.util';

/** "Hoje" no fuso do dono; sem fuso cadastrado, UTC. */
export async function todayFor(prisma: PrismaService, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true },
  });
  return localToday(new Date(), user?.timezone ?? 'UTC');
}
