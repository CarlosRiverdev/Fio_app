import { Body, Controller, HttpCode, HttpStatus, Post, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import { ParseVoiceRequestSchema, type ParseVoiceRequest, type ParseVoiceResponse } from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { VoiceAiRateLimitGuard } from './guards/voice-ai-rate-limit.guard.js';
import { VoiceAiService } from './voice-ai.service.js';

@Controller('voice-ai')
@UseGuards(JwtAuthGuard, VoiceAiRateLimitGuard)
export class VoiceAiController {
  constructor(private readonly voiceAiService: VoiceAiService) {}

  /**
   * POST /api/voice-ai/parse — interpreta texto dictado (nunca audio) y devuelve
   * un borrador para confirmar. No persiste nada. El tenant sale del JWT.
   */
  @Post('parse')
  @HttpCode(HttpStatus.OK)
  parse(
    @CurrentBusinessId() businessId: string,
    @Body({ schema: ParseVoiceRequestSchema, pipes: [StandardSchemaValidationPipe] }) dto: ParseVoiceRequest,
  ): Promise<ParseVoiceResponse> {
    return this.voiceAiService.parse(businessId, dto);
  }
}
