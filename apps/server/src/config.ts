import { resolve } from 'node:path';

export interface AppConfig {
  host: string;
  port: number;
  lanMode: boolean;
  dataDir: string;
  dbPath: string;
  obsMock: boolean;
  obsHost: string;
  obsPort: number;
  obsPassword: string;
  allowedHosts: string[];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const lanMode = env.LAN_MODE === 'true' || env.LAN_MODE === '1';
  const host = env.HOST ?? (lanMode ? '0.0.0.0' : '127.0.0.1');
  const port = Number(env.PORT ?? 3000);
  const dataDir = resolve(env.DATA_DIR ?? './data');
  const allowedHosts = (env.ALLOWED_HOSTS ?? '127.0.0.1,localhost')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);

  return {
    host,
    port,
    lanMode,
    dataDir,
    dbPath: resolve(dataDir, 'studio.sqlite'),
    obsMock: env.OBS_MOCK !== 'false' && env.OBS_MOCK !== '0',
    obsHost: env.OBS_HOST ?? '127.0.0.1',
    obsPort: Number(env.OBS_PORT ?? 4455),
    obsPassword: env.OBS_PASSWORD ?? '',
    allowedHosts,
  };
}
