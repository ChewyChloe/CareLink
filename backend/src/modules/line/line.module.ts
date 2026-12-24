import { Module, forwardRef } from '@nestjs/common';
import { LineWebhookController } from './line-webhook.controller';
import { LineWebhookService } from './line-webhook.service';
import { LineSignatureService } from './line-signature.service';
import { MessageEncryptionService } from './crypto/message-encryption.service';

import { LineMessagingService } from './line-messaging.service';
import { CareModule } from '../care/care.module';
import { JobsModule } from '../jobs/jobs.module';
import { HandoffModule } from '../handoff/handoff.module';
import { ArrangementsModule } from '../arrangements/arrangements.module';
import { PickupModule } from '../pickup/pickup.module';
import { WellbeingModule } from '../wellbeing/wellbeing.module';
import { SettingsCommandsModule } from '../settings-commands/settings-commands.module';

@Module({
  imports: [CareModule, ArrangementsModule, PickupModule, SettingsCommandsModule, WellbeingModule, forwardRef(() => JobsModule), forwardRef(() => HandoffModule)],
  controllers: [LineWebhookController],
  providers: [
    LineWebhookService,
    LineSignatureService,
    MessageEncryptionService,
    LineMessagingService,
  ],
  exports: [LineWebhookService, MessageEncryptionService, LineMessagingService],
})
export class LineModule {}
