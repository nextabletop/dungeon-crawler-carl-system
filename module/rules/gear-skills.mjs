import { SYSTEM_ID } from '../config.mjs';
import { isItemActive } from './inventory.mjs';
import { normName } from './items.mjs';
import { parseTarget } from './modifiers.mjs';
import { resolveRaceSkills } from './race.mjs';
import { SKILL_CHANGE_TYPE } from '../effects/dcc-change.mjs';

export const GEAR_SKILL_PACK = 'dungeon-crawler-carl-core-rulebook.skills';
export const gearSkillTarget = (name, pack, sourceId, skillId) =>
  `gear-skill:${[name, pack, sourceId, skillId].map(encodeURIComponent).join(':')}`;
const contents = collection => Array.from(collection?.contents ?? collection?.values?.() ?? []);
const queues = new WeakMap();
const skipSync = { dccSkipGearSkillSync: true };
const flag = (item, key) => item.flags?.[SYSTEM_ID]?.[key];

export const isTemporaryGearSkill = item => item?.type === 'skill' && flag(item, 'temporaryGearSkill') === true;

const bonusEffects = gear => contents(gear.effects).filter(effect => flag(effect, 'configurableGearBonus'));

async function findNamedSkill(name, packs) {
  const matches = item => item.type === 'skill' && normName(item.name) === normName(name);
  const world = contents(game.items).filter(item => item.visible !== false && matches(item));
  if (world.length > 1) {
    ui.notifications.warn(game.i18n.format('DCC.Effect.SkillSourceAmbiguous', { name }));
    return null;
  }
  if (world.length) return world[0];
  const itemPacks = contents(packs).filter(pack => pack.documentName === 'Item' && pack.visible !== false);
  const indexes = await Promise.all(itemPacks.map(pack => pack.getIndex({ fields: ['type'] })));
  const candidates = itemPacks.flatMap((pack, index) =>
    contents(indexes[index]).filter(matches).map(entry => ({ pack, entry })));
  if (!candidates.length) return null;
  const core = candidates.filter(candidate => candidate.pack.collection === GEAR_SKILL_PACK);
  const preferred = core.length ? core : candidates;
  if (preferred.length > 1) {
    ui.notifications.warn(game.i18n.format('DCC.Effect.SkillSourceAmbiguous', { name }));
    return null;
  }
  const { pack, entry } = preferred[0];
  const source = await pack.getDocument(entry.id ?? entry._id);
  if (!source || source.visible === false || !matches(source)) throw new Error(`Unable to load ${name} from ${pack.collection}.`);
  return source;
}

function legacyGrant(gear, items) {
  for (const effect of bonusEffects(gear)) {
    for (const change of effect.system?.changes ?? []) {
      const target = parseTarget(change.key);
      if (target?.kind !== 'itemId' || target.aspect !== 'rank') continue;
      const skill = items.find(item => item.id === target.id && item.type === 'skill');
      if (skill) return { name: skill.name, pack: GEAR_SKILL_PACK, skillId: skill.id };
    }
  }
  return null;
}

