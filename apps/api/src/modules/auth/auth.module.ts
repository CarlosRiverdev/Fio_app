import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import type { Env } from '../../config/env.validation.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DevLoginGuard } from './guards/dev-login.guard.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { GoogleOAuthClient } from './oauth/google-oauth.client.js';
import { OAuthStateService } from './oauth/oauth-state.service.js';
import { OneTimeCodeStore } from './oauth/one-time-code.store.js';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: { expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }) as never },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, DevLoginGuard, GoogleOAuthClient, OAuthStateService, OneTimeCodeStore],
  // JwtModule se reexporta para que JwtAuthGuard resuelva JwtService en otros módulos.
  exports: [AuthService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
