import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { VoiceAiRateLimitGuard } from './guards/voice-ai-rate-limit.guard.js';
import { llmProviderFactory } from './providers/llm-provider.factory.js';
import { VoiceAiController } from './voice-ai.controller.js';
import { VoiceAiService } from './voice-ai.service.js';

@Module({
  imports: [AuthModule],
  controllers: [VoiceAiController],
  providers: [VoiceAiService, VoiceAiRateLimitGuard, llmProviderFactory],
  exports: [VoiceAiService],
})
export class VoiceAiModule {}
