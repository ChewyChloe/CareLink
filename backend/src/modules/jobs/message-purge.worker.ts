import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const EVERY_MS = 15 * 60 * 1000;

/**
 * The words of a LINE message are kept, encrypted, only until AI has turned them into a draft: each
 * message gets expires_at a day after it arrives, and this erases the words once that has passed.
 * The confirmed records, and the row saying a message came in, stay.
 */
@Injectable()
export class MessagePurgeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessagePurgeWorker.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    const tick = () => this.purgeExpired().catch((e) => this.logger.error(`message purge: ${e.message}`));
    setTimeout(tick, 60_000).unref?.();
    this.timer = setInterval(tick, EVERY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async purgeExpired(now = new Date()) {
    const r = await this.prisma.sourceMessage.updateMany({
      where: { expires_at: { lt: now }, body_ciphertext: { not: null } },
      data: { body_ciphertext: null },
    });
    if (r.count) this.logger.log(`erased the words of ${r.count} expired messages`);
    return r.count;
  }
}
