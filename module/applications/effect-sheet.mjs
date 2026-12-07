import { ITEM_ASPECTS, SYSTEM_ID } from '../config.mjs';
import { DCC_CHANGE_TYPE, SKILL_CHANGE_TYPE } from '../effects/dcc-change.mjs';
import { idOf } from '../rules/items.mjs';

export const effectActor = effect => {
  const parent = effect?.parent;
  if (parent?.documentName === 'Actor') return parent;
  if (parent?.documentName === 'Item' && parent.parent?.documentName === 'Actor') return parent.parent;
  return null;
};

export const itemTargetOptions = items => (items ?? []).flatMap(item =>
  (ITEM_ASPECTS[item.type] ?? []).map(aspect => ({
    value: `item-id:${idOf(item)}:${aspect}`,
    name: item.name,
    id: idOf(item),
    type: item.type,
    aspect,
  }))).filter(option => option.id);

export const isItemModifier = effect => {
  const flags = effect?.flags?.[SYSTEM_ID];
  return effect?.parent?.documentName === 'Item'
    && !flags?.showInBuffs && !['buff', 'debuff'].includes(flags?.category);
};

export function hideItemModifierControls(element) {
  for (const name of ['disabled', 'transfer', 'statuses', 'showIcon']) {
    const group = element.querySelector(`[name="${name}"]`)?.closest('.form-group');
    if (group) {
      group.hidden = true;
      group.classList.add('dcc-modifier-hidden');
    }
  }
  for (const tab of element.querySelectorAll('[data-group="sheet"][data-tab="duration"]')) {
    tab.hidden = true;
    tab.classList.add('dcc-modifier-hidden');
  }
}

const targetEditors = new WeakMap();

function refreshTargetEditor(state, previousType) {
  const { select, key, manual, type, targets, actor, editable } = state;
  const choice = select.value;
  const previous = previousType === SKILL_CHANGE_TYPE
    ? targets.find(target => target.type === 'skill' && target.aspect === 'rank' && target.name === choice)
    : targets.find(target => target.value === choice);
  const enabled = [DCC_CHANGE_TYPE, SKILL_CHANGE_TYPE].includes(type.value);
  const options = type.value === SKILL_CHANGE_TYPE
    ? targets.filter(target => target.type === 'skill' && target.aspect === 'rank')
    : targets;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = game.i18n.localize(options.length ? 'DCC.Effect.ItemTargetChoose' : 'DCC.Effect.ItemTargetEmpty');
  select.replaceChildren(placeholder);
  for (const target of options) {
    const option = document.createElement('option');
    option.value = type.value === SKILL_CHANGE_TYPE ? target.name : target.value;
    option.textContent = game.i18n.format('DCC.Effect.ItemTargetOption', {
      name: target.name, id: target.id, type: game.i18n.localize(`TYPES.Item.${target.type}`),
      aspect: game.i18n.localize(`DCC.Effect.Aspect.${target.aspect}`),
    });
    select.append(option);
  }
  const mapped = previous && options.includes(previous)
    ? (type.value === SKILL_CHANGE_TYPE ? previous.name : previous.value) : '';
  const initial = previousType == null ? key.value : mapped;
  select.value = enabled && options.some(target =>
    (type.value === SKILL_CHANGE_TYPE ? target.name : target.value) === initial) ? initial : '';
  if (previousType == null && !select.value) state.fallback = key.value;
  if (previousType != null && choice && (!enabled || !mapped)) state.fallback = key.value;
  state.container.hidden = !enabled;
  select.disabled = !editable || !actor || !options.length;
  manual.disabled = !editable || Boolean(select.value);
  manual.value = select.value ? '' : state.fallback;
  key.value = select.value || state.fallback;
  state.lastType = type.value;
}

export function prepareTargetEditor(row, actor, editable, targets) {
  const key = row.querySelector('.key input[name$=".key"]');
  const type = row.querySelector('.type select[name$=".type"]');
  if (!key || !type || targetEditors.has(row)) return;
  const container = document.createElement('div');
  container.className = 'dcc-item-target';
  const select = document.createElement('select');
  select.setAttribute('aria-label', game.i18n.localize('DCC.Effect.ItemTargetLabel'));
  select.title = game.i18n.localize('DCC.Effect.ItemTargetLabel');
  container.append(select);
  const manual = document.createElement('input');
  manual.type = 'text';
  manual.className = 'dcc-effect-key';
  manual.setAttribute('aria-label', game.i18n.localize('DCC.Effect.AttributeKey'));
  manual.placeholder = game.i18n.localize('DCC.Effect.AttributeKey');
  key.type = 'hidden';
  key.parentElement.prepend(manual);
  key.parentElement.append(container);
  const state = { container, select, manual, key, type, targets, actor, editable, fallback: '' };
  targetEditors.set(row, state);
  manual.addEventListener('input', () => {
    state.fallback = manual.value;
    if (!select.value || container.hidden) key.value = manual.value;
  });
  refreshTargetEditor(state);
}

/** Core effect editor with an owned-item target chooser for DCC changes. */
export default class DCCActiveEffectConfig extends foundry.applications.sheets.ActiveEffectConfig {
  static DEFAULT_OPTIONS = {
    classes: ['dcc', 'effect'],
  };

  async _onRender(context, options) {
    await super._onRender(context, options);
    if (isItemModifier(this.document)) {
      if (this.tabGroups?.sheet === 'duration') this.changeTab('details', 'sheet');
      hideItemModifierControls(this.element);
    }
    const conditionsLabel = this.element.querySelector('.form-group.statuses > label');
    if (conditionsLabel) conditionsLabel.textContent = game.i18n.localize('DCC.Effect.FoundryConditions');

    const actor = effectActor(this.document);
    const targets = itemTargetOptions(actor?.items?.contents);
    for (const row of this.element.querySelectorAll('.tab.changes [data-changes] > li[data-index]')) {
      prepareTargetEditor(row, actor, this.isEditable, targets);
    }
  }

  _onChangeForm(formConfig, event) {
    const target = event.target;
    const row = target.closest?.('.tab.changes [data-changes] > li[data-index]');
    const state = row && targetEditors.get(row);
    if (state) {
      const { select, key, manual, type } = state;
      if (target === select) {
        manual.disabled = !state.editable || Boolean(select.value);
        manual.value = select.value ? '' : state.fallback;
        key.value = select.value || state.fallback;
      } else if (target === manual && !select.value) {
        state.fallback = manual.value;
        key.value = manual.value;
      } else if (target === type) {
        refreshTargetEditor(state, state.lastType);
      }
    }
    return super._onChangeForm(formConfig, event);
  }
}
