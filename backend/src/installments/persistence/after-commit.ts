import { Logger } from '@nestjs/common';
import { LifeEngineService } from '../../life-engine/life-engine.service';
import { InstallmentMaterializerService } from '../installment-materializer.service';

export type AfterCommitFlags = { materializationPending: boolean; refreshPending: boolean };

export type AfterCommitDeps = {
  materializer: Pick<InstallmentMaterializerService, 'materializeDue'>;
  lifeEngine: Pick<LifeEngineService, 'touchUserData'>;
  logger: Logger;
};

/**
 * Materialização e atualização depois do cadastro. Cada etapa tem a sua falha; o cadastro nunca
 * é desfeito aqui. Só nomes de erro vão para log.
 */
export async function runAfterCommit(
  deps: AfterCommitDeps,
  userId: string,
  operation: string,
): Promise<AfterCommitFlags> {
  // Se o vencimento da 1a parcela ja passou (ou e hoje), ela sai agora.
  const materializationPending = await failedAfterCommit(deps.logger, `${operation}.materialize`, () =>
    deps.materializer.materializeDue(userId),
  );
  const refreshPending = await failedAfterCommit(deps.logger, `${operation}.refresh`, () =>
    deps.lifeEngine.touchUserData(userId),
  );
  return { materializationPending, refreshPending };
}

/** Devolve true quando a etapa falhou; o erro nunca sobe e só o nome vai para log. */
async function failedAfterCommit(logger: Logger, operation: string, step: () => Promise<unknown>) {
  try {
    await step();
    return false;
  } catch (error) {
    logger.warn({ operation, errorName: errorName(error) });
    return true;
  }
}

/** Só o nome do erro vai para log: nunca mensagem, valor ou descrição. */
function errorName(error: unknown) {
  return error instanceof Error ? error.name : 'Unknown';
}
