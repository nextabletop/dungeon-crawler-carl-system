import { itemModels } from '../data/item/_module.mjs';
import { SYSTEM_ID, APP_CLASSES, DEFAULT_ITEM_ICONS, GEAR_SLOTS } from '../config.mjs';
import DCCSheetConfig from './sheet-config.mjs';
import { slotClickTarget, slotView, isDying } from '../rules/health.mjs';
import { inlineFieldValue, inlineEditTarget, isBlankHTML, richTextFieldNames, enableViewOnlyControls, singleFlight } from './sheet-rows.mjs';
import { skillPotionBonus, useSkillPotion } from '../rules/skill-potion.mjs';
import { choosePotionSkill } from './skill-potion.mjs';
import { ACCESSORY_CHOICES, ARMOR_QUALITIES, ARMOR_RESISTANCES, ARMOR_SKILLS, dropConfigurableGear } from '../rules/configurable-gear.mjs';
import { syncGearSkills } from '../rules/gear-skills.mjs';
import { attackSource } from '../rules/item-links.mjs';
import { isPassiveCheck } from '../rules/items.mjs';
import { chooseRollOptions } from './roll-options.mjs';

const { HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Partials shared by several actor sheets. Preloaded once at init (index.mjs)
 * and also listed in the `templates` of each PARTS entry that uses them.
 */
/** Template path from a repo-relative `templates/...` path (shared by every actor sheet). */
export const templatePath = p => `systems/${SYSTEM_ID}/templates/${p}`;

export const ACTOR_PARTIALS = Object.freeze({
  healthBar: templatePath('actor/partials/health-bar.hbs'),
  creatureHealth: templatePath('actor/partials/creature-health.hbs'),
  shieldBar: templatePath('actor/partials/shield-bar.hbs'),
  defenses: templatePath('actor/partials/defenses.hbs'),
  itemRow: templatePath('actor/partials/item-row.hbs'),
  unresolved: templatePath('actor/partials/unresolved.hbs'),
  attackList: templatePath('actor/partials/attack-list.hbs'),
  vehicleWeaponList: templatePath('actor/partials/vehicle-weapon-list.hbs'),
  skillList: templatePath('actor/partials/skill-list.hbs'),
  buffList: templatePath('actor/partials/buff-list.hbs'),
  richFields: templatePath('actor/partials/rich-fields.hbs'),
  crewing: templatePath('actor/partials/crewing.hbs'),
});

/**
 * Run a sheet action, surfacing any failure (e.g. a rejected update) as an error
 * notification instead of an unhandled rejection.
 * @param {() => Promise<unknown>|unknown} fn
 * @returns {Promise<void>}
 */
export const runGuarded = async (fn) => {
  try {
    await fn();
  } catch (err) {
    ui.notifications.error(err, { console: true });
  }
};

/**
 * A modal Yes / No confirm (DialogV2.confirm). Resolves true only on Yes; closing it is a No.
 * `html` is inserted as TRUSTED HTML inside a <p>: the caller must escape any data in it
 * (foundry.utils.escapeHTML), e.g. actor names.
 * @param {string} titleKey - i18n key for the window title
 * @param {string} html - the (already localized and escaped) message
 * @returns {Promise<boolean>}
 */
export const confirmYesNo = async (titleKey, html) => (await foundry.applications.api.DialogV2.confirm({
  window: { title: game.i18n.localize(titleKey) },
  content: `<p>${html}</p>`,
  classes: [...APP_CLASSES],
  rejectClose: false,
  modal: true,
})) === true;

const HEALING_POTION_QUALITIES = ['standard', 'good', 'gold', 'supreme'];

/** Shared ApplicationV2 actor sheet for all DCC actor types. */
export default class DCCActorSheetBase extends HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheet) {
  static DEFAULT_OPTIONS = {
    classes: ['dcc', 'sheet', 'actor'],
    position: { width: 720, height: 800 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      configureSheet: DCCActorSheetBase.#onConfigureSheet,
      setSlots: DCCActorSheetBase.#onSetSlots,
      createItem: DCCActorSheetBase.#onCreateItem,
      editItem: DCCActorSheetBase.#onEditItem,
      deleteItem: DCCActorSheetBase.#onDeleteItem,
      rollAttack: DCCActorSheetBase.#onRollAttack,
      useSkillPotion: DCCActorSheetBase.#onUseSkillPotion,
      toggleRowDetails: DCCActorSheetBase.#onToggleRowDetails,
    },
  };

