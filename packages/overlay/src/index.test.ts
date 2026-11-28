import { describe, expect, it } from 'vitest';
import { isOverlayExpired, toPublicOverlay } from './index.js';

describe('overlay helpers', () => {
  it('builds public payload without notes', () => {
    const pub = toPublicOverlay(
      {
        visible: true,
        kind: 'cta',
        payload: { title: 'Go' },
        expiresAt: Date.now() + 1000,
        generation: 1,
      },
      3,
    );
    expect(pub.revision).toBe(3);
    expect(pub.url).toContain('https://');
    expect(JSON.stringify(pub)).not.toMatch(/notes|password|token/i);
  });

  it('detects expiry', () => {
    expect(
      isOverlayExpired({
        visible: true,
        kind: 'cta',
        payload: null,
        expiresAt: Date.now() - 1,
        generation: 1,
      }),
    ).toBe(true);
  });
});
