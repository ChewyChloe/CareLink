import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CareModule } from '../care/care.module';
import { MedicationService } from './medication.service';
import { WellbeingController } from './wellbeing.controller';
import { WellbeingPostback } from './wellbeing.postback';
import { WellbeingService } from './wellbeing.service';

@Module({
  imports: [AuthModule, CareModule],
  controllers: [WellbeingController],
  providers: [WellbeingService, MedicationService, WellbeingPostback],
  exports: [WellbeingService, MedicationService, WellbeingPostback],
})
export class WellbeingModule {}
