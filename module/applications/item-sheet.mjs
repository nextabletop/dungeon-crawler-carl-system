import { SYSTEM_ID, STATS, CHECK_TYPES, ITEM_SLOTS, GUNNER_SLOTS, APP_CLASSES } from '../config.mjs';
import { itemModels } from '../data/item/_module.mjs';
import { DCC_CHANGE_TYPE, describeChange } from '../effects/dcc-change.mjs';
import { enableViewOnlyControls, isBlankHTML } from './sheet-rows.mjs';
import { attackSource, effectiveAttackRank, itemLinkState } from '../rules/item-links.mjs';
import { legacyUpgradeConversion, needsOriginalUpgradeText } from '../rules/upgrade-tiers.mjs';
import { HTML_TEXT_MAX } from '../rules/card.mjs';

const { HandlebarsApplicationMixin } = foundry.applications.api;

/** Partials shared by the per-type item templates (header, description). */
const ITEM_PARTIALS = ['header', 'description'].map(p => `systems/${SYSTEM_ID}/templates/item/partials/${p}.hbs`);

/**
 * <select> options ({value, label} lang keys) for the item fields that have choices. Arrays, not
 * value -> label records: a record would list integer-like keys ('1'..'4' gunner slots) first.
 */
const OPTION_KEYS = Object.freeze({
  stat: STATS.map(v => ({ value: v, label: `DCC.Stat.${v}` })),
  attackStat: ['', ...STATS].map(v => ({ value: v, label: v ? `DCC.Stat.${v}` : 'DCC.None' })),
  damageStat: ['', ...STATS].map(v => ({ value: v, label: v ? `DCC.Stat.${v}` : 'DCC.None' })),
  checkType: CHECK_TYPES.map(v => ({ value: v, label: `DCC.CheckType.${v}` })),
  opposedStat: ['', ...STATS].map(v => ({ value: v, label: v ? `DCC.Stat.${v}` : 'DCC.None' })),
  slot: ITEM_SLOTS.map(v => ({ value: v, label: `DCC.Slot.${v}` })),
  gunnerSlot: ['', ...GUNNER_SLOTS].map(v => ({ value: v, label: `DCC.Vehicle.GunnerSlot.${v || 'none'}` })),
});

export const upgradeTierRows = system => {
  const source = system._source ?? system;
  const rank = Number.isFinite(system.derived?.rankEffective) ? system.derived.rankEffective : source.rank;
  const tiers = legacyUpgradeConversion(system)?.tiers ?? source.upgradeTiers ?? [];
  return tiers.map((tier, index) => ({
    ...tier, rankDamageDice: tier.rankDamageDice ?? 0, index, unlocked: rank >= tier.rank,
  }));
};

export function refreshUpgradeTierStatuses(actor) {
  for (const app of foundry.applications.instances.values()) {
    if (!(app instanceof DCCItemSheet) || !app.rendered || app.document.parent !== actor
      || !['skill', 'spell'].includes(app.document.type)) continue;
    const tiers = upgradeTierRows(app.document.system);
    for (const status of app.element.querySelectorAll('[data-upgrade-tier-status]')) {
      const tier = tiers[Number(status.dataset.upgradeTierStatus)];
      if (tier) status.textContent = game.i18n.localize(
        tier.unlocked ? 'DCC.ItemSheet.UpgradeUnlocked' : 'DCC.ItemSheet.UpgradeLocked',
      );
    }
  }
}

export function registerUpgradeTierHooks() {
  const pending = new Set();
  const schedule = document => {
    let actor = document;
    while (actor && actor.documentName !== 'Actor') actor = actor.parent;
    if (!actor || pending.has(actor)) return;
    pending.add(actor);
    setTimeout(() => {
      pending.delete(actor);
      refreshUpgradeTierStatuses(actor);
    }, 0);
  };
  Hooks.on('updateActor', schedule);
  for (const type of ['Item', 'ActiveEffect']) {
    for (const action of ['create', 'update', 'delete']) Hooks.on(`${action}${type}`, schedule);
  }
}

/**
 * Item sheet: one part per item type (its fields in DCC boxes; labels, hints and placeholders
 * come from DCC.Item.FIELDS via BaseItemModel.LOCALIZATION_PREFIXES), a shared modifiers list,
 * and Skill/Spell rank upgrades.
 */
