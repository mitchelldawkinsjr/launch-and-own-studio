import { test, expect } from '@playwright/test';
test('overlay produces a real QR and fails transparent on disconnection', async ({ page }) => {
  let failed = false;
  await page.route('**/api/overlay/public', async route => {
    if (failed) return route.fulfill({status:503, body:'unavailable'});
    return route.fulfill({json:{visible:true,kind:'cta',title:'Launch & Own · $299',subtitle:'Free DIY option available',
      url:'https://onboard.360web.cloud',expiresAt:Date.now()+20000,generation:1,revision:1}});
  });
  await page.goto('/overlay');
  await expect(page.getByText('Launch & Own · $299')).toBeVisible();
  await expect(page.getByRole('img',{name:'Scan to open Launch & Own'})).toBeVisible();
  const qr = page.locator('svg.capture-qr-code path');
  await expect(qr).toHaveAttribute('d', /M4 4h1v1h-1z/);
  await expect(page.locator('html')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('body')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  failed=true;
  await expect(page.locator('[data-overlay]')).toHaveCount(0);
});
test('expired overlay and unsafe URL stay non-interactive', async ({page})=>{
  let expired=false;
  await page.route('**/api/overlay/public',route=>route.fulfill({json:{visible:true,kind:'qr',title:'Scan',
    url:'javascript:alert(1)',expiresAt:expired?Date.now()-1:Date.now()+10000,generation:1,revision:1}}));
  await page.goto('/overlay');
  await expect(page.getByText('Scan',{exact:true})).toBeVisible();
  await expect(page.locator('svg.capture-qr-code')).toHaveCount(0);
  expired=true;
  await expect(page.locator('[data-overlay]')).toHaveCount(0);
});
