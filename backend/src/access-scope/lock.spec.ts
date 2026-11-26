import { lockEnvelopeRow, lockGoalRow, lockUserRow } from './lock';

describe('locks de linha (SELECT ... FOR NO KEY UPDATE)', () => {
  const fakeTx = () => {
    const sql: string[] = [];
    const tx = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        sql.push(strings.join('?'));
        return [];
      }),
    };
    return { tx: tx as any, sql };
  };

  it('lockEnvelopeRow trava a linha da reserva por id, sem bloquear filhos', async () => {
    const { tx, sql } = fakeTx();
    await lockEnvelopeRow(tx, 'env-1');
    expect(sql).toEqual(['SELECT "id" FROM "Envelope" WHERE "id" = ? FOR NO KEY UPDATE']);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('env-1');
  });

  it('lockGoalRow e lockUserRow seguem o mesmo padrao', async () => {
    const { tx, sql } = fakeTx();
    await lockGoalRow(tx, 'goal-1');
    await lockUserRow(tx, 'user-1');
    expect(sql).toEqual([
      'SELECT "id" FROM "Goal" WHERE "id" = ? FOR NO KEY UPDATE',
      'SELECT "id" FROM "User" WHERE "id" = ? FOR NO KEY UPDATE',
    ]);
  });
});
