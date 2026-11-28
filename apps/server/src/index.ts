import { createObsAdapter } from '@laos/obs-adapter';
import { loadConfig } from './config.js';
import { buildApp, attachSocket } from './app.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const obs = createObsAdapter({
    mock: config.obsMock,
    host: config.obsHost,
    port: config.obsPort,
    password: config.obsPassword,
  });
  const ctx = await buildApp(config, { obs });
  await ctx.app.listen({ host: config.host, port: config.port });
  await attachSocket(ctx, config);

  // Do not print admin token to logs (secrets policy). Point operators to bootstrap endpoint.
  console.log(
    `Launch & Own Studio listening on http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port}`,
  );
  console.log(`OBS adapter: ${config.obsMock ? 'mock' : 'live (Track B)'}`);
  console.log('Local admin bootstrap: GET http://127.0.0.1:' + config.port + '/api/bootstrap');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
