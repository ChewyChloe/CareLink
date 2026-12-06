import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DraftService } from './draft.service';
import { DraftController } from './draft.controller';
import { TimelineService } from './timeline.service';
import { TimelineController } from './timeline.controller';
import { AiModule } from '../ai/ai.module';
import { AiFillService } from './ai-fill.service';
import { AiFillController } from './ai-fill.controller';

@Module({
  imports: [AuthModule, AiModule],
  controllers: [DraftController, TimelineController, AiFillController],
  providers: [DraftService, TimelineService, AiFillService],
  exports: [DraftService, TimelineService],
})
export class CareModule {}
