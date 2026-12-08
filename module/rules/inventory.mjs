// Inventory/gear derivation. Ported from
// character-sheet/source/sections/_inventory.pug:79-117 (ADR-0003).
// No Foundry globals — see foundry/module/rules/ conventions.
//
// R20's items were flat attribute rows; here an item is
// { id, name, system: { slot, accessory } }. Worn and held items are active.
// Hotlist reconciliation (buildHotlist/reconcileHotlist)
// is not ported — Foundry lists items with `onHotlist` directly.

import { GEAR_SLOTS, HAND_SLOTS, HELD_SLOTS, ACCESSORY_CAP } from '../config.mjs';
import { isActive } from './engine.mjs';

const isInventoryItem = item => ['gear', 'weapon'].includes(item.type);
const itemId = item => item.id ?? item._id;
const heldHands = slot => slot === 'twoHands' ? HAND_SLOTS : HAND_SLOTS.filter(hand => hand === slot);
const isHeldSlot = slot => slot === 'held' || HELD_SLOTS.includes(slot);

function availableHeldSlot(requested, slots) {
  const occupied = new Set([...slots].flatMap(heldHands));
  if (requested === 'twoHands') return occupied.size ? 'pack' : 'twoHands';
  const preferred = requested === 'leftHand' ? ['leftHand', 'rightHand'] : HAND_SLOTS;
  return preferred.find(hand => !occupied.has(hand)) ?? 'pack';
}

/** Give legacy generic Held entries distinct hands without changing their stored data. */
export function inventorySlots(items) {
  const slots = new Map(items.map(item => [itemId(item), item.system?.slot]));
  const legacy = items.filter(item => item.system?.slot === 'held')
    .sort((a, b) => ((a.sort ?? 0) - (b.sort ?? 0)) || String(itemId(a)).localeCompare(String(itemId(b))));
  for (const item of legacy) {
    slots.set(itemId(item), availableHeldSlot('held', slots.values()));
  }
  return slots;
}

/** Newly added held Items use free hands, then Pack; they never displace existing Items. */
export function prepareInventoryCreation(data, items) {
  const slots = [...inventorySlots(items).values()];
  return data.map(source => {
    if (!isInventoryItem(source)) return source;
    const requested = source.system?.slot ?? (source.type === 'weapon' ? 'rightHand' : 'pack');
    if (!isHeldSlot(requested)) return source;
    const slot = availableHeldSlot(requested, slots);
    slots.push(slot);
    return { ...source, system: { ...source.system, slot } };
  });
}

/** Resolve hand replacements in the same update batch, including swaps and Two-Hands. */
export function prepareInventoryUpdates(updates, items) {
  const byId = new Map(items.map(item => [itemId(item), item]));
  const slotUpdates = updates.filter(update => isInventoryItem(byId.get(update._id) ?? {})
    && (update['system.slot'] !== undefined || update.system?.slot !== undefined));
  if (!slotUpdates.length) return updates;
  const slots = inventorySlots(items);
  for (const update of slotUpdates) slots.set(update._id, 'pack');
  for (const update of slotUpdates) {
    let slot = update['system.slot'] ?? update.system.slot;
    if (slot === 'held') {
      slot = availableHeldSlot(slot, slots.values());
      if (slot === 'pack') slot = 'rightHand';
    }
    const hands = heldHands(slot);
    if (hands.length) {
      for (const [id, occupied] of slots) {
        if (heldHands(occupied).some(hand => hands.includes(hand))) slots.set(id, 'pack');
      }
    }
    slots.set(update._id, slot);
  }
  const result = updates.map(update => ({ ...update }));
  for (const item of items) {
    const id = itemId(item), slot = slots.get(id);
    const index = result.findIndex(update => update._id === id);
    if (slot === item.system?.slot && !slotUpdates.some(update => update._id === id)) continue;
    const update = index === -1 ? { _id: id } : result[index];
    const resolved = {
      ...update,
      ...(update.system ? { system: { ...update.system, slot } } : {}),
      'system.slot': slot,
    };
    if (index === -1) result.push(resolved);
    else result[index] = resolved;
  }
  return result;
}

export const isItemActive = item => isHeldSlot(item?.system?.slot) || GEAR_SLOTS.includes(item?.system?.slot);

// Gear-slot occupancy, derived from inventory. Deleted rows simply disappear.
// Only the first item claiming a slot appears on the paper doll.
// Other occupants remain worn even though they are not shown on the doll.
export const buildGear = (items = []) => {
  items ??= [];
  const slots = inventorySlots(items);
  return [...GEAR_SLOTS, ...HAND_SLOTS].reduce((gear, slot) => {
    const it = items.find(item => slots.get(itemId(item)) === slot
      || (HAND_SLOTS.includes(slot) && slots.get(itemId(item)) === 'twoHands'));
    gear[slot] = it ? { id: it.id, name: it.name } : null;
    return gear;
  }, {});
};

// Accessories list — active items flagged accessory, capped (Max 10).
export const buildAccessories = (items, cap = ACCESSORY_CAP) => (items || [])
  .filter((i) => isActive(i.system?.accessory) && isItemActive(i))
  .slice(0, cap)
  .map((i) => ({ id: i.id, name: i.name }));
