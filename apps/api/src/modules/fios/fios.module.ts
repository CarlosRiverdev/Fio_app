import { Module } from '@nestjs/common';
import { FiosController } from './fios.controller.js';
import { FiosService } from './fios.service.js';

@Module({
  controllers: [FiosController],
  providers: [FiosService],
  exports: [FiosService],
})
export class FiosModule {}
