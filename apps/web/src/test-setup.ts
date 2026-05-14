import { vi } from 'vitest';

// `server-only` throws on import in any client-ish environment. Vitest's
// jsdom is treated as such — mock it to a no-op so server modules can be
// loaded by tests.
vi.mock('server-only', () => ({}));
