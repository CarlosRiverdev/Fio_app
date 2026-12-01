import { BadGatewayException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { CryptoService } from '../../common/crypto/crypto.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { BackupService } from './backup.service.js';
import type { DriveProvider } from './drive.provider.js';
import type { DriveStateService } from './drive-state.service.js';

describe('BackupService.run (unidad)', () => {
  it('si registrar el fallo también falla (BD caída), igual responde 502 controlado y libera el lock', async () => {
    const prisma = {
      business: { findFirst: vi.fn().mockResolvedValue({ driveRefreshTokenEnc: 'enc', driveFolderId: null, timezone: 'America/La_Paz' }) },
      $transaction: vi.fn().mockRejectedValue(new Error('Connection terminated')),
    } as unknown as PrismaService;
    const drive = { ensureFolder: vi.fn().mockRejectedValue(new Error('Drive 500')) } as unknown as DriveProvider;
    const svc = new BackupService(
      prisma,
      { decrypt: () => 'token' } as unknown as CryptoService,
      {} as DriveStateService,
      {} as ConfigService<never, true>,
      drive,
    );
    vi.spyOn(svc, 'buildSnapshot').mockResolvedValue({} as never);

    await expect(svc.run('b1')).rejects.toBeInstanceOf(BadGatewayException);
    // El lock "un respaldo a la vez" se libera: un segundo intento no queda bloqueado.
    await expect(svc.run('b1')).rejects.toBeInstanceOf(BadGatewayException);
  });
});
