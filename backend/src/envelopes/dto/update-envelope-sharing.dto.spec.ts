import { validate } from 'class-validator';
import { UpdateEnvelopeSharingDto } from './update-envelope-sharing.dto';

const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;

const errorsFor = (memberUserIds: unknown) =>
  validate(Object.assign(new UpdateEnvelopeSharingDto(), { memberUserIds }));

describe('UpdateEnvelopeSharingDto', () => {
  it('aceita lista vazia (deixa de compartilhar) e ate 3 UUIDs', async () => {
    expect(await errorsFor([])).toHaveLength(0);
    expect(await errorsFor([id(1), id(2), id(3)])).toHaveLength(0);
  });

  it('recusa mais de 3 pessoas', async () => {
    expect(await errorsFor([id(1), id(2), id(3), id(4)])).not.toHaveLength(0);
  });

  it('recusa a mesma pessoa repetida', async () => {
    expect(await errorsFor([id(1), id(1)])).not.toHaveLength(0);
  });

  it('recusa valor que nao e UUID', async () => {
    expect(await errorsFor(['nao-e-uuid'])).not.toHaveLength(0);
  });

  it('recusa quando nao e lista', async () => {
    expect(await errorsFor('user-2')).not.toHaveLength(0);
  });
});