async function rebindGear(actor, gear, grant, skillId) {
  const oldSkillId = grant.skillId;
  if (oldSkillId === skillId) return;
  const changes = [];
  for (const effect of bonusEffects(gear)) {
    const data = effect.toObject();
    const before = data.system.changes;
    const after = before.map(change => {
      const target = parseTarget(change.key);
      if (target?.kind !== 'itemId' || target.aspect !== 'rank' || target.id !== oldSkillId) return change;
      return { ...change, key: `item-id:${skillId}:rank` };
    });
    if (after.some((change, index) => change.key !== before[index].key)) changes.push({ id: effect.id, before, after });
  }
  if (!changes.length) throw new Error(`The Skill bonus on ${gear.name} no longer matches its grant.`);
  try {
    const updated = await gear.updateEmbeddedDocuments('ActiveEffect',
      changes.map(change => ({ _id: change.id, 'system.changes': change.after })), skipSync);
    if (updated.length !== changes.length) throw new Error(`Could not update the Skill bonus on ${gear.name}.`);
    const rebound = await actor.updateEmbeddedDocuments('Item', [{
      _id: gear.id, [`flags.${SYSTEM_ID}.gearSkillGrant.skillId`]: skillId,
    }], skipSync);
    if (rebound.length !== 1) throw new Error(`Could not update the Skill grant on ${gear.name}.`);
  } catch (error) {
    try {
      const currentGear = actor.items.get(gear.id);
      if (!currentGear) throw new Error(`Gear ${gear.name} disappeared during rollback.`);
      const currentId = flag(currentGear, 'gearSkillGrant')?.skillId;
      if (currentId === skillId) {
        const restored = await actor.updateEmbeddedDocuments('Item', [{
          _id: gear.id, [`flags.${SYSTEM_ID}.gearSkillGrant.skillId`]: oldSkillId,
        }], skipSync);
        if (restored.length !== 1) throw new Error(`Could not restore the Skill grant on ${gear.name}.`);
      } else if (currentId !== oldSkillId) {
        throw new Error(`The Skill grant on ${gear.name} changed during rollback.`);
      }
      const restores = [];
      for (const change of changes) {
        const effect = contents(currentGear.effects).find(item => item.id === change.id);
        if (!effect) throw new Error(`A Skill bonus on ${gear.name} disappeared during rollback.`);
        const current = JSON.stringify(effect.toObject().system.changes);
        if (current === JSON.stringify(change.after)) restores.push({ _id: change.id, 'system.changes': change.before });
        else if (current !== JSON.stringify(change.before)) throw new Error(`A Skill bonus on ${gear.name} changed during rollback.`);
      }
      if (restores.length) {
        const restored = await currentGear.updateEmbeddedDocuments('ActiveEffect', restores, skipSync);
        if (restored.length !== restores.length) throw new Error(`Could not restore the Skill bonus on ${gear.name}.`);
      }
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], `Skill grant update failed and rollback was incomplete for ${gear.name}.`);
    }
    throw error;
  }
}

