import { describe, expect, it, vi } from 'vitest';

foundry.applications.api = { HandlebarsApplicationMixin: base => base };
foundry.applications.sheets = { ItemSheet: class {} };

const { default: ItemSheet, upgradeTierRows, refreshUpgradeTierStatuses, registerUpgradeTierHooks } =
  await import('../../module/applications/item-sheet.mjs');
const { default: SkillModel } = await import('../../module/data/item/skill.mjs');
const { default: SpellModel } = await import('../../module/data/item/spell.mjs');
const { default: DCCItem } = await import('../../module/documents/item.mjs');
const { legacyUpgradeConversion, needsOriginalUpgradeText } = await import('../../module/rules/upgrade-tiers.mjs');
const addTier = ItemSheet.DEFAULT_OPTIONS.actions.addUpgradeTier;
const deleteTier = ItemSheet.DEFAULT_OPTIONS.actions.deleteUpgradeTier;

const makeSheet = (type, tiers = []) => ({
  document: {
    type,
    system: { _source: { upgradeTiers: tiers, upgrades: '<p>Original upgrades</p>' } },
    update: vi.fn(),
  },
  _flushItemForm: vi.fn(async () => true),
});

describe('Skill and Spell upgrade tiers', () => {
  it('places Rank Upgrades above Effects', () => {
    const parts = Object.keys(ItemSheet.PARTS);
    expect(parts.indexOf('upgradeTiers')).toBeLessThan(parts.indexOf('effects'));
  });

  it('keeps the existing upgrade text and adds tier fields to both item types', () => {
    for (const model of [SkillModel, SpellModel]) {
      const schema = model.defineSchema();
      expect(schema.upgrades).toBeDefined();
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

  it('adds conventional thresholds while preserving existing tiers and upgrade text', async () => {
    const tiers = [{ rank: 5, description: 'Custom text' }, { rank: 15, description: 'Third' }];
    const sheet = makeSheet('skill', tiers);
    await addTier.call(sheet);
    expect(sheet._flushItemForm).toHaveBeenCalledOnce();
    expect(sheet.document.update).toHaveBeenCalledWith({
      'system.upgradeTiers': [...tiers, { rank: 10, description: '' }],
    });
    expect(sheet.document.system._source.upgrades).toBe('<p>Original upgrades</p>');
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

  it('converts legacy Skill and Spell text, retaining continuations and extra notes', () => {
    const system = {
      upgrades: '<p>General note</p><p><strong>Rank 5:</strong> First.</p><p>More detail.</p><p><strong>Rank 10:</strong> Second.</p>',
      upgradeTiers: [], upgradeNotes: '', upgradesConverted: false,
    };
    expect(legacyUpgradeConversion(system)).toEqual({
      tiers: [{ rank: 5, description: 'First.\nMore detail.' }, { rank: 10, description: 'Second.' }],
      notes: 'General note',
    });

    expect(legacyUpgradeConversion({ ...system, upgradesConverted: true })).toBeNull();
    expect(legacyUpgradeConversion({ ...system, upgradeTiers: [{ rank: 7, description: 'Custom' }] })).toEqual({
      tiers: [{ rank: 7, description: 'Custom' }, { rank: 5, description: 'First.\nMore detail.' }, { rank: 10, description: 'Second.' }],
      notes: 'General note',
    });
    expect(legacyUpgradeConversion({ ...system, upgradeTiers: [{ rank: 5, description: 'My change' }, { rank: 10, description: '' }] })).toEqual({
      tiers: [{ rank: 5, description: 'My change' }, { rank: 10, description: 'Second.' }],
      notes: 'General note\nRank 5: First.\nMore detail.',
    });
    expect(needsOriginalUpgradeText('<p><a href="example">Linked</a></p>')).toBe(true);
  });

  it('does not infer damage dice when converting existing character text', () => {
    expect(legacyUpgradeConversion({
      upgrades: '<p><strong>Rank 5:</strong> +2d2 base damage</p>',
      upgradeTiers: [], upgradesConverted: false,
    }).tiers).toEqual([{ rank: 5, description: '+2d2 base damage' }]);
  });

  it.each(['skill', 'spell'])('populates new %s items without altering source text or recreating deleted tiers', async type => {
    const item = new DCCItem({ type, system: { _source: {
      upgrades: '<p><strong>Rank 5:</strong> First.</p>',
      upgradeTiers: [], upgradesConverted: false,
    } } });
    item.updateSource = vi.fn();
    await item._preCreate({}, {}, {});
    expect(item.updateSource).toHaveBeenCalledWith({
      'system.upgradeTiers': [{ rank: 5, description: 'First.' }],
      'system.upgradeNotes': '',
      'system.upgradesConverted': true,
    });
    expect(item.system._source.upgrades).toContain('First.');
    item.updateSource.mockClear();
    item.system._source.upgradesConverted = true;
    await item._preCreate({}, {}, {});
    expect(item.updateSource).not.toHaveBeenCalled();
  });
});
