/**
 * Who runs CareLink and how to reach them, shown in the privacy notice and the terms.
 * Set at build time (VITE_OPERATOR_NAME, VITE_OPERATOR_EMAIL on Render, or frontend/.env.local),
 * so they are not kept in this public repository.
 */
export const OPERATOR = {
  name: (import.meta.env.VITE_OPERATOR_NAME || '').trim() || '（經營者名稱未設定）',
  email: (import.meta.env.VITE_OPERATOR_EMAIL || '').trim() || '（聯絡信箱未設定）',
};

/** The date of the notice in force. Must match NOTICE_VERSION in the backend's privacy.constants.ts. */
export const NOTICE_VERSION = '2026-12-24';
export const NOTICE_DATE_LABEL = '2026 年 12 月 24 日';
