/**
 * Integración contra PostgreSQL real con Google Drive MOCKEADO (sin red): CA-03.
 * Cifrado del refresh token, snapshot aislado por negocio, subida, BackupLog en
 * éxito/error, DRIVE_NOT_CONNECTED, token revocado y state firmado.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { BadGatewayException, BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { CreateClientSchema, CreateFioSchema } from '@fio/shared';
import { CryptoService } from '../../common/crypto/crypto.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ClientsService } from '../clients/clients.service.js';
import { AccountLedgerService } from '../ledger/account-ledger.service.js';
import { BackupService } from './backup.service.js';
import { DriveAuthError, type DriveProvider } from './drive.provider.js';
import { DriveStateService } from './drive-state.service.js';

const env: Record<string, string> = {
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64'),
  FRONTEND_URL: 'http://localhost:5173',
  ANDROID_BACKUP_CALLBACK_URL: 'fioapp://backup/callback',
};
const config = { get: (k: string) => env[k] } as unknown as ConfigService<never, true>;
const prisma = new PrismaService(config);
let dbUp = false;
try {
  await prisma.$queryRaw`SELECT 1`;
  dbUp = true;
} catch {
  /* sin BD: se omite el suite */
}

const crypto = new CryptoService(config);
const stateSvc = new DriveStateService(config);
const clients = new ClientsService(prisma);
const ledger = new AccountLedgerService(prisma);
const REFRESH = '1//refresh-token-super-secreto';

type DriveMock = { [K in keyof DriveProvider]: ReturnType<typeof vi.fn> };

function mockDrive(): DriveMock {
  return {
    isConfigured: vi.fn(() => true),
    buildAuthUrl: vi.fn((state: string) => `https://accounts.google.com/o/oauth2/v2/auth?scope=drive.file&state=${state}`),
    exchangeCode: vi.fn(async () => ({ refreshToken: REFRESH, email: 'pepe@gmail.com' })),
    ensureFolder: vi.fn(async () => 'folder-123'),
    upload: vi.fn(async (_t: string, _f: string, _n: string, content: Buffer) => ({ id: 'file-abc', sizeBytes: content.length })),
    revoke: vi.fn(async () => undefined),
  };
}
const service = (drive: DriveMock) => new BackupService(prisma, crypto, stateSvc, config, drive as unknown as DriveProvider);

const businesses: string[] = [];
async function setup(name: string) {
  const b = await prisma.business.create({ data: { name, timezone: 'America/La_Paz' } });
  businesses.push(b.id);
  const u = await prisma.user.create({ data: { email: `${randomUUID()}@t.test`, name: 'Dueño', businessId: b.id } });
  const c = await clients.create(b.id, CreateClientSchema.parse({ name: `Cliente de ${name}` }));
  await ledger.createFio(b.id, null, CreateFioSchema.parse({ idempotencyKey: randomUUID(), clientId: c.id, amount: '820.00' }));
  return { businessId: b.id, userId: u.id };
}
async function connect(svc: BackupService, ids: { businessId: string; userId: string }) {
  const { url } = svc.connectUrl(ids.businessId, ids.userId, 'web');
  const state = new URL(url).searchParams.get('state');
  return svc.handleCallback(state, 'auth-code', undefined);
}

