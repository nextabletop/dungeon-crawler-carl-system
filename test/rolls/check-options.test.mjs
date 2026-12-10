import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkDegree, optionFormula } from '../../module/rules/check-options.mjs';
import { chooseRollOptions } from '../../module/applications/roll-options.mjs';

describe('check options', () => {
  const options = (mode, modifier = 0, difficulty = null) => ({ mode, modifier, difficulty });

  it.each([
    ['1d20 + 4', 'adv', '2d20kh1 + 4 - 2', 'adv'],
    ['1d20 - 3 + 1d6', 'dis', '2d20kl1 - 3 + 1d6 - 2', 'dis'],
    ['2d20kl1 + 4', 'adv', '1d20 + 4 - 2', 'normal'],
    ['2d20kh1 + 4', 'dis', '1d20 + 4 - 2', 'normal'],
    ['2d20kl1 + 4', 'dis', '2d20kl1 + 4 - 2', 'dis'],
  ])('combines %s with %s', (formula, mode, expected, resolvedMode) => {
    expect(optionFormula(formula, options(mode, -2))).toEqual({ formula: expected, mode: resolvedMode });
  });

  it('rejects invalid numbers and non-check formulas', () => {
    expect(() => optionFormula('1d20', options('normal', NaN))).toThrow('Invalid check options');
    expect(() => optionFormula('1d20', options('normal', 0, 1.5))).toThrow('Invalid check options');
    expect(() => optionFormula('1d6', options('normal'))).toThrow('d20 check');
  });

  it.each([
    [20, 1, 10, 'criticalFailure'],
    [-10, 20, 100, 'criticalSuccess'],
    [20, 10, 10, 'amazingSuccess'],
    [19, 10, 10, 'success'],
    [10, 10, 10, 'success'],
    [9, 9, 10, 'nearMiss'],
    [8, 8, 10, 'nearMiss'],
    [7, 7, 10, 'failure'],
    [1, 2, 10, 'failure'],
    [0, 2, 10, 'majorFailure'],
    [0, 2, 0, 'success'],
  ])('classifies total %i with natural %i against %i', (total, natural, difficulty, degree) => {
    expect(checkDegree(total, natural, difficulty)).toBe(degree);
  });
});

describe('roll options dialog', () => {
  const originalApi = foundry.applications.api;
  const originalEscape = foundry.utils.escapeHTML;
  const originalUI = globalThis.ui;
  afterEach(() => {
    foundry.applications.api = originalApi;
    foundry.utils.escapeHTML = originalEscape;
    globalThis.ui = originalUI;
  });

  it('skips the dialog for quick rolls and respects cancellation', async () => {
    const wait = vi.fn(async () => null);
    foundry.applications.api = { DialogV2: { wait } };
    foundry.utils.escapeHTML = String;
    expect(await chooseRollOptions({ shiftKey: false })).toBeUndefined();
    expect(wait).not.toHaveBeenCalled();
    expect(await chooseRollOptions({ shiftKey: true })).toBeNull();
    wait.mockResolvedValueOnce('cancel');
    expect(await chooseRollOptions({ shiftKey: true })).toBeNull();
  });

  it('warns and reopens for invalid values; preserves zero difficulty', async () => {
    const wait = vi.fn()
      .mockResolvedValueOnce({ mode: 'adv', modifier: '1.5', difficulty: '0' })
      .mockResolvedValueOnce({ mode: 'adv', modifier: '-2', difficulty: '0' });
    foundry.applications.api = { DialogV2: { wait } };
    foundry.utils.escapeHTML = String;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    expect(await chooseRollOptions({ shiftKey: true })).toEqual({ mode: 'adv', modifier: -2, difficulty: 0 });
    expect(ui.notifications.warn).toHaveBeenCalledOnce();
    expect(wait.mock.calls[1][0].content).toContain('value="1.5"');
  });

  it('does not open duplicate option dialogs on the same sheet', async () => {
    let close;
    const wait = vi.fn(() => new Promise(resolve => { close = resolve; }));
    foundry.applications.api = { DialogV2: { wait } };
    foundry.utils.escapeHTML = String;
    const sheet = {};
    const pending = chooseRollOptions({ shiftKey: true }, sheet);
    expect(await chooseRollOptions({ shiftKey: true }, sheet)).toBeNull();
    expect(wait).toHaveBeenCalledOnce();
    close(null);
    expect(await pending).toBeNull();
  });
});
