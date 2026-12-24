import { Injectable, Logger } from '@nestjs/common';
import { MedicationService } from './medication.service';
import { Card } from './wellbeing.cards';
import { WellbeingService } from './wellbeing.service';

/** Answers to the buttons on the medicine and development cards. */
@Injectable()
export class WellbeingPostback {
  private readonly logger = new Logger(WellbeingPostback.name);
  constructor(private readonly wellbeing: WellbeingService, private readonly medication: MedicationService) {}

  async handle(userId: string, p: URLSearchParams): Promise<{ text?: string; card?: Card }> {
    const id = p.get('id') || '';
    try {
      switch (p.get('action')) {
        case 'med_seen': return { text: (await this.medication.seen(userId, id)).message };
        case 'med_given': return { text: (await this.medication.given(userId, id)).message };
        case 'med_skip': return { text: (await this.medication.skip(userId, id)).message };
        case 'dev_answer': {
          const childId = p.get('c') || '';
          const { stage, side } = await this.wellbeing.answerDev(userId, childId, Number(p.get('s')), p.get('q') || '', p.get('a') || '');
          return { card: (await this.wellbeing.devNext(childId, stage, side)).card };
        }
        default: return {};
      }
    } catch (e: any) {
      const status = typeof e?.getStatus === 'function' ? e.getStatus() : 500;
      if (status === 404) return { text: '找不到這筆，可能已經刪除或你沒有權限' };
      if (status < 500) return { text: String(e.message) };
      this.logger.error(`postback ${p.get('action')}: ${e.message}`);
      return { text: '現在沒辦法記下，請打開 CareLink 再試一次' };
    }
  }
}
