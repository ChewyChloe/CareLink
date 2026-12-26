export interface FlexDraftItem {
  item_index: number;
  event_type: string;
  temporal_status?: string;
  occurred_at: string;
  payload: Record<string, any>;
  missing_fields?: string[];
  source_span?: string;
}

export interface FlexDraftBatchData {
  id: string;
  child_id?: string | null;
  child_alias?: string;
  status: string;
  lock_version: number;
  items: FlexDraftItem[];
  created_at: string | Date;
  expires_at: string | Date;
  /** From a voice note in which two models heard different numbers. */
  check_numbers?: boolean;
}

/**
 * Display helpers shared by every Flex card: labels, icons, colours, time and date text.
 */
export class FlexFormat {
  /**
   * Translates internal event_type to user-friendly label and icon.
   */
  public static getEventTypeDisplay(eventType: string): { label: string; icon: string; color: string } {
    switch (eventType) {
      case 'FEED':
        return { label: '喝奶', icon: '🍼', color: '#466B53' };
      case 'SLEEP_START':
        return { label: '開始午睡', icon: '😴', color: '#466B53' };
      case 'SLEEP_END':
        return { label: '醒來', icon: '⏰', color: '#466B53' };
      case 'CHECK_IN':
        return { label: '抵達簽到', icon: '📍', color: '#466B53' };
      case 'CHECK_OUT':
        return { label: '接回簽退', icon: '🚪', color: '#466B53' };
      case 'MEAL':
        return { label: '用餐', icon: '🥣', color: '#466B53' };
      case 'NIGHT_STAY':
        return { label: '過夜住宿', icon: '🌙', color: '#466B53' };
      case 'TEMPERATURE':
        return { label: '體溫', icon: '🌡️', color: '#466B53' };
      case 'MEDICATION':
        return { label: '用藥', icon: '💊', color: '#466B53' };
      case 'GROWTH_MEASUREMENT':
        return { label: '身高體重', icon: '📏', color: '#466B53' };
      case 'HEALTH':
        return { label: '身體狀況', icon: '🩹', color: '#466B53' };
      case 'HYGIENE':
        return { label: '清潔', icon: '🛁', color: '#466B53' };
      case 'DIAPER':
        return { label: '換尿布', icon: '🧷', color: '#466B53' };
      case 'ACTIVITY':
        return { label: '活動', icon: '🧸', color: '#466B53' };
      case 'NOTE':
        return { label: '叮嚀', icon: '💬', color: '#466B53' };
      case 'BOWEL_MOVEMENT':
        return { label: '排便', icon: '🧷', color: '#466B53' };
      case 'PLANNED_PICKUP':
        return { label: '預約接回', icon: '⏱️', color: '#466B53' };
      default:
        return { label: eventType, icon: '📝', color: '#555555' };
    }
  }

  /**
   * Formats item payload into readable summary string.
   */
  public static formatItemSummary(item: FlexDraftItem): string {
    if (item.missing_fields?.includes('requires_manual_entry')) return '這項還沒記錄，請改用手動記錄';
    const p = item.payload || {};
    const parts: string[] = [];

    const amount = p.amount !== undefined ? p.amount : p.amount_ml;
    const unit = p.amount_unit || (amount !== undefined ? '單位未指定' : '');
    if (amount !== undefined) {
      parts.push(`${amount} ${unit}`.trim());
    }

    if (p.feed_type) {
      const ftMap: Record<string, string> = { FORMULA: '配方奶', BREAST_MILK: '母乳', COW_MILK: '鮮奶' };
      parts.push(ftMap[p.feed_type] || p.feed_type);
    }
    if (p.meal_type) parts.push(`餐別: ${p.meal_type}`);
    if (p.solid_food_name) parts.push(p.solid_food_name);
    if (p.portions) parts.push(`${p.portions} 份`);
    if (p.diaper_type) parts.push(`尿布: ${p.diaper_type}`);
    if (p.notes) parts.push(p.notes);

    if (parts.length === 0) {
      if (item.event_type === 'SLEEP_START') return '';
      if (item.event_type === 'CHECK_IN') return '抵達托育場所';
      if (item.event_type === 'CHECK_OUT') return '家長接回簽退';
      return '';
    }

    return parts.join(' · ');
  }

  /**
   * Formats an ISO date string or HH:mm time to Taiwan local display time (HH:mm).
   * Guaranteed never to produce "Invalid Date".
   */
  public static formatTime(rawTime: string): string {
    if (!rawTime || typeof rawTime !== 'string') {
      return '';
    }
    const trimmed = rawTime.trim();

    // 1. If already HH:mm or H:mm format, return normalized HH:mm directly
    if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
      const [h, m] = trimmed.split(':');
      return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
    }

    // 2. Parse ISO string / full date in Asia/Taipei
    try {
      const date = new Date(trimmed);
      if (isNaN(date.getTime())) {
        return trimmed;
      }
      return new Intl.DateTimeFormat('zh-TW', {
        timeZone: 'Asia/Taipei',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date);
    } catch {
      return trimmed;
    }
  }

