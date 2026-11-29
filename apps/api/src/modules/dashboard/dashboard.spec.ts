import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';
import { DashboardQuerySchema } from '@fio/shared';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { DashboardService } from './dashboard.service.js';

const query = { type: 'query' as const, schema: DashboardQuerySchema as never };

describe('DashboardQuerySchema', () => {
  const pipe = new StandardSchemaValidationPipe();
  it('defaults: status ALL, limit 10', async () => {
    await expect(pipe.transform({}, query)).resolves.toEqual({ status: 'ALL', limit: 10 });
  });
  it('limit viene como string en la query y se convierte; máximo 50', async () => {
    await expect(pipe.transform({ limit: '25' }, query)).resolves.toMatchObject({ limit: 25 });
    await expect(pipe.transform({ limit: '51' }, query)).rejects.toBeInstanceOf(BadRequestException);
    await expect(pipe.transform({ limit: '0' }, query)).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rechaza estados desconocidos', async () => {
    await expect(pipe.transform({ status: 'WITH_DEBT' }, query)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('DashboardService.lastMovements', () => {
  it('no consulta la BD si no hay clientes', async () => {
    const queryRaw = vi.fn();
    const svc = new DashboardService({ $queryRaw: queryRaw } as unknown as PrismaService, {} as never);
    expect((await svc.lastMovements('b', [])).size).toBe(0);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('filtra anulados y por tenant en SQL', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const svc = new DashboardService({ $queryRaw: queryRaw } as unknown as PrismaService, {} as never);
    await svc.lastMovements('b', ['11111111-1111-4111-8111-111111111111']);
    const sql = (queryRaw.mock.calls[0]![0] as TemplateStringsArray).join('?');
    expect(sql.match(/"voidedAt" IS NULL/g)).toHaveLength(2);
    expect(sql.match(/"businessId" = \?::uuid/g)).toHaveLength(2);
    expect(sql).toMatch(/DISTINCT ON/);
  });
});
