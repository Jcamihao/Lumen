import { Goal, GoalContribution } from '../models/domain.models';
import {
  canManageGoal,
  contributionTotalsByPerson,
  contributorLabel,
  isSharedGoal,
  mergeGoalUpdate,
  readGoalSharingErrorMessage,
  sharedByLabel,
  sharedWithLabel,
} from './goal-sharing.utils';

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    title: 'Viagem',
    targetAmount: 1000,
    currentAmount: 0,
    status: 'ACTIVE',
    ...overrides,
  };
}

function contribution(overrides: Partial<GoalContribution> = {}): GoalContribution {
  return {
    id: 'c-1',
    description: 'Aporte',
    amount: 100,
    date: '2026-11-01',
    type: 'TRANSFER',
    ...overrides,
  };
}

describe('goal-sharing utils', () => {
  describe('isSharedGoal e canManageGoal', () => {
    it('meta SHARED nao e gerenciavel pelo destinatario', () => {
      const shared = goal({ access: 'SHARED' });

      expect(isSharedGoal(shared)).toBeTrue();
      expect(canManageGoal(shared)).toBeFalse();
    });

    it('meta OWNER e gerenciavel', () => {
      const owned = goal({ access: 'OWNER' });

      expect(isSharedGoal(owned)).toBeFalse();
      expect(canManageGoal(owned)).toBeTrue();
    });

    it('meta sem access (cache offline antigo) e tratada como do dono', () => {
      expect(isSharedGoal(goal())).toBeFalse();
      expect(canManageGoal(goal())).toBeTrue();
    });
  });

  describe('sharedWithLabel', () => {
    it('vazio quando ninguem recebeu a meta', () => {
      expect(sharedWithLabel(goal({ access: 'OWNER', sharedWith: [] }))).toBe('');
    });

    it('vazio quando sharedWith nao veio', () => {
      expect(sharedWithLabel(goal())).toBe('');
    });

    it('uma pessoa', () => {
      const owned = goal({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });

      expect(sharedWithLabel(owned)).toBe('Compartilhada com Bia');
    });

    it('duas pessoas com "e"', () => {
      const owned = goal({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: 'Bia' },
          { userId: 'u2', firstName: 'Caio' },
        ],
      });

      expect(sharedWithLabel(owned)).toBe('Compartilhada com Bia e Caio');
    });

    it('tres pessoas com virgula e "e"', () => {
      const owned = goal({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: 'Bia' },
          { userId: 'u2', firstName: 'Caio' },
          { userId: 'u3', firstName: 'Dani' },
        ],
      });

      expect(sharedWithLabel(owned)).toBe('Compartilhada com Bia, Caio e Dani');
    });

    it('nome nulo ou em branco vira Alguem, sem sumir com a pessoa', () => {
      const owned = goal({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: null },
          { userId: 'u2', firstName: '   ' },
        ],
      });

      expect(sharedWithLabel(owned)).toBe('Compartilhada com Alguém e Alguém');
    });
  });

  describe('sharedByLabel', () => {
    it('mostra o dono da meta compartilhada', () => {
      expect(sharedByLabel(goal({ access: 'SHARED', ownerFirstName: 'Ana' }))).toBe(
        'Compartilhada por Ana',
      );
    });

    it('usa texto neutro quando o nome do dono e nulo', () => {
      expect(sharedByLabel(goal({ access: 'SHARED', ownerFirstName: null }))).toBe(
        'Compartilhada por outra pessoa',
      );
    });

    it('vazio para meta do proprio usuario', () => {
      expect(sharedByLabel(goal({ access: 'OWNER', ownerFirstName: 'Ana' }))).toBe('');
    });
  });

  describe('contributorLabel', () => {
    it('"Voce" quando o aporte e meu, mesmo com nome preenchido', () => {
      expect(contributorLabel(contribution({ mine: true, contributorFirstName: 'Ana' }))).toBe('Você');
    });

    it('primeiro nome de quem aportou', () => {
      expect(contributorLabel(contribution({ mine: false, contributorFirstName: 'Caio' }))).toBe('Caio');
    });

    it('"Alguem" sem nome', () => {
      expect(contributorLabel(contribution({ mine: false, contributorFirstName: null }))).toBe('Alguém');
    });

    it('"Alguem" quando mine e firstName nao vieram', () => {
      expect(contributorLabel(contribution())).toBe('Alguém');
    });
  });

  describe('contributionTotalsByPerson', () => {
    it('lista vazia devolve lista vazia', () => {
      expect(contributionTotalsByPerson([])).toEqual([]);
    });

    it('so saques (INCOME) devolve lista vazia', () => {
      const withdrawals = [
        contribution({ type: 'INCOME', amount: 50, mine: true }),
        contribution({ type: 'INCOME', amount: 20, contributorFirstName: 'Bia' }),
      ];

      expect(contributionTotalsByPerson(withdrawals)).toEqual([]);
    });

    it('ignora EXPENSE e INCOME, soma so TRANSFER', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 300, mine: true }),
        contribution({ amount: 999, type: 'INCOME', mine: true }),
        contribution({ amount: 999, type: 'EXPENSE', mine: true }),
      ]);

      expect(totals).toEqual([{ label: 'Você', total: 300 }]);
    });

    it('soma por pessoa e ordena do maior para o menor', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 100, contributorFirstName: 'Bia' }),
        contribution({ amount: 400, mine: true }),
        contribution({ amount: 250, contributorFirstName: 'Bia' }),
        contribution({ amount: 200, contributorFirstName: 'Caio' }),
      ]);

      expect(totals).toEqual([
        { label: 'Você', total: 400 },
        { label: 'Bia', total: 350 },
        { label: 'Caio', total: 200 },
      ]);
    });

    it('saque nao abate o aporte de quem aportou', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 500, mine: true }),
        contribution({ amount: 100, type: 'INCOME', mine: true }),
      ]);

      expect(totals).toEqual([{ label: 'Você', total: 500 }]);
    });

    it('nomes nulos entram como Alguem e somam juntos', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 10, contributorFirstName: null }),
        contribution({ amount: 15, contributorFirstName: null }),
      ]);

      expect(totals).toEqual([{ label: 'Alguém', total: 25 }]);
    });

    it('arredonda soma para centavos', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 0.1, mine: true }),
        contribution({ amount: 0.2, mine: true }),
      ]);

      expect(totals).toEqual([{ label: 'Você', total: 0.3 }]);
    });

    it('empate ordena por nome', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 100, contributorFirstName: 'Caio' }),
        contribution({ amount: 100, contributorFirstName: 'Bia' }),
      ]);

      expect(totals.map((row) => row.label)).toEqual(['Bia', 'Caio']);
    });

    it('duas pessoas com o mesmo primeiro nome ficam juntas (limitacao aceita: contrato so manda firstName)', () => {
      const totals = contributionTotalsByPerson([
        contribution({ amount: 100, contributorFirstName: 'Ana' }),
        contribution({ amount: 50, contributorFirstName: 'Ana' }),
      ]);

      expect(totals).toEqual([{ label: 'Ana', total: 150 }]);
    });
  });

  describe('readGoalSharingErrorMessage', () => {
    it('usa a mensagem pronta do backend para 403 FAMILY_ONLY', () => {
      const error = {
        status: 403,
        error: {
          code: 'FAMILY_ONLY',
          message: 'Metas compartilhadas são do plano Família. Veja os planos em Plano.',
        },
      };

      expect(readGoalSharingErrorMessage(error, 'fallback')).toBe(
        'Metas compartilhadas são do plano Família. Veja os planos em Plano.',
      );
    });

    it('403 de outro codigo cai no fallback', () => {
      const error = { status: 403, error: { code: 'OTHER', message: 'nao' } };

      expect(readGoalSharingErrorMessage(error, 'fallback')).toBe('fallback');
    });

    it('400 com mensagem do backend usa a mensagem', () => {
      const error = { status: 400, error: { message: 'Pessoa fora do grupo.' } };

      expect(readGoalSharingErrorMessage(error, 'fallback')).toBe('Pessoa fora do grupo.');
    });

    it('FAMILY_ONLY sem mensagem cai no fallback', () => {
      const error = { status: 403, error: { code: 'FAMILY_ONLY', message: '  ' } };

      expect(readGoalSharingErrorMessage(error, 'fallback')).toBe('fallback');
    });

    it('erro nulo ou de rede cai no fallback', () => {
      expect(readGoalSharingErrorMessage(null, 'fallback')).toBe('fallback');
      expect(readGoalSharingErrorMessage({ status: 0 }, 'fallback')).toBe('fallback');
    });
  });

  describe('mergeGoalUpdate', () => {
    it('meta compartilhada continua compartilhada depois de um aporte (resposta sem access)', () => {
      const existing = goal({ access: 'SHARED', ownerFirstName: 'Ana', sharedWith: [] });
      const incoming = goal({ currentAmount: 600 });
      const merged = mergeGoalUpdate(existing, incoming);
      expect(merged.access).toBe('SHARED');
      expect(merged.ownerFirstName).toBe('Ana');
      expect(merged.currentAmount).toBe(600);
    });

    it('meta própria mantém com quem foi compartilhada', () => {
      const existing = goal({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });
      const merged = mergeGoalUpdate(existing, goal({ currentAmount: 50 }));
      expect(merged.sharedWith).toEqual([{ userId: 'u1', firstName: 'Bia' }]);
    });

    it('o que vem na resposta vence (sharedWith novo do compartilhamento)', () => {
      const existing = goal({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });
      const merged = mergeGoalUpdate(existing, goal({ access: 'OWNER', sharedWith: [] }));
      expect(merged.sharedWith).toEqual([]);
    });

    it('meta nova sem existente devolve a resposta como veio', () => {
      const incoming = goal({ title: 'Nova' });
      expect(mergeGoalUpdate(undefined, incoming)).toBe(incoming);
    });
  });
});
