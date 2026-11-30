import { expect, test } from '@playwright/test';
import { closeJump, createSheet, resetApp, typeCell } from './v3-fixtures';

const LONG = '长评价'.repeat(70).slice(0, 200);

async function installObserver(page: import('@playwright/test').Page, kind: 'summary' | 'single') {
  await page.evaluate((k) => {
    (window as unknown as { __measure: unknown }).__measure = null;
    const measure = () => {
      if (k === 'summary') {
        const sections = [...document.querySelectorAll('.summary-section')];
        const comments = sections
          .map((s) => s.querySelector('.summary-section-comment'))
          .filter((x): x is HTMLElement => !!x);
        if (!sections.length || comments.length < 1) return;
        const rects = comments.map((c) => c.getBoundingClientRect());
        let overlap = false;
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i]; const b = rects[j];
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap = true;
          }
        }
        (window as unknown as { __measure: unknown }).__measure = {
          sections: sections.length,
          comments: comments.length,
          lens: comments.map((c) => (c.textContent ?? '').trim().length),
          heights: comments.map((c) => Math.round(c.getBoundingClientRect().height)),
          overlap,
          overflow: comments.some((c) => c.scrollWidth > c.clientWidth + 1),
        };
      } else {
        const c = document.querySelector('.poster-comment') as HTMLElement | null;
        if (!c) return;
        const s = document.querySelector('.poster-school') as HTMLElement | null;
        const cr = c.getBoundingClientRect();
        const sr = s?.getBoundingClientRect();
        const overlap = !!sr && cr.left < sr.right && sr.left < cr.right && cr.top < sr.bottom && sr.top < cr.bottom;
        (window as unknown as { __measure: unknown }).__measure = {
          has: true,
          len: (c.textContent ?? '').trim().length,
          height: Math.round(cr.height),
          overlap,
          overflow: c.scrollWidth > c.clientWidth + 1,
        };
      }
    };
    const obs = new MutationObserver(() => requestAnimationFrame(measure));
    obs.observe(document.body, { childList: true, subtree: true });
    requestAnimationFrame(measure);
  }, kind);
}

test('评价语 200 字：多张表汇总图不重叠、不溢出', async ({ page }) => {
  await resetApp(page);
  await closeJump(page);

  for (const [i, n] of ['表一', '表二', '表三'].entries()) {
    await createSheet(page, n);
    await typeCell(page, i + 1, ['1']);
  }

  await page.evaluate((text) => {
    const st = (window as unknown as { __xq: { getState: () => any } }).__xq.getState();
    for (const r of (Object.values(st.records) as any[]).filter((x) => ['表一', '表二', '表三'].includes(x.content))) {
      st.setSheetComment(r.key, text);
    }
  }, LONG);

  await installObserver(page, 'summary');
  await page.getByRole('button', { name: /当日汇总/ }).click();
  await page.waitForFunction(() => !!(window as unknown as { __measure: unknown }).__measure, null, { timeout: 20000 });
  const info = await page.evaluate(() => (window as unknown as { __measure: any }).__measure);

  expect(info.sections).toBeGreaterThanOrEqual(3);
  expect(info.comments).toBeGreaterThanOrEqual(3);
  expect(Math.min(...info.lens)).toBe(200);
  expect(info.heights.every((h: number) => h > 20)).toBe(true);
  expect(info.overlap).toBe(false);
  expect(info.overflow).toBe(false);
});

test('评价语 200 字：单条海报页脚不与学校名重叠', async ({ page }) => {
  await resetApp(page);
  await closeJump(page);
  await createSheet(page, '单条长评价');
  await typeCell(page, 1, ['1']);

  await page.evaluate((text) => {
    (window as unknown as { __xq: { getState: () => any } }).__xq.getState().setComment(text);
  }, LONG);

  await installObserver(page, 'single');
  await page.getByRole('button', { name: /单条海报/ }).click();
  await page.waitForFunction(() => !!(window as unknown as { __measure: unknown }).__measure, null, { timeout: 20000 });
  const info = await page.evaluate(() => (window as unknown as { __measure: any }).__measure);

  expect(info.has).toBe(true);
  expect(info.len).toBe(200);
  expect(info.height).toBeGreaterThan(20);
  expect(info.overlap).toBe(false);
  expect(info.overflow).toBe(false);
});
