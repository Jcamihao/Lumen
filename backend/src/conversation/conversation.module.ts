import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module';
import { BillingModule } from '../billing/billing.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { CreditCycleModule } from '../credit-cycle/credit-cycle.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { EnvelopesModule } from '../envelopes/envelopes.module';
import { FinanceCategoriesModule } from '../finance-categories/finance-categories.module';
import { GoalsModule } from '../goals/goals.module';
import { InstallmentsModule } from '../installments/installments.module';
import { RecurringTransactionsModule } from '../recurring-transactions/recurring-transactions.module';
import { TasksModule } from '../tasks/tasks.module';
import { RemindersModule } from '../reminders/reminders.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SupportRequestsModule } from '../support-requests/support-requests.module';
import { InsightsModule } from '../insights/insights.module';
import { ForecastsModule } from '../forecasts/forecasts.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ConversationController } from './conversation.controller';
import { ConversationService } from './conversation.service';

@Module({
  imports: [
    TransactionsModule,
    DashboardModule,
    CreditCycleModule,
    GoalsModule,
    InstallmentsModule,
    RecurringTransactionsModule,
    EnvelopesModule,
    BillingModule,
    AssistantModule,
    CreditCardsModule,
    FinanceCategoriesModule,
    TasksModule,
    RemindersModule,
    NotificationsModule,
    SupportRequestsModule,
    InsightsModule,
    ForecastsModule,
  ],
  controllers: [ConversationController],
  providers: [ConversationService],
  exports: [ConversationService],
})
export class ConversationModule {}
