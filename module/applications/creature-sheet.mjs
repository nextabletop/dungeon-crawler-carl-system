import DCCActorSheetBase, { runGuarded } from './actor-sheet-base.mjs';
import { ROLL_ABBR, APP_CLASSES, HEALTH_BAR_SLOT_GUARD } from '../config.mjs';
import { abilityRows, sheetItemLists, buffRows, singleFlight } from './sheet-rows.mjs';
import { postCard } from '../rolls/card.mjs';
import { DCC_CHANGE_TYPE } from '../effects/dcc-change.mjs';
import { crewingOf } from '../rules/crew.mjs';
import { checkFormula } from '../rules/combat.mjs';
import { clampSlots, slotClickTarget, slotView } from '../rules/health.mjs';
import { isPassiveCheck } from '../rules/items.mjs';
import { chooseRollOptions } from './roll-options.mjs';

/**
 * Creature layer (pc + mob): ability cards, the health bar context, and the
 * ability / Evade rolls. Vehicles extend DCCActorSheetBase directly.
 */
export default class DCCCreatureSheet extends DCCActorSheetBase {
  static DEFAULT_OPTIONS = {
    actions: {
      rollAbility: DCCCreatureSheet.#onRollAbility,
      setShieldSlots: DCCCreatureSheet.#onSetShieldSlots,
      rollEvade: DCCCreatureSheet.#onRollEvade,
      rollSkill: DCCCreatureSheet.#onRollSkill,
      castSpell: DCCCreatureSheet.#onCastSpell,
      createSkillOrSpell: DCCCreatureSheet.#onCreateSkillOrSpell,
      toggleEffect: DCCCreatureSheet.#onToggleEffect,
      createBuff: DCCCreatureSheet.#onCreateBuff,
      editEffect: DCCCreatureSheet.#onEditEffect,
      deleteEffect: DCCCreatureSheet.#onDeleteEffect,
      openCrewing: DCCCreatureSheet.#onOpenCrewing,
    },
  };

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const system = this.document.system;
    const source = system._source;
    return Object.assign(context, {
      stats: abilityRows(system, source),
      ...this._healthContext(),
      healthBarMaxOverride: HEALTH_BAR_SLOT_GUARD,
      shield: system.showShield ? {
        slots: slotView(system.shieldBar, system.shieldSlots),
        columns: Math.min(10, system.shieldSlots),
        gradientSize: system.shieldSlots * 100,
        maxSlots: HEALTH_BAR_SLOT_GUARD,
      } : null,
      ...this._prepareItemLists(),
      crewing: this.#crewing(),
    });
  }

  /**
   * The vehicle UUIDs the Crewing line last showed. module/crew-hooks.mjs
   * reads it to re-render this sheet after the actor leaves a crew (the
   * vehicle's new crew no longer names it).
   * @type {string[]}
   */
  crewingUuids = [];

  /**
   * The read-only Crewing line (R20 .dcc-crewing): each world vehicle this
   * user can see whose crew holds this actor, with the role held there.
   */
  #crewing() {
    const vehicles = game.actors.filter(a => (a.type === 'vehicle') && a.visible).map(v => ({
      uuid: v.uuid, name: v.name, kind: v.system.kind, crew: v.system._source.crew,
    }));
    const crewing = crewingOf(vehicles, this.document.uuid);
    this.crewingUuids = crewing.map(c => c.uuid);
    return crewing;
  }

  /**
   * Item and buff lists: canonical `attacks`,
   * `skills`, `spells`, and actor-level `buffs`.
   */
  _prepareItemLists() {
    return {
      ...sheetItemLists(this.document.itemTypes, this.document.system.stats),
      buffs: buffRows(this.document.effects.contents, this.document.items.contents),
    };
  }

  /** The actor or item effect whose `[data-effect-id]` row holds `target`. */
  _effectFromTarget(target) {
    const row = target.closest('[data-effect-id]');
    const id = row?.dataset.effectId;
    if (!id) return undefined;
    return row.dataset.itemId
      ? this.document.items.get(row.dataset.itemId)?.effects.get(id)
      : this.document.effects.get(id);
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static async #onSetShieldSlots(_event, target) {
    if (!this.isEditable || !this.document.system.showShield) return;
    const clicked = Number(target.dataset.slot);
    await runGuarded(async () => {
      if (!(await this._flushForm())) return;
      if (!this.isEditable || !this.document.system.showShield) return;
      const { shieldBar, shieldSlots } = this.document.system;
      if (!Number.isInteger(clicked) || clicked < 1 || clicked > shieldSlots) return;
      const current = clampSlots(shieldBar, shieldSlots);
      await this.document.update({ 'system.shieldBar': slotClickTarget(clicked, current) });
    });
  }

  #createSkillOrSpell = singleFlight(() => runGuarded(async () => {
    if (!this.isEditable) return;
    const type = await foundry.applications.api.DialogV2.wait({
      window: { title: game.i18n.localize('DCC.Items.AddSkillOrSpell') },
      content: `<p>${foundry.utils.escapeHTML(game.i18n.localize('DCC.Items.ChooseSkillOrSpell'))}</p>`,
      buttons: [
        { action: 'skill', label: game.i18n.localize('TYPES.Item.skill') },
        { action: 'spell', label: game.i18n.localize('TYPES.Item.spell') },
        { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
      ],
      classes: [...APP_CLASSES],
      rejectClose: false,
      modal: true,
    });
    if (type === null || type === 'cancel') return;
    if (type !== 'skill' && type !== 'spell') throw new Error(`Unexpected skill or spell item type: ${type}`);
    await this._createOwnedItem(type);
  }));

  /** @this {DCCCreatureSheet} */
  static async #onCreateSkillOrSpell() {
    await this.#createSkillOrSpell();
  }

  // Every action that reads actor or item data saves pending input first
  // (_flushForm: a Base just typed, then inline item edits), so it reads what
  // was just set; an invalid form aborts it. Targets (item, stat) are read
  // before the flush, whose re-render replaces the DOM.

  /**
   * Ability check: 1d20 + @<abbr> (the stat mod, from DCCActor#getRollData).
   * @this {DCCCreatureSheet}
   * @param {PointerEvent} event
   * @param {HTMLElement} target - carries data-stat
   */
  static async #onRollAbility(event, target) {
    const key = target.dataset.stat;
    const abbr = ROLL_ABBR[key];
    if (!abbr || !(await this._flushForm())) return;
    if (!Number.isFinite(this.document.system.stats?.[key]?.modifier)) return;
    const checkOptions = await chooseRollOptions(event, this);
    if (checkOptions === null) return;
    await postCard(this.document, {
      name: game.i18n.localize(`DCC.Stat.${key}`),
      tag: game.i18n.localize('DCC.Roll.Ability'),
    }, { roll: `1d20 + @${abbr}` }, ...(checkOptions === undefined ? [] : [{ checkOptions }]));
  }

  /**
   * Reactive Evade roll: 1d20 plus the derived Evade bonus and modifier dice.
   * @this {DCCCreatureSheet}
   */
  static async #onRollEvade(event) {
    if (!(await this._flushForm())) return;
    const { evade, evadeDice } = this.document.system;
    if (!Number.isFinite(evade)) return;
    const checkOptions = await chooseRollOptions(event, this);
    if (checkOptions === null) return;
    await postCard(this.document, {
      name: game.i18n.localize('DCC.Defense.Evade'),
      tag: game.i18n.localize('DCC.Roll.Defense'),
    }, { roll: `${checkFormula(evade)}${evadeDice ?? ''}` }, ...(checkOptions === undefined ? [] : [{ checkOptions }]));
  }

  /** Skill check (a spell casts). @this {DCCCreatureSheet} */
  static async #onRollSkill(event, target) {
    const item = this._itemFromTarget(target);
    if (!item || !(await this._flushForm())) return;
    const checkOptions = isPassiveCheck(item.system) ? undefined : await chooseRollOptions(event, this);
    if (checkOptions === null) return;
    await this.document.rollSkill(item, ...(checkOptions === undefined ? [] : [{ checkOptions }]));
  }

  /** Cast a spell. @this {DCCCreatureSheet} */
  static async #onCastSpell(event, target) {
    const item = this._itemFromTarget(target);
    if (!item || !(await this._flushForm())) return;
    const checkOptions = isPassiveCheck(item.system) ? undefined : await chooseRollOptions(event, this);
    if (checkOptions === null) return;
    await this.document.castSpell(item, ...(checkOptions === undefined ? [] : [{ checkOptions }]));
  }

  /** Enable / disable an actor-level buff. @this {DCCCreatureSheet} */
  static async #onToggleEffect(_event, target) {
    const effect = this._effectFromTarget(target);
    if (effect) await effect.update({ disabled: !effect.disabled });
  }

  /**
   * "+ Buff": an actor-level effect with one initial-phase dcc change, then open its config.
   * @this {DCCCreatureSheet}
   */
  static async #onCreateBuff() {
    if (!this.isEditable) return;
    const [effect] = await this.document.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.localize('DCC.Buff.NewName'),
      img: 'icons/svg/upgrade.svg',
      system: { changes: [{ key: 'strength', type: DCC_CHANGE_TYPE, value: '1', phase: 'initial' }] },
    }]);
    effect?.sheet.render(true);
  }

  /** Open a vehicle from the Crewing line. @this {DCCCreatureSheet} */
  static #onOpenCrewing(_event, target) {
    foundry.utils.fromUuidSync(target.dataset.uuid)?.sheet?.render(true);
  }

  /** @this {DCCCreatureSheet} */
  static async #onEditEffect(_event, target) {
    this._effectFromTarget(target)?.sheet.render(true);
  }

  /** @this {DCCCreatureSheet} */
  static async #onDeleteEffect(_event, target) {
    if (!this.isEditable) return;
    await this._effectFromTarget(target)?.deleteDialog({ classes: [...APP_CLASSES] });
  }
}
