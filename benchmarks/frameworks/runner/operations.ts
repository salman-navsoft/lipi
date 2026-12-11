import type { Page } from 'playwright';

/**
 * The measured operations, following js-framework-benchmark's keyed suite.
 * Every app renders the same markup (see ../README.md), so one definition
 * drives all frameworks. Each measurement checks the resulting DOM exactly;
 * a framework that renders the wrong result fails instead of being timed.
 */

/** What the table must look like after an operation (checked in the page). */
export interface Expectation {
  /** Number of rows. */
  readonly count?: number;
  /** `[row, column, text]` with 1-based indexes; text is compared trimmed. */
  readonly cells?: readonly (readonly [row: number, column: number, text: string])[];
  /** The only row with class `danger` (1-based). */
  readonly selected?: number;
}

export interface Step {
  /** CSS selector of the element to click. */
  readonly target: string;
  readonly expect: Expectation;
}

export interface Operation {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  /** Brings a freshly loaded page into the start state, running `warmups` warm-up iterations. */
  prepare(page: Page, warmups: number): Promise<void>;
  /** Reads the current state and returns the click to measure and its expected result. */
  step(page: Page): Promise<Step>;
}

const UPDATE_SUFFIX = ' !!!';
const SWAP_ROWS = [2, 999] as const; // 1-based rows for indexes 1 and 998
const TIMEOUT = 60_000;

const linkIn = (row: number, column: number): string =>
  `tbody > tr:nth-of-type(${row}) > td:nth-of-type(${column}) a`;

/** Resolves once the table matches; polled every animation frame. */
export async function waitForTable(page: Page, expect: Expectation): Promise<void> {
  await page.waitForFunction(
    (e: Expectation) => {
      const rows = document.querySelectorAll('tbody > tr');
      if (e.count !== undefined && rows.length !== e.count) return false;
      for (const [row, column, text] of e.cells ?? []) {
        const cell = rows[row - 1]?.children[column - 1];
        if (cell?.textContent.trim() !== text) return false;
      }
      if (e.selected !== undefined) {
        const danger = document.querySelectorAll('tbody > tr.danger');
        if (danger.length !== 1 || danger[0] !== rows[e.selected - 1]) return false;
      }
      return true;
    },
    expect,
    { polling: 'raf', timeout: TIMEOUT },
  );
}

/** Text of a cell (1-based), trimmed. */
async function cell(page: Page, row: number, column: number): Promise<string> {
  return page.evaluate(
    ([r, c]) => {
      const rows = document.querySelectorAll('tbody > tr');
      return rows[r - 1]?.children[c - 1]?.textContent.trim() ?? '';
    },
    [row, column] as const,
  );
}

async function rowCount(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll('tbody > tr').length);
}

/** Clicks and waits for the expected table. */
export async function perform(page: Page, step: Step): Promise<void> {
  await page.click(step.target);
  await waitForTable(page, step.expect);
}

/** The step that replaces all rows with 1,000 new ones (ids are predictable). */
async function runStep(page: Page): Promise<Step> {
  const count = await rowCount(page);
  if (count !== 1000) return { target: '#run', expect: { count: 1000 } };
  const first = Number(await cell(page, 1, 1));
  return { target: '#run', expect: { count: 1000, cells: [[1, 1, String(first + 1000)]] } };
}

const clearStep: Step = { target: '#clear', expect: { count: 0 } };

async function createAndClear(page: Page, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await perform(page, { target: '#run', expect: { count: 1000 } });
    await perform(page, clearStep);
  }
}

async function updateStep(page: Page): Promise<Step> {
  const first = await cell(page, 1, 2);
  const last = await cell(page, 991, 2);
  return {
    target: '#update',
    expect: {
      count: 1000,
      cells: [
        [1, 2, first + UPDATE_SUFFIX],
        [991, 2, last + UPDATE_SUFFIX],
      ],
    },
  };
}

async function swapStep(page: Page): Promise<Step> {
  const [a, b] = SWAP_ROWS;
  const idA = await cell(page, a, 1);
  const idB = await cell(page, b, 1);
  return {
    target: '#swaprows',
    expect: {
      count: 1000,
      cells: [
        [a, 1, idB],
        [b, 1, idA],
      ],
    },
  };
}

async function removeStep(page: Page, row: number): Promise<Step> {
  const count = await rowCount(page);
  const next = await cell(page, row + 1, 1);
  return { target: linkIn(row, 3), expect: { count: count - 1, cells: [[row, 1, next]] } };
}

export const OPERATIONS: readonly Operation[] = [
  {
    id: 'create1k',
    label: 'create rows',
    description: 'Create 1,000 rows on an empty table.',
    prepare: (page, warmups) => createAndClear(page, warmups),
    step: () => Promise.resolve({ target: '#run', expect: { count: 1000 } }),
  },
  {
    id: 'replace1k',
    label: 'replace all rows',
    description: 'Replace 1,000 rows with 1,000 new rows.',
    async prepare(page, warmups) {
      for (let i = 0; i <= warmups; i++) await perform(page, await runStep(page));
    },
    step: runStep,
  },
  {
    id: 'update10th',
    label: 'partial update',
    description: 'Append " !!!" to the label of every 10th row of 1,000.',
    async prepare(page, warmups) {
      await perform(page, await runStep(page));
      for (let i = 0; i < warmups; i++) await perform(page, await updateStep(page));
    },
    step: updateStep,
  },
  {
    id: 'select',
    label: 'select row',
    description: 'Highlight one row of 1,000 (click its label).',
    async prepare(page, warmups) {
      await perform(page, await runStep(page));
      for (let i = 0; i < warmups; i++) {
        const row = 5 + i;
        await perform(page, { target: linkIn(row, 2), expect: { selected: row } });
      }
    },
    step: () => Promise.resolve({ target: linkIn(2, 2), expect: { count: 1000, selected: 2 } }),
  },
  {
    id: 'swap',
    label: 'swap rows',
    description: 'Swap rows 2 and 999 of 1,000.',
    async prepare(page, warmups) {
      await perform(page, await runStep(page));
      for (let i = 0; i < warmups; i++) await perform(page, await swapStep(page));
    },
    step: swapStep,
  },
  {
    id: 'remove',
    label: 'remove row',
    description: 'Remove one row of 1,000.',
    async prepare(page, warmups) {
      await perform(page, await runStep(page));
      for (let i = 0; i < warmups; i++) await perform(page, await removeStep(page, 5));
    },
    step: (page) => removeStep(page, 4),
  },
  {
    id: 'create10k',
    label: 'create many rows',
    description: 'Create 10,000 rows on an empty table.',
    prepare: (page, warmups) => createAndClear(page, warmups),
    step: () => Promise.resolve({ target: '#runlots', expect: { count: 10_000 } }),
  },
  {
    id: 'append1k',
    label: 'append rows',
    description: 'Append 1,000 rows to a table of 1,000.',
    async prepare(page, warmups) {
      await createAndClear(page, warmups);
      await perform(page, await runStep(page));
    },
    step: async (page) => {
      const first = await cell(page, 1, 1);
      return { target: '#add', expect: { count: 2000, cells: [[1, 1, first]] } };
    },
  },
  {
    id: 'clear1k',
    label: 'clear rows',
    description: 'Remove all 1,000 rows.',
    async prepare(page, warmups) {
      await createAndClear(page, warmups);
      await perform(page, await runStep(page));
    },
    step: () => Promise.resolve(clearStep),
  },
];
