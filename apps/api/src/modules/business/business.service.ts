import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuthSessionResponse, BusinessProfile, CompleteOnboardingDto, UpdateBusinessDto } from '@fio/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuthService } from '../auth/auth.service.js';
import { BUSINESS_PROFILE_SELECT, toBusinessProfile } from './business.mapper.js';

const ALREADY_ONBOARDED = 'Tu negocio ya está registrado';

/** Perfil del negocio, moneda, políticas de crédito y alertas. */
@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /**
   * Crea el negocio y lo vincula al usuario en UNA transacción. El vínculo es
   * un UPDATE condicional (`businessId IS NULL`): con dos peticiones
   * simultáneas, la segunda espera el lock de la fila, ve `count = 0`, lanza
   * 409 y su transacción revierte el negocio creado. Nunca quedan duplicados.
   * Devuelve un nuevo par de tokens cuyo access token ya incluye `businessId`.
   */
  async completeOnboarding(userId: string, dto: CompleteOnboardingDto): Promise<AuthSessionResponse> {
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { businessId: true, isActive: true } });
      if (!user || !user.isActive) throw new UnauthorizedException('Usuario no encontrado');
      if (user.businessId) throw new ConflictException(ALREADY_ONBOARDED);

      const business = await tx.business.create({
        data: {
          name: dto.businessName,
          ownerName: dto.ownerName,
          phoneCountryCode: dto.phoneCountryCode,
          phoneNumber: dto.phoneNumber,
          currency: dto.currency,
          defaultTermDays: dto.defaultTermDays,
          logoUrl: dto.logoBase64 ?? null,
        },
        select: { id: true },
      });

      const { count } = await tx.user.updateMany({
        where: { id: userId, businessId: null },
        data: { businessId: business.id, role: 'OWNER' },
      });
      if (count !== 1) throw new ConflictException(ALREADY_ONBOARDED);
    });

    return this.auth.issueSession(userId);
  }

  async get(businessId: string): Promise<BusinessProfile> {
    const row = await this.prisma.business.findUnique({
      where: { id: businessId, isActive: true },
      select: BUSINESS_PROFILE_SELECT,
    });
    if (!row) throw new NotFoundException('Negocio no encontrado');
    return toBusinessProfile(row);
  }

  async update(businessId: string, dto: UpdateBusinessDto): Promise<BusinessProfile> {
    const data: Prisma.BusinessUpdateInput = {};
    if (dto.businessName !== undefined) data.name = dto.businessName;
    if (dto.ownerName !== undefined) data.ownerName = dto.ownerName;
    if (dto.phoneCountryCode !== undefined) data.phoneCountryCode = dto.phoneCountryCode;
    if (dto.phoneNumber !== undefined) data.phoneNumber = dto.phoneNumber;
    if (dto.currency !== undefined) data.currency = dto.currency;
    if (dto.defaultTermDays !== undefined) data.defaultTermDays = dto.defaultTermDays;
    if (dto.logoBase64 !== undefined) data.logoUrl = dto.logoBase64;
    if (dto.timezone !== undefined) data.timezone = dto.timezone;
    // Preferencias de alertas (RF-06.1): afectan la próxima sincronización de /alerts.
    if (dto.notifyBeforeDue !== undefined) data.notifyBeforeDue = dto.notifyBeforeDue;
    if (dto.alertDaysBeforeDue !== undefined) data.alertDaysBeforeDue = dto.alertDaysBeforeDue;
    if (dto.dailyOverdueAlertEnabled !== undefined) data.dailyOverdueAlertEnabled = dto.dailyOverdueAlertEnabled;
    if (dto.dailyAlertTime !== undefined) data.dailyAlertTime = dto.dailyAlertTime;
    if (dto.defaultCreditLimit !== undefined) {
      // String -> Decimal directo: jamás pasa por Number/float.
      data.defaultCreditLimit = dto.defaultCreditLimit === null ? null : new Prisma.Decimal(dto.defaultCreditLimit);
    }
    try {
      const row = await this.prisma.business.update({
        where: { id: businessId, isActive: true },
        data,
        select: BUSINESS_PROFILE_SELECT,
      });
      return toBusinessProfile(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
        throw new NotFoundException('Negocio no encontrado');
      }
      throw e;
    }
  }
}
