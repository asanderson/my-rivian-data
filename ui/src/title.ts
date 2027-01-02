import type { AppMode } from './api.ts';

/** The page title. `index.html` carries the live one, which names no mode, until the mode is known. */
export function pageTitle(mode: AppMode): string {
  return mode === 'demo' ? 'My Rivian Data · Offline demo' : 'My Rivian Data';
}
