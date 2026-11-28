import type { FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';

export function hostAllowed(hostHeader: string | undefined, config: AppConfig): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.split(':')[0]?.toLowerCase();
  if (!host) return false;
  if (config.allowedHosts.map((h) => h.toLowerCase()).includes(host)) return true;
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return true;
  return false;
}

export function isLoopbackIp(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const cleaned = ip.replace(/^::ffff:/, '');
  return cleaned === '127.0.0.1' || cleaned === '::1' || cleaned === 'localhost';
}

export function originAllowed(origin: string | undefined, config: AppConfig, requestHost: string): boolean {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const allowed =
      config.allowedHosts.map((h) => h.toLowerCase()).includes(url.hostname.toLowerCase()) ||
      url.hostname === '127.0.0.1' ||
      url.hostname === 'localhost';
    if (!allowed) return false;
    const reqHost = requestHost.split(':')[0]?.toLowerCase();
    if (reqHost && url.hostname.toLowerCase() !== reqHost) {
      const local = new Set(['localhost', '127.0.0.1', '::1']);
      if (!(local.has(url.hostname.toLowerCase()) && local.has(reqHost))) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function extractBearerOrCookie(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }
  const cookie = (request as FastifyRequest & { cookies?: Record<string, string> }).cookies
    ?.laos_session;
  return cookie ?? null;
}

/** Simple in-memory pairing attempt limiter by client IP. */
export class PairAttemptLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private maxAttempts = 20,
    private windowMs = 60_000,
  ) {}

  allow(ip: string): boolean {
    const now = Date.now();
    const row = this.hits.get(ip);
    if (!row || row.resetAt < now) {
      this.hits.set(ip, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    row.count += 1;
    return row.count <= this.maxAttempts;
  }
}
