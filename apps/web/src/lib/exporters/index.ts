/**
 * Exporters barrel — importing this module triggers self-registration
 * of every adapter into the registry. The server action imports this
 * once at boot so `getAdapter()` works without needing to know the
 * concrete files.
 */

import "server-only";

// Side-effect imports — each adapter calls registerAdapter() at load.
import "./adapters/scene-animate-kling";
import "./adapters/scene-animate-grok";

export * from "./types";
export * from "./registry";
