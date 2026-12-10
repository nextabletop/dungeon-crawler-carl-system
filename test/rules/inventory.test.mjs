import { describe, it, expect } from 'vitest';
import {
  isItemActive, buildGear, buildAccessories, inventorySlots, prepareInventoryCreation, prepareInventoryUpdates,
} from '../../module/rules/inventory.mjs';

// Ported from character-sheet/__tests__/inventory.test.js, inputs reshaped to
// { id, name, system: { slot, accessory } } (ADR-0003). Worn and held items are active.
// gatherInventoryMods/buildHotlist/reconcileHotlist cases
// are skipped — those functions are not ported (Foundry lists items with
// `onHotlist` directly; modifiers route through rules/modifiers.mjs).

describe('isItemActive (worn or held)', () => {
  it.each(['head', 'torso', 'arms', 'hands', 'legs', 'feet', 'held', 'twoHands', 'leftHand', 'rightHand'])('activates slot %s without an Active flag', slot => {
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

describe('Held hand allocation', () => {
  const owned = (id, slot, type = 'gear') => ({ id, type, system: { slot, quantity: 20 } });
  const projected = (items, updates) => {
    const result = new Map(items.map(item => [item.id, item.system.slot]));
    for (const update of prepareInventoryUpdates(updates, items)) {
      result.set(update._id, update['system.slot'] ?? update.system?.slot ?? result.get(update._id));
    }
    return Object.fromEntries(result);
  };

  it('adds Weapons to Right Hand, Left Hand, then Pack without losing entries or changing the sources', () => {
    const source = { type: 'weapon', system: { quantity: 20 } };
    const result = prepareInventoryCreation([source, source, source], []);
    expect(result.map(item => item.system.slot)).toEqual(['rightHand', 'leftHand', 'pack']);
    expect(source.system).toEqual({ quantity: 20 });
  });

  it('uses the remaining hand across Gear and Weapons, and keeps explicit Pack choices', () => {
    const result = prepareInventoryCreation([
      owned('new', 'rightHand', 'weapon'), owned('packed', 'pack', 'weapon'),
    ], [owned('charm', 'rightHand')]);
    expect(result.map(item => item.system.slot)).toEqual(['leftHand', 'pack']);
  });

  it.each(['rightHand', 'leftHand', 'twoHands'])('packs newly added Two-Hands Items when %s is occupied', slot => {
    expect(prepareInventoryCreation([owned('new', 'twoHands', 'weapon')], [owned('old', slot)])[0].system.slot)
      .toBe('pack');
  });

  it('reserves both hands for a newly added Two-Hands Item', () => {
    const result = prepareInventoryCreation([owned('bow', 'twoHands', 'weapon'), { type: 'weapon' }], []);
    expect(result.map(item => item.system.slot)).toEqual(['twoHands', 'pack']);
  });

  it.each([{ 'system.slot': 'rightHand' }, { system: { slot: 'rightHand' } }])('packs only the displaced hand occupant for %j', change => {
    const items = [owned('right', 'rightHand'), owned('left', 'leftHand'), owned('new', 'pack', 'weapon')];
    expect(projected(items, [{ _id: 'new', ...change }]))
      .toEqual({ right: 'pack', left: 'leftHand', new: 'rightHand' });
  });

  it('packs both occupants for Two-Hands and releases both when it is replaced', () => {
    const items = [owned('right', 'rightHand'), owned('left', 'leftHand'), owned('bow', 'pack', 'weapon')];
    expect(projected(items, [{ _id: 'bow', 'system.slot': 'twoHands' }]))
      .toEqual({ right: 'pack', left: 'pack', bow: 'twoHands' });
    expect(projected([owned('bow', 'twoHands', 'weapon'), owned('new', 'pack')], [
      { _id: 'new', 'system.slot': 'leftHand' },
    ])).toEqual({ bow: 'pack', new: 'leftHand' });
  });

  it('preserves simultaneous hand swaps and unrelated update fields', () => {
    const items = [owned('a', 'rightHand'), owned('b', 'leftHand')];
    const updates = [{ _id: 'a', system: { slot: 'leftHand', quantity: 3 } }, { _id: 'b', 'system.slot': 'rightHand' }];
    expect(projected(items, updates)).toEqual({ a: 'leftHand', b: 'rightHand' });
    expect(prepareInventoryUpdates(updates, items)[0].system.quantity).toBe(3);
    expect(items.map(item => item.system.slot)).toEqual(['rightHand', 'leftHand']);
  });

  it('uses the last requested assignment when a batch claims a hand more than once', () => {
    const items = [owned('a', 'pack'), owned('b', 'pack')];
    expect(projected(items, [{ _id: 'a', 'system.slot': 'twoHands' }, { _id: 'b', 'system.slot': 'rightHand' }]))
      .toEqual({ a: 'pack', b: 'rightHand' });
  });

  it('resolves legacy Held entries to distinct free hands and includes them when adding Weapons', () => {
    const items = [owned('a', 'held'), owned('b', 'held', 'weapon')];
    expect(Object.fromEntries(inventorySlots(items))).toEqual({ a: 'rightHand', b: 'leftHand' });
    expect(Object.fromEntries(inventorySlots([...items].reverse()))).toEqual({ a: 'rightHand', b: 'leftHand' });
    expect(prepareInventoryCreation([{ type: 'weapon' }], items)[0].system.slot).toBe('pack');
    expect(projected(items, [{ _id: 'b', 'system.slot': 'twoHands' }]))
      .toEqual({ a: 'pack', b: 'twoHands' });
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
  it('shows a Two-Hands Item in both hand displays while retaining the worn Hands slot', () => {
    const gear = buildGear([
      { id: 'bow', name: 'Bow', system: { slot: 'twoHands' } },
      { id: 'gloves', name: 'Gloves', system: { slot: 'hands' } },
    ]);
    expect(gear.leftHand).toEqual({ id: 'bow', name: 'Bow' });
    expect(gear.rightHand).toEqual(gear.leftHand);
    expect(gear.hands).toEqual({ id: 'gloves', name: 'Gloves' });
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
