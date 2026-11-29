import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LedgerModule } from '../ledger/ledger.module.js';
import { FiosController } from './fios.controller.js';

@Module({
  imports: [AuthModule, LedgerModule],
  controllers: [FiosController],
})
export class FiosModule {}
