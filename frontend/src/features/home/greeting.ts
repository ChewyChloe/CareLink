/** Time-of-day greeting in Taiwanese Mandarin. */
export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h >= 5 && h < 11) return '早安';
  if (h >= 11 && h < 14) return '午安';
  if (h >= 14 && h < 18) return '下午好';
  if (h >= 18 && h < 23) return '晚上好';
  return '夜深了，辛苦了';
}

export const formatToday = (date: Date) =>
  new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' }).format(date);
