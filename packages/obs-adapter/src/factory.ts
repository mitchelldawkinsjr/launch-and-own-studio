import type { ObsAdapter } from '@laos/contracts';
import { MockObsAdapter } from './mock.js';
import { LiveObsAdapter, type LiveObsOptions } from './live.js';

export interface CreateObsAdapterOptions extends LiveObsOptions {
  /** Default true — mock unless explicitly false. */
  mock?: boolean;
}

export function createObsAdapter(options: CreateObsAdapterOptions = {}): ObsAdapter {
  if (options.mock === false) {
    return new LiveObsAdapter(options);
  }
  return new MockObsAdapter();
}
