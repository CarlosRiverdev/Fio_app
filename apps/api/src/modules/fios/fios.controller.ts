import { Controller } from '@nestjs/common';
import { FiosService } from './fios.service.js';

@Controller('fios')
export class FiosController {
  constructor(private readonly fiosService: FiosService) {}
}
