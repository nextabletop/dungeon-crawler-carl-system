import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DCCItem from '../../module/documents/item.mjs';
import { GEAR_SKILL_PACK, gearSkillTarget, registerGearSkillHooks, syncGearSkills } from '../../module/rules/gear-skills.mjs';
import { resolveModifiers } from '../../module/rules/modifiers.mjs';
import { skillChangeHandler } from '../../module/effects/dcc-change.mjs';

const scope = 'dungeon-crawler-carl';
const grant = (name, skillId) => ({ name, pack: GEAR_SKILL_PACK, skillId });
const makeGear = (id, name, skillId, slot = 'hands') => {
  const effect = {
    id: `${id}-effect`,
    flags: { [scope]: { configurableGearBonus: true } },
    system: { changes: [{ key: `item-id:${skillId}:rank`, type: 'dcc', value: '+3' }] },
    toObject() { return { system: structuredClone(this.system) }; },
  };
  const gear = new DCCItem({
    id, name: id, type: 'gear', system: { slot, active: false, linkedItemIds: [] },
    flags: { [scope]: { gearSkillGrant: grant(name, skillId) } }, effects: [effect],
  });
  gear.updateEmbeddedDocuments = vi.fn(async (_type, updates) => {
    for (const update of updates) effect.system.changes = structuredClone(update['system.changes']);
    return updates;
  });
  return gear;
};
const makeSkill = (id, name = 'Climbing', rank = 0, temporary = true) => new DCCItem({
  id, name, type: 'skill', system: { rank, linkedItemIds: [] },
  flags: { [scope]: { temporaryGearSkill: temporary } },
});

function makeActor(...initial) {
  const items = new Map(initial.map(item => [item.id, item]));
  Object.defineProperty(items, 'contents', { get: () => [...items.values()] });
  let next = 0;
  const actor = {
    isOwner: true, items, flags: {},
    createEmbeddedDocuments: vi.fn(async (_type, data, options = {}) => data.map(entry => {
      const item = new DCCItem({ ...structuredClone(entry), id: options.keepId ? entry._id : `new${++next}` });
      item.toObject = () => ({ _id: item.id, name: item.name, type: item.type,
        system: structuredClone(item.system), flags: structuredClone(item.flags) });
      item.parent = actor;
      items.set(item.id, item);
      return item;
    })),
    updateEmbeddedDocuments: vi.fn(async (_type, updates) => {
      const result = [];
      for (const update of updates) {
        const item = items.get(update._id);
        const changes = foundry.utils.expandObject(Object.fromEntries(Object.entries(update).filter(([key]) => key !== '_id')));
        await item._preUpdate(changes, {}, game.user);
        foundry.utils.mergeObject(item, changes);
        result.push(item);
      }
      return result;
    }),
    deleteEmbeddedDocuments: vi.fn(async (_type, ids) => ids.map(id => {
      const item = items.get(id);
      items.delete(id);
      return item;
    })),
    update: vi.fn(async updates => {
      foundry.utils.mergeObject(actor, updates);
      return actor;
    }),
  };
  for (const item of initial) {
    item.parent = actor;
    if (item.type === 'skill' && !item.toObject) item.toObject = () => ({
      _id: item.id, name: item.name, type: item.type,
      system: structuredClone(item.system), flags: structuredClone(item.flags),
    });
  }
  return actor;
}

const packs = new Map([[GEAR_SKILL_PACK, {
  documentName: 'Item',
  getIndex: vi.fn(async () => [{ _id: 'source', type: 'skill', name: 'Climbing' }]),
  getDocument: vi.fn(async () => ({
    type: 'skill', name: 'Climbing', data: {
      name: 'Climbing', type: 'skill', system: { rank: 0, linkedItemIds: [] },
    },
  })),
}]]);
const originalItems = game.items;
const originalPacks = game.packs;
beforeEach(() => {
  game.items = { fromCompendium: vi.fn(item => structuredClone(item.data)) };
  game.packs = packs;
  vi.clearAllMocks();
});
afterEach(() => {
  game.items = originalItems;
  game.packs = originalPacks;
});