afterAll(async () => {
  if (!dbUp) return;
  const ids = businesses;
  await prisma.backupLog.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.paymentAllocation.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.fio.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.client.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.user.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.business.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe.skipIf(!dbUp)('BackupService (PostgreSQL + Drive mock)', () => {
  it('sin Drive conectado: 409 DRIVE_NOT_CONNECTED sin subir nada', async () => {
    const drive = mockDrive();
    const ids = await setup('Sin Drive');
    const err = await service(drive).run(ids.businessId).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'DRIVE_NOT_CONNECTED' });
    expect(drive.upload).not.toHaveBeenCalled();
    expect((await service(drive).status(ids.businessId)).connected).toBe(false);
  });

  it('callback: guarda el refresh token CIFRADO (nunca en texto plano) y redirige a /settings/backup?connected=1', async () => {
    const drive = mockDrive();
    const ids = await setup('Conecta');
    const redirect = await connect(service(drive), ids);
    expect(redirect).toBe('http://localhost:5173/settings/backup?connected=1');
    const row = await prisma.business.findUnique({ where: { id: ids.businessId }, select: { driveRefreshTokenEnc: true, driveEmail: true, driveConnectedAt: true } });
    expect(row!.driveRefreshTokenEnc).not.toContain(REFRESH);
    expect(row!.driveRefreshTokenEnc).toMatch(/^[\w+/=]+\.[\w+/=]+\.[\w+/=]+$/);
    expect(crypto.decrypt(row!.driveRefreshTokenEnc!)).toBe(REFRESH);
    expect(row!.driveEmail).toBe('pepe@gmail.com');
    expect(row!.driveConnectedAt).not.toBeNull();
    expect(await service(drive).status(ids.businessId)).toMatchObject({ connected: true, googleEmail: 'pepe@gmail.com', logs: [] });
  });

  it('run: snapshot SÓLO con datos del negocio, sube a Drive con el token descifrado y registra SUCCESS', async () => {
    const drive = mockDrive();
    const a = await setup('Negocio A');
    await setup('Negocio B');
    await connect(service(drive), a);
    const log = await service(drive).run(a.businessId, new Date('2026-11-29T01:45:00Z'));
    expect(log).toMatchObject({ status: 'SUCCESS', fileName: 'fio-backup-2026-11-28-2145.json', driveFileId: 'file-abc' });

    expect(drive.ensureFolder).toHaveBeenCalledWith(REFRESH, null);
    const [token, folder, fileName, content] = drive.upload.mock.calls[0]! as [string, string, string, Buffer];
    expect([token, folder, fileName]).toEqual([REFRESH, 'folder-123', 'fio-backup-2026-11-28-2145.json']);
    const snap = JSON.parse(content.toString('utf8'));
    expect(Object.keys(snap).sort()).toEqual(['app', 'business', 'clients', 'exportedAt', 'fios', 'paymentAllocations', 'payments', 'schemaVersion', 'whatsappTemplates']);
    expect(snap.schemaVersion).toBe(1);
    expect(snap.business.id).toBe(a.businessId);
    expect(snap.clients.map((c: { name: string }) => c.name)).toEqual(['Cliente de Negocio A']);
    expect(snap.fios.every((f: { businessId: string }) => f.businessId === a.businessId)).toBe(true);
    expect(snap.fios[0].amount).toBe('820'); // Decimal serializado como string, nunca float
    const raw = content.toString('utf8');
    expect(raw).not.toContain('Negocio B');
    expect(raw).not.toMatch(/driveRefreshTokenEnc|refresh-token|passwordHash/);

    const st = await service(drive).status(a.businessId);
    expect(st.lastBackup).toMatchObject({ status: 'SUCCESS', sizeBytes: content.length });
    // La carpeta queda cacheada para el siguiente respaldo.
    await service(drive).run(a.businessId);
    expect(drive.ensureFolder).toHaveBeenLastCalledWith(REFRESH, 'folder-123');
    expect((await service(drive).status(a.businessId)).logs).toHaveLength(2);
  });

  it('error de Drive: registra FAILED y responde 502 DRIVE_UPLOAD_FAILED (sigue conectado)', async () => {
    const drive = mockDrive();
    drive.upload.mockRejectedValueOnce(new Error('socket hang up'));
    const ids = await setup('Falla');
    await connect(service(drive), ids);
    const err = await service(drive).run(ids.businessId).catch((e) => e);
    expect(err).toBeInstanceOf(BadGatewayException);
    expect((err as BadGatewayException).getResponse()).toMatchObject({ code: 'DRIVE_UPLOAD_FAILED' });
    const st = await service(drive).status(ids.businessId);
    expect(st.connected).toBe(true);
    expect(st.lastBackup).toMatchObject({ status: 'FAILED', driveFileId: null });
    expect(st.lastBackup!.errorMessage).toMatch(/No se pudo subir/);
  });

  it('token revocado por Google: FAILED + 409 DRIVE_RECONNECT_REQUIRED y se desconecta', async () => {
    const drive = mockDrive();
    drive.ensureFolder.mockRejectedValueOnce(new DriveAuthError('invalid_grant'));
    const ids = await setup('Revocado');
    await connect(service(drive), ids);
    const err = await service(drive).run(ids.businessId).catch((e) => e);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'DRIVE_RECONNECT_REQUIRED' });
    const st = await service(drive).status(ids.businessId);
    expect(st).toMatchObject({ connected: false, googleEmail: null });
    expect(st.lastBackup!.status).toBe('FAILED');
  });

  it('disconnect borra el token y lo revoca; el state alterado o reutilizado se rechaza (400)', async () => {
    const drive = mockDrive();
    const ids = await setup('Desconecta');
    const svc = service(drive);
    const { url } = svc.connectUrl(ids.businessId, ids.userId, 'android');
    const state = new URL(url).searchParams.get('state')!;
    expect(await svc.handleCallback(state, 'code', undefined)).toBe('fioapp://backup/callback?connected=1');
    await expect(svc.handleCallback(state, 'code', undefined)).rejects.toBeInstanceOf(BadRequestException); // replay
    await expect(svc.handleCallback(`${state}x`, 'code', undefined)).rejects.toBeInstanceOf(BadRequestException);

    expect((await svc.disconnect(ids.businessId)).connected).toBe(false);
    expect(drive.revoke).toHaveBeenCalledWith(REFRESH);
    const row = await prisma.business.findUnique({ where: { id: ids.businessId }, select: { driveRefreshTokenEnc: true } });
    expect(row!.driveRefreshTokenEnc).toBeNull();
  });

  it('usuario cancela en Google: redirige con error=access_denied sin guardar nada', async () => {
    const drive = mockDrive();
    const ids = await setup('Cancela');
    const svc = service(drive);
    const state = new URL(svc.connectUrl(ids.businessId, ids.userId, 'web').url).searchParams.get('state');
    expect(await svc.handleCallback(state, undefined, 'access_denied')).toBe('http://localhost:5173/settings/backup?error=access_denied');
    expect(drive.exchangeCode).not.toHaveBeenCalled();
  });
});
