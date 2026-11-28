import {
  Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query,
  StandardSchemaValidationPipe, UseGuards,
} from '@nestjs/common';
import {
  ClientListQuerySchema, CreateClientSchema, UpdateClientSchema,
  type ClientListQuery, type ClientStatement, type ClientSummary, type CreateClientDto, type UpdateClientDto,
} from '@fio/shared';
import { CurrentBusinessId } from '../auth/decorators/current-business-id.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ClientsService } from './clients.service.js';

/** UUID inválido = 404 (no revela si existe en otro negocio). */
export const uuidParam = new ParseUUIDPipe({ version: '4', errorHttpStatusCode: HttpStatus.NOT_FOUND });

@Controller('clients')
@UseGuards(JwtAuthGuard)
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get()
  list(
    @CurrentBusinessId() businessId: string,
    @Query({ schema: ClientListQuerySchema, pipes: [StandardSchemaValidationPipe] }) query: ClientListQuery,
  ): Promise<ClientSummary[]> {
    return this.clientsService.list(businessId, query);
  }

  @Post()
  create(
    @CurrentBusinessId() businessId: string,
    @Body({ schema: CreateClientSchema, pipes: [StandardSchemaValidationPipe] }) dto: CreateClientDto,
  ): Promise<ClientSummary> {
    return this.clientsService.create(businessId, dto);
  }

  @Get(':id')
  statement(@CurrentBusinessId() businessId: string, @Param('id', uuidParam) id: string): Promise<ClientStatement> {
    return this.clientsService.statement(businessId, id);
  }

  @Patch(':id')
  update(
    @CurrentBusinessId() businessId: string,
    @Param('id', uuidParam) id: string,
    @Body({ schema: UpdateClientSchema, pipes: [StandardSchemaValidationPipe] }) dto: UpdateClientDto,
  ): Promise<ClientSummary> {
    return this.clientsService.update(businessId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(@CurrentBusinessId() businessId: string, @Param('id', uuidParam) id: string): Promise<void> {
    return this.clientsService.deactivate(businessId, id);
  }
}
