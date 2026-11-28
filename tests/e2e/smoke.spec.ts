import { test, expect } from '@playwright/test';

/**
 * Requires a running server: `DATA_DIR=/tmp/laos-e2e PORT=3000 npm start`
 * Physical device tests are not covered here.
 */
test.describe('mock smoke', () => {
  test('health is public and state requires auth', async ({ request }) => {
    const health = await request.get('/api/health');
    expect(health.ok()).toBeTruthy();
    const body = await health.json();
    expect(body.ok).toBe(true);

    const state = await request.get('/api/state');
    expect(state.status()).toBe(401);
  });

  test('bootstrap unlocks studio home', async ({ page, request }) => {
    const boot = await request.get('/api/bootstrap');
    expect(boot.ok()).toBeTruthy();
    const { token } = (await boot.json()) as { token: string };
    expect(token.length).toBeGreaterThan(10);

    await page.addInitScript((t) => {
      sessionStorage.setItem('laos_token', t);
    }, token);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Launch/i })).toBeVisible();
  });
});
