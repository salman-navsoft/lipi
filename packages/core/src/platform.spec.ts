// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createEnvironmentInjector } from '@lipi-js/di';
import { PendingTasks } from './pending-tasks.js';
import { PLATFORM } from './platform.js';
import {
  escapeForScript,
  makeStateKey,
  TRANSFER_STATE_ID,
  TransferState,
} from './transfer-state.js';

afterEach(() => {
  document.body.innerHTML = '';
});

const root = (providers: Parameters<typeof createEnvironmentInjector>[0] = []) =>
  createEnvironmentInjector(providers, null, { isRoot: true });

describe('PendingTasks', () => {
  it('resolves whenStable once every task is done, including tasks started later', async () => {
    const tasks = root().get(PendingTasks);
    const log: string[] = [];
    const first = tasks.add();
    void tasks.whenStable().then(() => log.push('stable'));
    expect(tasks.hasPending()).toBe(true);
    first();
    first(); // idempotent
    // A task started by a promise callback before the check runs:
    let second: () => void = () => undefined;
    await Promise.resolve().then(() => (second = tasks.add()));
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual([]);
    second();
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual(['stable']);
    expect(await tasks.run(() => Promise.resolve(7))).toBe(7);
    expect(tasks.hasPending()).toBe(false);
  });
});

describe('TransferState', () => {
  const USER = makeStateKey<{ name: string }>('user');

  it('reads the state script in the browser', () => {
    document.body.innerHTML = `<script id="${TRANSFER_STATE_ID}" type="application/json">{"user":{"name":"Ada"}}</script>`;
    const state = root().get(TransferState);
    expect(state.get(USER, { name: '?' })).toEqual({ name: 'Ada' });
    expect(state.hasKey(USER)).toBe(true);
    state.remove(USER);
    expect(state.isEmpty).toBe(true);
  });

  it('ignores the page on the server, and survives bad JSON', () => {
    document.body.innerHTML = `<script id="${TRANSFER_STATE_ID}">{"user":1}</script>`;
    expect(root([{ provide: PLATFORM, useValue: 'server' }]).get(TransferState).isEmpty).toBe(true);
    document.body.innerHTML = `<script id="${TRANSFER_STATE_ID}">{not json</script>`;
    expect(root().get(TransferState).isEmpty).toBe(true);
  });

  it('serializes so the JSON cannot leave its script element', () => {
    const state = root([{ provide: PLATFORM, useValue: 'server' }]).get(TransferState);
    state.set(USER, { name: '</script><script>alert(1)</script><!-- & \u2028' });
    const json = state.toJson();
    expect(json).not.toMatch(/<|>|&|\u2028/);
    expect(JSON.parse(json)).toEqual({
      user: { name: '</script><script>alert(1)</script><!-- & \u2028' },
    });
    expect(escapeForScript('"<"')).toBe('"\\u003c"');
  });
});
