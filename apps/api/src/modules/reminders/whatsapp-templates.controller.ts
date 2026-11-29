import { Body, Controller, Get, Param, Patch, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import {
  UpdateWhatsappTemplateSchema,
  whatsappTemplateToneSchema,
  type UpdateWhatsappTemplateDto,
  type WhatsappTemplate,
  type WhatsappTemplateTone,
} from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WhatsappTemplatesService } from './whatsapp-templates.service.js';

@Controller('whatsapp-templates')
@UseGuards(JwtAuthGuard)
export class WhatsappTemplatesController {
  constructor(private readonly templates: WhatsappTemplatesService) {}

  /** GET /api/whatsapp-templates — las 3 plantillas (FRIENDLY, DUE_TODAY, URGENT); se crean si faltan. */
  @Get()
  list(@CurrentBusinessId() businessId: string): Promise<WhatsappTemplate[]> {
    return this.templates.list(businessId);
  }

  /** PATCH /api/whatsapp-templates/:tone — `{ body }` o `{ reset: true }`. */
  @Patch(':tone')
  update(
    @CurrentBusinessId() businessId: string,
    @Param('tone', { schema: whatsappTemplateToneSchema, pipes: [StandardSchemaValidationPipe] }) tone: WhatsappTemplateTone,
    @Body({ schema: UpdateWhatsappTemplateSchema, pipes: [StandardSchemaValidationPipe] }) dto: UpdateWhatsappTemplateDto,
  ): Promise<WhatsappTemplate> {
    return this.templates.update(businessId, tone, dto);
  }
}