export default class DCCItemSheet extends HandlebarsApplicationMixin(foundry.applications.sheets.ItemSheet) {
  static DEFAULT_OPTIONS = {
    classes: ['dcc', 'sheet', 'item'],
    position: { width: 520, height: 640 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      createEffect: DCCItemSheet.#onCreateEffect,
      editEffect: DCCItemSheet.#onEditEffect,
      deleteEffect: DCCItemSheet.#onDeleteEffect,
      linkAttack: DCCItemSheet.#onLinkAttack,
      addSkillUse: DCCItemSheet.#onAddSkillUse,
      deleteSkillUse: DCCItemSheet.#onDeleteSkillUse,
      addUpgradeTier: DCCItemSheet.#onAddUpgradeTier,
      deleteUpgradeTier: DCCItemSheet.#onDeleteUpgradeTier,
    },
  };

  static PARTS = {
    ...Object.fromEntries(Object.keys(itemModels).map(type => [type, {
      template: `systems/${SYSTEM_ID}/templates/item/${type}.hbs`, templates: ITEM_PARTIALS, scrollable: [''],
    }])),
    upgradeTiers: { template: `systems/${SYSTEM_ID}/templates/item/upgrade-tiers.hbs` },
    effects: { template: `systems/${SYSTEM_ID}/templates/item/effects.hbs` },
  };

