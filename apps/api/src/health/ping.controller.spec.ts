import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PingController } from './ping.controller.js';

describe('PingController', () => {
  it('responde ok con timestamp ISO', () => {
    const res = new PingController().ping();
    expect(res.ok).toBe(true);
    expect(new Date(res.timestamp).toISOString()).toBe(res.timestamp);
  });

  describe('GET /api/ping (HTTP, sin Prisma)', () => {
    let app: INestApplication;

    beforeAll(async () => {
      // Solo el controlador: si dependiera de PrismaService, la compilación del módulo fallaría.
      const moduleRef = await Test.createTestingModule({ controllers: [PingController] }).compile();
      app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api');
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it('devuelve 200 con { ok: true, timestamp }', async () => {
      const res = await request(app.getHttpServer()).get('/api/ping').expect(200);
      expect(res.body).toEqual({ ok: true, timestamp: expect.any(String) });
    });
  });
});
