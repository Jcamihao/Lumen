import { matchIntent } from '../parsers/intent.matcher';
import { validateMenuTree } from './menu.tree.queries';
import { MenuNode } from './menu.types';
import { getTutorialNode, tutorialGotoTarget, tutorialRootNode, TUTORIAL_ROOT_ID, TUTORIAL_STEPS_TOTAL } from './tutorial.tree';

/** Invariantes da arvore do tutorial (contrato 12.10): mesma régua estrutural do menu, sem a regra da raiz. */
describe('arvore do tutorial (12.10)', () => {
  const root = tutorialRootNode();
  const allNodes: MenuNode[] = [];
  const visit = (node: MenuNode): void => {
    allNodes.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);

  it('convite: id proprio, intro e 9 botoes (comecar + 8 passos)', () => {
    expect(root.id).toBe(TUTORIAL_ROOT_ID);
    expect(root.intro).toContain('tour');
    expect((root.children ?? []).map((child) => child.id)).toEqual(['tutorial.start', ...Array.from({ length: TUTORIAL_STEPS_TOTAL }, (_, index) => `tutorial.${index + 1}`)]);
  });

  it('valida como arvore de menu (id, bytes, unicidade, grupo x folha, exemplo)', () => {
    // A unica excecao e a regra do id da raiz: aqui a raiz e "tutorial", nao "menu".
    expect(validateMenuTree(root).filter((error) => !error.includes('raiz com id diferente'))).toEqual([]);
  });

  it('os 8 passos: um por numero, com intro de aula e o numero na tela', () => {
    for (let step = 1; step <= TUTORIAL_STEPS_TOTAL; step += 1) {
      const node = getTutorialNode(`tutorial.${step}`);
      expect(node?.id).toBe(`tutorial.${step}`);
      expect(node?.children?.length).toBeGreaterThan(0);
      expect(node?.intro).toContain(`🎓 Tutorial ${step}/${TUTORIAL_STEPS_TOTAL}`);
      expect(matchIntent(node?.example ?? '')).toEqual({ intent: 'tutorial', body: String(step) });
    }
  });

  it('navegacao: passo 1 nao tem Voltar, meio tem os dois, ultimo encerra com instrucao', () => {
    expect((getTutorialNode('tutorial.1')?.children ?? []).map((child) => child.id)).toEqual(['tutorial.1.next']);
    expect((getTutorialNode('tutorial.4')?.children ?? []).map((child) => child.id)).toEqual(['tutorial.4.back', 'tutorial.4.next']);
    const last = getTutorialNode(`tutorial.${TUTORIAL_STEPS_TOTAL}`);
    expect((last?.children ?? []).map((child) => child.id)).toEqual([`tutorial.${TUTORIAL_STEPS_TOTAL}.back`, 'tutorial.done']);
    expect(last?.children?.[1].action).toMatchObject({ type: 'instruction' });
  });

  it('todo botao ⏮️/➡️/▶️ aponta para um passo que existe na arvore', () => {
    const gotos = allNodes.flatMap((node) => node.children ?? []).filter((leaf) => leaf.action?.type === 'phrase');
    expect(gotos).toHaveLength(1 + 2 * (TUTORIAL_STEPS_TOTAL - 1));
    for (const leaf of gotos) {
      const target = tutorialGotoTarget((leaf.action as { type: 'phrase'; phrase: string }).phrase);
      expect(target).not.toBeNull();
      expect(getTutorialNode(target ?? '')?.id).toBe(target);
    }
  });

  it('getTutorialNode devolve o no pedido, nao o pai (regressao do .next)', () => {
    expect(getTutorialNode('tutorial.3.next')?.id).toBe('tutorial.3.next');
    expect(getTutorialNode('tutorial.done')?.id).toBe('tutorial.done');
    expect(getTutorialNode(TUTORIAL_ROOT_ID)?.id).toBe(TUTORIAL_ROOT_ID);
    expect(getTutorialNode('tutorial.9')).toBeUndefined();
    expect(getTutorialNode('financas')).toBeUndefined();
    expect(getTutorialNode('menu')).toBeUndefined();
  });

  it('folhas de navegacao trazem a frase digitavel equivalente no exemplo', () => {
    const back = getTutorialNode('tutorial.4')?.children?.find((child) => child.id === 'tutorial.4.back');
    const next = getTutorialNode('tutorial.4')?.children?.find((child) => child.id === 'tutorial.4.next');
    expect(back?.example).toBe('tutorial 3');
    expect(next?.example).toBe('tutorial 5');
  });

  it('a frase interna de navegacao nunca e o exemplo mostrao (exemplo e o que se digita)', () => {
    for (const node of allNodes) {
      for (const leaf of node.children ?? []) {
        if (leaf.action?.type === 'phrase') expect(leaf.example).not.toContain('__tutorial_goto:');
      }
    }
  });
});
