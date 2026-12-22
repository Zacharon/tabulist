import type { CapabilityOutput } from '@civic-ledger/core';
import { expect, test } from '@playwright/test';

test('plain-language overview exposes the same sentences, raw facts and explainers as the API', async ({
  page,
  request,
}) => {
  const response = await request.get('/api/v1/people.glance?slug=avery-ashvale');
  expect(response.status()).toBe(200);
  const glance = (await response.json()) as CapabilityOutput<'people.glance'>;
  await page.goto('/people/avery-ashvale');
  const section = page.locator('#glance');
  await expect(section.getByRole('heading', { name: 'At a glance', exact: true })).toBeVisible();
  for (const paragraph of glance.paragraphs) {
    for (const sentence of paragraph.sentences) {
      await expect(
        section.locator(`[data-sentence="${sentence.id}"] [data-sentence-text]`),
      ).toHaveText(sentence.text);
      for (const part of sentence.parts) {
        if (part.kind !== 'value') continue;
        const value = section.locator(
          `[data-sentence="${sentence.id}"] [data-glance-fact="${part.fact}"]`,
        );
        await expect(value).toHaveAttribute('data-value', JSON.stringify(part.value));
      }
    }
  }
  await expect(section).toContainText('not personal pay');
  await section.getByRole('link', { name: 'PACs and other committees', exact: true }).click();
  await expect(page).toHaveURL(/\/methodology#explainer-pac$/);
  const definitions = await request.get('/api/v1/explainers.list');
  expect(definitions.status()).toBe(200);
  const explainers = (await definitions.json()) as CapabilityOutput<'explainers.list'>;
  for (const explainer of explainers.items) {
    await expect(page.locator(`#explainer-${explainer.id}`)).toContainText(explainer.question);
    for (const answer of explainer.answer)
      await expect(page.locator(`#explainer-${explainer.id}`)).toContainText(answer);
  }
});
