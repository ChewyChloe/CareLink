import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { clearApiCache } from '../src/lib/useApi';
import { resetOutbox } from '../src/lib/outbox';

afterEach(() => {
  cleanup();
  clearApiCache();
  resetOutbox();
  localStorage.clear();
  sessionStorage.clear();
});
