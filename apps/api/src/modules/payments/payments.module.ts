import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PaymentsController } from './payments.controller.js';

@Module({
  imports: [AuthModule, LedgerModule],
  controllers: [PaymentsController],
})
export class PaymentsModule {}
