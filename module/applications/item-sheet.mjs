import { SYSTEM_ID, STATS, CHECK_TYPES, ITEM_SLOT_OPTIONS, GUNNER_SLOTS, APP_CLASSES, LOOT_BOX_TIERS } from '../config.mjs';
import { itemModels } from '../data/item/_module.mjs';
import { DCC_CHANGE_TYPE, describeChange } from '../effects/dcc-change.mjs';
import { enableViewOnlyControls, isBlankHTML } from './sheet-rows.mjs';
import { attackSkillMissing, attackSource, createGrantedAttack, effectiveAttackRank, grantedAttack, itemLinkState, pendingWeaponSkillName } from '../rules/item-links.mjs';
import { compendiumSkills } from './skill-choices.mjs';
import { legacyUpgradeConversion, needsOriginalUpgradeText, upgradeTierRows } from '../rules/upgrade-tiers.mjs';
import { rewardContentUuids, unlinkedRewardItems, canClaimRewards, isClaimableContent } from '../rules/achievements.mjs';
import { HTML_TEXT_MAX } from '../rules/card.mjs';
import { canOpenLootBox, openLootBox } from '../rules/loot-boxes.mjs';
import { inventorySlots } from '../rules/inventory.mjs';

export { upgradeTierRows } from '../rules/upgrade-tiers.mjs';

const { HandlebarsApplicationMixin } = foundry.applications.api;

/** Partials shared by the per-type item templates. */
const ITEM_PARTIALS = ['header', 'description', 'contents'].map(p => `systems/${SYSTEM_ID}/templates/item/partials/${p}.hbs`);

