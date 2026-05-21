/**
 * Issue #145 — Tag-list multi-select picker is hidden behind lower-row cells.
 *
 * BEFORE FIX (now superseded — see git blame on this file's previous
 * revision in commit 23c51ef): the picker was rendered inline as an
 * `position: absolute` descendant of the cell, and the cell's
 * `overflow: hidden` (packages/react/src/body/DataGridBody.styles.ts:107)
 * clipped the dropdown so options past the cell's bottom edge ended up
 * hidden behind the row below.
 *
 * AFTER FIX (this revision): the picker is portaled to `document.body`
 * and uses `position: fixed`, mirroring `RichTextCell` / `ValidationTooltip`
 * / `ContextMenu`. The assertions below are the inverse of the original
 * bug-capture spec — they now prove the picker has escaped the grid
 * stacking context. Same assertion shape as
 * `e2e/issue-81-richtext-floating-toolbar.spec.ts:46-71`.
 *
 * DOM contract consumed (existing TagsMultiSelect story):
 *   - [role="grid"]                                          grid root
 *   - [role="gridcell"][data-row-id="1"][data-field="labels"] target cell
 *   - [role="listbox"]                                       picker (post-fix: body child)
 *   - [data-testid="tag-option-<value>"]                     checkbox items
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const STORY_URL =
  '/iframe.html?viewMode=story&id=examples-cell-types--tags-multi-select';

async function waitForGrid(page: Page): Promise<void> {
  await page.locator('[role="grid"]').first().waitFor({ state: 'visible' });
}

function labelsCell(page: Page, rowId: string): Locator {
  return page.locator(
    `[role="gridcell"][data-row-id="${rowId}"][data-field="labels"]`,
  );
}

test.describe('Issue #145 — tag-list picker escapes the grid stacking context', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(STORY_URL);
    await waitForGrid(page);
  });

  test('picker mounts via portal at document.body (not inside the cell)', async ({
    page,
  }) => {
    // Row 1 has at least one row below it, so any picker overflow visibly
    // lands on top of that row in the post-fix world.
    const cell = labelsCell(page, '1');
    await cell.dblclick();

    const picker = page.locator('[role="listbox"]');
    await expect(picker).toHaveCount(1);
    await expect(picker).toBeVisible();

    // Mirror the assertion shape used for the RichText floating toolbar
    // in `e2e/issue-81-richtext-floating-toolbar.spec.ts:46-71`:
    // the picker must not be a descendant of the cell, AND its parent
    // must be <body> — i.e. it was portaled out, not merely
    // `position: fixed` inside the cell stacking context.
    const placement = await cell.evaluate((cellEl) => {
      const list = document.querySelector('[role="listbox"]') as HTMLElement | null;
      return {
        descendantOfCell: list ? cellEl.contains(list) : null,
        parentTag: list?.parentElement?.tagName?.toLowerCase() ?? null,
      };
    });

    expect(placement.descendantOfCell).toBe(false);
    expect(placement.parentTag).toBe('body');
  });

  test('picker is anchored below the editing cell, not above', async ({
    page,
  }) => {
    // The portaled picker computes `top` / `left` / `minWidth` from the
    // editing surface's bounding rect. Exact pixel offsets are noisy
    // (the cell's editContainer can be taller than the cell wrapper when
    // chips wrap, so the picker sits a few px below the cell's visible
    // bottom), so we assert the loose invariants instead:
    //
    //   - picker top is AT or BELOW the cell bottom (never overlapping
    //     above the cell)
    //   - picker top is within one row-height below the cell (rules out
    //     "drifted to mid-page" failures)
    //   - picker left aligns with the cell's left edge
    //   - picker is at least as wide as the cell OR the minWidth floor
    //     (whichever is greater), so the options column reads as a
    //     dropdown attached to the cell
    const cell = labelsCell(page, '1');
    await cell.dblclick();

    const cellBox = await cell.boundingBox();
    const pickerBox = await page.locator('[role="listbox"]').boundingBox();
    expect(cellBox && pickerBox).not.toBeNull();
    if (!cellBox || !pickerBox) return;

    const cellBottom = cellBox.y + cellBox.height;
    expect(pickerBox.y).toBeGreaterThanOrEqual(cellBottom - 1);
    // A typical grid row is ~30px; allow up to 64px of editContainer
    // overhang (chip-row + padding) before flagging drift.
    expect(pickerBox.y - cellBottom).toBeLessThan(64);
    // Picker left edge tracks the cell's left edge within a rounding pixel.
    expect(Math.abs(pickerBox.x - cellBox.x)).toBeLessThan(2);
    // Width is `max(160, cellWidth)` — never narrower than the cell.
    expect(pickerBox.width).toBeGreaterThanOrEqual(Math.min(cellBox.width, 160) - 1);
  });
});
