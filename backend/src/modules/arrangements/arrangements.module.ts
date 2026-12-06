import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ArrangementsController } from './arrangements.controller';
import { ArrangementsService } from './arrangements.service';

@Module({
  imports: [AuthModule],
  controllers: [ArrangementsController],
  providers: [ArrangementsService],
  exports: [ArrangementsService],
})
export class ArrangementsModule {}
