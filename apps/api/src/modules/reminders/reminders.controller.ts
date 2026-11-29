import { Body, Controller, Get, HttpCode, HttpStatus, Post, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import { CreateReminderLogSchema, type BulkReminderCandidate, type CreateReminderLogDto, type ReminderLog } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RemindersService } from './reminders.service.js';

@Controller('reminders')
@UseGuards(JwtAuthGuard)
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  /** GET /api/reminders/candidates — deudores activos ordenados OVERDUE > DUE_TODAY > UPCOMING > UP_TO_DATE. */
  @Get('candidates')
  candidates(@CurrentBusinessId() businessId: string): Promise<BulkReminderCandidate[]> {
    return this.reminders.candidates(businessId);
  }

  /** POST /api/reminders/log — registra que se abrió WhatsApp para un cliente. */
  @Post('log')
  @HttpCode(HttpStatus.CREATED)
  log(
    @CurrentBusinessId() businessId: string,
    @CurrentUserId() userId: string,
    @Body({ schema: CreateReminderLogSchema, pipes: [StandardSchemaValidationPipe] }) dto: CreateReminderLogDto,
  ): Promise<ReminderLog> {
    return this.reminders.log(businessId, userId, dto);
  }
}
