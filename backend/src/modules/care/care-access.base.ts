import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Shared access checks and time parsing for the care timeline services.
 * Returns 404 (not 403) on missing access to avoid leaking child existence.
 */
@Injectable()
export abstract class CareAccessBase {
  protected readonly logger: Logger;

  constructor(protected readonly prisma: PrismaService) {
    this.logger = new Logger(this.constructor.name);
  }

  /**
   * Resolves occurred_at raw values into valid Date instances.
   * Supports both full ISO date strings and "HH:mm" time-only strings against reference date in Asia/Taipei.
   */
  public resolveOccurredAt(occurredAtRaw: any, referenceDate?: Date): Date {
    if (!occurredAtRaw) {
      return new Date(NaN);
    }
    if (typeof occurredAtRaw === 'string' && /^\d{1,2}:\d{2}$/.test(occurredAtRaw.trim())) {
      const ref = referenceDate || new Date();
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const [year, month, day] = formatter.format(ref).split('-');
      const [hh, mm] = occurredAtRaw.trim().split(':');
      return new Date(`${year}-${month}-${day}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:00+08:00`);
    }
    return new Date(occurredAtRaw);
  }
  /**
   * Asserts that user has an active AccessGrant for the child.
   * If unauthorized or child does not exist, returns 404 to avoid leaking existence.
   */
  async assertChildAccess(childId: string, userId: string): Promise<any> {
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId,
        child_id: childId,
        revoked_at: null,
        starts_at: { lte: new Date() },
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
      include: {
        relationship: true,
      },
    });

    if (!grant) {
      throw new NotFoundException('Child not found or access denied');
    }

    if (grant.relationship_id && grant.relationship && grant.relationship.status !== 'ACTIVE') {
      throw new NotFoundException('Child not found or access denied');
    }

    return grant;
  }
}
