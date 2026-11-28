import { Module } from '@nestjs/common';
import { GoogleBackupController } from './google-backup.controller.js';
import { GoogleBackupService } from './google-backup.service.js';

@Module({
  controllers: [GoogleBackupController],
  providers: [GoogleBackupService],
  exports: [GoogleBackupService],
})
export class GoogleBackupModule {}
