import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Output, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { Envelope, GoalSharePerson } from '../../../core/models/domain.models';
import { AuthService } from '../../../core/services/auth.service';
import { LifeApiService } from '../../../core/services/life-api.service';
import { ToastService } from '../../../core/services/toast.service';
import {
  ENVELOPE_SHARE_MAX_MEMBERS,
  SpentByPersonRow,
  canManageEnvelope,
  envelopeSharedByLabel,
  envelopeSharedWithLabel,
  isSharedEnvelope,
  mergeEnvelopeUpdate,
  readEnvelopeSharingErrorMessage,
  spentByPersonRows,
} from '../../../core/utils/envelope-sharing.utils';
import { readErrorMessage } from '../../../core/utils/http-error.utils';
import { formatCurrency } from '../../../core/utils/money.utils';
import { readPlanLimitAction, readPlanLimitMessage } from '../../../core/utils/plan-limit.utils';

/** Paleta simples: o usuario nao escolhe cor, cicla por aqui na criacao. */
const ENVELOPE_COLORS = ['#f18f01', '#006cd2', '#0f9d7a', '#7c5cff', '#ef4444', '#0ea5e9'];

@Component({
    selector: 'app-envelopes-card',
    imports: [CommonModule, ReactiveFormsModule],
    templateUrl: './envelopes-card.component.html',
    styleUrls: ['./envelopes-card.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class EnvelopesCardComponent {
  private readonly api = inject(LifeApiService);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  /** Avisa a pagina para recarregar a lista/seletor de transacoes quando um envelope muda. */
  @Output() readonly changed = new EventEmitter<void>();

  protected readonly envelopes = signal<Envelope[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly busyId = signal<string | null>(null);

  // Compartilhamento: o dono escolhe com quem divide a reserva
  protected readonly shareCandidates = signal<GoalSharePerson[]>([]);
  protected readonly sharingEnvelopeId = signal<string | null>(null);
  protected readonly sharingDraftIds = signal<string[]>([]);
  protected readonly savingSharingId = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    monthlyAmount: [null as number | null, [Validators.required, Validators.min(0.01)]],
  });

  protected readonly currencyCode = () => this.authService.currentUser()?.preferredCurrency ?? 'BRL';

  constructor() {
    this.load();
    this.loadShareCandidates();
  }

  /** Chamado pela pagina quando algo fora deste card pode ter mudado o saldo (ex.: nova transacao marcada com um envelope). */
  refresh() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.loadFailed.set(false);

    this.api
      .listEnvelopes()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (envelopes) => {
          this.envelopes.set(envelopes);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  protected isShared(envelope: Envelope) {
    return isSharedEnvelope(envelope);
  }

  protected canManage(envelope: Envelope) {
    return canManageEnvelope(envelope);
  }

  protected sharedByText(envelope: Envelope) {
    return envelopeSharedByLabel(envelope);
  }

  protected sharedWithText(envelope: Envelope) {
    return envelopeSharedWithLabel(envelope);
  }

  protected spentRows(envelope: Envelope): SpentByPersonRow[] {
    return spentByPersonRows(envelope);
  }

  protected canShare(envelope: Envelope) {
    return canManageEnvelope(envelope) && (this.shareCandidates().length > 0 || !!envelope.sharedWith?.length);
  }

  /** Candidatos primeiro; quem ja recebeu a reserva entra mesmo se sair da lista, para nao desmarcar sem querer. */
  protected shareOptionsOf(envelope: Envelope): GoalSharePerson[] {
    const people = new Map<string, GoalSharePerson>();
    for (const person of [...this.shareCandidates(), ...(envelope.sharedWith ?? [])]) {
      if (!people.has(person.userId)) people.set(person.userId, person);
    }
    return [...people.values()];
  }

  protected isSharingOpen(envelopeId: string) {
    return this.sharingEnvelopeId() === envelopeId;
  }

  protected toggleSharing(envelope: Envelope) {
    if (this.isSharingOpen(envelope.id)) {
      this.cancelSharing();
      return;
    }

    this.sharingEnvelopeId.set(envelope.id);
    this.sharingDraftIds.set((envelope.sharedWith ?? []).map((person) => person.userId));
  }

  protected cancelSharing() {
    this.sharingEnvelopeId.set(null);
  }

  protected isSharingChecked(userId: string) {
    return this.sharingDraftIds().includes(userId);
  }

  protected isSharingOptionDisabled(userId: string) {
    return !this.isSharingChecked(userId) && this.sharingDraftIds().length >= ENVELOPE_SHARE_MAX_MEMBERS;
  }

  protected toggleSharingMember(userId: string, checked: boolean) {
    this.sharingDraftIds.update((ids) => {
      if (!checked) return ids.filter((id) => id !== userId);
      if (ids.includes(userId) || ids.length >= ENVELOPE_SHARE_MAX_MEMBERS) return ids;
      return [...ids, userId];
    });
  }

  protected saveSharing(envelope: Envelope) {
    if (this.savingSharingId()) return;

    this.savingSharingId.set(envelope.id);
    this.api
      .setEnvelopeSharing(envelope.id, this.sharingDraftIds())
      .pipe(
        finalize(() => this.savingSharingId.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ sharedWith }) => {
          this.upsertEnvelope({ ...this.currentEnvelope(envelope), sharedWith });
          this.sharingEnvelopeId.set(null);
          this.toast.success('Compartilhamento atualizado.');
          this.changed.emit();
        },
        error: (error) =>
          this.toast.error(
            readEnvelopeSharingErrorMessage(error, 'Não foi possível salvar o compartilhamento.'),
          ),
      });
  }

  protected trackSpentRow(_index: number, row: SpentByPersonRow) {
    return row.label;
  }

  protected openForm() {
    this.formOpen.set(true);
  }

  protected closeForm() {
    this.formOpen.set(false);
    this.form.reset({ name: '', monthlyAmount: null });
  }

  protected submit() {
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const color = ENVELOPE_COLORS[this.envelopes().length % ENVELOPE_COLORS.length];

    this.saving.set(true);

    this.api
      .createEnvelope({ name: raw.name.trim(), color, monthlyAmount: Number(raw.monthlyAmount) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.closeForm();
          this.toast.success('Reserva criada.');
          this.load();
          this.changed.emit();
        },
        error: (error) => {
          this.saving.set(false);
          const message =
            readPlanLimitMessage(error) ?? readErrorMessage(error, 'Não foi possível criar a reserva agora.');
          const action = readPlanLimitAction(error);
          if (action) {
            this.toast.errorWithAction(message, action);
          } else {
            this.toast.error(message);
          }
        },
      });
  }

  protected togglePause(envelope: Envelope) {
    this.busyId.set(envelope.id);

    this.api
      .updateEnvelope(envelope.id, { isActive: !envelope.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busyId.set(null);
          this.toast.success(envelope.isActive ? 'Reserva pausada.' : 'Reserva retomada.');
          this.load();
          this.changed.emit();
        },
        error: (error) => {
          this.busyId.set(null);
          const message = readPlanLimitMessage(error) ?? 'Não foi possível atualizar a reserva.';
          const action = readPlanLimitAction(error);
          if (action) {
            this.toast.errorWithAction(message, action);
          } else {
            this.toast.error(message);
          }
        },
      });
  }

  protected remove(envelope: Envelope) {
    if (
      !globalThis.confirm(
        `Excluir a reserva "${envelope.name}"? Os gastos já marcados com ela continuam na sua lista.`,
      )
    ) {
      return;
    }

    this.busyId.set(envelope.id);

    this.api
      .deleteEnvelope(envelope.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busyId.set(null);
          this.toast.success('Reserva removida.');
          this.load();
          this.changed.emit();
        },
        error: () => {
          this.busyId.set(null);
          this.toast.error('Não foi possível remover a reserva.');
        },
      });
  }

  private loadShareCandidates() {
    this.api
      .listEnvelopeShareCandidates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (candidates) => this.shareCandidates.set(candidates),
        error: () => this.shareCandidates.set([]),
      });
  }

  private currentEnvelope(fallback: Envelope): Envelope {
    return this.envelopes().find((item) => item.id === fallback.id) ?? fallback;
  }

  private upsertEnvelope(incoming: Envelope) {
    this.envelopes.update((list) =>
      list.map((item) => (item.id === incoming.id ? mergeEnvelopeUpdate(item, incoming) : item)),
    );
  }

  protected barPercent(envelope: Envelope) {
    if (envelope.deposited <= 0) return 0;
    return Math.min(Math.max((envelope.spent / envelope.deposited) * 100, 0), 100);
  }

  protected formatMoney(value: number) {
    return formatCurrency(value, this.currencyCode());
  }

  protected trackEnvelope(_index: number, envelope: Envelope) {
    return envelope.id;
  }
}
