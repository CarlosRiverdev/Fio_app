import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BackupController } from './backup.controller.js';
import { BackupService } from './backup.service.js';
import { DRIVE_PROVIDER, GoogleDriveProvider } from './drive.provider.js';
import { DriveStateService } from './drive-state.service.js';

/** Respaldo de la libreta en Google Drive (RF-07.3). */
@Module({
  imports: [AuthModule],
  controllers: [BackupController],
  providers: [BackupService, DriveStateService, { provide: DRIVE_PROVIDER, useClass: GoogleDriveProvider }],
})
export class BackupModule {}
