import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';
import { WhatsappTemplatesController } from './whatsapp-templates.controller.js';
import { WhatsappTemplatesService } from './whatsapp-templates.service.js';

/** Recordatorios por WhatsApp (RF-06.2 / RF-06.3): plantillas por tono, candidatos y bitácora. */
@Module({
  imports: [AuthModule],
  controllers: [WhatsappTemplatesController, RemindersController],
  providers: [WhatsappTemplatesService, RemindersService],
})
export class RemindersModule {}
