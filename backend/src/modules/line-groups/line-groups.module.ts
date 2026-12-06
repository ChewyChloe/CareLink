import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LineGroupsController } from './line-groups.controller';
import { LineGroupsService } from './line-groups.service';

@Module({
  imports: [AuthModule],
  controllers: [LineGroupsController],
  providers: [LineGroupsService],
  exports: [LineGroupsService],
})
export class LineGroupsModule {}
