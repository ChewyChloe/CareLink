import { PrivacyModule } from './modules/privacy/privacy.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { RelationshipsModule } from './modules/relationships/relationships.module';
import { LineModule } from './modules/line/line.module';
import { CareModule } from './modules/care/care.module';
import { HandoffModule } from './modules/handoff/handoff.module';
import { AiModule } from './modules/ai/ai.module';
import { AuditModule } from './modules/audit/audit.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { ArrangementsModule } from './modules/arrangements/arrangements.module';
import { LineGroupsModule } from './modules/line-groups/line-groups.module';
import { SettingsCommandsModule } from './modules/settings-commands/settings-commands.module';
import { CalendarModule } from './modules/calendar/calendar.module';
import { PhotosModule } from './modules/photos/photos.module';
import { WellbeingModule } from './modules/wellbeing/wellbeing.module';
import { VisitPackModule } from './modules/visit-pack/visit-pack.module';
import { BillsModule } from './modules/bills/bills.module';
import { ComplianceModule } from './modules/compliance/compliance.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '.env.example'],
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    RelationshipsModule,
    LineModule,
    CareModule,
    HandoffModule,
    AiModule,
    AuditModule,
    JobsModule,
    ArrangementsModule,
    LineGroupsModule,
    SettingsCommandsModule,
    CalendarModule,
    BillsModule,
    ComplianceModule,
    PhotosModule,
    PrivacyModule,
    WellbeingModule,
    VisitPackModule,
  ],
})
export class AppModule {}
