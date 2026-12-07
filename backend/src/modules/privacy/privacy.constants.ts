/**
 * The date of the privacy notice and terms now in force. Raise it when either text changes in a way
 * people must agree to again: everyone is then asked once more at their next visit.
 */
export const NOTICE_VERSION = '2026-12-07';

/** Agreed to the terms and the privacy notice when starting to use CareLink. */
export const CONSENT_PURPOSE_TERMS = 'TERMS_AND_PRIVACY';
/** A parent agreed that the caregiver keeps this child's care records in CareLink. */
export const CONSENT_PURPOSE_CHILD_RECORDS = 'CHILD_CARE_RECORDS';