  /** Render the current item type, shared effects, and Skill/Spell-only Upgrades parts. */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    for (const id of Object.keys(parts)) {
      if ((id !== this.document.type) && (id !== 'effects') && (id !== 'upgradeTiers')) delete parts[id];
    }
    if (!['skill', 'spell'].includes(this.document.type)) {
      delete parts.upgradeTiers;
    }
    return parts;
  }

  /** @inheritDoc */
  async _prepareContext(options) {
    if (options.isFirstRender && this.isEditable && ['skill', 'spell'].includes(this.document.type)) {
      const conversion = legacyUpgradeConversion(this.document.system);
      if (conversion) {
        try {
          await this.document.update({
            'system.upgradeTiers': conversion.tiers,
            'system.upgradeNotes': conversion.notes,
            'system.upgradesConverted': true,
          });
        } catch (error) {
          ui.notifications.error(error, { console: true });
        }
      }
    }
    const context = await super._prepareContext(options);
    const system = this.document.system;
    const systemSource = system._source;
    const systemFields = system.schema.fields;
    // Templates bind systemSource (stored values) so submitOnChange never writes derived/AE-modified values back.
    const selectOptions = Object.fromEntries(Object.entries(OPTION_KEYS).map(([field, options]) => [field,
      options.map(({ value, label }) => ({ value, label: game.i18n.localize(label) }))]));
    const description = systemSource.description ?? '';
    const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(description, {
      relativeTo: this.document, secrets: this.document.isOwner, rollData: this.document.getRollData(),
    });
    const conversion = ['skill', 'spell'].includes(this.document.type) ? legacyUpgradeConversion(system) : null;
    const originalUpgrades = needsOriginalUpgradeText(systemSource.upgrades)
      ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(systemSource.upgrades, {
        relativeTo: this.document, secrets: this.document.isOwner, rollData: this.document.getRollData(),
      }) : '';
    const ownedItems = this.document.parent?.items?.contents ?? [];
    const effects = this.document.effects.contents.map(effect => ({
      id: effect.id,
      name: effect.name,
      img: effect.img,
      disabled: effect.disabled,
      suppressed: effect.isSuppressed,
      changes: effect.system.changes.map(change => describeChange(change, ownedItems)).join(', '),
    }));
    const source = this.document.type === 'attack' ? attackSource(this.document, ownedItems) : null;
    const linkState = this.document.type === 'attack' ? itemLinkState(this.document, ownedItems) : null;
    const skillItems = ownedItems.filter(item => ['skill', 'spell'].includes(item.type));
    const skillOptions = Object.fromEntries([
      ['', game.i18n.localize('DCC.None')],
      ...skillItems.map(item => [item.id, `${item.name} (${game.i18n.localize(CONFIG.Item.typeLabels[item.type] ?? item.type)})`]),
    ]);
    const storedPrimarySkillId = systemSource.primarySkillId ?? '';
    const primarySkillMissing = Boolean(storedPrimarySkillId && !skillItems.some(item => item.id === storedPrimarySkillId));
    const attackLink = this.document.type === 'attack' ? {
      owned: Boolean(this.document.parent),
      sourceId: source?.id ?? '',
      sourceOptions: Object.fromEntries([
        ['', game.i18n.localize('DCC.None')],
        ...ownedItems
          .filter(item => item.id !== this.document.id && item.type !== 'attack')
          .map(item => [item.id, `${item.name} (${game.i18n.localize(CONFIG.Item.typeLabels[item.type] ?? item.type)})`]),
      ]),
      rank: effectiveAttackRank(this.document, ownedItems),
      rankLinked: Boolean(storedPrimarySkillId || ['skill', 'spell'].includes(source?.type)),
      staleIds: linkState.staleIds,
      asymmetricNames: linkState.asymmetric.map(item => item.name),
      primarySkillId: source?.type === 'spell'
        ? source.id
        : (storedPrimarySkillId || (source?.type === 'skill' ? source.id : '')),
      primarySkillMissing: source?.type === 'spell' ? false : primarySkillMissing,
      primarySkillLocked: source?.type === 'spell',
      skillOptions: {
        ...skillOptions,
        ...(primarySkillMissing ? { [storedPrimarySkillId]: game.i18n.format('DCC.ItemSheet.MissingSkillOption', { id: storedPrimarySkillId }) } : {}),
      },
      skillUses: (systemSource.skillUses ?? []).map((use, index) => {
        const missing = Boolean(use.skillId && !skillItems.some(item => item.id === use.skillId));
        return {
          ...use,
          index,
          missing,
          skillOptions: {
            ...skillOptions,
            ...(missing ? { [use.skillId]: game.i18n.format('DCC.ItemSheet.MissingSkillOption', { id: use.skillId }) } : {}),
          },
        };
      }),
    } : null;
    return Object.assign(context, {
      system,
      systemSource,
      systemFields,
      selectOptions,
      showModifierToggle: ['skill', 'spell'].includes(this.document.type),
      showHotlist: this.document.parent?.type !== 'mob',
      showMobToHit: this.document.type === 'attack' && (!this.document.parent || this.document.parent.type === 'mob'),
      showMobToHitBase: !this.document.parent?.system?.mobCrawlerAttacks,
      showDamageStat: this.document.type === 'attack' && (!this.document.parent || this.document.parent.type === 'pc'),
      typeLabel: game.i18n.localize(CONFIG.Item.typeLabels[this.document.type] ?? this.document.type),
      descriptionLabel: game.i18n.localize(
        ['skill', 'spell', 'gear', 'weapon'].includes(this.document.type)
          ? 'DCC.ItemSheet.Notes'
          : (this.document.type === 'attack' ? 'DCC.ItemSheet.NotesEffects' : 'DCC.Item.FIELDS.description.label'),
      ),
      descriptionHTML,
      descriptionEmpty: isBlankHTML(description),
      upgradeTiers: ['skill', 'spell'].includes(this.document.type) ? upgradeTierRows(system) : [],
      upgradeNotes: conversion?.notes ?? systemSource.upgradeNotes ?? '',
      originalUpgrades,
      originalUpgradesTooLong: (systemSource.upgrades?.length ?? 0) > HTML_TEXT_MAX,
      effects,
      attackLink,
      config: CONFIG.DCC,
    });
  }

  /**
   * On a sheet this user can't edit, core has just disabled every form control
   * (DocumentSheetV2#_toggleDisabled); re-enable only the allow-listed
   * [data-view-only] ones (open an effect's sheet), as the actor sheets do.
   * @inheritDoc
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (!this.isEditable) enableViewOnlyControls(this.element);
    const section = this.element.querySelector('.dcc-item-description');
    const label = section?.querySelector('.dcc-bar');
    section?.querySelector('prose-mirror')?.setAttribute('aria-labelledby', label?.id ?? '');
  }

  /**
   * Re-render when the description editor closes. A closed editor shows the
   * enriched HTML it was rendered with; if its text was already stored (another
   * field's submit carries the editor value), its save is a no-op update and
   * nothing else would refresh that stale view.
   * @inheritDoc
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener('close', event => {
      if (event.target.matches?.('.dcc-item-description prose-mirror')) this.render();
    });
  }

  /**
   * Don't re-render the type part while its description editor is open: the
   * replaceWith would disconnect the editor and lose its unsaved text (as on
   * the actor sheets; see DCCActorSheetBase#_configureRenderOptions).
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
   * Save pending ordinary fields before a sheet action. The rich-text editor is
   * excluded so a roll never commits its unsaved buffer.
   */
  async _flushItemForm() {
    if (!this.isEditable) return false;
    try {
      const formData = new foundry.applications.ux.FormDataExtended(this.form);
      delete formData.object['system.description'];
      const submitData = this._prepareSubmitData(null, this.form, formData);
      await this._processSubmitData(null, this.form, submitData);
      return true;
    } catch (err) {
      ui.notifications.error(err, { console: true });
      return false;
    }
  }

  /** The effect whose row holds the clicked control. */
  _effectFromTarget(target) {
    const id = target.closest('[data-effect-id]')?.dataset.effectId;
    return this.document.effects.get(id);
  }

  /** "+ Modifier": a transferred effect with one initial-phase dcc change, then open its config. */
  static async #onCreateEffect() {
    const item = this.document;
    const [effect] = await item.createEmbeddedDocuments('ActiveEffect', [{
      name: game.i18n.localize('DCC.Effect.NewName'),
      img: item.img,
      transfer: true,
      system: { changes: [{ key: 'strength', type: DCC_CHANGE_TYPE, value: '1', phase: 'initial' }] },
    }]);
    effect?.sheet.render(true);
  }

  static async #onEditEffect(event, target) {
    this._effectFromTarget(target)?.sheet.render(true);
  }

  static async #onDeleteEffect(event, target) {
    await this._effectFromTarget(target)?.deleteDialog({ classes: [...APP_CLASSES] });
  }

  /** Link this owned Attack to the source selected in its item sheet. @this {DCCItemSheet} */
  static async #onLinkAttack() {
    if (!(await this._flushItemForm())) return;
    const sourceId = this.element.querySelector('[data-attack-source]')?.value ?? '';
    try {
      await this.document.setAttackSource(sourceId);
      this.render();
    } catch (err) {
      ui.notifications.error(err, { console: true });
    }
  }

  /** Add one alternate Skill Use to this Attack. @this {DCCItemSheet} */
  static async #onAddSkillUse() {
    if (this.document.type !== 'attack' || !(await this._flushItemForm())) return;
    const uses = Array.from(this.document.system?._source?.skillUses ?? this.document.system?.skillUses ?? []);
    await this.document.update({ 'system.skillUses': [...uses, { label: '', skillId: '', stat: '', range: '' }] });
  }

  /** Remove one alternate Skill Use from this Attack. @this {DCCItemSheet} */
  static async #onDeleteSkillUse(_event, target) {
    if (this.document.type !== 'attack' || !(await this._flushItemForm())) return;
    const index = Number(target.dataset.skillUseIndex);
    const uses = Array.from(this.document.system?._source?.skillUses ?? this.document.system?.skillUses ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= uses.length) return;
    await this.document.update({ 'system.skillUses': uses.filter((_use, useIndex) => useIndex !== index) });
  }

  static async #onAddUpgradeTier() {
    if (!['skill', 'spell'].includes(this.document.type) || !(await this._flushItemForm())) return;
    const tiers = Array.from(this.document.system._source.upgradeTiers ?? []);
    const rank = [5, 10, 15].find(value => !tiers.some(tier => tier.rank === value))
      ?? Math.max(...tiers.map(tier => tier.rank), 0) + 5;
    await this.document.update({ 'system.upgradeTiers': [...tiers, { rank, description: '' }] });
  }

  static async #onDeleteUpgradeTier(_event, target) {
    if (!['skill', 'spell'].includes(this.document.type) || !(await this._flushItemForm())) return;
    const index = Number(target.dataset.upgradeTierIndex);
    const tiers = Array.from(this.document.system._source.upgradeTiers ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= tiers.length) return;
    await this.document.update({ 'system.upgradeTiers': tiers.filter((_tier, tierIndex) => tierIndex !== index) });
  }
}