  /**
   * Rich-text parts: part id -> the HTMLFields it edits, in display order
   * (`{key, label, wide?}`; `wide` spans both grid columns). Such a part gets
   * `context.richFields` (see #richTextFields) for partials/rich-fields.hbs.
   * @type {Record<string, {key:string, label:string, wide?:boolean}[]>}
   */
  static RICH_TEXT_PARTS = {};

  /** Item types this sheet's actor may own (default: every item type). Subclasses narrow it. */
  static ALLOWED_ITEM_TYPES = Object.keys(itemModels).filter(type => !['race', 'class', 'achievement', 'lootBox'].includes(type));

  /** In-flight inline item updates (each settles without rejecting); see _settleInlineEdits. */
  #inlineEdits = new Set();
  #openRowDetails = new Set();

  /**
   * Reject dropped items whose type this actor cannot own, then defer to core
   * (which creates the item). Same-actor sorts and non-owner drops go straight
   * to core, which sorts or no-ops them.
   * @param {DragEvent} event
   * @param {Item} item
   * @returns {Promise<Item|null>}
   */
  async _onDropItem(event, item) {
    const sameActor = !!item?.parent && (item.parent.uuid === this.actor.uuid);
    if (sameActor || !this.actor.isOwner) return super._onDropItem(event, item);
    if (!this.constructor.ALLOWED_ITEM_TYPES.includes(item?.type)) {
      ui.notifications.warn(game.i18n.format('DCC.Drop.Rejected', {
        type: game.i18n.localize(`TYPES.Item.${item?.type}`),
        actorType: game.i18n.localize(`TYPES.Actor.${this.document.type}`),
      }));
      return null;
    }
    if (item.type === 'gear' && item.getFlag(SYSTEM_ID, 'configurableGear')) {
      if (!this.isEditable) return null;
      try {
        return await dropConfigurableGear(this.actor, item, {
          canEdit: () => this.isEditable,
          packs: game.packs,
          choose: async kind => {
            const escape = foundry.utils.escapeHTML;
            const slots = GEAR_SLOTS.map(slot =>
              `<option value="${slot}">${escape(game.i18n.localize(`DCC.Slot.${slot}`))}</option>`).join('');
            const choices = ACCESSORY_CHOICES.map((pair, index) =>
              `<option value="${index}">${escape(game.i18n.localize(`DCC.Stat.${pair.stat}`))} / ${escape(pair.skill)}</option>`).join('');
            const qualities = ARMOR_QUALITIES.map(quality =>
              `<option value="${quality}">${escape(game.i18n.localize(`DCC.QualityArmor.${quality}`))}</option>`).join('');
            const result = await foundry.applications.api.DialogV2.wait({
              window: { title: game.i18n.localize('DCC.ConfigurableGear.Title') },
              content: `<p>${escape(game.i18n.localize('DCC.ConfigurableGear.Replace'))}</p>
                <div class="form-group"><label for="dcc-gear-slot">${escape(game.i18n.localize('DCC.Inventory.Slot'))}</label>
                  <select id="dcc-gear-slot" name="slot"><option value="" selected disabled>—</option>${slots}</select></div>
                ${kind === 'accessory' ? `<div class="form-group"><label for="dcc-gear-bonus">${escape(game.i18n.localize('DCC.ConfigurableGear.Bonus'))}</label>
                  <select id="dcc-gear-bonus" name="bonus"><option value="" selected disabled>—</option>${choices}</select></div>` : ''}
                ${kind === 'qualityArmor' ? `<div class="form-group"><label for="dcc-gear-quality">${escape(game.i18n.localize('DCC.QualityArmor.Quality'))}</label>
                  <select id="dcc-gear-quality" name="quality"><option value="" selected disabled>—</option>${qualities}</select></div>` : ''}`,
              buttons: [
                { action: 'apply', label: game.i18n.localize('DCC.ConfigurableGear.Equip'),
                  callback: (_event, button) => ({
                    slot: button.form.elements.namedItem('slot').value,
                    choice: kind === 'accessory' ? button.form.elements.namedItem('bonus').value : '',
                    quality: kind === 'qualityArmor' ? button.form.elements.namedItem('quality').value : '',
                  }) },
                { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
              ],
              classes: [...APP_CLASSES], rejectClose: false, modal: true,
            });
            if (result == null || result === 'cancel') return null;
            const selection = { slot: result.slot, choice: /^\d+$/.test(result.choice) ? Number(result.choice) : -1, quality: result.quality };
            if (kind !== 'qualityArmor' || !['gold', 'platinum'].includes(result.quality)) return selection;
            const gold = result.quality === 'gold';
            const values = gold ? ARMOR_RESISTANCES : ARMOR_SKILLS;
            const label = game.i18n.localize(gold ? 'DCC.QualityArmor.ChooseResistance' : 'DCC.QualityArmor.ChooseSkill');
            const bonus = await foundry.applications.api.DialogV2.wait({
              window: { title: label },
              content: `<div class="form-group"><label for="dcc-armor-choice">${escape(label)}</label>
                <select id="dcc-armor-choice" name="choice"><option value="" selected disabled>—</option>
                  ${values.map(value => `<option value="${escape(value)}">${escape(value)}</option>`).join('')}</select></div>`,
              buttons: [
                { action: 'apply', label: game.i18n.localize('DCC.ConfigurableGear.Equip'),
                  callback: (_event, button) => button.form.elements.namedItem('choice').value },
                { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
              ],
              classes: [...APP_CLASSES], rejectClose: false, modal: true,
            });
            if (bonus == null || bonus === 'cancel') return null;
            return { ...selection, ...(gold ? { resistance: bonus } : { skill: bonus }) };
          },
        });
      } catch (error) {
        ui.notifications.error(error, { console: true });
        return null;
      }
    }
    if (item.type === 'gear' && !item.parent
      && item.getFlag(SYSTEM_ID, 'skillPotion')?.rankBonus == null
      && item.getFlag(SYSTEM_ID, 'skillPotion')) {
      if (!this.isEditable) return null;
      const result = await foundry.applications.api.DialogV2.wait({
        window: { title: game.i18n.localize('DCC.SkillPotion.BonusTitle') },
        content: `<div class="form-group"><label for="dcc-potion-bonus">${foundry.utils.escapeHTML(game.i18n.localize('DCC.SkillPotion.Bonus'))}</label>
          <input id="dcc-potion-bonus" name="bonus" type="number" min="1" step="1" value="1"></div>`,
        buttons: [
          { action: 'apply', label: game.i18n.localize('DCC.SkillPotion.Continue'),
            callback: (_event, button) => ({ bonus: Number(button.form.elements.namedItem('bonus').value) }) },
          { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
        ],
        classes: [...APP_CLASSES], rejectClose: false, modal: true,
      });
      if (result == null || result === 'cancel') return null;
      if (!Number.isSafeInteger(result.bonus) || result.bonus < 1) {
        ui.notifications.error(game.i18n.localize('DCC.SkillPotion.InvalidBonus'));
        return null;
      }
      if (!this.isEditable || !this.actor.isOwner) return null;
      const keepId = !this.actor.items.has(item.id);
      const data = item.inCompendium ? game.items.fromCompendium(item, { clearFolder: true, keepId }) : item.toObject();
      data.name = game.i18n.format('DCC.SkillPotion.Name', { bonus: result.bonus });
      data.flags ??= {};
      data.flags[SYSTEM_ID] ??= {};
      data.flags[SYSTEM_ID].skillPotion = { rankBonus: result.bonus };
      return (await Item.implementation.create(data, { parent: this.actor, keepId })) ?? null;
    }
    if (item.type === 'gear' && !item.parent
      && item.getFlag(SYSTEM_ID, 'starterSetSourceId') === 'standard-gear:healing-potion'
      && !item.getFlag(SYSTEM_ID, 'healingPotionQuality')) {
      if (!this.isEditable) return null;
      const quality = await foundry.applications.api.DialogV2.wait({
        window: { title: game.i18n.localize('DCC.HealingPotion.ChoiceTitle') },
        content: `<p>${foundry.utils.escapeHTML(game.i18n.localize('DCC.HealingPotion.ChoicePrompt'))}</p>`,
        buttons: [
          ...HEALING_POTION_QUALITIES.map(action => ({
            action, label: game.i18n.localize(`DCC.HealingPotion.${action}.Label`),
          })),
          { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
        ],
        classes: [...APP_CLASSES],
        rejectClose: false,
        modal: true,
      });
      if (quality == null || quality === 'cancel') return null;
      if (!HEALING_POTION_QUALITIES.includes(quality)) {
        ui.notifications.error(game.i18n.localize('DCC.HealingPotion.InvalidChoice'));
        return null;
      }
      if (!this.isEditable || !this.actor.isOwner) return null;
      const keepId = !this.actor.items.has(item.id);
      const data = item.inCompendium ? game.items.fromCompendium(item, { clearFolder: true, keepId }) : item.toObject();
      data.name = game.i18n.localize(`DCC.HealingPotion.${quality}.Name`);
      data.system.description = `<p>${foundry.utils.escapeHTML(game.i18n.localize(`DCC.HealingPotion.${quality}.Description`))}</p>`;
      data.flags ??= {};
      data.flags[SYSTEM_ID] ??= {};
      data.flags[SYSTEM_ID].healingPotionQuality = quality;
      return (await Item.implementation.create(data, { parent: this.actor, keepId })) ?? null;
    }
    return super._onDropItem(event, item);
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return Object.assign(context, {
      system: this.document.system,
      systemSource: this.document.system._source,
      config: CONFIG.DCC,
      items: this.document.itemTypes,
    });
  }

  /**
   * Health bar context for partials/health-bar.hbs: the slot view (displayed
   * healthBar vs the actor's slot count), the Con Mod each slot shows, and dying.
   */
  _healthContext() {
    const system = this.document.system;
    return {
      health: {
        slots: slotView(system.healthBarDisplay, system.healthBarSlots),
        columns: Math.min(10, system.healthBarSlots),
        gradientSize: system.healthBarSlots * 100,
        constitutionModifier: system.healthConstitutionModifier,
        dying: isDying(system.healthBarDisplay),
      },
    };
  }

  /**
   * Save the form and wait for the update, so an action that reads the actor
   * right after sees what was just typed: leaving a field by clicking a button
   * fires its submitOnChange update without awaiting it. That blur update may
   * still be in flight, so this can send a second (harmless, same-value)
   * update. Rich-text fields are left out, so an open editor's unsaved text is
   * never committed by a button click. Validates like a normal submit; on an
   * invalid value it shows the error and returns false (the caller aborts).
   * Pending inline item edits are awaited first (see _settleInlineEdits).
   * @returns {Promise<boolean>} true when the action may proceed
   * @protected
   */
  async _flushForm() {
    await this._settleInlineEdits();
    if (!this.isEditable) return true;
    try {
      const formData = new foundry.applications.ux.FormDataExtended(this.form);
      for (const name of richTextFieldNames(this.constructor.RICH_TEXT_PARTS)) delete formData.object[name];
      const submitData = this._prepareSubmitData(null, this.form, formData);
      await this._processSubmitData(null, this.form, submitData);
      return true;
    } catch (err) {
      ui.notifications.error(err, { console: true });
      return false;
    }
  }

  /**
   * Tab wiring: a part whose id matches a tab in the (single) TABS group gets
   * that tab as `context.tab`, so TABS is the one source of truth for which
   * parts are tabs. The render context is shared across parts, so every other
   * part gets `tab` cleared rather than inheriting the previous part's.
   * @inheritDoc
   */
  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    context.tab = context.tabs?.[partId];
    const richDefs = this.constructor.RICH_TEXT_PARTS[partId];
    context.richFields = richDefs ? await this.#richTextFields(richDefs) : undefined;
    return context;
  }

  /**
   * Each rich-text field with its DataField (for {{formInput}}, which names the
   * toggled <prose-mirror> `system.<key>`), the stored source value, and the
   * enriched HTML shown while the editor is closed. Saving an editor fires a
   * bubbling `change` on the form, so it rides the normal submitOnChange.
   */
  async #richTextFields(defs) {
    const actor = this.document;
    const fields = actor.system.schema.fields;
    const source = actor.system._source;
    const rollData = actor.getRollData();
    const { enrichHTML } = foundry.applications.ux.TextEditor.implementation;
    return Promise.all(defs.map(async ({ key, label, wide }) => {
      const value = source[key] ?? '';
      const enriched = await enrichHTML(value, { relativeTo: actor, secrets: actor.isOwner, rollData });
      return { key, label, wide, field: fields[key], value, enriched, empty: isBlankHTML(value) };
    }));
  }

  /**
   * Don't re-render a part while one of its rich-text editors is open: the
   * part's replaceWith would disconnect the editor, and its unsaved text would
   * be lost (a disconnected editor's save never reaches the form). Any actor
   * update (a health click, another user's edit) re-renders the sheet, so this
   * matters. The next render after the editor closes (its save submits)
   * refreshes the part.
   * @inheritDoc
   */
  _configureRenderOptions(options) {
    super._configureRenderOptions(options);
    if (options.isFirstRender || !options.parts) return;
    const editing = Object.entries(this.parts ?? {})
      .filter(([, el]) => el?.querySelector?.('prose-mirror.active'))
      .map(([id]) => id);
    if (editing.length) options.parts = options.parts.filter(id => !editing.includes(id));
  }

  /**
   * Re-render when a rich-text editor closes. A closed editor shows the
   * enriched HTML it was rendered with; if its text was already stored (another
   * field's submit carries the editor value), its save is a no-op update and
   * nothing else would refresh that stale view.
   * @inheritDoc
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener('close', event => {
      if (event.target.matches?.('.dcc-bio prose-mirror')) this.render();
    });
    if (this.isEditable && this.actor.isOwner) await runGuarded(() => syncGearSkills(this.actor));
  }

  /**
   * Name each rich-text editor by its label span (the field wrapper is not a <label>).
   * @inheritDoc
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    for (const button of this.element.querySelectorAll('[data-action="toggleRowDetails"]')) {
      if (this.#openRowDetails.has(button.dataset.detailsKey)) this.#setRowDetails(button, true);
    }
    // On a sheet this user can't edit, core just disabled every form control
    // (DocumentSheetV2#_onRender -> _toggleDisabled). Re-enable only the
    // allow-listed [data-view-only] ones, never anything that writes
    // (isViewOnlyControl).
    if (!this.isEditable) enableViewOnlyControls(this.element);
    // .dcc-bio is the rich-field wrapper class from templates/actor/partials/rich-fields.hbs.
    for (const editor of this.element.querySelectorAll('.dcc-bio prose-mirror')) {
      const label = editor.closest('.dcc-bio-f')?.querySelector('.dcc-bio-lab');
      if (label?.id) editor.setAttribute('aria-labelledby', label.id);
    }
  }

  #setRowDetails(button, open) {
    const details = button.closest('.dcc-irow').querySelector('.dcc-row-details');
    details.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('i')?.classList.toggle('fa-caret-down', open);
    button.querySelector('i')?.classList.toggle('fa-caret-right', !open);
  }

  static #onToggleRowDetails(_event, button) {
    const key = button.dataset.detailsKey;
    const open = button.getAttribute('aria-expanded') !== 'true';
    if (open) this.#openRowDetails.add(key);
    else this.#openRowDetails.delete(key);
    this.#setRowDetails(button, open);
  }

  /**
   * Inline item edits. A control inside a `[data-item-id]` row that carries
   * `data-field` (e.g. "system.rank") edits that owned item directly and is
   * NOT part of the actor form: it has no `name`, so FormDataExtended skips it,
   * and returning here without calling super means no actor submit fires.
   * Every other control falls through to the normal submitOnChange.
   * @inheritDoc
   */
  _onChangeForm(formConfig, event) {
    const control = event.target;
    const edit = inlineEditTarget(control);
    const item = edit ? this.document.items.get(edit.itemId) : null;
    if (!item) return super._onChangeForm(formConfig, event);
    if (!this.isEditable) return;
    const value = inlineFieldValue(control);
    // Blank / non-numeric number: restore the rendered value, write nothing.
    if (value === undefined) return DCCActorSheetBase.#restoreControl(control);
    const pending = item.update({ [edit.field]: value }).then((updated) => {
      if (!updated) DCCActorSheetBase.#restoreControl(control);
    }).catch((err) => {
      DCCActorSheetBase.#restoreControl(control);
      ui.notifications.error(err, { console: true });
    });
    this.#inlineEdits.add(pending);
    pending.finally(() => this.#inlineEdits.delete(pending));
  }

  /**
   * Wait for in-flight inline item edits. An inline edit is not awaited (it
   * fires on change), and the item only changes once the server replies, so
   * a roll button clicked straight after (e.g. a vehicle weapon's Gunner or
   * Skill just edited: the text input's change fires on blur, before the
   * click) would otherwise read the old value.
   *
   * Risk: an update that never settles (a stalled socket) stalls the roll
   * with it. Deliberately no timeout: rolling on a stale value is the bug
   * this prevents, and a stalled socket breaks every other write too.
   * @returns {Promise<void>}
   * @protected
   */
  async _settleInlineEdits() {
    if (this.#inlineEdits.size) await Promise.all([...this.#inlineEdits]);
  }

  /** Put an inline control back to its rendered value. */
  static #restoreControl(control) {
    if (control.type === 'checkbox') control.checked = control.defaultChecked;
    else if (control.tagName === 'SELECT') {
      for (const opt of control.options) opt.selected = opt.defaultSelected;
    } else control.value = control.defaultValue;
  }

  /**
   * Core sorts against every `[data-item-id]` sibling in the drop list; the
   * Attacks list mixes weapons and attack spells, so restrict the target and
   * siblings to the dragged item's type. Otherwise the same as core
   * (ActorSheetV2#_onSortItem).
   * @override
   */
  _onSortItem(event, item) {
    const items = this.actor.items;
    const source = items.get(item.id);
    const dropTarget = event.target.closest('[data-item-id]');
    const target = dropTarget ? items.get(dropTarget.dataset.itemId) : null;
    if (!source || !target || (source.id === target.id) || (target.type !== source.type)) return;
    const siblings = [];
    for (const element of dropTarget.parentElement.children) {
      const sibling = items.get(element.dataset.itemId);
      if (sibling && (sibling.id !== source.id) && (sibling.type === source.type)) siblings.push(sibling);
    }
    const updateData = foundry.utils.performIntegerSort(source, { target, siblings })
      .map(({ target: t, update }) => ({ ...update, _id: t._id }));
    return this.actor.updateEmbeddedDocuments('Item', updateData);
  }

  /** The owned item whose `[data-item-id]` row holds `target`. */
  _itemFromTarget(target) {
    const id = target.closest('[data-item-id]')?.dataset.itemId;
    return id ? this.document.items.get(id) : undefined;
  }

  #useSkillPotion = singleFlight(item => runGuarded(async () => {
    if (!this.isEditable || !(await this._flushForm())) return;
    let selection;
    const skill = await useSkillPotion(this.document, item, {
      packs: game.packs,
      choose: async (actor, packs) => {
        selection = await choosePotionSkill(actor, packs);
        return this.isEditable ? selection : null;
      },
    });
    if (skill && selection?.kind === 'custom') skill.sheet.render(true);
  }));

