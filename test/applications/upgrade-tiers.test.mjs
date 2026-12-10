import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

foundry.applications.api = { HandlebarsApplicationMixin: base => base };
foundry.applications.sheets = { ItemSheet: class {} };

const { default: ItemSheet, upgradeTierRows, refreshUpgradeTierStatuses, registerUpgradeTierHooks } =
  await import('../../module/applications/item-sheet.mjs');
const { default: SkillModel } = await import('../../module/data/item/skill.mjs');
const { default: SpellModel } = await import('../../module/data/item/spell.mjs');
const addTier = ItemSheet.DEFAULT_OPTIONS.actions.addUpgradeTier;
const deleteTier = ItemSheet.DEFAULT_OPTIONS.actions.deleteUpgradeTier;

const makeSheet = (type, tiers = []) => ({
  document: {
    type,
    system: { _source: { upgradeTiers: tiers } },
    update: vi.fn(),
  },
  _flushItemForm: vi.fn(async () => true),
});

describe('Skill and Spell upgrade tiers', () => {
  it('places Rank Upgrades above Effects', () => {
    const parts = Object.keys(ItemSheet.PARTS);
    expect(parts.indexOf('upgradeTiers')).toBeLessThan(parts.indexOf('effects'));
  });

  it('uses structured upgrade fields for both item types', () => {
    for (const model of [SkillModel, SpellModel]) {
      const schema = model.defineSchema();
      expect(schema.upgrades).toBeUndefined();
      expect(schema.upgradesConverted).toBeUndefined();
      expect(schema.upgradeTiers.initial()).toEqual([]);
      expect(schema.upgradeTiers.initial()).not.toBe(schema.upgradeTiers.initial());
      expect(schema.upgradeTiers.element.fields.rank.options.min).toBe(1);
      expect(schema.upgradeTiers.element.fields.damageDie).toBeDefined();
    }
  });

  it('unlocks tiers at effective Rank, including bonuses and penalties', () => {
    const source = { rank: 5, upgradeTiers: [
      { rank: 5, description: 'First' }, { rank: 10, description: 'Second' }, { rank: 17, description: 'Custom' },
    ] };
    const system = { _source: source, derived: { rankEffective: 10 } };
    expect(upgradeTierRows(system).map(tier => tier.unlocked)).toEqual([true, true, false]);
    system.derived.rankEffective = 4;
    expect(upgradeTierRows(system).map(tier => tier.unlocked)).toEqual([false, false, false]);
    expect(upgradeTierRows({ _source: source }).map(tier => tier.unlocked)).toEqual([true, false, false]);
    expect(source.upgradeTiers[0]).toEqual({ rank: 5, description: 'First' });
  });

  it('adds conventional thresholds while preserving existing tiers', async () => {
    const tiers = [{ rank: 5, description: 'Custom text' }, { rank: 15, description: 'Third' }];
    const sheet = makeSheet('skill', tiers);
    await addTier.call(sheet);
    expect(sheet._flushItemForm).toHaveBeenCalledOnce();
    expect(sheet.document.update).toHaveBeenCalledWith({
      'system.upgradeTiers': [...tiers, { rank: 10, description: '' }],
    });
  });

  it('deletes only the selected tier and does not change tiers if flushing fails', async () => {
    const tiers = [{ rank: 5, description: 'A' }, { rank: 12, description: 'B' }];
    const sheet = makeSheet('spell', tiers);
    await deleteTier.call(sheet, null, { dataset: { upgradeTierIndex: '0' } });
    expect(sheet.document.update).toHaveBeenCalledWith({ 'system.upgradeTiers': [tiers[1]] });
    sheet.document.update.mockClear();
    sheet._flushItemForm.mockResolvedValue(false);
    await addTier.call(sheet);
    await deleteTier.call(sheet, null, { dataset: { upgradeTierIndex: '1' } });
    expect(sheet.document.update).not.toHaveBeenCalled();
  });

  it('updates open sheets after an actor-owned modifier changes without replacing form inputs', () => {
    vi.useFakeTimers();
    const originalHooks = globalThis.Hooks;
    const originalInstances = foundry.applications.instances;
    const callbacks = {};
    globalThis.Hooks = { on: (name, callback) => { callbacks[name] = callback; } };
    const actor = { documentName: 'Actor' };
    const status = { dataset: { upgradeTierStatus: '0' }, textContent: '' };
    const sheet = new ItemSheet();
    sheet.rendered = true;
    sheet.document = { type: 'skill', parent: actor, system: {
      _source: { rank: 4, upgradeTiers: [{ rank: 5, description: 'First' }] },
      derived: { rankEffective: 5 },
    } };
    sheet.element = { querySelectorAll: vi.fn(() => [status]) };
    foundry.applications.instances = new Map([[1, sheet]]);
    try {
      registerUpgradeTierHooks();
      const gear = { documentName: 'Item', parent: actor };
      callbacks.updateItem(gear);
      callbacks.updateActiveEffect({ documentName: 'ActiveEffect', parent: gear });
      vi.runAllTimers();
      expect(status.textContent).toBe('DCC.ItemSheet.UpgradeUnlocked');
      expect(sheet.element.querySelectorAll).toHaveBeenCalledOnce();
      sheet.document.system.derived.rankEffective = 4;
      refreshUpgradeTierStatuses(actor);
      expect(status.textContent).toBe('DCC.ItemSheet.UpgradeLocked');
    } finally {
      globalThis.Hooks = originalHooks;
      foundry.applications.instances = originalInstances;
      vi.useRealTimers();
    }
  });

  it('does not render original upgrade formatting on Skill or Spell sheets', () => {
    const template = readFileSync(new URL('../../templates/item/upgrade-tiers.hbs', import.meta.url), 'utf8');
    expect(template).not.toMatch(/originalUpgrades|OriginalUpgrades|oversizedUpgrades/);
  });

});
