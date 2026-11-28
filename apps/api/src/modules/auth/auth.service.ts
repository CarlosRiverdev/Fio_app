import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface JwtPayload {
  sub: string; // userId
  businessId: string; // tenant — toda consulta debe filtrar por este valor
  role: 'OWNER' | 'MANAGER';
}

/** Registro/login, Argon2id, JWT access + refresh. */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  hashPassword(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  verifyPassword(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain);
  }

  signAccessToken(payload: JwtPayload): Promise<string> {
    return this.jwt.signAsync(payload);
  }
}