describe('temporary Skills from gear', () => {
  it.each(['hands', 'held', 'leftHand', 'rightHand', 'twoHands'])('creates a Skill from %s gear, applies its bonus, and preserves edits when inactive', async slot => {
    const change = { key: 'Starship Axe', type: 'skill', value: '+1', phase: 'initial' };
    const effect = { id: 'effect', transfer: true, disabled: false, system: { changes: [change] } };
    const gear = new DCCItem({ id: 'gear', name: 'Rope', type: 'gear',
      system: { slot, active: false }, effects: [effect] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, new Map());
    const skill = actor.items.contents.find(item => item.type === 'skill');
    expect(skill.name).toBe('Starship Axe');
    expect(skill.system.rank).toBe(0);
    expect(skill.flags[scope].temporaryGearSkill).toBe(true);
    skill.system.stat = 'strength';
    const collector = { system: { _modifiers: [] } };
    skillChangeHandler(collector, change);
    expect(resolveModifiers(collector.system._modifiers, actor.items.contents).itemBonus[skill.id].rank).toBe(1);
    gear.system.slot = 'pack';
    await syncGearSkills(actor, new Map());
    expect(actor.items.has(skill.id)).toBe(false);
    gear.system.active = true;
    await syncGearSkills(actor, new Map());
    expect(actor.items.has(skill.id)).toBe(false);
    gear.system.slot = slot;
    await syncGearSkills(actor, new Map());
    expect(actor.items.get(skill.id).system.stat).toBe('strength');
    expect(actor.items.get(skill.id).system.rank).toBe(0);
  });

  it('boosts an existing named Skill without modifying its base Rank or granting a duplicate', async () => {
    const skill = makeSkill('owned', 'Axe', 2, false);
    const effect = { transfer: true, system: { changes: [
      { key: ' axe ', type: 'skill', value: '1' },
    ] } };
    const gear = new DCCItem({ id: 'gear', name: 'Axe gear', type: 'gear',
      system: { slot: 'hands' }, effects: [effect] });
    const actor = makeActor(skill, gear);
    await syncGearSkills(actor, new Map());
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    const collector = { system: { _modifiers: [] } };
    skillChangeHandler(collector, effect.system.changes[0]);
    expect(resolveModifiers(collector.system._modifiers, actor.items.contents).itemBonus.owned.rank).toBe(1);
    gear.system.slot = 'pack';
    await syncGearSkills(actor, new Map());
    expect(actor.items.get('owned').system.rank).toBe(2);
  });

  it('uses a matching world Skill definition before searching compendiums', async () => {
    game.items.contents = [{ name: 'Axe', type: 'skill', data: {
      name: 'Axe', type: 'skill', system: { rank: 4, stat: 'strength', checkType: 'evade' },
    } }];
    const gear = new DCCItem({ id: 'gear', name: 'Axe gear', type: 'gear', system: { slot: 'hands' },
      effects: [{ transfer: true, system: { changes: [{ key: 'axe', type: 'skill', value: '1' }] } }] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    const skill = actor.items.contents.find(item => item.type === 'skill');
    expect(skill.system).toMatchObject({ rank: 0, stat: 'strength', checkType: 'evade' });
    expect(packs.get(GEAR_SKILL_PACK).getIndex).not.toHaveBeenCalled();
  });

  it('uses a matching compendium definition if no world Skill matches', async () => {
    const gear = new DCCItem({ id: 'gear', name: 'Gear', type: 'gear', system: { slot: 'hands' },
      effects: [{ transfer: true, system: { changes: [{ key: 'Climbing', type: 'skill', value: '1' }] } }] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    expect(game.items.fromCompendium).toHaveBeenCalledOnce();
    expect(actor.items.contents.find(item => item.type === 'skill').name).toBe('Climbing');
  });

  it('prefers the Core Items Skill over same-named Spells and Starter Set Skills', async () => {
    const core = {
      collection: 'dungeon-crawler-carl-core-rulebook.gear', documentName: 'Item',
      getIndex: vi.fn(async () => [
        { _id: 'core-skill', name: 'Climbing', type: 'skill' },
        { _id: 'core-spell', name: 'Climbing', type: 'spell' },
      ]),
      getDocument: vi.fn(async () => ({
        name: 'Climbing', type: 'skill', data: {
          name: 'Climbing', type: 'skill', system: { rank: 0, stat: 'dexterity', linkedItemIds: [] },
        },
      })),
    };
    const starter = {
      collection: 'dungeon-crawler-carl-starter-set.gear', documentName: 'Item',
      getIndex: vi.fn(async () => [{ _id: 'starter-skill', name: 'Climbing', type: 'skill' }]),
      getDocument: vi.fn(),
    };
    const gear = new DCCItem({ id: 'gear', name: 'Gear', type: 'gear', system: { slot: 'hands' },
      effects: [{ transfer: true, system: { changes: [{ key: 'Climbing', type: 'skill', value: '1' }] } }] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, new Map([[core.collection, core], [starter.collection, starter]]));
    expect(core.getDocument).toHaveBeenCalledWith('core-skill');
    expect(starter.getDocument).not.toHaveBeenCalled();
    expect(actor.items.contents.find(item => item.type === 'skill').system.stat).toBe('dexterity');
  });

  it('warns and creates an editable blank Skill when matching world definitions are ambiguous', async () => {
    game.items.contents = [{ name: 'Axe', type: 'skill' }, { name: 'Axe', type: 'skill' }];
    const previous = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    try {
      const gear = new DCCItem({ id: 'gear', name: 'Gear', type: 'gear', system: { slot: 'hands' },
        effects: [{ transfer: true, system: { changes: [{ key: 'Axe', type: 'skill', value: '1' }] } }] });
      const actor = makeActor(gear);
      await syncGearSkills(actor, packs);
      expect(warn).toHaveBeenCalledOnce();
      expect(game.items.fromCompendium).not.toHaveBeenCalled();
      expect(actor.items.contents.find(item => item.type === 'skill').name).toBe('Axe');
    } finally {
      globalThis.ui = previous;
    }
  });

  it('retains a typed temporary Skill until all its granting modifiers are inactive', async () => {
    const effect = () => ({ transfer: true, system: { changes: [{ key: 'Custom Axe', type: 'skill', value: '1' }] } });
    const first = new DCCItem({ id: 'one', name: 'One', type: 'gear', system: { slot: 'hands' }, effects: [effect()] });
    const second = new DCCItem({ id: 'two', name: 'Two', type: 'gear', system: { slot: 'head' }, effects: [effect()] });
    const actor = makeActor(first, second);
    await syncGearSkills(actor, new Map());
    const skill = actor.items.contents.find(item => item.type === 'skill');
    first.system.slot = 'pack';
    await syncGearSkills(actor, new Map());
    expect(actor.items.get(skill.id)).toBe(skill);
    second.system.slot = 'pack';
    await syncGearSkills(actor, new Map());
    expect(actor.items.has(skill.id)).toBe(false);
  });

  it('reports an empty Skill name on an active modifier', async () => {
    const gear = new DCCItem({ id: 'gear', name: 'Rope', type: 'gear', system: { slot: 'hands' },
      effects: [{ transfer: true, system: { changes: [{ key: ' ', type: 'skill', value: '1' }] } }] });
    await expect(syncGearSkills(makeActor(gear), new Map())).rejects.toThrow('Enter a Skill name');
  });

  it('grants a compendium Skill from a directly created gear modifier only while the effect is active', async () => {
    const key = gearSkillTarget('Climbing', GEAR_SKILL_PACK, 'source', 'skill-id');
    const effect = { id: 'effect', transfer: true, disabled: false, system: { changes: [
      { key, type: 'dcc', value: '+2' },
    ] } };
    const gear = new DCCItem({ id: 'gear', name: 'Rope', type: 'gear',
      system: { slot: 'hands', active: false, linkedItemIds: [] }, effects: [effect] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    const skill = actor.items.get('skill-id');
    expect(skill.system.rank).toBe(0);
    expect(skill.flags[scope].temporaryGearSkill).toBe(true);
    const result = resolveModifiers([{ target: key, value: '+2' }], actor.items.contents);
    expect(result.itemBonus[skill.id].rank).toBe(2);
    effect.disabled = true;
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(false);
    effect.disabled = false;
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(true);
    effect.system.changes = [{ key: 'strength', type: 'dcc', value: '+2' }];
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(false);
  });

  it('does not make ordinary Skill rank modifiers grant a Skill', async () => {
    const gear = new DCCItem({ id: 'gear', type: 'gear',
      system: { slot: 'hands' }, effects: [{ transfer: true, system: { changes: [
        { key: 'item:Climbing:rank', type: 'dcc', value: '+2' },
      ] } }] });
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('uses a world Skill source and never applies its modifier to a Spell with the same name', async () => {
    const source = { name: 'Climbing', type: 'skill', data: {
      name: 'Climbing', type: 'skill', system: { rank: 0, linkedItemIds: [] },
    } };
    game.items.get = id => id === 'source' ? source : undefined;
    const key = gearSkillTarget('Climbing', 'world', 'source', 'skill-id');
    const spell = new DCCItem({ id: 'spell', name: 'Climbing', type: 'spell', system: { rank: 1 } });
    const gear = new DCCItem({ id: 'gear', name: 'Rope', type: 'gear', system: { slot: 'hands' },
      effects: [{ transfer: true, system: { changes: [{ key, type: 'dcc', value: '+2' }] } }] });
    const actor = makeActor(gear, spell);
    await syncGearSkills(actor, packs);
    const result = resolveModifiers([{ target: key, value: '+2' }], actor.items.contents);
    expect(result.itemBonus['skill-id'].rank).toBe(2);
    expect(result.itemBonus.spell).toBeUndefined();
  });

  it('retains a Skill while another enabled modifier grants it', async () => {
    const makeEffect = id => ({ id, transfer: true, disabled: false, toObject() {
      return { system: structuredClone(this.system) };
    }, system: { changes: [
      { key: gearSkillTarget('Climbing', GEAR_SKILL_PACK, 'source', id), type: 'dcc', value: '+1' },
    ] } });
    const first = makeEffect('skill-id');
    const second = makeEffect('other-id');
    const gear = new DCCItem({ id: 'gear', name: 'Rope', type: 'gear',
      system: { slot: 'hands' }, effects: [first, second] });
    gear.updateEmbeddedDocuments = vi.fn(async (_type, updates) => updates.map(update => {
      const effect = gear.effects.find(entry => entry.id === update._id);
      effect.system.changes = update['system.changes'];
      return effect;
    }));
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    first.disabled = true;
    await syncGearSkills(actor, packs);
    expect(actor.items.has('skill-id')).toBe(true);
    expect(second.system.changes[0].key).toBe(gearSkillTarget('Climbing', GEAR_SKILL_PACK, 'source', 'skill-id'));
    second.disabled = true;
    await syncGearSkills(actor, packs);
    expect(actor.items.has('skill-id')).toBe(false);
  });

  it('registers effect lifecycle reconciliation for owned gear only', async () => {
    const handlers = {};
    const originalHooks = globalThis.Hooks;
    globalThis.Hooks = { on: (name, handler) => { handlers[name] = handler; } };
    try {
      registerGearSkillHooks();
      const effect = { documentName: 'ActiveEffect', transfer: true, system: { changes: [
        { key: gearSkillTarget('Climbing', GEAR_SKILL_PACK, 'source', 'skill-id'), type: 'dcc', value: '+1' },
      ] } };
      const gear = new DCCItem({ id: 'gear', documentName: 'Item', type: 'gear',
        system: { slot: 'hands' }, effects: [effect] });
      const actor = makeActor(gear);
      actor.documentName = 'Actor';
      effect.parent = gear;
      handlers.createActiveEffect(effect, {}, game.user.id);
      await syncGearSkills(actor, packs);
      expect(actor.items.has('skill-id')).toBe(true);
      effect.disabled = true;
      handlers.updateActiveEffect(effect, { disabled: true }, {}, game.user.id);
      await syncGearSkills(actor, packs);
      expect(actor.items.has('skill-id')).toBe(false);
    } finally {
      globalThis.Hooks = originalHooks;
    }
  });

  it('creates Rank 0 with a separate bonus, removes it on unequip, and recreates the same ID on re-equip', async () => {
    const gear = makeGear('gloves', 'Climbing', 'skill-id');
    const actor = makeActor(gear);
    await syncGearSkills(actor, packs);
    let skill = actor.items.get('skill-id');
    expect(skill.system.rank).toBe(0);
    expect(skill.flags[scope].temporaryGearSkill).toBe(true);
    const bonuses = resolveModifiers([{ target: gear.effects[0].system.changes[0].key, value: '+3' }], actor.items.contents);
    expect(bonuses.itemBonus[skill.id].rank).toBe(3);

    gear.system.slot = 'pack';
    await syncGearSkills(actor, packs);
    expect(actor.items.has('skill-id')).toBe(false);
    gear.system.slot = 'hands';
    await syncGearSkills(actor, packs);
    skill = actor.items.get('skill-id');
    expect(skill.system.rank).toBe(0);
    expect(skill.flags[scope].temporaryGearSkill).toBe(true);
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:skill-id:rank');
  });

  it('keeps the Skill while another granting item is worn, ignoring legacy Active flags in the pack', async () => {
    const skill = makeSkill('skill-id');
    const first = makeGear('gloves', 'Climbing', skill.id);
    const second = makeGear('hat', 'Climbing', skill.id, 'head');
    second.system.active = true;
    const actor = makeActor(skill, first, second);
    first.system.slot = 'pack';
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(true);
    second.system.slot = 'pack';
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(false);
  });

  it('restores a linked Attack when an inactive temporary Skill is recreated', async () => {
    const skill = makeSkill('skill-id');
    skill.system.linkedItemIds = ['attack-id'];
    skill.system.isAttack = true;
    const attack = new DCCItem({
      id: 'attack-id', name: 'Attack', type: 'attack',
      system: { linkedItemIds: [skill.id], primarySkillId: skill.id },
    });
    const gear = makeGear('gloves', 'Climbing', skill.id);
    const actor = makeActor(skill, attack, gear);
    gear.system.slot = 'pack';
    await syncGearSkills(actor, packs);
    expect(actor.items.has(skill.id)).toBe(false);
    expect(actor.items.get(attack.id)).toBe(attack);
    gear.system.slot = 'hands';
    await syncGearSkills(actor, packs);
    const recreated = actor.items.get(skill.id);
    expect(recreated.system.linkedItemIds).toEqual([attack.id]);
    expect(recreated.system.isAttack).toBe(true);
    expect(attack.system.linkedItemIds).toEqual([skill.id]);
    expect(attack.system.primarySkillId).toBe(skill.id);
  });

  it('permanently keeps a temporary Skill once its base Rank increases', async () => {
    const skill = makeSkill('skill-id');
    const gear = makeGear('gloves', 'Climbing', skill.id);
    const actor = makeActor(skill, gear);
    await actor.updateEmbeddedDocuments('Item', [{ _id: skill.id, 'system.rank': 1 }]);
    expect(skill.flags[scope].temporaryGearSkill).toBe(false);
    gear.system.slot = 'pack';
    await syncGearSkills(actor, packs);
    expect(actor.items.get(skill.id)).toBe(skill);
    expect(skill.system.rank).toBe(1);
    await actor.updateEmbeddedDocuments('Item', [{ _id: skill.id, 'system.rank': 0 }]);
    await syncGearSkills(actor, packs);
    expect(actor.items.get(skill.id)).toBe(skill);
  });

  it('rebinds gear bonuses when an independently learned Skill replaces the old temporary Skill', async () => {
    const gear = makeGear('gloves', 'Climbing', 'old-id', 'pack');
    const owned = makeSkill('owned-id', 'Climbing', 2, false);
    const actor = makeActor(gear, owned);
    gear.system.slot = 'hands';
    await syncGearSkills(actor, packs);
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:owned-id:rank');
    expect(gear.flags[scope].gearSkillGrant.skillId).toBe('owned-id');
    expect(owned.system.rank).toBe(2);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('reconciles slot updates and deletion through Item lifecycle hooks', async () => {
    const skill = makeSkill('skill-id');
    const gear = makeGear('gloves', 'Climbing', skill.id);
    const actor = makeActor(skill, gear);
    gear.system.slot = 'pack';
    await gear._onUpdate({ system: { slot: 'pack' } }, {}, game.user.id);
    expect(actor.items.has(skill.id)).toBe(false);
    gear.system.slot = 'hands';
    await gear._onUpdate({ system: { slot: 'hands' } }, {}, game.user.id);
    expect(actor.items.has(skill.id)).toBe(true);
    actor.items.delete(gear.id);
    await gear._onDelete({}, game.user.id);
    expect(actor.items.has(skill.id)).toBe(false);
  });

  it('rebinds an independently added Skill and removes only the temporary duplicate', async () => {
    const temporary = makeSkill('temporary');
    const gear = makeGear('gloves', 'Climbing', temporary.id);
    const owned = makeSkill('owned', 'Climbing', 1, false);
    const actor = makeActor(temporary, gear, owned);
    await owned._onCreate({}, {}, game.user.id);
    expect(actor.items.has(temporary.id)).toBe(false);
    expect(actor.items.get(owned.id)).toBe(owned);
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:owned:rank');
  });

  it('restores a Skill bonus if rebinding its grant fails', async () => {
    const gear = makeGear('gloves', 'Climbing', 'old-id');
    const actor = makeActor(gear, makeSkill('owned-id', 'Climbing', 2, false));
    actor.updateEmbeddedDocuments.mockRejectedValueOnce(new Error('Cannot update grant'));
    await expect(syncGearSkills(actor, packs)).rejects.toThrow('Cannot update grant');
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:old-id:rank');
    expect(gear.flags[scope].gearSkillGrant.skillId).toBe('old-id');
    await syncGearSkills(actor, packs);
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:owned-id:rank');
  });

  it('restores both grant and bonus after an incomplete rebind', async () => {
    const gear = makeGear('gloves', 'Climbing', 'old-id');
    const actor = makeActor(gear, makeSkill('owned-id', 'Climbing', 2, false));
    const update = actor.updateEmbeddedDocuments;
    actor.updateEmbeddedDocuments = vi.fn(async (...args) => {
      const result = await update(...args);
      if (args[1].some(entry => entry[`flags.${scope}.gearSkillGrant.skillId`] === 'owned-id')) return [];
      return result;
    });
    await expect(syncGearSkills(actor, packs)).rejects.toThrow('Could not update the Skill grant');
    expect(gear.flags[scope].gearSkillGrant.skillId).toBe('old-id');
    expect(gear.effects[0].system.changes[0].key).toBe('item-id:old-id:rank');
  });

  it('recognizes existing configurable Gear and its previously created Rank 0 Skill', async () => {
    const skill = makeSkill('skill-id', 'Climbing', 0, false);
    delete skill.flags[scope].temporaryGearSkill;
    skill.flags[scope].configurableGearApplication = 'operation';
    const gear = makeGear('gloves', 'Climbing', skill.id, 'pack');
    delete gear.flags[scope].gearSkillGrant;
    gear.flags[scope].configurableGearApplication = 'operation';
    const actor = makeActor(skill, gear);
    await syncGearSkills(actor, packs);
    expect(gear.flags[scope].gearSkillGrant).toEqual(grant('Climbing', 'skill-id'));
    expect(actor.items.has(skill.id)).toBe(false);
  });

  it('serializes overlapping updates to avoid duplicate Skills', async () => {
    const gear = makeGear('gloves', 'Climbing', 'skill-id');
    const actor = makeActor(gear);
    await Promise.all([syncGearSkills(actor, packs), syncGearSkills(actor, packs)]);
    expect(actor.items.contents.filter(item => item.type === 'skill')).toHaveLength(1);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it('reports a missing compendium instead of inventing a Skill', async () => {
    const actor = makeActor(makeGear('gloves', 'Climbing', 'skill-id'));
    await expect(syncGearSkills(actor, new Map())).rejects.toThrow('Skill compendium not found');
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});
