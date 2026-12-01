import {
  BadGatewayException,
  ConflictException,
  GatewayTimeoutException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BACKUP_SCHEMA_VERSION,
  BackupErrorCode,
  isValidTimeZone,
  type BackupLogItem,
  type BackupStatus,
} from '@fio/shared';
import { CryptoService } from '../../common/crypto/crypto.service.js';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DRIVE_PROVIDER, DriveAuthError, DriveTimeoutError, describeGoogleError, type DriveProvider } from './drive.provider.js';
import { DriveStateService, type DriveStatePayload } from './drive-state.service.js';

const LOG_SELECT = { id: true, status: true, fileName: true, driveFileId: true, sizeBytes: true, errorMessage: true, createdAt: true } as const;

type LogRow = { id: string; status: 'SUCCESS' | 'FAILED'; fileName: string | null; driveFileId: string | null; sizeBytes: number | null; errorMessage: string | null; createdAt: Date };
const toLogItem = (r: LogRow): BackupLogItem => ({ ...r, createdAt: r.createdAt.toISOString() });

/** "fio-backup-2026-11-28-2145.json" en la hora local del negocio. */
export function backupFileName(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `fio-backup-${g('year')}-${g('month')}-${g('day')}-${g('hour')}${g('minute')}.json`;
}