const canEditContents = sheet => sheet.isEditable
  && (sheet.document.type === 'achievement' || (sheet.document.type === 'lootBox' && game.user.isGM));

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
  slot: ITEM_SLOT_OPTIONS,
  gunnerSlot: ['', ...GUNNER_SLOTS].map(v => ({ value: v, label: `DCC.Vehicle.GunnerSlot.${v || 'none'}` })),
  tier: LOOT_BOX_TIERS.map(value => ({ value, label: `DCC.LootBox.Tier.${value || 'generic'}` })),
  damageEffectMode: ['', 'powerfulStrike', 'smush', 'skullcracker'].map(value => ({
    value, label: `DCC.ItemSheet.DamageEffectMode.${value || 'normal'}`,
  })),
  attackKind: ['', 'melee', 'ranged'].map(value => ({
    value, label: `DCC.ItemSheet.AttackKind.${value || 'automatic'}`,
  })),
});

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
      editGrantedAttack: DCCItemSheet.#onEditGrantedAttack,
      setWeaponSkill: DCCItemSheet.#onSetWeaponSkill,
      addSkillUse: DCCItemSheet.#onAddSkillUse,
      deleteSkillUse: DCCItemSheet.#onDeleteSkillUse,
      addUpgradeTier: DCCItemSheet.#onAddUpgradeTier,
      deleteUpgradeTier: DCCItemSheet.#onDeleteUpgradeTier,
      addRewardContent: DCCItemSheet.#onAddRewardContent,
      deleteRewardContent: DCCItemSheet.#onDeleteRewardContent,
      unlinkRewardContent: DCCItemSheet.#onUnlinkRewardContent,
      claimRewards: DCCItemSheet.#onClaimRewards,
      openLootBox: DCCItemSheet.#onOpenLootBox,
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
    if (['achievement', 'lootBox'].includes(this.document.type)) delete parts.effects;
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
    let systemSource = system._source;
    if (systemSource.slot === 'held') {
      const items = this.document.parent?.items?.contents ?? [this.document];
      systemSource = { ...systemSource, slot: inventorySlots(items).get(this.document.id) };
    }
    const systemFields = system.schema.fields;
    // Templates bind systemSource (stored values) so submitOnChange never writes derived/AE-modified values back.
    const selectOptions = Object.fromEntries(Object.entries(OPTION_KEYS).map(([field, options]) => [field,
      options.map(({ value, label, group }) => ({
        value, label: game.i18n.localize(label), ...(group ? { group: game.i18n.localize(group) } : {}),
      }))]));
    const description = systemSource.description ?? '';
    const descriptionHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(description, {
      relativeTo: this.document, secrets: this.document.isOwner, rollData: this.document.getRollData(),
    });
    const conversion = ['skill', 'spell'].includes(this.document.type) ? legacyUpgradeConversion(system) : null;
    const originalUpgrades = (systemSource.upgradesConverted && systemSource.upgrades)
      || needsOriginalUpgradeText(systemSource.upgrades)
      ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(systemSource.upgrades, {
        relativeTo: this.document, secrets: this.document.isOwner, rollData: this.document.getRollData(),
      }) : '';
    const ownedItems = this.document.parent?.items?.contents ?? [];
    const linkedAttack = ['weapon', 'spell'].includes(this.document.type)
      ? grantedAttack(this.document, ownedItems) : null;
    const sourceAttack = ['weapon', 'spell'].includes(this.document.type) ? {
      owned: Boolean(this.document.parent?.items),
      linked: Boolean(linkedAttack),
    } : null;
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
    if (this.document.type === 'weapon') {
      if (linkedAttack) {
        const primaryId = linkedAttack.system?.primarySkillId ?? '';
        const missing = attackSkillMissing(linkedAttack, ownedItems);
        sourceAttack.skillId = missing && !primaryId ? '__pending__' : primaryId;
        sourceAttack.skillMissing = missing;
        sourceAttack.pendingName = pendingWeaponSkillName(linkedAttack, ownedItems);
        sourceAttack.skillOptions = {
          ...skillOptions,
          ...(missing && primaryId ? { [primaryId]: game.i18n.format('DCC.ItemSheet.MissingSkillOption', { id: primaryId }) } : {}),
          ...(missing && !primaryId ? { __pending__: game.i18n.format('DCC.ItemSheet.PendingWeaponSkill', { skill: sourceAttack.pendingName }) } : {}),
        };
      } else {
        const world = Array.from(game.items?.contents ?? game.items?.values?.() ?? [])
          .filter(item => item.type === 'skill' && item.visible !== false);
        const indexed = await compendiumSkills(game.packs);
        sourceAttack.skillNames = [...new Set([...world.map(item => item.name), ...indexed.map(({ entry }) => entry.name)])]
          .filter(Boolean).sort((a, b) => a.localeCompare(b));
      }
    }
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
      rankLinked: Boolean(storedPrimarySkillId || systemSource.pendingSkillName || ['skill', 'spell'].includes(source?.type)),
      staleIds: linkState.staleIds,
      asymmetricNames: linkState.asymmetric.map(item => item.name),
      primarySkillId: source?.type === 'spell'
        ? source.id
        : (storedPrimarySkillId || (source?.type === 'skill' ? source.id : '')),
      primarySkillMissing: source?.type === 'spell' ? false : attackSkillMissing(this.document, ownedItems),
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
    const contents = ['achievement', 'lootBox'].includes(this.document.type)
      ? await this.#contentsContext(systemSource) : {};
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
      sourceAttack,
      ...contents,
      config: CONFIG.DCC,
    });
  }

  /** Shared Achievement rewards and GM-only Loot Box contents. */
  async #contentsContext(systemSource) {
    const enrich = text => foundry.applications.ux.TextEditor.implementation.enrichHTML(text, {
      relativeTo: this.document, secrets: this.document.isOwner, rollData: this.document.getRollData(),
    });
    const reward = systemSource.reward ?? '';
    const canSeeContents = this.document.type === 'achievement' || game.user.isGM;
    const rewardContents = await Promise.all((canSeeContents ? systemSource.contents ?? [] : []).map(async (entry, index) => ({
      index,
      name: entry.name ?? '',
      uuid: entry.uuid,
      link: entry.uuid ? await enrich(`@UUID[${entry.uuid}]`) : '',
    })));
    return {
      rewardHTML: await enrich(reward),
      rewardEmpty: isBlankHTML(reward),
      rewardContents,
      canSeeContents,
      canEditContents: canEditContents(this),
      canOpenBox: canOpenLootBox(this.document),
      showClaim: canClaimRewards(this.document),
    };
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
    if (canEditContents(this)) {
      new foundry.applications.ux.DragDrop.implementation({
        dropSelector: '.dcc-reward-content',
        callbacks: { drop: this.#onDropRewardContent.bind(this) },
      }).bind(this.element);
    }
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
      if (event.target.matches?.('.dcc-item-description prose-mirror, .dcc-item-rewards prose-mirror')) this.render();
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
      if (this.document.type === 'achievement') delete formData.object['system.reward'];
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

  static async #onEditGrantedAttack() {
    if (!['weapon', 'spell'].includes(this.document.type)) return;
    if (this.isEditable && !(await this._flushItemForm())) return;
    if (this.document.type === 'spell' && !this.document.system.isAttack) return;
    try {
      let attack = grantedAttack(this.document, this.document.parent?.items);
      if (!attack) {
        if (!this.isEditable) throw new Error(game.i18n.localize('DCC.ItemSheet.AttackUnavailable'));
        attack = await createGrantedAttack(this.document);
      }
      await attack.sheet.render({ force: true });
      this.render();
    } catch (error) {
      ui.notifications.error(error, { console: true });
    }
  }

  static async #onSetWeaponSkill() {
    if (this.document.type !== 'weapon' || !this.isEditable) return;
    const selected = this.element.querySelector('[data-weapon-skill]')?.value;
    if (selected === undefined || selected === '__pending__') return;
    if (!(await this._flushItemForm())) return;
    try {
      const items = this.document.parent?.items?.contents ?? [];
      const attack = grantedAttack(this.document, items);
      if (!attack) throw new Error(game.i18n.localize('DCC.ItemSheet.AttackUnavailable'));
      if (selected && !items.some(item => item.id === selected && ['skill', 'spell'].includes(item.type))) {
        throw new Error(game.i18n.localize('DCC.ItemSheet.MissingPrimarySkill'));
      }
      await attack.update({ 'system.primarySkillId': selected, 'system.pendingSkillName': '' });
      this.render();
    } catch (error) {
      ui.notifications.error(error, { console: true });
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

  /** @this {DCCItemSheet} */
  static async #onAddRewardContent() {
    if (!canEditContents(this) || !(await this._flushItemForm())) return;
    const contents = Array.from(this.document.system._source.contents ?? []);
    await this.document.update({ 'system.contents': [...contents, { name: '', uuid: '' }] });
  }

  /** Remove one reward content row. @this {DCCItemSheet} */
  static async #onDeleteRewardContent(_event, target) {
    if (!canEditContents(this) || !(await this._flushItemForm())) return;
    const index = Number(target.dataset.contentIndex);
    const contents = Array.from(this.document.system._source.contents ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= contents.length) return;
    await this.document.update({ 'system.contents': contents.filter((_entry, entryIndex) => entryIndex !== index) });
  }

  /** Keep the reward name when removing its optional Item link. @this {DCCItemSheet} */
  static async #onUnlinkRewardContent(_event, target) {
    if (!canEditContents(this) || !(await this._flushItemForm())) return;
    const index = Number(target.dataset.contentIndex);
    const contents = Array.from(this.document.system._source.contents ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= contents.length) return;
    contents[index] = { ...contents[index], uuid: '' };
    await this.document.update({ 'system.contents': contents });
  }

  /** An Item dropped on a reward content row links it as that row's content. */
  async #onDropRewardContent(event) {
    if (!canEditContents(this)) return;
    const row = event.target?.closest('[data-content-index]');
    if (!row) return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== 'Item' || !data.uuid) return;
    const item = await fromUuid(data.uuid);
    if (!isClaimableContent(item) || item.uuid === this.document.uuid) {
      ui.notifications.warn(game.i18n.localize('DCC.ItemSheet.InvalidContent'));
      return;
    }
    if (!(await this._flushItemForm())) return;
    const index = Number(row.dataset.contentIndex);
    const contents = Array.from(this.document.system._source.contents ?? []);
    if (!Number.isInteger(index) || index < 0 || index >= contents.length) return;
    contents[index] = {
      ...contents[index],
      name: contents[index].name?.trim() ? contents[index].name : item.name,
      uuid: item.uuid,
    };
    await this.document.update({ 'system.contents': contents });
  }

  /** In-flight Claim Rewards (a second click while one runs is dropped). */
  #claiming = false;

  static async #onOpenLootBox() {
    try {
      if (this.document.type !== 'lootBox' || !(await this._flushItemForm())) return;
      await openLootBox(this.document);
    } catch (error) {
      ui.notifications.error(error, { console: true });
    }
  }

  /** Grant named and linked rewards to the owning Crawler, once. @this {DCCItemSheet} */
  static async #onClaimRewards() {
    if (this.#claiming) return;
    this.#claiming = true;
    try {
      await this.#claimRewards();
    } catch (err) {
      ui.notifications.error(err, { console: true });
    } finally {
      this.#claiming = false;
    }
  }

  async #claimRewards() {
    if (this.document.type !== 'achievement' || !(await this._flushItemForm())) return;
    if (!canClaimRewards(this.document) || !this.isEditable) return;
    const actor = this.document.parent;
    const payloads = unlinkedRewardItems(this.document.system._source);
    const missing = [];
    for (const uuid of rewardContentUuids(this.document.system._source)) {
      const item = await fromUuid(uuid);
      if (!isClaimableContent(item)) {
        missing.push(uuid);
        continue;
      }
      payloads.push(game.items.fromCompendium(item, { clearFolder: true, clearOwnership: true }));
    }
    if (missing.length) {
      ui.notifications.warn(game.i18n.format('DCC.ItemSheet.MissingContents', { ids: missing.join(', ') }));
    }
    if (!payloads.length) return;
    await actor.createEmbeddedDocuments('Item', payloads);
    await this.document.update({ 'system.claimed': true });
    ui.notifications.info(game.i18n.format('DCC.ItemSheet.RewardsClaimedNotice', {
      count: payloads.length, name: actor.name,
    }));
  }
}
