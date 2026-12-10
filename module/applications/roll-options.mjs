import { APP_CLASSES } from '../config.mjs';

const openDialogs = new WeakSet();

/** Normal clicks remain quick rolls; Shift-click opens a cancellable options dialog. */
export async function chooseRollOptions(event, owner) {
  if (!event?.shiftKey) return undefined;
  if (owner && openDialogs.has(owner)) return null;
  if (owner) openDialogs.add(owner);
  try {
    return await promptOptions();
  } finally {
    if (owner) openDialogs.delete(owner);
  }
}

async function promptOptions() {
  const t = key => game.i18n.localize(`DCC.RollOptions.${key}`);
  const escape = foundry.utils.escapeHTML;
  let draft = { mode: 'normal', modifier: '0', difficulty: '' };
  while (true) {
    const option = (value, label) => `<option value="${value}"${draft.mode === value ? ' selected' : ''}>${escape(t(label))}</option>`;
    const result = await foundry.applications.api.DialogV2.wait({
      window: { title: t('Title') },
      content: `<div class="form-group"><label for="dcc-roll-mode">${escape(t('Mode'))}</label>
        <select id="dcc-roll-mode" name="mode">${option('normal', 'Normal')}${option('adv', 'Advantage')}${option('dis', 'Disadvantage')}</select></div>
        <div class="form-group"><label for="dcc-roll-modifier">${escape(t('Modifier'))}</label>
        <input id="dcc-roll-modifier" name="modifier" type="number" step="1" value="${escape(draft.modifier)}"></div>
        <div class="form-group"><label for="dcc-roll-difficulty">${escape(t('Difficulty'))}</label>
        <input id="dcc-roll-difficulty" name="difficulty" type="number" step="1" value="${escape(draft.difficulty)}"></div>`,
      buttons: [
        { action: 'roll', label: t('Roll'), default: true, callback: (_event, button) => {
          const elements = button.form.elements;
          const modifier = elements.namedItem('modifier');
          const difficulty = elements.namedItem('difficulty');
          return {
            mode: elements.namedItem('mode').value,
            modifier: modifier.value,
            difficulty: difficulty.value,
            badInput: modifier.validity?.badInput || difficulty.validity?.badInput,
          };
        } },
        { action: 'cancel', label: game.i18n.localize('COMMON.Cancel'), type: 'button' },
      ],
      classes: [...APP_CLASSES], rejectClose: false, modal: true,
    });
    if (result === null || result === 'cancel') return null;
    draft = result;
    const modifier = result.modifier.trim() === '' ? 0 : Number(result.modifier);
    const difficulty = result.difficulty.trim() === '' ? null : Number(result.difficulty);
    if (!result.badInput && ['normal', 'adv', 'dis'].includes(result.mode) && Number.isSafeInteger(modifier)
      && (difficulty === null || Number.isSafeInteger(difficulty))) {
      return { mode: result.mode, modifier, difficulty };
    }
    ui.notifications.warn(t('Invalid'));
  }
}
