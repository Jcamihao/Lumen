import { Envelope } from '../models/domain.models';
import {
  canManageEnvelope,
  ENVELOPE_SHARE_MAX_MEMBERS,
  envelopeSelectLabel,
  envelopeSharedByLabel,
  envelopeSharedWithLabel,
  isSharedEnvelope,
  mergeEnvelopeUpdate,
  readEnvelopeSharingErrorMessage,
  spentByPersonRows,
} from './envelope-sharing.utils';

function envelope(overrides: Partial<Envelope> = {}): Envelope {
  return {
    id: 'env-1',
    name: 'Gasolina',
    color: '#f18f01',
    icon: null,
    monthlyAmount: 700,
    isActive: true,
    deposited: 700,
    spent: 0,
    available: 700,
    ...overrides,
  };
}

describe('envelope-sharing utils', () => {
  describe('isSharedEnvelope e canManageEnvelope', () => {
    it('reserva SHARED nao e gerenciavel pelo destinatario', () => {
      const shared = envelope({ access: 'SHARED' });

      expect(isSharedEnvelope(shared)).toBeTrue();
      expect(canManageEnvelope(shared)).toBeFalse();
    });

    it('reserva OWNER e gerenciavel', () => {
      const owned = envelope({ access: 'OWNER' });

      expect(isSharedEnvelope(owned)).toBeFalse();
      expect(canManageEnvelope(owned)).toBeTrue();
    });

    it('reserva sem access (resposta antiga) e tratada como do dono', () => {
      expect(isSharedEnvelope(envelope())).toBeFalse();
      expect(canManageEnvelope(envelope())).toBeTrue();
    });
  });

  describe('envelopeSharedWithLabel', () => {
    it('vazio quando ninguem recebeu a reserva', () => {
      expect(envelopeSharedWithLabel(envelope({ access: 'OWNER', sharedWith: [] }))).toBe('');
    });

    it('vazio quando sharedWith nao veio', () => {
      expect(envelopeSharedWithLabel(envelope())).toBe('');
    });

    it('uma pessoa', () => {
      const owned = envelope({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });

      expect(envelopeSharedWithLabel(owned)).toBe('Compartilhada com Bia');
    });

    it('duas pessoas com "e"', () => {
      const owned = envelope({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: 'Bia' },
          { userId: 'u2', firstName: 'Caio' },
        ],
      });

      expect(envelopeSharedWithLabel(owned)).toBe('Compartilhada com Bia e Caio');
    });

    it('tres pessoas com virgula e "e"', () => {
      const owned = envelope({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: 'Bia' },
          { userId: 'u2', firstName: 'Caio' },
          { userId: 'u3', firstName: 'Dani' },
        ],
      });

      expect(envelopeSharedWithLabel(owned)).toBe('Compartilhada com Bia, Caio e Dani');
    });

    it('nome nulo ou em branco vira Alguém, sem sumir com a pessoa', () => {
      const owned = envelope({
        access: 'OWNER',
        sharedWith: [
          { userId: 'u1', firstName: null },
          { userId: 'u2', firstName: '   ' },
        ],
      });

      expect(envelopeSharedWithLabel(owned)).toBe('Compartilhada com Alguém e Alguém');
    });

    it('nome com espacos nas bordas sai aparado', () => {
      const owned = envelope({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: '  Bia ' }] });

      expect(envelopeSharedWithLabel(owned)).toBe('Compartilhada com Bia');
    });
  });

  describe('envelopeSharedByLabel', () => {
    it('mostra o dono da reserva compartilhada', () => {
      expect(envelopeSharedByLabel(envelope({ access: 'SHARED', ownerFirstName: 'Ana' }))).toBe(
        'Compartilhada por Ana',
      );
    });

    it('usa texto neutro quando o nome do dono e nulo ou em branco', () => {
      expect(envelopeSharedByLabel(envelope({ access: 'SHARED', ownerFirstName: null }))).toBe(
        'Compartilhada por outra pessoa',
      );
      expect(envelopeSharedByLabel(envelope({ access: 'SHARED', ownerFirstName: '  ' }))).toBe(
        'Compartilhada por outra pessoa',
      );
    });

    it('vazio para reserva do proprio usuario', () => {
      expect(envelopeSharedByLabel(envelope({ access: 'OWNER', ownerFirstName: 'Ana' }))).toBe('');
    });
  });

  describe('spentByPersonRows', () => {
    it('sem spentByPerson devolve lista vazia', () => {
      expect(spentByPersonRows(envelope())).toEqual([]);
    });

    it('ninguem gastou devolve lista vazia', () => {
      const none = envelope({
        spentByPerson: [
          { firstName: 'Ana', spent: 0, mine: true },
          { firstName: 'Bia', spent: 0, mine: false },
        ],
      });

      expect(spentByPersonRows(none)).toEqual([]);
    });

    it('"Você" para mine, mesmo com nome preenchido', () => {
      const rows = spentByPersonRows(
        envelope({ spentByPerson: [{ firstName: 'Ana', spent: 80, mine: true }] }),
      );

      expect(rows).toEqual([{ label: 'Você', spent: 80 }]);
    });

    it('"Alguém" quando o nome de quem gastou e nulo ou em branco', () => {
      const rows = spentByPersonRows(
        envelope({
          spentByPerson: [
            { firstName: null, spent: 10, mine: false },
            { firstName: '  ', spent: 5, mine: false },
          ],
        }),
      );

      expect(rows).toEqual([
        { label: 'Alguém', spent: 10 },
        { label: 'Alguém', spent: 5 },
      ]);
    });

    it('mantem a ordem recebida (maior gasto primeiro vem do backend)', () => {
      const rows = spentByPersonRows(
        envelope({
          spentByPerson: [
            { firstName: 'Bia', spent: 300, mine: false },
            { firstName: 'Caio', spent: 120, mine: false },
            { firstName: 'Ana', spent: 50, mine: true },
          ],
        }),
      );

      expect(rows.map((row) => row.label)).toEqual(['Bia', 'Caio', 'Você']);
    });

    it('arredonda gasto para centavos', () => {
      const rows = spentByPersonRows(
        envelope({ spentByPerson: [{ firstName: 'Bia', spent: 0.1 + 0.2, mine: false }] }),
      );

      expect(rows).toEqual([{ label: 'Bia', spent: 0.3 }]);
    });

    it('quem gastou menos de meio centavo some (arredondado a zero)', () => {
      const rows = spentByPersonRows(
        envelope({
          spentByPerson: [
            { firstName: 'Bia', spent: 0.004, mine: false },
            { firstName: 'Caio', spent: 9, mine: false },
          ],
        }),
      );

      expect(rows).toEqual([{ label: 'Caio', spent: 9 }]);
    });
  });

  describe('mergeEnvelopeUpdate', () => {
    it('reserva compartilhada continua compartilhada depois de uma edicao (resposta sem access)', () => {
      const existing = envelope({ access: 'SHARED', ownerFirstName: 'Ana', sharedWith: [] });
      const merged = mergeEnvelopeUpdate(existing, envelope({ monthlyAmount: 900 }));

      expect(merged.access).toBe('SHARED');
      expect(merged.ownerFirstName).toBe('Ana');
      expect(merged.monthlyAmount).toBe(900);
    });

    it('preserva spentByPerson quando a resposta nao traz', () => {
      const spentByPerson = [{ firstName: 'Bia', spent: 40, mine: false }];
      const merged = mergeEnvelopeUpdate(envelope({ spentByPerson }), envelope({ isActive: false }));

      expect(merged.spentByPerson).toEqual(spentByPerson);
      expect(merged.isActive).toBeFalse();
    });

    it('reserva propria mantem com quem foi compartilhada', () => {
      const existing = envelope({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });
      const merged = mergeEnvelopeUpdate(existing, envelope({ name: 'Combustivel' }));

      expect(merged.sharedWith).toEqual([{ userId: 'u1', firstName: 'Bia' }]);
      expect(merged.name).toBe('Combustivel');
    });

    it('o que vem na resposta vence (sharedWith novo do compartilhamento)', () => {
      const existing = envelope({ access: 'OWNER', sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });
      const merged = mergeEnvelopeUpdate(existing, envelope({ access: 'OWNER', sharedWith: [] }));

      expect(merged.sharedWith).toEqual([]);
    });

    it('lista vazia da resposta nao e tratada como ausente', () => {
      const existing = envelope({ sharedWith: [{ userId: 'u1', firstName: 'Bia' }] });
      const merged = mergeEnvelopeUpdate(existing, envelope({ sharedWith: [] }));

      expect(merged.sharedWith).toEqual([]);
    });

    it('reserva nova sem existente devolve a resposta como veio', () => {
      const incoming = envelope({ name: 'Nova' });

      expect(mergeEnvelopeUpdate(undefined, incoming)).toBe(incoming);
    });
  });

  describe('envelopeSelectLabel', () => {
    it('reserva propria mostra so o nome', () => {
      expect(envelopeSelectLabel(envelope({ access: 'OWNER' }))).toBe('Gasolina');
      expect(envelopeSelectLabel(envelope())).toBe('Gasolina');
    });

    it('reserva compartilhada mostra o dono entre parenteses', () => {
      expect(envelopeSelectLabel(envelope({ access: 'SHARED', ownerFirstName: 'Ana' }))).toBe(
        'Gasolina (de Ana)',
      );
    });

    it('reserva compartilhada sem nome do dono usa texto neutro', () => {
      expect(envelopeSelectLabel(envelope({ access: 'SHARED', ownerFirstName: null }))).toBe(
        'Gasolina (de outra pessoa)',
      );
    });

    it('reserva pausada compartilhada continua com o dono no seletor', () => {
      expect(
        envelopeSelectLabel(envelope({ access: 'SHARED', ownerFirstName: 'Ana', isActive: false })),
      ).toBe('Gasolina (de Ana)');
    });
  });

  describe('reexportes do compartilhamento de metas', () => {
    it('limite de 3 pessoas', () => {
      expect(ENVELOPE_SHARE_MAX_MEMBERS).toBe(3);
    });

    it('usa a mensagem pronta do backend para 403 FAMILY_ONLY', () => {
      const error = {
        status: 403,
        error: { code: 'FAMILY_ONLY', message: 'Reservas compartilhadas são do plano Família.' },
      };

      expect(readEnvelopeSharingErrorMessage(error, 'fallback')).toBe(
        'Reservas compartilhadas são do plano Família.',
      );
      expect(readEnvelopeSharingErrorMessage(null, 'fallback')).toBe('fallback');
    });
  });
});
