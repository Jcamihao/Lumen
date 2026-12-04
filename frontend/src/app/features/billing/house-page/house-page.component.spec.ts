import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { HouseView } from '../../../core/models/domain.models';
import { BillingService } from '../../../core/services/billing.service';
import { HousePageComponent } from './house-page.component';

const HOUSE: HouseView = {
  month: '2026-12',
  balance: 650,
  monthIncome: 500,
  monthExpense: 300,
  spentByPerson: [
    { firstName: 'Bruno', spent: 200, mine: false },
    { firstName: null, spent: 100, mine: true },
  ],
};

const money = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

describe('HousePageComponent (Visao Casa, item 13 fatia 4)', () => {
  let fixture: ComponentFixture<HousePageComponent>;
  const loadHouse = jasmine.createSpy('loadHouse');

  const component = () => fixture.componentInstance;
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  const render = async () => {
    fixture = TestBed.createComponent(HousePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HousePageComponent],
      providers: [{ provide: BillingService, useValue: { loadHouse } }],
    }).compileComponents();
  });

  it('mostra saldo, entradas e saidas do mes com a divisao por pessoa (chip "voce" e membro sem nome)', async () => {
    loadHouse.and.returnValue(of(HOUSE));
    await render();

    expect(component()['loading']()).toBe(false);
    expect(text()).toContain('Saldo compartilhado');
    expect(text()).toContain(money(650));
    expect(text()).toContain(money(500));
    expect(text()).toContain(money(300));
    expect(text()).toContain('dezembro de 2026');
    expect(text()).toContain('Bruno');
    expect(text()).toContain('Membro removido');
    expect(text()).toContain('você');
    expect(text()).not.toContain('user-');
  });

  it('mes sem gasto: o aviso de vazio aparece junto do resumo', async () => {
    loadHouse.and.returnValue(of({ ...HOUSE, spentByPerson: [] }));
    await render();

    expect(text()).toContain('Nada compartilhado neste mês ainda');
    expect(text()).toContain(money(650));
  });

  it('403 FAMILY_ONLY vira o aviso de plano, sem numeros na tela', async () => {
    loadHouse.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 403, error: { code: 'FAMILY_ONLY', message: 'x' } })),
    );
    await render();

    expect(component()['errorMessage']()).toContain('plano Família');
    expect(text()).toContain('A Visão Casa é do plano Família');
    expect(text()).not.toContain('R$');
  });

  it('qualquer outra falha devolve o aviso generico', async () => {
    loadHouse.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    await render();

    expect(text()).toContain('Não foi possível carregar a Visão Casa');
  });
});
