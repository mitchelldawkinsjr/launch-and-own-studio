import {
  PublicOverlayPayloadSchema,
  type OverlayState,
  type PublicOverlayPayload,
} from '@laos/contracts';

export const DEFAULT_DIY_URL = 'https://onboard.360web.cloud';
export const DEFAULT_OFFER_PRICE = 299;

/** Public URL only; never encode credentials, unsupported schemes or oversized QR payloads. */
export function validateBrandUrl(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 512) return null;
  try {
    const u = new URL(input.trim());
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.href.length > 512
    ) {
      return null;
    }
    return u.href;
  } catch {
    return null;
  }
}

export function validateOfferPrice(input: unknown): number | null {
  return typeof input === 'number' &&
    Number.isSafeInteger(input) &&
    input >= 1 &&
    input <= 100_000
    ? input
    : null;
}

export function toPublicOverlay(
  overlay: OverlayState,
  revision: number,
  brand?: { diyUrl?: string; offerPrice?: number },
): PublicOverlayPayload {
  const url = validateBrandUrl(brand?.diyUrl) ?? DEFAULT_DIY_URL;
  const price = validateOfferPrice(brand?.offerPrice) ?? DEFAULT_OFFER_PRICE;
  const payload = PublicOverlayPayloadSchema.parse({
    visible: overlay.visible,
    kind: overlay.kind,
    title: overlay.payload?.title ?? (overlay.kind === 'cta' ? `Launch & Own · $${price}` : undefined),
    subtitle: overlay.payload?.subtitle,
    url: overlay.kind === 'qr' || overlay.kind === 'cta' ? url : overlay.payload?.url,
    expiresAt: overlay.expiresAt,
    generation: overlay.generation,
    revision,
  });
  return payload;
}

export function isOverlayExpired(overlay: OverlayState, nowMs = Date.now()): boolean {
  return overlay.visible && overlay.expiresAt != null && overlay.expiresAt <= nowMs;
}
