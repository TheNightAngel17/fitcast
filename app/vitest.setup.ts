import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Only meaningful under jsdom; harmless no-op for node-environment tests.
afterEach(() => {
  cleanup();
});
