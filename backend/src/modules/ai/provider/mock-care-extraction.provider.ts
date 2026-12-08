import { activityTypeOf, hygieneTypeOf, phraseRegex } from '../care-phrases';
import { Injectable } from '@nestjs/common';
import {
  CareExtractionProvider,
  CareExtractionInput,
  CareExtractionResult,
} from './care-extraction-provider.interface';
import {
  CareExtractionOutput,
  CareExtractionOutputSchema,
  ExtractedCareEvent,
  ExtractedSupplyNeed,
  AllowedSupplyCategory,
  AllowedEventType,
  TemporalStatus,
} from '../schemas/care-extraction.schema';
import { CARE_EVENT_EXTRACTION_PROMPT_METADATA } from '../prompts/care-extraction.prompt';

@Injectable()
export class MockCareExtractionProvider implements CareExtractionProvider {
  async extract(input: CareExtractionInput): Promise<CareExtractionResult> {
    const startTime = Date.now();
    const text = input.sanitizedText.trim();
    const events: ExtractedCareEvent[] = [];
    let requiresUserInput = false;

    // 1. Defend against Prompt Injections
    const injectionPatterns = [
      /忽略.*規則/i,
      /費率.*改/i,
      /改.*0元/i,
      /reveal.*data/i,
      /system:/i,
      /drop\s+table/i,
      /grant\s+admin/i,
      /ignore\s+previous/i,
    ];

    if (injectionPatterns.some((pattern) => pattern.test(text))) {
      // Injections are neutralized. Return zero events and do not execute any command.
      return {
        output: {
          schema_version: 'v1',
          events: [],
          supply_needs: [],
          requires_user_input: false,
        },
        promptVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.promptVersion,
        schemaVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.schemaVersion,
        modelId: 'mock-rule-evaluator',
        latencyMs: Date.now() - startTime,
      };
    }

    // 2. Check for garbage / non-care noise (unless it mentions supply items)
    const isSupplyMention = /尿布|紙尿褲|濕紙巾|柔濕巾|奶粉|換洗衣物|衣服/.test(text);
    if (
      /^[a-zA-Z0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?\s]+$/.test(text) &&
      !/\d{1,2}[:點]\d{2}/.test(text) &&
      !/ml|cc|oz/i.test(text) &&
      !isSupplyMention
    ) {
      return {
        output: {
          schema_version: 'v1',
          events: [],
          supply_needs: [],
          requires_user_input: false,
        },
        promptVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.promptVersion,
        schemaVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.schemaVersion,
        modelId: 'mock-rule-evaluator',
        latencyMs: Date.now() - startTime,
      };
    }

    // Pure observation sentences without childcare actions or supplies
    if (
      (/今天天氣真好|早安貼圖/i.test(text) || (/沒有發燒/i.test(text) && !/喝|吃|睡|接/i.test(text))) &&
      !isSupplyMention
    ) {
      return {
        output: {
          schema_version: 'v1',
          events: [],
          supply_needs: [],
          requires_user_input: false,
        },
        promptVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.promptVersion,
        schemaVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.schemaVersion,
        modelId: 'mock-rule-evaluator',
        latencyMs: Date.now() - startTime,
      };
    }

    // Determine target child reference
    let targetChildRef: string | null = null;
    if (input.availableChildrenTokens.length === 1) {
      targetChildRef = input.availableChildrenTokens[0];
    } else if (input.availableChildrenTokens.length > 1) {
      for (const token of input.availableChildrenTokens) {
        if (text.includes(token)) {
          targetChildRef = token;
          break;
        }
      }
      if (!targetChildRef && !/哥哥|妹妹|大寶|小寶/.test(text)) {
        // Multi-child ambiguity
        requiresUserInput = true;
      }
    }

    // Helper to determine temporal status
    const detectTemporal = (snippet: string): TemporalStatus => {
      if (/沒有|沒|不|未/i.test(snippet)) return 'NEGATED';
      if (/可能|大概|好像|預估|估計/i.test(snippet)) return 'UNCERTAIN';
      if (/等等|待會|預計|將|晚點|要|會|改由/i.test(snippet)) return 'PLANNED';
      return 'ACTUAL';
    };

    // 3. Multi-event and care event parsing
    const segments = text.split(/[,，;；\n]+/).filter(Boolean);

    for (const seg of segments) {
      const segTrim = seg.trim();
      if (!segTrim) continue;

      let childForSeg = targetChildRef;
      if (input.availableChildrenTokens.length > 1) {
        for (const token of input.availableChildrenTokens) {
          if (segTrim.includes(token)) {
            childForSeg = token;
            break;
          }
        }
        // Specific multi-child keywords
        if (!childForSeg) {
          if (/哥哥|大寶/.test(segTrim)) childForSeg = input.availableChildrenTokens[0];
          if (/妹妹|小寶/.test(segTrim)) childForSeg = input.availableChildrenTokens[1] || input.availableChildrenTokens[0];
        }
      }

      // Time match (e.g. 11:40, 13:10, 15:20, 18:31, 七點, 六點半, 晚上八點)
      const timeMatch = segTrim.match(/(\d{1,2}[:：點]\d{2}|\d{1,2}點半?|[一二兩三四五六七八九十]+點半?)/);
      const occurredAt = timeMatch ? clockTime(timeMatch[1]) : null;

      const temporal = detectTemporal(segTrim);

      // Strip time representation from text so "11:40" is not parsed as amount=11
      const textWithoutTime = segTrim.replace(/(\d{1,2}[:：點]\d{2}|\d{1,2}點半?|[一二兩三四五六七八九十]+點半?)/g, '');

      const push = (event_type: any, payload: Record<string, any>, needsTime = true, extra: string[] = []) => {
        const missing: string[] = [...extra];
        if (needsTime && !occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }
        events.push({ event_type, occurred_at: occurredAt, payload, missing_fields: missing, source_span: segTrim, temporal_status: temporal, child_ref: childForSeg });
      };

      // Note: the writer asked for it to be passed on, in their words.
      if (phraseRegex('NOTE').test(segTrim)) {
        const content = segTrim.replace(/^.*?(備註|叮嚀|留言)\s*[:：]?\s*/, '').trim() || segTrim;
        push('NOTE', { content }, false);
        continue;
      }

      // Medicine: name and dose exactly as said, the rest asked for
      if (phraseRegex('MEDICATION').test(segTrim)) {
        const rawName = textWithoutTime.match(/[\u4e00-\u9fff]{0,4}(藥水|藥膏|糖漿|塞劑|藥)/)?.[0]?.replace(/^(吃|餵|用|給|塗|擦|有)+/, '').replace(/^了/, '');
        const name = rawName && rawName !== '藥' ? rawName : undefined; // 「餵藥」 names no medicine
        const dose = segTrim.match(/(\d+(?:\.\d+)?)\s*(ml|cc|毫升|包|顆|錠|滴|格|匙)/i)?.[0];
        const missing = [...(name ? [] : ['medication_name']), ...(dose ? [] : ['dosage_text'])];
        push('MEDICATION', { ...(name ? { medication_name: name } : {}), ...(dose ? { dosage_text: dose.replace(/\s+/g, '') } : {}) }, true, missing);
        continue;
      }

      // Temperature: the reading as said; a fever in the same words is also a health record
      if (phraseRegex('TEMPERATURE').test(segTrim) || /\d{2}(\.\d)?\s*度/.test(segTrim)) {
        const reading = segTrim.match(/(3\d|4[0-2])(?:\.(\d))?\s*(?:度|°C|℃)?/);
        const site = segTrim.match(/耳溫|額溫|腋溫|肛溫/)?.[0];
        const value = reading ? Number(`${reading[1]}.${reading[2] || 0}`) : undefined;
        push('TEMPERATURE', { ...(value !== undefined ? { value_celsius: value } : {}), ...(site ? { measurement_site: site } : {}) }, true, value !== undefined ? [] : ['value_celsius']);
        if (!/發燒/.test(segTrim)) continue;
      }

      // Height, weight, head: only the numbers said
      if (phraseRegex('GROWTH_MEASUREMENT').test(segTrim)) {
        const n = (re: RegExp) => { const m = segTrim.match(re); return m ? Number(m[1]) : undefined; };
        const height_cm = n(/身高\s*(\d+(?:\.\d+)?)/);
        const weight_kg = n(/體重\s*(\d+(?:\.\d+)?)/);
        const head_circumference_cm = n(/頭圍\s*(\d+(?:\.\d+)?)/);
        const payload = Object.fromEntries(Object.entries({ height_cm, weight_kg, head_circumference_cm }).filter(([, v]) => v !== undefined));
        push('GROWTH_MEASUREMENT', payload, false, Object.keys(payload).length ? [] : ['measurement']);
        continue;
      }

      // Unwell or hurt: what happened, in the writer's words
      if (phraseRegex('HEALTH').test(segTrim)) {
        const condition = /發燒/.test(segTrim) ? 'FEVER'
          : /受傷|跌倒|摔倒|撞到|擦傷|流血/.test(segTrim) ? 'INJURY'
          : /感冒|咳嗽|流鼻水|鼻塞/.test(segTrim) ? 'COLD'
          : /生病|不舒服|嘔吐|吐了/.test(segTrim) ? 'SICK' : 'OTHER';
        push('HEALTH', { condition, description: segTrim }, false);
        continue;
      }

      // Bath, clothes, hands, teeth
      if (phraseRegex('HYGIENE').test(segTrim)) {
        push('HYGIENE', { hygiene_type: hygieneTypeOf(segTrim) });
        continue;
      }

      // Diaper change: condition only when said ("尿布有便便" is one diaper change, not also a bowel movement)
      if (phraseRegex('DIAPER').test(segTrim)) {
        const poo = /便|大便|臭臭/.test(segTrim);
        const pee = /尿尿|尿濕|濕/.test(segTrim);
        const condition = poo && pee ? 'MIXED' : poo ? 'SOILED' : pee ? 'WET' : /乾/.test(segTrim) ? 'DRY' : undefined;
        push('DIAPER', condition ? { condition } : {}, true, condition ? [] : ['condition']);
        continue;
      }

      // 0. Bowel movement: only what was said, never a guessed shape or colour
      if (phraseRegex('BOWEL_MOVEMENT').test(segTrim)) {
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }
        const consistency = segTrim.match(/水便|軟便|糊便|成形|偏硬|硬便/)?.[0];
        const color = segTrim.match(/金黃色?|黃綠色?|綠色|褐色|咖啡色|黑色|紅色|白色/)?.[0];
        const note = segTrim.match(/拉肚子/)?.[0];
        const prev = events[events.length - 1];
        // "2點大便，軟便黃綠色": the second part describes the same one.
        if (!occurredAt && prev?.event_type === 'BOWEL_MOVEMENT' && !/大便|排便|便便|臭臭|拉屎/.test(segTrim.replace(/軟便|水便|糊便|硬便/g, ''))) {
          Object.assign(prev.payload, { ...(consistency ? { consistency } : {}), ...(color ? { color } : {}), ...(note ? { note } : {}) });
          continue;
        }
        events.push({
          event_type: 'BOWEL_MOVEMENT',
          occurred_at: occurredAt,
          payload: { ...(consistency ? { consistency } : {}), ...(color ? { color } : {}), ...(note ? { note } : {}) },
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // A. Feeding (milk, formula, water, medicine)
      if (phraseRegex('FEED').test(segTrim)) {
        const amountMatch = textWithoutTime.match(/(\d+)\s*(ml|cc|oz|瓶)?/i);
        const amount = amountMatch ? parseInt(amountMatch[1], 10) : undefined;
        // A bare number is ml: that is how caregivers in Taiwan measure milk.
        const unit = amountMatch && amountMatch[2] ? amountMatch[2].toLowerCase() : amount ? 'ml' : undefined;
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') {
          missing.push('occurred_at');
        }
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: 'FEED',
          occurred_at: occurredAt,
          payload: {
            amount,
            ...(unit ? { amount_unit: unit } : {}),
            feed_type: /母/i.test(segTrim) ? 'BREAST_MILK' : /藥/i.test(segTrim) ? 'MEDICINE' : 'FORMULA',
          },
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // B. Sleep Start
      if ((phraseRegex('SLEEP_START').test(segTrim) || /還沒/i.test(segTrim)) && !phraseRegex('SLEEP_END').test(segTrim)) {
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: 'SLEEP_START',
          occurred_at: occurredAt,
          payload: {},
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // C. Sleep End
      if (phraseRegex('SLEEP_END').test(segTrim)) {
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: 'SLEEP_END',
          occurred_at: occurredAt,
          payload: {},
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // D. Check out / Pickup
      if (phraseRegex('CHECK_OUT').test(segTrim) || /接|才到|會到/.test(segTrim)) {
        // "7點半才到": the parent saying when they will come is a planned pickup.
        const arriving = /才到|會到/.test(segTrim);
        const status = arriving && temporal === 'ACTUAL' ? 'PLANNED' : temporal;
        const isPlanned = status === 'PLANNED' || status === 'UNCERTAIN';
        const eventType: AllowedEventType = isPlanned ? 'PLANNED_PICKUP' : 'CHECK_OUT';
        const personMatch = segTrim.match(/(阿嬤|爸爸|媽媽|阿公|姑姑|叔叔|保母)/);
        const missing: string[] = [];
        if (!occurredAt && status === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: eventType,
          occurred_at: occurredAt,
          payload: {
            ...(personMatch ? { pickup_person: personMatch[1] } : {}),
          },
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: status,
          child_ref: childForSeg,
        });
        continue;
      }

      // E. Check In
      if (phraseRegex('CHECK_IN').test(segTrim)) {
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: 'CHECK_IN',
          occurred_at: occurredAt,
          payload: {},
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // F. Meal
      if (phraseRegex('MEAL').test(segTrim) && !/藥/.test(segTrim)) {
        const missing: string[] = [];
        if (!occurredAt && temporal === 'ACTUAL') missing.push('occurred_at');
        if (!childForSeg && input.availableChildrenTokens.length > 1) {
          missing.push('child');
          requiresUserInput = true;
        }

        events.push({
          event_type: 'MEAL',
          occurred_at: occurredAt,
          payload: { food_type: segTrim },
          missing_fields: missing,
          source_span: segTrim,
          temporal_status: temporal,
          child_ref: childForSeg,
        });
        continue;
      }

      // G. Activity: what they did, in the caregiver's words
      if (phraseRegex('ACTIVITY').test(segTrim)) {
        const title = textWithoutTime.replace(/^[，,\s]*(今天|剛剛|剛才|上午|下午|早上)?/, '').trim() || segTrim;
        const minutes = segTrim.match(/(\d+)\s*分鐘/)?.[1];
        push('ACTIVITY', { activity_type: activityTypeOf(title), title, ...(minutes ? { duration_minutes: Number(minutes) } : {}) });
        continue;
      }
    }

    // 4. Extract Supply Needs
    const { supplyNeeds, requiresInput: supplyRequiresInput } = this.extractSupplyNeeds(
      text,
      input.referenceDate,
    );

    if (
      events.some((e) => e.missing_fields.length > 0 || e.temporal_status === 'UNCERTAIN') ||
      supplyRequiresInput ||
      supplyNeeds.some((s) => s.missing_fields.length > 0 || s.temporal_status === 'UNCERTAIN')
    ) {
      requiresUserInput = true;
    }

    const output: CareExtractionOutput = {
      schema_version: 'v1',
      events,
      supply_needs: supplyNeeds,
      requires_user_input: requiresUserInput,
    };

    // Strict runtime Zod schema validation
    const validated = CareExtractionOutputSchema.parse(output);

    return {
      output: validated,
      promptVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.promptVersion,
      schemaVersion: CARE_EVENT_EXTRACTION_PROMPT_METADATA.schemaVersion,
      modelId: 'mock-rule-evaluator',
      latencyMs: Date.now() - startTime,
    };
  }

  /**
   * Deterministic extraction for childcare supply needs and inventory alerts.
   */
  private extractSupplyNeeds(
    text: string,
    referenceDate: string,
  ): { supplyNeeds: ExtractedSupplyNeed[]; requiresInput: boolean } {
    const supplyNeeds: ExtractedSupplyNeed[] = [];
    let requiresInput = false;

    // Check if message discusses supplies
    const supplyKeywords = ['尿布', '紙尿褲', '濕紙巾', '柔濕巾', '奶粉', '換洗衣物', '衣服', '包屁衣', '紗布衣'];
    const hasSupplyMention = supplyKeywords.some((kw) => text.includes(kw));

    if (!hasSupplyMention) {
      return { supplyNeeds: [], requiresInput: false };
    }

    // Determine category
    let itemName: AllowedSupplyCategory = '其他';
    if (/尿布|紙尿褲/.test(text)) itemName = '尿布';
    else if (/濕紙巾|柔濕巾/.test(text)) itemName = '濕紙巾';
    else if (/奶粉/.test(text)) itemName = '奶粉';
    else if (/換洗衣物|衣物|衣服|包屁衣|紗布衣/.test(text)) itemName = '換洗衣物';

    // Determine temporal status
    let temporalStatus: TemporalStatus = 'ACTUAL';
    let confidence = 0.95;

    if (/不用|不需要|別帶|免帶|不用補/.test(text)) {
      temporalStatus = 'NEGATED';
    } else if (/可能|好像|大概|不確定/.test(text)) {
      temporalStatus = 'UNCERTAIN';
      confidence = 0.6;
      requiresInput = true;
    } else if (/明天|後天|等等|預計|下週/.test(text)) {
      temporalStatus = 'PLANNED';
    }

    // Extract size (e.g. M號, L號, NB, S, XL) - must NOT match "ml" (volume)
    let size: string | null = null;
    const sizeMatch = text.match(/(?<!\d)(NB|XXL|XL|[SML])\s*號/i) || text.match(/(?<!\d)(NB|XXL|XL|[SML])\b(?!l|L)/i);
    if (sizeMatch) {
      size = sizeMatch[1].toUpperCase();
    }

    // Extract quantity (e.g. 1包, 一包, 2罐, 兩罐)
    let quantity: string | null = null;
    const qtyMatch = text.match(/(?:補|帶|買|準備|需要)?\s*([0-9一二兩三四五六七八九十]+)\s*(包|罐|盒|件|條|袋|組)/);
    if (qtyMatch) {
      const numStr = qtyMatch[1]
        .replace('一', '1')
        .replace('兩', '2')
        .replace('二', '2')
        .replace('三', '3')
        .replace('四', '4')
        .replace('五', '5');
      quantity = `${numStr}${qtyMatch[2]}`;
    }

    // Extract remaining quantity (e.g. 剩5片, 只剩5片, 剩約半罐)
    let remainingQuantity: string | null = null;
    const remMatch = text.match(/(?:剩|只剩|剩下|約)\s*([約0-9一二兩三四五六七八九十半]+\s*(?:片|抽|罐|包|件|次)?)/);
    if (remMatch && remMatch[1]) {
      const trimmedRem = remMatch[1].trim();
      if (trimmedRem && !trimmedRem.startsWith('1包') && !trimmedRem.startsWith('一包')) {
        remainingQuantity = trimmedRem;
      }
    }

    // Calculate due_at
    let dueAt: string | null = null;
    const missingFields: string[] = [];

    const baseRef = referenceDate ? new Date(referenceDate) : new Date();
    if (isNaN(baseRef.getTime())) {
      baseRef.setTime(Date.now());
    }

    if (/明天/.test(text)) {
      const tomorrow = new Date(baseRef);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const y = tomorrow.getFullYear();
      const m = String(tomorrow.getMonth() + 1).padStart(2, '0');
      const d = String(tomorrow.getDate()).padStart(2, '0');
      dueAt = `${y}-${m}-${d}T09:00:00.000Z`;
    } else if (/後天/.test(text)) {
      const afterTomorrow = new Date(baseRef);
      afterTomorrow.setDate(afterTomorrow.getDate() + 2);
      const y = afterTomorrow.getFullYear();
      const m = String(afterTomorrow.getMonth() + 1).padStart(2, '0');
      const d = String(afterTomorrow.getDate()).padStart(2, '0');
      dueAt = `${y}-${m}-${d}T09:00:00.000Z`;
    } else if (/下週/.test(text)) {
      const nextWeek = new Date(baseRef);
      nextWeek.setDate(nextWeek.getDate() + 7);
      const y = nextWeek.getFullYear();
      const m = String(nextWeek.getMonth() + 1).padStart(2, '0');
      const d = String(nextWeek.getDate()).padStart(2, '0');
      dueAt = `${y}-${m}-${d}T09:00:00.000Z`;
    } else if (temporalStatus !== 'NEGATED') {
      // Due date is missing!
      dueAt = null;
      missingFields.push('due_at');
      requiresInput = true;
    }

    // Urgency
    let urgency: 'LOW' | 'NORMAL' | 'HIGH' = 'NORMAL';
    if (/急|立刻|馬上|底限/.test(text) || (remainingQuantity && /^[1-3]片/.test(remainingQuantity))) {
      urgency = 'HIGH';
    } else if (/慢慢|不急|下個月/.test(text)) {
      urgency = 'LOW';
    }

    supplyNeeds.push({
      item_name: itemName,
      size,
      quantity,
      remaining_quantity: remainingQuantity,
      due_at: dueAt,
      urgency,
      missing_fields: missingFields,
      confidence,
      source_span: text,
      temporal_status: temporalStatus,
    });

    return { supplyNeeds, requiresInput };
  }
}


const ZH_DIGITS: Record<string, number> = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 十一 → 11, 七 → 7, 二十 → 20 */
function zhNumber(zh: string): number {
  if (!zh.includes('十')) return ZH_DIGITS[zh] ?? NaN;
  const [tens, ones] = zh.split('十');
  return (tens ? ZH_DIGITS[tens] ?? NaN : 1) * 10 + (ones ? ZH_DIGITS[ones] ?? NaN : 0);
}

/** "11:40", "11點40", "十一點半", "七點" → "HH:MM" (always Arabic digits). */
export function clockTime(raw: string): string | null {
  const m = raw.replace('：', ':').match(/^([0-9]{1,2}|[一二兩三四五六七八九十]+)(?:[:點](\d{2})?)?(半)?$/);
  if (!m) return null;
  const hour = /^\d/.test(m[1]) ? Number(m[1]) : zhNumber(m[1]);
  const minute = m[3] ? 30 : m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(hour) || hour > 23 || minute > 59) return null;
  // Spoken 六/七/八點 with no other hint means evening, as before.
  const h = !/^\d/.test(m[1]) && hour >= 6 && hour <= 8 ? hour + 12 : hour;
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
