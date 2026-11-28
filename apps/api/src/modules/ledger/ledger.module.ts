import { Module } from '@nestjs/common';
import { AccountLedgerService } from './account-ledger.service.js';

/** Reglas de saldo compartidas por fíos, abonos y (futuro) flujo de voz. */
@Module({
  providers: [AccountLedgerService],
  exports: [AccountLedgerService],
})
export class LedgerModule {}
