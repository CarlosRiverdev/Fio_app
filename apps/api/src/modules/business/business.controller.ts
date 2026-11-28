import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, StandardSchemaValidationPipe, UseGuards } from '@nestjs/common';
import {
  CompleteOnboardingSchema,
  UpdateBusinessSchema,
  type AuthSessionResponse,
  type BusinessProfile,
  type CompleteOnboardingDto,
  type UpdateBusinessDto,
} from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { BusinessService } from './business.service.js';

@Controller('business')
@UseGuards(JwtAuthGuard)
export class BusinessController {
  constructor(private readonly businessService: BusinessService) {}

  /** POST /api/business/onboarding — "Tu negocio en 20 segundos". 409 si ya existe. */
  @Post('onboarding')
  @HttpCode(HttpStatus.CREATED)
  completeOnboarding(
    @CurrentUserId() userId: string,
    @Body({ schema: CompleteOnboardingSchema, pipes: [StandardSchemaValidationPipe] }) dto: CompleteOnboardingDto,
  ): Promise<AuthSessionResponse> {
    return this.businessService.completeOnboarding(userId, dto);
  }

  /** El tenant sale SÓLO del JWT; el body es `.strict()` y rechaza `businessId`. */
  @Get()
  get(@CurrentBusinessId() businessId: string): Promise<BusinessProfile> {
    return this.businessService.get(businessId);
  }

  @Patch()
  update(
    @CurrentBusinessId() businessId: string,
    @Body({ schema: UpdateBusinessSchema, pipes: [StandardSchemaValidationPipe] }) dto: UpdateBusinessDto,
  ): Promise<BusinessProfile> {
    return this.businessService.update(businessId, dto);
  }
}
