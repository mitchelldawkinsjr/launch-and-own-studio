import { z } from 'zod';

/** Public overlay payload — never includes notes or credentials. */
export const PublicOverlayPayloadSchema = z.object({
  visible: z.boolean(),
  kind: z.enum(['lowerThird', 'cta', 'qr', 'subscribe']).nullable(),
  title: z.string().max(200).optional(),
  subtitle: z.string().max(200).optional(),
  url: z.string().url().optional(),
  expiresAt: z.number().int().nullable(),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
});
export type PublicOverlayPayload = z.infer<typeof PublicOverlayPayloadSchema>;