  async _useSkillPotion(item) {
    if (skillPotionBonus(item) === undefined) throw new Error('This item is not a Skill Potion.');
    await this.#useSkillPotion(item);
  }

  static async #onUseSkillPotion(_event, target) {
    const item = this._itemFromTarget(target);
    if (item) await this._useSkillPotion(item);
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  /**
   * Header "Configure Sheet": core's dialog plus the actor's sheet settings
   * (DCCSheetConfig), positioned as core positions its own.
   * @this {DCCActorSheetBase}
   * @param {PointerEvent} event
   */
  static #onConfigureSheet(event) {
    event.stopPropagation();
    if (event.detail > 1) return;
    const width = DCCSheetConfig.DEFAULT_OPTIONS.position.width;
    this.renderChild(new DCCSheetConfig({
      document: this.document,
      position: { top: this.position.top + 40, left: this.position.left + ((this.position.width - width) / 2) },
    }));
  }

  /**
   * Health bar slot click (see slotClickTarget).
   * @this {DCCActorSheetBase}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target - carries data-slot (1-based)
   */
  static async #onSetSlots(_event, target) {
    const actor = this.document;
    await actor.setSlots(slotClickTarget(target.dataset.slot, actor.currentSlots));
  }

  /**
   * Create an owned item of `data-type` (one this actor may own) and open its sheet.
   * @this {DCCActorSheetBase}
   */
  static async #onCreateItem(_event, target) {
    await this._createOwnedItem(target.dataset.type);
  }

  /**
   * Create an allowed owned Item and open its sheet.
   * @param {string} type
   * @protected
   */
  async _createOwnedItem(type) {
    if (!this.isEditable) return;
    if (!this.constructor.ALLOWED_ITEM_TYPES.includes(type)) return;
    const typeLabel = game.i18n.localize(`TYPES.Item.${type}`);
    const itemData = {
      type,
      name: game.i18n.format('DCC.Items.New', { type: typeLabel }),
    };
    if (DEFAULT_ITEM_ICONS[type]) itemData.img = DEFAULT_ITEM_ICONS[type];
    const [item] = await this.document.createEmbeddedDocuments('Item', [{
      ...itemData,
    }]);
    item?.sheet.render(true);
  }

  /**
   * Attack roll; `data-roll` is 'toHit' or 'damage'. Saves pending input
   * first (_flushForm: form fields, then inline item edits), so the roll reads
   * what was just set; an invalid form aborts it (the item and roll kind are
   * read before the flush: a re-render replaces the DOM).
   * @this {DCCActorSheetBase}
   */
  static async #onRollAttack(event, target) {
    const item = this._itemFromTarget(target);
    if (!item) return;
    const which = target.dataset.roll === 'damage' ? 'damage' : 'toHit';
    const useIndex = target.dataset.skillUseIndex;
    if (!(await this._flushForm())) return;
    const source = useIndex === undefined ? attackSource(item, this.document.items) : null;
    const rollable = which === 'toHit' && this.document.type !== 'vehicle'
      && !(this.document.type === 'mob' && !this.document.system.mobCrawlerAttacks)
      && !(source?.type === 'spell' && isPassiveCheck(source.system));
    const checkOptions = rollable ? await chooseRollOptions(event, this) : undefined;
    if (checkOptions === null) return;
    await this.document.rollAttack(item, which, {
      ...(useIndex === undefined ? {} : { skillUseIndex: Number(useIndex) }),
      ...(checkOptions === undefined ? {} : { checkOptions }),
    });
  }

  /** Open an owned item's sheet. @this {DCCActorSheetBase} */
  static async #onEditItem(_event, target) {
    this._itemFromTarget(target)?.sheet.render(true);
  }

  /** Delete an owned item (core confirm dialog). @this {DCCActorSheetBase} */
  static async #onDeleteItem(_event, target) {
    if (!this.isEditable) return;
    await this._itemFromTarget(target)?.deleteDialog({ classes: [...APP_CLASSES] });
  }
}
