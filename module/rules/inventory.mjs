// Inventory/gear derivation. Ported from
// character-sheet/source/sections/_inventory.pug:79-117 (ADR-0003).
// No Foundry globals — see foundry/module/rules/ conventions.
//
// R20's items were flat attribute rows; here an item is
// { id, name, system: { slot, accessory } }. Only worn items are active.
// Hotlist reconciliation (buildHotlist/reconcileHotlist)
// is not ported — Foundry lists items with `onHotlist` directly.

import { GEAR_SLOTS, ACCESSORY_CAP } from '../config.mjs';
import { isActive } from './engine.mjs';

export const isItemActive = item => GEAR_SLOTS.includes(item?.system?.slot);

// Gear-slot occupancy, derived from inventory. Deleted rows simply disappear.
// Only the first item claiming a slot appears on the paper doll.
// Other occupants remain worn even though they are not shown on the doll.
export const buildGear = (items) => GEAR_SLOTS.reduce((gear, slot) => {
  const it = (items || []).find((i) => i.system?.slot === slot);
  gear[slot] = it ? { id: it.id, name: it.name } : null;
  return gear;
}, {});

// Accessories list — active items flagged accessory, capped (Max 10).
export const buildAccessories = (items, cap = ACCESSORY_CAP) => (items || [])
  .filter((i) => isActive(i.system?.accessory) && isItemActive(i))
  .slice(0, cap)
  .map((i) => ({ id: i.id, name: i.name }));
