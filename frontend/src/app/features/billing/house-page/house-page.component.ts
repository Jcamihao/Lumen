import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HouseView } from '../../../core/models/domain.models';
import { BillingService } from '../../../core/services/billing.service';
import { formatCurrency } from '../../../core/utils/money.utils';

const FAMILY_ONLY_TEXT = 'A Visão Casa é do plano Família. Veja os planos em Plano.';
const LOAD_FAILED_TEXT = 'Não foi possível carregar a Visão Casa agora.';
const EMPTY_TEXT = 'Nada compartilhado neste mês ainda. Marque lançamentos como compartilhados para ver a divisão por pessoa.';

/**
 * Visão "Casa" (item 13, fatia 4): saldo e gastos do grupo no mês, só do que cada membro
 * marcou como compartilhado, com a divisão por pessoa. A rota pode ser digitada por quem não é
 * Família — o 403 FAMILY_ONLY do backend vira o aviso de plano (D7); esconder a entrada por
 * plano é da home do app, fora desta fatia.
 */
@Component({
  selector: 'app-house-page',
  imports: [],
  templateUrl: './house-page.component.html',
  styleUrls: ['./house-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HousePageComponent {
  private readonly billing = inject(BillingService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly house = signal<HouseView | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly emptyText = EMPTY_TEXT;

  constructor() {
    this.billing
      .loadHouse()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (house) => {
          this.house.set(house);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.errorMessage.set(error?.error?.code === 'FAMILY_ONLY' ? FAMILY_ONLY_TEXT : LOAD_FAILED_TEXT);
          this.loading.set(false);
        },
      });
  }

  protected money(value: number): string {
    return formatCurrency(value, 'BRL');
  }

  /** Rótulo do mês vindo do backend ('YYYY-MM', fuso do espectador); o dia 12 evita beira de fuso. */
  protected monthLabel(month: string): string {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
      new Date(Date.UTC(year, monthNumber - 1, 12)),
    );
  }

  protected personName(person: HouseView['spentByPerson'][number]): string {
    return person.firstName ?? 'Membro removido';
  }
}