const conflict = (code: BackupErrorCode, message: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', code, message });

/**
 * Respaldo en Google Drive (RF-07.3):
 *  - El refresh token se guarda SIEMPRE cifrado (AES-256-GCM, ENCRYPTION_KEY).
 *  - El snapshot se arma sólo con filas del `businessId` del JWT.
 *  - Cada intento queda en BackupLog (SUCCESS / FAILED); los errores de Google se
 *    traducen a códigos legibles (nunca un 500 crudo).
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  /** Un respaldo a la vez por negocio (doble toque en "Respaldar ahora"). */
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly state: DriveStateService,
    private readonly config: ConfigService<Env, true>,
    @Inject(DRIVE_PROVIDER) private readonly drive: DriveProvider,
  ) {}

  /* ------------------------------- OAuth -------------------------------- */

  connectUrl(businessId: string, userId: string, platform: 'web' | 'android'): { url: string } {
    if (!this.drive.isConfigured()) {
      throw new ServiceUnavailableException({ statusCode: 503, code: BackupErrorCode.DRIVE_NOT_CONFIGURED, message: 'Google Drive no está configurado en el servidor' });
    }
    return { url: this.drive.buildAuthUrl(this.state.sign({ businessId, userId, platform })) };
  }

  /** Destino final del redirect tras el callback (web o deep link Android). */
  returnUrl(platform: 'web' | 'android', params: Record<string, string>): string {
    const qs = new URLSearchParams(params).toString();
    if (platform === 'android') return `${this.config.get('ANDROID_BACKUP_CALLBACK_URL', { infer: true })}?${qs}`;
    return `${this.config.get('FRONTEND_URL', { infer: true })}/settings/backup?${qs}`;
  }

  /** GET /api/backup/google/callback — devuelve la URL a la que redirigir. */
  async handleCallback(stateRaw: unknown, code: unknown, error: unknown, now = new Date()): Promise<string> {
    const st: DriveStatePayload = this.state.verify(stateRaw, now.getTime());
    if (typeof error === 'string' || typeof code !== 'string' || !code) {
      return this.returnUrl(st.platform, { error: error === 'access_denied' ? 'access_denied' : 'google_error' });
    }
    // El usuario que inició la conexión debe seguir perteneciendo a ese negocio.
    const user = await this.prisma.user.findFirst({ where: { id: st.userId, businessId: st.businessId, isActive: true }, select: { id: true } });
    if (!user) return this.returnUrl(st.platform, { error: 'google_error' });
    try {
      const { refreshToken, email, scopeGranted } = await this.drive.exchangeCode(code);
      if (!refreshToken) return this.returnUrl(st.platform, { error: 'no_refresh_token' });
      // El usuario desmarcó el permiso de Drive: no se guarda un token que no sirve.
      if (!scopeGranted) {
        await this.drive.revoke(refreshToken);
        return this.returnUrl(st.platform, { error: 'scope_denied' });
      }
      await this.prisma.business.update({
        where: { id: st.businessId, isActive: true },
        data: { driveRefreshTokenEnc: this.crypto.encrypt(refreshToken), driveEmail: email, driveConnectedAt: now, driveFolderId: null },
      });
      return this.returnUrl(st.platform, { connected: '1' });
    } catch (e) {
      this.logger.warn(`Callback de Drive falló: ${describeGoogleError(e)}`);
      return this.returnUrl(st.platform, { error: 'google_error' });
    }
  }

  async disconnect(businessId: string): Promise<BackupStatus> {
    const b = await this.prisma.business.findFirst({ where: { id: businessId, isActive: true }, select: { driveRefreshTokenEnc: true } });
    if (!b) throw new NotFoundException('Negocio no encontrado');
    if (b.driveRefreshTokenEnc) {
      try {
        await this.drive.revoke(this.crypto.decrypt(b.driveRefreshTokenEnc));
      } catch {
        /* token ilegible o ya revocado: igual se borra */
      }
    }
    await this.clearDrive(businessId);
    return this.status(businessId);
  }

  private clearDrive(businessId: string) {
    return this.prisma.business.update({
      where: { id: businessId },
      data: { driveRefreshTokenEnc: null, driveEmail: null, driveConnectedAt: null, driveFolderId: null },
    });
  }

  /* ------------------------------- Estado ------------------------------- */

  async status(businessId: string): Promise<BackupStatus> {
    const [b, logs] = await Promise.all([
      this.prisma.business.findFirst({
        where: { id: businessId, isActive: true },
        select: { driveRefreshTokenEnc: true, driveEmail: true, driveConnectedAt: true },
      }),
      this.prisma.backupLog.findMany({ where: { businessId }, select: LOG_SELECT, orderBy: { createdAt: 'desc' }, take: 5 }),
    ]);
    if (!b) throw new NotFoundException('Negocio no encontrado');
    const items = logs.map(toLogItem);
    return {
      connected: Boolean(b.driveRefreshTokenEnc),
      googleEmail: b.driveEmail,
      connectedAt: b.driveConnectedAt?.toISOString() ?? null,
      lastBackup: items[0] ?? null,
      logs: items,
    };
  }

  /* ------------------------------ Snapshot ------------------------------ */

  /** Datos del negocio (sin secretos) listos para JSON. Decimal -> string, Date -> ISO. */
  async buildSnapshot(businessId: string, now = new Date()) {
    const where = { businessId };
    const [business, clients, fios, payments, paymentAllocations, whatsappTemplates] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          ownerName: true,
          phoneCountryCode: true,
          phoneNumber: true,
          address: true,
          currency: true,
          timezone: true,
          locale: true,
          defaultCreditLimit: true,
          defaultTermDays: true,
          alertDaysBeforeDue: true,
          alertLimitPercent: true,
          notifyBeforeDue: true,
          dailyOverdueAlertEnabled: true,
          dailyAlertTime: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.client.findMany({ where, orderBy: { createdAt: 'asc' } }),
      this.prisma.fio.findMany({ where, orderBy: { createdAt: 'asc' } }),
      this.prisma.payment.findMany({ where, orderBy: { createdAt: 'asc' } }),
      this.prisma.paymentAllocation.findMany({ where, orderBy: { createdAt: 'asc' } }),
      this.prisma.whatsappTemplate.findMany({ where, orderBy: { createdAt: 'asc' } }),
    ]);
    if (!business) throw new NotFoundException('Negocio no encontrado');
    return {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      app: 'fio-app',
      exportedAt: now.toISOString(),
      business: { ...business, currency: business.currency.trim() },
      clients,
      fios,
      payments,
      paymentAllocations,
      whatsappTemplates,
    };
  }

  /* ------------------------------- Respaldo ----------------------------- */

  /** POST /api/backup/run */
  async run(businessId: string, now = new Date()): Promise<BackupLogItem> {
    const b = await this.prisma.business.findFirst({
      where: { id: businessId, isActive: true },
      select: { driveRefreshTokenEnc: true, driveFolderId: true, timezone: true },
    });
    if (!b) throw new NotFoundException('Negocio no encontrado');
    if (!b.driveRefreshTokenEnc) throw conflict(BackupErrorCode.DRIVE_NOT_CONNECTED, 'Conecta Google Drive para respaldar tu libreta');
    if (this.running.has(businessId)) throw conflict(BackupErrorCode.BACKUP_IN_PROGRESS, 'Ya hay un respaldo en curso, espera unos segundos');

    this.running.add(businessId);
    const fileName = backupFileName(now, isValidTimeZone(b.timezone) ? b.timezone : 'America/La_Paz');
    try {
      let refreshToken: string;
      try {
        refreshToken = this.crypto.decrypt(b.driveRefreshTokenEnc);
      } catch {
        throw new DriveAuthError('No se pudo leer el token guardado');
      }
      const content = Buffer.from(JSON.stringify(await this.buildSnapshot(businessId, now)), 'utf8');
      const folderId = await this.drive.ensureFolder(refreshToken, b.driveFolderId);
      const uploaded = await this.drive.upload(refreshToken, folderId, fileName, content);
      const [log] = await this.prisma.$transaction([
        this.prisma.backupLog.create({
          data: { businessId, status: 'SUCCESS', fileName, driveFileId: uploaded.id, sizeBytes: uploaded.sizeBytes, createdAt: now },
          select: LOG_SELECT,
        }),
        this.prisma.business.update({ where: { id: businessId }, data: { driveFolderId: folderId, lastBackupAt: now, lastBackupStatus: 'SUCCESS' } }),
      ]);
      return toLogItem(log);
    } catch (e) {
      const revoked = e instanceof DriveAuthError;
      const timedOut = e instanceof DriveTimeoutError;
      const message = revoked
        ? 'Google Drive revocó el acceso. Vuelve a conectar tu cuenta.'
        : timedOut
          ? 'Google Drive tardó demasiado en responder.'
          : 'No se pudo subir el respaldo a Google Drive.';
      // Sin tokens ni contenido: sólo estado HTTP / código de Google.
      this.logger.warn(`Respaldo de ${businessId} falló: ${describeGoogleError(e)}`);
      // Registrar el fallo es best effort: si la BD también falla, no debe tapar el error real.
      try {
        await this.prisma.$transaction([
          this.prisma.backupLog.create({ data: { businessId, status: 'FAILED', fileName, errorMessage: message, createdAt: now } }),
          this.prisma.business.update({ where: { id: businessId }, data: { lastBackupStatus: 'FAILED' } }),
        ]);
        if (revoked) await this.clearDrive(businessId);
      } catch (logErr) {
        this.logger.error(`No se pudo registrar el fallo del respaldo de ${businessId}: ${(logErr as Error).message}`);
      }
      if (revoked) throw conflict(BackupErrorCode.DRIVE_RECONNECT_REQUIRED, message);
      if (timedOut) {
        throw new GatewayTimeoutException({ statusCode: 504, error: 'Gateway Timeout', code: BackupErrorCode.DRIVE_TIMEOUT, message: `${message} Intenta de nuevo.` });
      }
      throw new BadGatewayException({ statusCode: 502, error: 'Bad Gateway', code: BackupErrorCode.DRIVE_UPLOAD_FAILED, message: `${message} Intenta de nuevo.` });
    } finally {
      this.running.delete(businessId);
    }
  }
}
