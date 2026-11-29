import { describe, expect, it } from 'vitest';
import {
  isOverlayExpired,
  toPublicOverlay,
  validateBrandUrl,
  validateOfferPrice,
} from './index.js';

describe('overlay helpers', () => {
  it('validates public brand settings', () => {
    expect(validateBrandUrl('https://example.com/start')).toBe('https://example.com/start');
    expect(validateBrandUrl('https://user:secret@example.com')).toBeNull();
    expect(validateBrandUrl('javascript:alert(1)')).toBeNull();
    expect(validateBrandUrl('https://example.com/' + 'a'.repeat(512))).toBeNull();
    expect(validateOfferPrice(399)).toBe(399);
    expect(validateOfferPrice(299.5)).toBeNull();
    expect(validateOfferPrice(0)).toBeNull();
    expect(validateOfferPrice('399')).toBeNull();
  });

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
