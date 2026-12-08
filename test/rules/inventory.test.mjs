import { describe, it, expect } from 'vitest';
import { isItemActive, buildGear, buildAccessories } from '../../module/rules/inventory.mjs';

// Ported from character-sheet/__tests__/inventory.test.js, inputs reshaped to
// { id, name, system: { slot, accessory } } (ADR-0003). Only worn items are active.
// gatherInventoryMods/buildHotlist/reconcileHotlist cases
// are skipped — those functions are not ported (Foundry lists items with
// `onHotlist` directly; modifiers route through rules/modifiers.mjs).

describe('isItemActive (worn slot only)', () => {
  it.each(['head', 'torso', 'arms', 'hands', 'legs', 'feet'])('activates worn slot %s without an Active flag', slot => {
    expect(isItemActive({ system: { slot } })).toBe(true);
    expect(isItemActive({ system: { slot, active: false } })).toBe(true);
  });
  it('never activates packed items, including legacy Active flags', () => {
    for (const active of [undefined, true, false, '1', '0']) {
      expect(isItemActive({ system: { slot: 'pack', active } })).toBe(false);
    }
  });
  it('does not activate missing or invalid slots', () => {
    expect(isItemActive({ system: { active: true } })).toBe(false);
    expect(isItemActive({ system: { slot: 'unknown', active: true } })).toBe(false);
  });
  it('an item with no system at all is inactive, not a throw', () => {
    expect(isItemActive({})).toBe(false);
    expect(isItemActive({ id: 'X', name: 'Mystery' })).toBe(false);
  });
});

describe('buildGear (slot occupancy derived from inventory)', () => {
  it('maps each gear slot to its occupying item', () => {
    const items = [
      { id: 'A', name: 'Helm', system: { slot: 'head' } },
      { id: 'B', name: 'Boots', system: { slot: 'feet' } },
      { id: 'C', name: 'Ration', system: { slot: 'pack' } },
    ];
    const gear = buildGear(items);
    expect(gear.head).toEqual({ id: 'A', name: 'Helm' });
    expect(gear.feet).toEqual({ id: 'B', name: 'Boots' });
    expect(gear.torso).toBe(null);
  });
  it('a deleted item leaves no orphan in its slot (risk 3)', () => {
    const before = [{ id: 'A', name: 'Helm', system: { slot: 'head' } }];
    expect(buildGear(before).head.id).toBe('A');
    const afterDelete = []; // row A removed from inventory
    expect(buildGear(afterDelete).head).toBe(null);
  });
});

describe('buildAccessories (equipped accessories, Max 10)', () => {
  it('lists active accessory items, capped at 10', () => {
    const items = [];
    for (let i = 0; i < 13; i++) {
      items.push({ id: `R${i}`, name: `Ring ${i}`, system: { accessory: '1', slot: 'hands' } });
    }
    items.push({ id: 'X', name: 'Sword', system: { accessory: '0', slot: 'hands', active: '0' } });
    const accessories = buildAccessories(items);
    expect(accessories.length).toBe(10);
    expect(accessories.every((a) => a.id.startsWith('R'))).toBe(true);
  });
  it('excludes inactive accessories and deleted rows', () => {
    const items = [
      { id: 'A', name: 'Amulet', system: { accessory: '1', slot: 'head' } },
      { id: 'B', name: 'Idle Ring', system: { accessory: '1', slot: 'pack', active: true } },
    ];
    expect(buildAccessories(items).map((a) => a.id)).toEqual(['A']);
    expect(buildAccessories([]).length).toBe(0); // all deleted -> empty
  });
  it('includes worn accessories regardless of a legacy Active flag', () => {
    const items = [
      { id: 'A', name: 'Signet Gauntlet', system: { slot: 'hands', active: false, accessory: true } },
    ];
    expect(buildAccessories(items).map((a) => a.id)).toEqual(['A']);
  });
});