  /**
   * Formats date to YYYY/MM/DD.
   */
  public static formatDate(dateInput: string | Date): string {
    try {
      const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
      return date.toLocaleDateString('zh-TW', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      return '';
    }
  }

  /**
   * Formats date to friendly Taiwan format (M 月 D 日).
   */
  public static formatFriendlyDate(dateInput: string | Date): string {
    try {
      const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
      const parts = new Intl.DateTimeFormat('zh-TW', {
        timeZone: 'Asia/Taipei',
        month: 'numeric',
        day: 'numeric',
      }).formatToParts(date);
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (m && d) {
        return `${m} 月 ${d} 日`;
      }
      return this.formatDate(dateInput);
    } catch {
      return '';
    }
  }

  /**
   * Helper to determine day period (上午 / 午後 / 晚上) from raw time.
   */
  public static getDayPeriod(rawTime: string): string {
    const formatted = this.formatTime(rawTime);
    if (!formatted || !formatted.includes(':')) return '';
    const hour = parseInt(formatted.split(':')[0], 10);
    if (isNaN(hour)) return '';
    if (hour < 12) return '上午';
    if (hour < 18) return '午後';
    return '晚上';
  }

  /**
   * Helper to extract subtype badge tag and detail summary text from a draft item.
   */
  public static getItemDisplayDetails(item: FlexDraftItem): {
    tag?: string;
    summary: string;
  } {
    const p = item.payload || {};
    let tag: string | undefined;
    const parts: string[] = [];

    if (item.event_type === 'FEED') {
      if (!p.feed_type && p.milk_type) tag = ({ FORMULA: '配方奶', BREAST_MILK: '母乳', OTHER: '其他' } as Record<string, string>)[p.milk_type] || p.milk_type;
      if (p.feed_type) {
        const ftMap: Record<string, string> = {
          FORMULA: '配方奶',
          BREAST_MILK: '母乳',
          COW_MILK: '鮮奶',
        };
        tag = ftMap[p.feed_type] || p.feed_type;
      }
      const amount = p.amount !== undefined ? p.amount : p.amount_ml;
      const unit = p.amount_unit || (amount !== undefined ? 'ml' : '');
      if (amount !== undefined) {
        parts.push(`${amount} ${unit}`.trim());
      }
      if (p.appetite) {
        parts.push(`食慾${p.appetite}`);
      } else if (p.notes) {
        parts.push(p.notes);
      } else if (item.source_span && item.source_span.includes('食慾正常')) {
        parts.push('食慾正常');
      }
    } else if (item.event_type === 'SLEEP_START') {
      if (p.location) {
        const locMap: Record<string, string> = { CRIB: '嬰兒床', BED: '大床', MAT: '地墊' };
        tag = locMap[p.location] || p.location;
      } else if (p.sleep_type) {
        const stMap: Record<string, string> = { NAP: '嬰兒床', NIGHT: '夜間' };
        tag = stMap[p.sleep_type] || p.sleep_type;
      }
      if (p.notes) parts.push(p.notes);
    } else if (item.event_type === 'SLEEP_END') {
      if (p.notes) parts.push(p.notes);
    } else if (item.event_type === 'TEMPERATURE') {
      if (p.value_celsius !== undefined) parts.push(`${p.value_celsius}°C`);
      if (p.measurement_site) parts.push(p.measurement_site);
    } else if (item.event_type === 'MEDICATION') {
      for (const v of [p.medication_name, p.dosage_text]) if (v) parts.push(String(v));
    } else if (item.event_type === 'GROWTH_MEASUREMENT') {
      if (p.height_cm) parts.push(`身高 ${p.height_cm} cm`);
      if (p.weight_kg) parts.push(`體重 ${p.weight_kg} kg`);
      if (p.head_circumference_cm) parts.push(`頭圍 ${p.head_circumference_cm} cm`);
    } else if (item.event_type === 'HEALTH') {
      const cond: Record<string, string> = { COLD: '感冒', FEVER: '發燒', SICK: '生病', INJURY: '受傷', OTHER: '其他' };
      if (p.condition) tag = cond[p.condition] || p.condition;
      if (p.description) parts.push(p.description);
    } else if (item.event_type === 'HYGIENE') {
      const kind: Record<string, string> = { BATH: '洗澡', CLOTHING_CHANGE: '換衣服', HAND_WASH: '洗手', ORAL_CARE: '口腔清潔', OTHER: '清潔' };
      if (p.hygiene_type) parts.push(kind[p.hygiene_type] || p.hygiene_type);
      if (p.note) parts.push(p.note);
    } else if (item.event_type === 'DIAPER') {
      const cond: Record<string, string> = { WET: '尿濕', SOILED: '便便', MIXED: '尿＋便', DRY: '乾爽' };
      if (p.condition) parts.push(cond[p.condition] || p.condition);
      if (p.note) parts.push(p.note);
    } else if (item.event_type === 'ACTIVITY') {
      if (p.title) parts.push(p.title);
      if (p.duration_minutes) parts.push(`${p.duration_minutes} 分鐘`);
    } else if (item.event_type === 'NOTE') {
      if (p.content) parts.push(p.content);
    } else if (item.event_type === 'BOWEL_MOVEMENT') {
      for (const v of [p.consistency, p.color, p.note]) if (v) parts.push(String(v));
    } else if (item.event_type === 'MEAL') {
      if (p.meal_type) tag = p.meal_type;
      if (p.solid_food_name) parts.push(p.solid_food_name);
      if (p.description) parts.push(p.description);
      if (p.portions) parts.push(`${p.portions} 份`);
      if (p.notes) parts.push(p.notes);
    } else {
      if (p.notes) parts.push(p.notes);
    }

    if (parts.length === 0 && !tag) {
      return { summary: this.formatItemSummary(item) };
    }

    return {
      tag,
      summary: parts.join(' · '),
    };
  }
}
