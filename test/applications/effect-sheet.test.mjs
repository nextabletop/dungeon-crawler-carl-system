import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

class CoreEffectConfig {
  async _onRender() {}
  _onChangeForm(_config, event) { this.coreEvent = event; }
}
foundry.applications.sheets = { ActiveEffectConfig: CoreEffectConfig };
const { default: EffectSheet, effectActor, itemTargetOptions, isItemModifier, hideItemModifierControls } =
  await import('../../module/applications/effect-sheet.mjs');

const actor = { documentName: 'Actor', items: { contents: [
  { id: 'A1', name: 'Dagger', type: 'attack' },
  { id: 'A2', name: 'Dagger', type: 'attack' },
  { id: 'S1', name: 'Knives', type: 'skill' },
  { id: 'P1', name: 'Firebolt', type: 'spell' },
  { id: 'G1', name: 'Rope', type: 'gear' },
] } };

describe('owned effect target options', () => {
  it('finds the actor only for actor-owned and owned-item effects', () => {
    expect(effectActor({ parent: actor })).toBe(actor);
    expect(effectActor({ parent: { documentName: 'Item', parent: actor } })).toBe(actor);
    expect(effectActor({ parent: { documentName: 'Item' } })).toBeNull();
    expect(effectActor({ parent: { documentName: 'Item', parent: { documentName: 'Compendium' } } })).toBeNull();
  });

  describe('item modifier controls', () => {
    const scope = 'dungeon-crawler-carl';

    it('distinguishes ordinary item modifiers from actor and item Buffs and Debuffs', () => {
      const item = { documentName: 'Item', type: 'gear' };
      expect(isItemModifier({ parent: item })).toBe(true);
      expect(isItemModifier({ parent: { documentName: 'Item', type: 'skill' } })).toBe(true);
      expect(isItemModifier({ parent: actor })).toBe(false);
      expect(isItemModifier({ parent: item, flags: { [scope]: { category: 'buff' } } })).toBe(false);
      expect(isItemModifier({ parent: item, flags: { [scope]: { category: 'debuff' } } })).toBe(false);
      expect(isItemModifier({ parent: item, flags: { [scope]: { showInBuffs: true } } })).toBe(false);
    });

    it('hides the requested fields and duration tab without removing form values', () => {
      const groups = Object.fromEntries(['disabled', 'transfer', 'statuses', 'showIcon'].map(name =>
        [name, { hidden: false, classList: { add: vi.fn() } }]));
      const tabs = Array.from({ length: 2 }, () => ({ hidden: false, classList: { add: vi.fn() } }));
      const element = {
        querySelector: selector => {
          const name = selector.match(/name="([^"]+)"/)?.[1];
          return groups[name] && { closest: () => groups[name] };
        },
        querySelectorAll: () => tabs,
      };
      hideItemModifierControls(element);
      for (const group of [...Object.values(groups), ...tabs]) {
        expect(group.hidden).toBe(true);
        expect(group.classList.add).toHaveBeenCalledWith('dcc-modifier-hidden');
      }
    });
  });

  it('offers legal aspects for each individually identified attack, skill, and spell', () => {
    expect(itemTargetOptions(actor.items.contents).map(option => option.value)).toEqual([
      'item-id:A1:to_hit', 'item-id:A1:damage', 'item-id:A2:to_hit', 'item-id:A2:damage',
      'item-id:S1:rank', 'item-id:S1:mana_cost', 'item-id:P1:rank', 'item-id:P1:mana_cost',
    ]);
    expect(itemTargetOptions([{ name: 'unsaved', type: 'attack' }])).toEqual([]);
  });
});

