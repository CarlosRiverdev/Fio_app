import { Controller } from '@nestjs/common';
import { GoogleBackupService } from './google-backup.service.js';

@Controller('google-backup')
export class GoogleBackupController {
  constructor(private readonly googleBackupService: GoogleBackupService) {}
}
