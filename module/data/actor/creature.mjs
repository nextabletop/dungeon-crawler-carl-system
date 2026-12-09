import { STATS, ROLL_ABBR, HEALTH_BAR_SLOT_GUARD } from '../../config.mjs';
import { deriveCreature } from '../../rules/derive.mjs';
import { clampSlots } from '../../rules/health.mjs';
import { int, str, bool, html, pool } from '../_fields.mjs';
import { resetModifiers, ownedItems, engineItems, assignItemDerived, assignHealth, rewriteHealthPointsEdit, rewriteHealthBarSlotCount } from './_derive-wiring.mjs';

const DERIVED_ITEM_TYPES = new Set(['attack', 'skill', 'spell']);

/**
 * Shared model for creatures (pc + mob).
 *
 * Derived (instance-only, never in source) after prepareDerivedData:
 * - `stats[s].enhancement`, `stats[s].modifier` — enhanced value and stat modifier
 * - `healthBarSlots` — health-bar slot count; `healthBarDisplay` — stored
 *   `healthBar` clamped to [0, healthBarSlots] for display. The stored
 *   `healthBar` itself is left untouched.
 * - `healthPoints.value`, `healthPoints.max` — healthBar x selected Stat Mod
 * - `healthConstitutionModifier` — the selected Health Bar modifier (hit points per slot)
 * - `evade`, `evadeBonus`, `evadeDice`, `evadeBuffLabel`, `evadeRollLabel`, and
 *   `damageResistance`, `move`, `step` with their bonuses (the stored bases are `armor`,
 *   `moveBase`, `stepBase`; movement bonuses include percentage effects)
 * - `mobEvade`, `mobSurprise`, `mobMove` — Mob combat totals
 * - `unresolvedModifiers` — modifiers the engine could not apply
 * - `item.system.derived` on every owned item
 */
export default class CreatureModel extends foundry.abstract.TypeDataModel {
  /**
   * Engine mode for deriveCreature ('pc' | 'mob'). No default: every concrete
   * subclass must define it; prepareDerivedData throws otherwise.
   * @type {'pc'|'mob'|undefined}
   */
  static creatureType;

  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      level: int(1),
      floor: int(1),
      stats: new fields.SchemaField(Object.fromEntries(
        STATS.map(s => [s, new fields.SchemaField({ base: int(1) })]),
      )),
      healthBar: int(10, { min: 0 }),
      healthBarEdit: bool(false),
      healthBarSlotsCustom: new fields.NumberField({ required: true, nullable: true, integer: true, min: 1, max: HEALTH_BAR_SLOT_GUARD, initial: null }),
      healthStat: str('constitution', { choices: STATS }),
      showShield: bool(false),
      shieldEdit: bool(false),
      shieldSlots: int(2, { min: 1, max: HEALTH_BAR_SLOT_GUARD }),
      shieldSlotHealth: int(1, { min: 1 }),
      shieldBar: int(0, { min: 0, max: HEALTH_BAR_SLOT_GUARD }),
      healthPoints: pool(),
      armor: int(0),
      moveBase: int(20),
      stepBase: int(10),
      size: str('M'),
      showRangeInChat: bool(true),
      showNotesInChat: bool(false),
      notes: html(),
    };
  }

  prepareBaseData() {
    super.prepareBaseData();
    resetModifiers(this);
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    const type = this.constructor.creatureType;
    if (!type) throw new Error(`${this.constructor.name} must define static creatureType ('pc' | 'mob')`);
    const items = ownedItems(this);
    const d = deriveCreature({
      type,
      level: this.level,
      floor: this.floor,
      healthBar: this.healthBar,
      healthBarSlotsCustom: this.healthBarSlotsCustom,
      healthStat: this.healthStat,
      armor: this.armor,
      moveBase: this.moveBase,
      stepBase: this.stepBase,
      surpriseBase: this.surprise,
      mobEvadeBase: this.mobEvadeBase,
      mobCrawlerAttacks: this.mobCrawlerAttacks,
      stats: this.stats,
      manaStat: this.manaStat,
      modifiers: this._modifiers ?? [],
      items: engineItems(items, DERIVED_ITEM_TYPES),
    });

    assignHealth(this, d);
    for (const s of STATS) {
      this.stats[s].enhancement = d.stats[s].enhancement;
      this.stats[s].modifier = d.stats[s].modifier;
    }
    this.healthConstitutionModifier = d.healthModifier;
    this.evade = d.evade;
    this.damageResistance = d.damageResistance;
    this.move = d.move;
    this.step = d.step;
    this.moveBonus = d.moveBonus;
    this.stepBonus = d.stepBonus;
    this.evadeBonus = d.evadeBonus;
    this.evadeDice = d.evadeDice;
    this.evadeBuffLabel = d.evadeBuffLabel;
    this.evadeRollLabel = d.evadeRollLabel;
    this.damageResistanceBonus = d.damageResistanceBonus;
    this.mobEvade = d.mobEvade;
    this.mobSurprise = d.mobSurprise;
    this.mobMove = d.mobMove;
    this._applyDerived(d);

    assignItemDerived(items, d.items);
  }

  /**
   * Route `system.healthPoints.value` edits to `system.healthBar` slots (see rewriteHealthPointsEdit).
   * @override
   */
  async _preUpdate(changes, options, user) {
    const explicitHealthBar = Object.hasOwn(changes.system ?? {}, 'healthBar');
    rewriteHealthPointsEdit(this, changes);
    rewriteHealthBarSlotCount(this, changes, this.constructor.creatureType, explicitHealthBar);
    const system = changes.system;
    if (system && ('shieldSlots' in system || 'shieldBar' in system)) {
      const current = system.shieldBar ?? this.shieldBar;
      const next = clampSlots(current, system.shieldSlots ?? this.shieldSlots);
      if (next !== current) system.shieldBar = next;
    }
    return super._preUpdate(changes, options, user);
  }

  /** Subclass hook for type-specific derived values. */
  _applyDerived(_d) {}

  /** Short roll-data keys: `@str`..`@cha` (stat modifiers), `@level`, `@floor`. */
  rollShortcuts() {
    return {
      ...Object.fromEntries(STATS.map(s => [ROLL_ABBR[s], this.stats[s].modifier])),
      level: this.level,
      floor: this.floor,
    };
  }
}
