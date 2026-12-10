import { APP_CLASSES, STATS } from '../config.mjs';
import { checkTypeLabel, checkTypeOf, isPassiveCheck, normName } from '../rules/items.mjs';

const values = collection => Array.from(collection?.contents ?? collection?.values() ?? []);

/** Skills in visible Item compendiums, with the requested index fields. */
export async function compendiumSkills(packs, fields = []) {
  const itemPacks = values(packs).filter(pack => pack.documentName === 'Item' && pack.visible !== false);
  const indexes = await Promise.all(itemPacks.map(pack => pack.getIndex({ fields: ['type', ...fields] })));
  return itemPacks.flatMap((pack, index) => values(indexes[index])
    .filter(entry => entry.type === 'skill')
    .map(entry => ({ entry, pack })));
}

/** Select an unowned active Skill without adding it to the actor. */
export async function chooseUntrainedSkill(actor, packs, worldItems) {
  const owned = new Set(values(actor.items).filter(item => item.type === 'skill').map(item => normName(item.name)));
  const available = item => item.type === 'skill' && !isPassiveCheck(item.system) && !owned.has(normName(item.name));
  const world = values(worldItems).filter(item => item.visible !== false && available(item))
    .map(item => ({ item, label: game.i18n.format('DCC.Untrained.WorldSkill', { name: item.name }), world: true, id: item.id }));
  const indexed = await compendiumSkills(packs, ['system.checkType', 'system.stat', 'system.opposedStat']);
  const candidates = [
    ...world,
    ...indexed.filter(({ entry }) => available(entry)).map(({ entry, pack }) => ({
      item: entry, label: `${entry.name} (${pack.title})`, pack, id: entry._id,
    })),
  ];
  const unique = new Map();
  for (const choice of candidates) {
    const system = choice.item.system ?? {};
    const type = checkTypeOf(system.checkType);
    const opposed = type === 'opposed' && STATS.includes(system.opposedStat) ? system.opposedStat : '';
    const key = JSON.stringify([normName(choice.item.name), system.stat, type, opposed]);
    if (!unique.has(key)) unique.set(key, choice);
  }
  const choices = [...unique.values()];
  const nameCounts = new Map();
  for (const { item } of choices) {
    const name = normName(item.name);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  for (const choice of choices) {
    if (nameCounts.get(normName(choice.item.name)) < 2) continue;
    const system = choice.item.system ?? {};
    const stat = STATS.includes(system.stat) ? game.i18n.localize(`DCC.StatAbbr.${system.stat}`) : system.stat;
    const check = checkTypeLabel(system.checkType, system.opposedStat, key => game.i18n.localize(key));
    choice.label += ` (${[stat, check].filter(Boolean).join(', ')})`;
  }
  choices.sort((a, b) => a.label.localeCompare(b.label));
  if (!choices.length) throw new Error(game.i18n.localize('DCC.Untrained.NoSkills'));

  const escape = foundry.utils.escapeHTML;
  const selected = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.localize('DCC.Untrained.Title') },
    content: `<p>${escape(game.i18n.localize('DCC.Untrained.Description'))}</p>
      <div class="form-group"><label for="dcc-untrained-skill">${escape(game.i18n.localize('DCC.Untrained.Skill'))}</label>
      <select id="dcc-untrained-skill" name="skill">
        <option value="" selected disabled>—</option>
        ${choices.map((choice, index) => `<option value="${index}">${escape(choice.label)}</option>`).join('')}
      </select></div>`,
    buttons: [
      { action: 'roll', label: game.i18n.localize('DCC.Items.Roll'),
        callback: (_event, button) => button.form.elements.namedItem('skill').value },
      { action: 'cancel', label: game.i18n.localize('DCC.Inventory.Cancel') },
    ],
    classes: [...APP_CLASSES], rejectClose: false, modal: true,
  });
  if (selected == null || selected === 'cancel') return null;
  if (!/^\d+$/.test(selected) || !choices[Number(selected)]) {
    throw new Error(game.i18n.localize('DCC.Untrained.SelectSkill'));
  }
  const choice = choices[Number(selected)];
  if (choice.pack?.visible === false) throw new Error(game.i18n.localize('DCC.Untrained.Unavailable'));
  const item = choice.world ? worldItems.get(choice.id) : await choice.pack.getDocument(choice.id);
  if (!item || item.visible === false) throw new Error(game.i18n.localize('DCC.Untrained.Unavailable'));
  return item;
}
