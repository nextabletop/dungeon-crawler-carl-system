import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attackTargetOutcomes, snapshotAttackTargets, smushEligibility, skullcrackerEligibility } from '../../module/rolls/attack-targets.mjs';

const originalConst = globalThis.CONST;
const originalTargets = game.user.targets;
beforeEach(() => {
  globalThis.CONST = {
    TOKEN_DISPLAY_MODES: { NONE: 0, HOVER: 20, OWNER: 40, ALWAYS: 50 },
    TOKEN_DISPOSITIONS: { SECRET: -2 },
  };
});

afterEach(() => {
  game.user.targets = originalTargets;
  globalThis.CONST = originalConst;
});

const token = (name, actor, options = {}) => ({
  actor,
  document: { name, displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, hidden: false, ...options },
});
const mob = (evade, extra = {}) => ({ type: 'mob', system: { mobEvade: evade, ...extra } });

describe('targeted attack outcomes', () => {
  it('requires an observable same-size target for Skullcracker', () => {
    const attacker = { system: { size: 'M' } };
    const target = token('Goblin', { system: { size: 'Medium (4)' } });
    expect(skullcrackerEligibility(attacker, [], { isGM: false })).toBe('target');
    expect(skullcrackerEligibility(attacker, [target, target], { isGM: false })).toBe('target');
    expect(skullcrackerEligibility(attacker, [target], { isGM: false })).toBeNull();
    target.actor.system.size = '3';
    expect(skullcrackerEligibility(attacker, [target], { isGM: false })).toBe('differentSize');
    target.actor.system.size = 'unknown';
    expect(skullcrackerEligibility(attacker, [target], { isGM: false })).toBe('unavailable');
    target.actor.system.size = '4';
    target.document.hidden = true;
    expect(skullcrackerEligibility(attacker, [target], { isGM: false })).toBe('unavailable');
    expect(skullcrackerEligibility(attacker, [target], { isGM: true })).toBeNull();
    attacker.system.size = 'Gargantuan';
    target.actor.system.size = '8';
    expect(skullcrackerEligibility(attacker, [target], { isGM: true })).toBeNull();
  });
  it('snapshots Mob defenses including Crawler-attack Mobs and leaves PCs and unavailable defenses pending', () => {
    const first = token('Goblin', mob(15));
    game.user.targets = new Set([
      first, token('Boss', mob(22)), token('Crawler', { type: 'pc', system: {} }),
      token('Crawler Mob', mob(10, { mobCrawlerAttacks: true })), token('Unknown', mob(undefined)),
    ]);
    const targets = snapshotAttackTargets(true);
    first.actor.system.mobEvade = 99;
    game.user.targets.clear();
    expect(attackTargetOutcomes(targets, { total: 17, d20: 13 })).toEqual([
      { name: 'Goblin', result: 'DCC.RollOptions.Degree.success' },
      { name: 'Boss', result: 'DCC.RollOptions.Degree.failure' },
      { name: 'Crawler', result: 'DCC.TargetOutcome.Pending' },
      { name: 'Crawler Mob', result: 'DCC.RollOptions.Degree.success' },
      { name: 'Unknown', result: 'DCC.TargetOutcome.Pending' },
    ]);
  });

  describe('Smush target eligibility', () => {
    const visibleTarget = slots => token('Target', {
      isOwner: false, system: { healthBarDisplay: slots, healthBarSlots: 10 },
    }, { displayBars: CONST.TOKEN_DISPLAY_MODES.HOVER, bar1: { attribute: 'healthBar' } });

    it.each([[1, 2], [4, 2], [5, 3], [14, 3], [15, 4]])(
      'enforces the inclusive threshold at Rank %i', (rank, slots) => {
        expect(smushEligibility([visibleTarget(slots)], rank, { isGM: false })).toBeNull();
        expect(smushEligibility([visibleTarget(slots + 1)], rank, { isGM: false })).toBe('aboveThreshold');
      },
    );

    it('requires exactly one target and does not reveal hidden or unavailable health', () => {
      const target = visibleTarget(1);
      expect(smushEligibility([], 1, { isGM: false })).toBe('target');
      expect(smushEligibility([target, target], 1, { isGM: false })).toBe('target');
      target.document.hidden = true;
      expect(smushEligibility([target], 1, { isGM: false })).toBe('unavailable');
      expect(smushEligibility([target], 1, { isGM: true })).toBeNull();
      target.document.hidden = false;
      target.document.displayBars = CONST.TOKEN_DISPLAY_MODES.OWNER;
      expect(smushEligibility([target], 1, { isGM: false })).toBe('unavailable');
      target.actor.isOwner = true;
      expect(smushEligibility([target], 1, { isGM: false })).toBeNull();
      target.actor.system.healthBarSlots = 0;
      expect(smushEligibility([target], 1, { isGM: false })).toBe('unavailable');
    });

    it('compares exact fractions for differently sized Health Bars', () => {
      const target = visibleTarget(1);
      target.actor.system.healthBarSlots = 3;
      expect(smushEligibility([target], 5, { isGM: false })).toBe('aboveThreshold');
      expect(smushEligibility([target], 15, { isGM: false })).toBeNull();
    });
  });

  it('applies manual Difficulty to every nonhidden target, including Crawlers and non-Evade checks', () => {
    game.user.targets = new Set([token('Goblin', mob(50)), token('Crawler', { type: 'pc', system: {} })]);
    const targets = snapshotAttackTargets(false);
    expect(attackTargetOutcomes(targets, { total: 20, d20: 16 }, 10)).toEqual([
      { name: 'Goblin', result: 'DCC.RollOptions.Degree.amazingSuccess' },
      { name: 'Crawler', result: 'DCC.RollOptions.Degree.amazingSuccess' },
    ]);
    expect(attackTargetOutcomes(targets, { total: 1, d20: 1 }, 0)[0].result)
      .toBe('DCC.RollOptions.Degree.criticalFailure');
    expect(attackTargetOutcomes(targets, { total: 20, d20: 20 }, 100)[0].result)
      .toBe('DCC.RollOptions.Degree.criticalSuccess');
  });

  it('does not disclose hidden, secret, or privately named tokens', () => {
    game.user.targets = new Set([
      token('Hidden', mob(1), { hidden: true }),
      token('Secret', mob(1), { disposition: CONST.TOKEN_DISPOSITIONS.SECRET }),
      token('Private name', mob(10), { displayName: CONST.TOKEN_DISPLAY_MODES.OWNER }),
    ]);
    const outcomes = attackTargetOutcomes(snapshotAttackTargets(true), { total: 12, d20: 12 }, 2);
    expect(outcomes.map(outcome => outcome.name)).toEqual([
      'DCC.TargetOutcome.Anonymous', 'DCC.TargetOutcome.Anonymous', 'DCC.TargetOutcome.Anonymous',
    ]);
    expect(outcomes.map(outcome => outcome.result)).toEqual([
      'DCC.TargetOutcome.Pending', 'DCC.TargetOutcome.Pending', 'DCC.RollOptions.Degree.amazingSuccess',
    ]);
    expect(JSON.stringify(outcomes)).not.toMatch(/Hidden|Secret|Private name|difficulty/);
  });
});
