import { Injectable } from '@nestjs/common';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  WHATSAPP_TEMPLATE_META,
  WHATSAPP_TEMPLATE_TONES,
  type UpdateWhatsappTemplateDto,
  type WhatsappTemplate,
  type WhatsappTemplateTone,
} from '@fio/shared';
import type { TemplateKind } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const KIND: Record<WhatsappTemplateTone, TemplateKind> = { FRIENDLY: 'REMINDER', DUE_TODAY: 'REMINDER', URGENT: 'OVERDUE' };
const ORDER: Record<WhatsappTemplateTone, number> = { FRIENDLY: 0, DUE_TODAY: 1, URGENT: 2 };

type Row = { tone: WhatsappTemplateTone | null; name: string; body: string; updatedAt: Date };

function toDto(r: Row & { tone: WhatsappTemplateTone }): WhatsappTemplate {
  const defaultBody = DEFAULT_WHATSAPP_TEMPLATES[r.tone];
  return { tone: r.tone, name: r.name, body: r.body, defaultBody, isCustomized: r.body !== defaultBody, updatedAt: r.updatedAt.toISOString() };
}

/** Plantillas de recordatorio por tono (RF-06.2): siempre 3 por negocio, creadas bajo demanda. */
@Injectable()
export class WhatsappTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Crea las plantillas por defecto que falten (idempotente: skipDuplicates sobre (businessId, tone)). */
  private async ensureDefaults(businessId: string): Promise<void> {
    await this.prisma.whatsappTemplate.createMany({
      data: WHATSAPP_TEMPLATE_TONES.map((tone) => ({
        businessId,
        tone,
        kind: KIND[tone],
        name: WHATSAPP_TEMPLATE_META[tone].name,
        body: DEFAULT_WHATSAPP_TEMPLATES[tone],
        isDefault: true,
      })),
      skipDuplicates: true,
    });
  }

  async list(businessId: string): Promise<WhatsappTemplate[]> {
    const select = { tone: true, name: true, body: true, updatedAt: true } as const;
    let rows = await this.prisma.whatsappTemplate.findMany({ where: { businessId, tone: { not: null } }, select });
    if (rows.length < WHATSAPP_TEMPLATE_TONES.length) {
      await this.ensureDefaults(businessId);
      rows = await this.prisma.whatsappTemplate.findMany({ where: { businessId, tone: { not: null } }, select });
    }
    return rows
      .filter((r): r is Row & { tone: WhatsappTemplateTone } => r.tone !== null)
      .sort((a, b) => ORDER[a.tone] - ORDER[b.tone])
      .map(toDto);
  }

  async update(businessId: string, tone: WhatsappTemplateTone, dto: UpdateWhatsappTemplateDto): Promise<WhatsappTemplate> {
    await this.ensureDefaults(businessId);
    const body = 'reset' in dto ? DEFAULT_WHATSAPP_TEMPLATES[tone] : dto.body;
    const row = await this.prisma.whatsappTemplate.update({
      where: { businessId_tone: { businessId, tone } },
      data: { body, isDefault: body === DEFAULT_WHATSAPP_TEMPLATES[tone] },
      select: { tone: true, name: true, body: true, updatedAt: true },
    });
    return toDto(row as Row & { tone: WhatsappTemplateTone });
  }
}