async function reconcileGearSkills(actor, packs) {
  const items = contents(actor.items);
  const gear = items.filter(item => item.type === 'gear');
  const grants = [];
  const updates = [];
  for (const item of gear) {
    let grant = flag(item, 'gearSkillGrant');
    if (!grant && flag(item, 'configurableGearApplication')) {
      grant = legacyGrant(item, items);
      if (grant) updates.push({ _id: item.id, [`flags.${SYSTEM_ID}.gearSkillGrant`]: grant });
    }
    if (!grant) continue;
    if (!grant.name?.trim() || !grant.pack || !grant.skillId) throw new Error(`Invalid Skill grant on ${item.name}.`);
    const matchingEffects = bonusEffects(item).filter(effect => (effect.system?.changes ?? []).some(change => {
      const target = parseTarget(change.key);
      return change.type === 'dcc' && (!change.phase || change.phase === 'initial') && target?.kind === 'itemId'
        && target.aspect === 'rank' && target.id === grant.skillId;
    }));
    if (!matchingEffects.length) continue;
    grants.push({ item, grant, active: isItemActive(item)
      && matchingEffects.some(effect => effect.transfer !== false && !effect.disabled && !effect.isSuppressed), rebind: true });
  }
  for (const item of gear) {
    for (const effect of contents(item.effects)) {
      for (const change of effect.system?.changes ?? []) {
        if (change.phase && change.phase !== 'initial') continue;
        const active = isItemActive(item) && effect.transfer && !effect.disabled && !effect.isSuppressed;
        const name = String(change.key ?? '').trim();
        if (change.type === SKILL_CHANGE_TYPE && !name && active) {
          throw new Error(`Enter a Skill name for the modifier on ${item.name}.`);
        }
        const grant = change.type === SKILL_CHANGE_TYPE && name
          ? { kind: 'typedSkill', name }
          : change.type === 'dcc' && parseTarget(change.key);
        if (!['gearSkill', 'typedSkill'].includes(grant?.kind)) continue;
        grants.push({
          item, effect, key: change.key, grant,
          active,
          rebind: false,
        });
      }
    }
  }
  const originalSnapshots = flag(actor, 'gearSkillSnapshots') ?? [];
  let snapshots = originalSnapshots.filter(snapshot =>
    grants.some(({ grant }) => normName(grant.name) === normName(snapshot.name)));
  for (const skill of items.filter(item => item.type === 'skill')) {
    const application = flag(skill, 'configurableGearApplication');
    const legacy = application && grants.some(({ item, grant }) =>
      flag(item, 'configurableGearApplication') === application && grant.skillId === skill.id);
    if ((isTemporaryGearSkill(skill) && skill.system.rank > 0) || (legacy && skill.system.rank === 0 && flag(skill, 'temporaryGearSkill') === undefined)) {
      updates.push({ _id: skill.id, [`flags.${SYSTEM_ID}.temporaryGearSkill`]: skill.system.rank === 0 });
    }
  }
  if (updates.length) {
    const updated = await actor.updateEmbeddedDocuments('Item', updates, skipSync);
    if (updated.length !== updates.length) throw new Error('Could not update existing Gear Skill grants.');
  }

  const activeNames = new Set(grants.filter(({ active }) => active).map(({ grant }) => normName(grant.name)));
  const duplicates = new Set();
  for (const name of activeNames) {
    const sources = grants.filter(({ grant }) => normName(grant.name) === name);
    const skills = contents(actor.items).filter(item => item.type === 'skill' && normName(item.name) === name);
    const permanent = skills.filter(skill => !isTemporaryGearSkill(skill));
    if (permanent.length > 1) throw new Error(`Multiple owned Skills named "${sources[0].grant.name}"; resolve the duplicate first.`);
    let skill = permanent[0] ?? skills[0];
    if (!skill) {
      const grant = sources.find(source => source.active).grant;
      let entry;
      const saved = snapshots.find(snapshot => normName(snapshot.name) === name);
      if (saved) {
        entry = { data: saved.data };
      } else if (grant.kind === 'typedSkill') {
        const source = await findNamedSkill(grant.name, packs);
        entry = source
          ? { source }
          : { data: { name: grant.name, type: 'skill', system: { rank: 0, linkedItemIds: [] } } };
      } else if (grant.kind === 'gearSkill') {
        const pack = grant.pack === 'world' ? null : packs.get(grant.pack);
        if (grant.pack !== 'world' && (!pack || pack.documentName !== 'Item')) {
          throw new Error(`Skill compendium not found: ${grant.pack}`);
        }
        const source = pack ? await pack.getDocument(grant.sourceId) : game.items.get(grant.sourceId);
        if (!source || source.visible === false || source.type !== 'skill' || normName(source.name) !== name) {
          throw new Error(`Unable to load ${grant.name} from ${grant.pack}.`);
        }
        entry = { source };
      } else {
        const resolved = await resolveRaceSkills(actor, [{ name: grant.name, pack: grant.pack }], packs);
        entry = [...resolved.values()][0];
      }
      const currentSkills = contents(actor.items).filter(item => item.type === 'skill' && normName(item.name) === name);
      if (currentSkills.length > 1) throw new Error(`Multiple owned Skills named "${grant.name}"; resolve the duplicate first.`);
      if (currentSkills.length) skill = currentSkills[0];
      else {
        if (!entry.source && !entry.data) throw new Error(`The ${grant.name} Skill changed during synchronization. Try again.`);
        const data = entry.data ? structuredClone(entry.data) : game.items.fromCompendium(entry.source, { clearFolder: true, keepId: false });
        data.system.rank = 0;
        const oldId = data._id ?? grant.skillId;
        const oldIdAvailable = oldId && !actor.items.get(oldId);
        const linked = oldIdAvailable
          ? contents(actor.items).filter(item => item.system?.linkedItemIds?.includes(oldId))
          : [];
        data.system.linkedItemIds = linked.map(item => item.id);
        if (linked.some(item => item.type === 'attack')) data.system.isAttack = true;
        data.flags ??= {};
        data.flags[SYSTEM_ID] ??= {};
        data.flags[SYSTEM_ID].temporaryGearSkill = true;
        if (oldIdAvailable) data._id = oldId;
        else delete data._id;
        const created = await actor.createEmbeddedDocuments('Item', [data], {
          ...skipSync, dccSkipGrantedAttack: true, keepId: Boolean(data._id),
        });
        if (created.length !== 1) throw new Error(`Could not create the ${grant.name} Skill.`);
        [skill] = created;
      }
    }
    snapshots = snapshots.filter(snapshot => normName(snapshot.name) !== name);
    for (const source of sources) {
      if (source.rebind) await rebindGear(actor, source.item, source.grant, skill.id);
      else if (source.grant.kind === 'gearSkill' && source.grant.skillId !== skill.id) {
        const changes = source.effect.toObject().system.changes.map(change => change.key === source.key
          ? { ...change, key: gearSkillTarget(source.grant.name, source.grant.pack, source.grant.sourceId, skill.id) }
          : change);
        const updated = await source.item.updateEmbeddedDocuments('ActiveEffect', [{
          _id: source.effect.id, 'system.changes': changes,
        }], skipSync);
        if (updated.length !== 1) throw new Error(`Could not update the Skill grant on ${source.item.name}.`);
      }
    }
    for (const other of skills) {
      if (other.id !== skill.id && isTemporaryGearSkill(other)) duplicates.add(other.id);
    }
  }
  const stale = contents(actor.items).filter(item => isTemporaryGearSkill(item) && item.system.rank <= 0
    && (!activeNames.has(normName(item.name)) || duplicates.has(item.id)));
  for (const skill of stale) {
    const name = normName(skill.name);
    if (!grants.some(source => normName(source.grant.name) === name)) continue;
    snapshots = snapshots.filter(snapshot => normName(snapshot.name) !== name);
    snapshots.push({ name: skill.name, data: skill.toObject() });
  }
  if (JSON.stringify(snapshots) !== JSON.stringify(originalSnapshots)) {
    const updated = await actor.update({ [`flags.${SYSTEM_ID}.gearSkillSnapshots`]: snapshots }, skipSync);
    if (!updated) throw new Error('Could not preserve temporary Gear Skills.');
  }
  if (stale.length) {
    const deleted = await actor.deleteEmbeddedDocuments('Item', stale.map(item => item.id), {
      ...skipSync, dccLinkedCascade: true,
    });
    if (deleted.length !== stale.length) throw new Error('Could not remove all inactive temporary Gear Skills.');
  }
}

/** Serialize gear changes per Actor, including overlapping slot updates. */
export function syncGearSkills(actor, packs = game.packs) {
  const previous = queues.get(actor) ?? Promise.resolve();
  const next = previous.then(() => reconcileGearSkills(actor, packs), () => reconcileGearSkills(actor, packs));
  queues.set(actor, next);
  const clear = () => {
    if (queues.get(actor) === next) queues.delete(actor);
  };
  next.then(clear, clear);
  return next;
}

export function registerGearSkillHooks() {
  const synchronize = (effect, options, userId) => {
    const gear = effect.parent;
    const actor = gear?.parent;
    if (options?.dccSkipGearSkillSync || (userId && userId !== game.user.id)
      || gear?.documentName !== 'Item' || gear.type !== 'gear'
      || actor?.documentName !== 'Actor') return;
    syncGearSkills(actor).catch(error => ui.notifications.error(error, { console: true }));
  };
  Hooks.on('createActiveEffect', (effect, options, userId) => synchronize(effect, options, userId));
  Hooks.on('updateActiveEffect', (effect, _changes, options, userId) => synchronize(effect, options, userId));
  Hooks.on('deleteActiveEffect', (effect, options, userId) => synchronize(effect, options, userId));
}