describe('effect editor form behavior', () => {
  const originalPacks = game.packs;
  afterEach(() => {
    vi.unstubAllGlobals();
    game.packs = originalPacks;
  });

  it('renames the native conditions field without changing its label association', async () => {
    const label = { textContent: 'Status Conditions', htmlFor: 'effect-statuses' };
    const english = JSON.parse(readFileSync(new URL('../../lang/en.json', import.meta.url), 'utf8'));
    vi.stubGlobal('game', {
      i18n: { localize: key => key.split('.').reduce((entry, part) => entry?.[part], english) },
    });
    const sheet = new EffectSheet();
    sheet.element = {
      querySelector: selector => selector === '.form-group.statuses > label' ? label : null,
      querySelectorAll: () => [],
    };
    await sheet._onRender({}, {});
    expect(label).toEqual({ textContent: 'Foundry Conditions', htmlFor: 'effect-statuses' });
  });

  const fixture = async ({ parent = actor, typeValue = 'dcc', keyValue = 'strength', editable = true, tab = 'details' } = {}) => {
    const make = tag => ({
      tag, children: [], value: '', hidden: false,
      setAttribute(name, value) { this[name] = value; },
      append(child) { this.children.push(child); },
      replaceChildren(...children) { this.children = children; },
      addEventListener(event, listener) { this[event] = listener; },
      querySelector(selector) { return selector === 'select' ? this.children.find(child => child.tag === 'select') : null; },
      get options() { return this.children; },
    });
    vi.stubGlobal('document', { createElement: make });
    const row = {
      container: null,
      querySelector(selector) {
        if (selector.startsWith('.key input')) return key;
        if (selector.startsWith('.type select')) return type;
        if (selector === '.dcc-item-target') return this.container;
        return null;
      },
    };
    const key = { value: keyValue, parentElement: {
      prepend(input) { row.manual = input; input.closest = () => row; },
      append(container) { row.container = container; },
    }, closest: () => row };
    const type = { value: typeValue, closest: () => row };
    const sheet = new EffectSheet();
    sheet.document = { parent };
    sheet.isEditable = editable;
    sheet.tabGroups = { sheet: tab };
    sheet.changeTab = vi.fn();
    sheet.element = {
      querySelector: () => null,
      querySelectorAll: selector => selector.includes('[data-changes]') ? [row] : [],
    };
    await sheet._onRender({}, {});
    const select = row.container.querySelector('select');
    if (select) select.closest = () => row;
    return { sheet, row, key, type, select, manual: row.manual };
  };

  it('prioritizes a selected target and restores the typed fallback when cleared', async () => {
    const { sheet, key, select, manual } = await fixture();
    expect(select.name).toBeUndefined();
    expect(manual.name).toBeUndefined();
    expect(key.type).toBe('hidden');
    expect(manual.value).toBe('strength');
    select.value = 'item-id:A2:damage';
    const event = { target: select };
    sheet._onChangeForm({}, event);
    expect(key.value).toBe('item-id:A2:damage');
    expect(manual.disabled).toBe(true);
    expect(manual.value).toBe('');
    expect(sheet.coreEvent).toBe(event);
    select.value = '';
    sheet._onChangeForm({}, { target: select });
    expect(key.value).toBe('strength');
    expect(manual.value).toBe('strength');
    manual.value = 'group:skills:rank';
    manual.input();
    expect(key.value).toBe('group:skills:rank');
  });

  it('keeps manually typed and missing targets intact and responds to type switches', async () => {
    const { sheet, row, key, type, select, manual } = await fixture({ keyValue: 'item-id:deleted:rank', typeValue: 'add' });
    expect(row.container.hidden).toBe(true);
    expect(select.value).toBe('');
    type.value = 'dcc';
    sheet._onChangeForm({}, { target: type });
    expect(row.container.hidden).toBe(false);
    expect(key.value).toBe('item-id:deleted:rank');
    expect(manual.value).toBe('item-id:deleted:rank');
    type.value = 'add';
    sheet._onChangeForm({}, { target: type });
    expect(row.container.hidden).toBe(true);
  });

  it('does not enable the chooser on read-only sheets or unowned items', async () => {
    expect((await fixture({ editable: false })).select.disabled).toBe(true);
    const unowned = await fixture({ parent: { documentName: 'Item' } });
    expect(unowned.select.disabled).toBe(true);
    expect(unowned.manual.disabled).toBe(false);
    const empty = await fixture({ parent: { documentName: 'Actor', items: { contents: [] } } });
    expect(empty.select.disabled).toBe(true);
  });

  it('offers owned Skills for DCC Skill and falls back to arbitrary typed names', async () => {
    const gear = { documentName: 'Item', type: 'gear', parent: actor };
    const { sheet, row, key, select, manual } = await fixture({ parent: gear, typeValue: 'skill', keyValue: 'Custom Axe' });
    expect(row.container.hidden).toBe(false);
    expect(select.options.map(option => option.value)).toEqual(['', 'Knives']);
    expect(key.value).toBe('Custom Axe');
    select.value = 'Knives';
    sheet._onChangeForm({}, { target: select });
    expect(key.value).toBe('Knives');
    select.value = '';
    sheet._onChangeForm({}, { target: select });
    expect(key.value).toBe('Custom Axe');
    expect(manual.value).toBe('Custom Axe');
  });

  it('translates an owned Skill target when switching modifier types', async () => {
    const { sheet, key, type, select } = await fixture({ keyValue: 'item-id:S1:rank' });
    expect(select.value).toBe('item-id:S1:rank');
    type.value = 'skill';
    sheet._onChangeForm({}, { target: type });
    expect(select.value).toBe('Knives');
    expect(key.value).toBe('Knives');
    type.value = 'dcc';
    sheet._onChangeForm({}, { target: type });
    expect(select.value).toBe('item-id:S1:rank');
    expect(key.value).toBe('item-id:S1:rank');
  });

  it('preserves a selected target when switching to an incompatible type', async () => {
    const { sheet, key, type, select, manual } = await fixture({ keyValue: 'strength' });
    select.value = 'item-id:A1:damage';
    sheet._onChangeForm({}, { target: select });
    type.value = 'skill';
    sheet._onChangeForm({}, { target: type });
    expect(select.value).toBe('');
    expect(manual.value).toBe('item-id:A1:damage');
    expect(key.value).toBe('item-id:A1:damage');

    select.value = 'Knives';
    sheet._onChangeForm({}, { target: select });
    type.value = 'add';
    sheet._onChangeForm({}, { target: type });
    expect(manual.value).toBe('Knives');
    expect(key.value).toBe('Knives');
  });

  it('switches an item modifier away from the hidden Duration tab', async () => {
    game.packs = new Map();
    const gear = { documentName: 'Item', type: 'gear', parent: actor };
    const { sheet } = await fixture({ parent: gear, tab: 'duration' });
    expect(sheet.changeTab).toHaveBeenCalledWith('details', 'sheet');
  });
});
