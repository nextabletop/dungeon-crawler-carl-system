import { describe, expect, it, vi } from 'vitest';
import DCCItem from '../../module/documents/item.mjs';
import {
  attackKind,
  attackPrimarySkill,
  attackSkillMissing,
  attackSource,
  createGrantedAttack,
  effectiveAttackRank,
  grantedAttack,
  itemLinkState,
  linkedItemIdsToDelete,
  removeGrantedAttack,
  repairOwnedItemLinks,
  setAttackSource,
} from '../../module/rules/item-links.mjs';

const item = (id, type, linkedItemIds = [], system = {}) => ({
  id,
  name: id,
  type,
  system: { linkedItemIds, ...system },
});

function actorWith(...items) {
  let nextId = 0;
  const actor = {
    items: { contents: items },
    updateEmbeddedDocuments: vi.fn(async (_type, updates) => {
      for (const update of updates) {
        const target = items.find(candidate => candidate.id === update._id);
        target.system.linkedItemIds = update['system.linkedItemIds'];
        if (Object.hasOwn(update, 'system.isAttack')) target.system.isAttack = update['system.isAttack'];
      }
      return updates;
    }),
    deleteEmbeddedDocuments: vi.fn(async () => []),
    createEmbeddedDocuments: vi.fn(async (_type, [data]) => {
      const created = item(`generated-${++nextId}`, data.type, data.system?.linkedItemIds ?? [], data.system);
      created.name = data.name;
      created.img = data.img;
      created.parent = actor;
      created.delete = vi.fn(async () => {
        const index = items.indexOf(created);
        if (index >= 0) items.splice(index, 1);
      });
      actor.items.contents.push(created);
      return [created];
    }),
  };
  for (const owned of items) owned.parent = actor;
  return actor;
}

describe('owned Item link graph', () => {
  it('classifies explicitly or from the printed attack trait, without inferring from range', () => {
    const skill = item('bow', 'skill', [], { description: '<p>Ranged Attack, Dex</p>' });
    const attack = item('attack', 'attack', [], { range: '100 feet' });
    expect(attackKind(attack, skill)).toBe('ranged');
    attack.system.attackKind = 'melee';
    expect(attackKind(attack, skill)).toBe('melee');
    attack.system.attackKind = '';
    skill.system.description = 'Base Damage: 1d6';
    expect(attackKind(attack, skill)).toBe('');
  });
  it('resolves healthy links and reports stale and asymmetric references', () => {
    const source = item('source', 'skill', ['attack', 'missing', 'one-sided']);
    const attack = item('attack', 'attack', ['source']);
    const oneSided = item('one-sided', 'gear');
    const state = itemLinkState(source, [source, attack, oneSided]);
    expect(state.resolved).toEqual([attack]);
    expect(state.staleIds).toEqual(['missing']);
    expect(state.asymmetric).toEqual([oneSided]);
  });

  it('walks an item -> spell -> attack chain and skips stale or one-sided links', () => {
    const gear = item('gear', 'gear', ['spell', 'missing']);
    const spell = item('spell', 'spell', ['gear', 'attack', 'one-sided']);
    const attack = item('attack', 'attack', ['spell']);
    const oneSided = item('one-sided', 'gear');
    expect(linkedItemIdsToDelete(gear, [gear, spell, attack, oneSided]).sort())
      .toEqual(['attack', 'spell']);
  });

  it('repairs invalid references without inventing a missing backlink', async () => {
    const source = item('source', 'skill', ['attack', 'missing', 'source', 'attack']);
    const attack = item('attack', 'attack', ['source']);
    const oneSided = item('one-sided', 'gear', ['source']);
    const actor = actorWith(source, attack, oneSided);

    await repairOwnedItemLinks(actor);
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledWith('Item', [
      { _id: source.id, 'system.linkedItemIds': ['attack'] },
      { _id: oneSided.id, 'system.linkedItemIds': [] },
    ]);
  });
});

describe('Attack source links', () => {
  it('creates a bidirectional stable-ID link and is idempotent', async () => {
    const source = item('skill-id', 'skill', [], { rank: 4 });
    const attack = item('attack-id', 'attack', [], { rank: 1 });
    const actor = actorWith(source, attack);

    await setAttackSource(attack, source.id);
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledWith('Item', [
      { _id: attack.id, 'system.linkedItemIds': [source.id] },
      { _id: source.id, 'system.linkedItemIds': [attack.id], 'system.isAttack': true },
    ]);
    expect(attackSource(attack, actor.items.contents)).toBe(source);
    expect(effectiveAttackRank(attack, actor.items.contents)).toBe(4);
    source.system.derived = { rankEffective: 6 };
    expect(effectiveAttackRank(attack, actor.items.contents)).toBe(6);

    actor.updateEmbeddedDocuments.mockClear();
    expect(await setAttackSource(attack, source.id)).toEqual([]);
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('replaces displaced source/Attack links but preserves non-Attack chain links', async () => {
    const gear = item('gear', 'gear', ['spell']);
    const spell = item('spell', 'spell', ['gear', 'old-attack'], { rank: 3 });
    const oldAttack = item('old-attack', 'attack', ['spell']);
    const attack = item('attack', 'attack');
    const actor = actorWith(gear, spell, oldAttack, attack);

    await setAttackSource(attack, spell.id);
    expect(spell.system.linkedItemIds).toEqual(['gear', 'attack']);
    expect(oldAttack.system.linkedItemIds).toEqual([]);
    expect(attack.system.linkedItemIds).toEqual(['spell']);
    expect(gear.system.linkedItemIds).toEqual(['spell']);
  });

  it('rejects unowned Attacks and invalid or cross-Actor source IDs', async () => {
    await expect(setAttackSource(item('attack', 'attack'), 'source'))
      .rejects.toThrow('owned by an Actor');
    const attack = item('attack', 'attack');
    actorWith(attack);
    await expect(setAttackSource(attack, 'other-actor-source'))
      .rejects.toThrow('not a linkable Item owned by this Actor');
  });

  it('uses the Attack stored Rank when its source is not a Skill or Spell', () => {
    const source = item('gear', 'gear', ['attack']);
    const attack = item('attack', 'attack', ['gear'], { rank: 2 });
    expect(effectiveAttackRank(attack, [source, attack])).toBe(2);
  });

  it('uses an explicit stable-ID primary Skill independently of the granting source', () => {
    const gear = item('gear', 'gear', ['attack']);
    const skill = item('skill', 'skill', [], { rank: 5, derived: { rankEffective: 7 } });
    const attack = item('attack', 'attack', ['gear'], { rank: 2, primarySkillId: 'skill' });
    expect(attackSource(attack, [gear, skill, attack])).toBe(gear);
    expect(attackPrimarySkill(attack, [gear, skill, attack])).toBe(skill);
    expect(effectiveAttackRank(attack, [gear, skill, attack])).toBe(7);
  });

  it('keeps a missing primary Skill visible by using Rank 0', () => {
    const attack = item('attack', 'attack', [], { rank: 4, primarySkillId: 'missing' });
    expect(attackPrimarySkill(attack, [attack])).toBeNull();
    expect(effectiveAttackRank(attack, [attack])).toBe(0);
  });

  it('a granting Spell remains the primary cast Skill over a stored override', () => {
    const spell = item('spell', 'spell', ['attack'], { rank: 3 });
    const other = item('other', 'skill', [], { rank: 8 });
    const attack = item('attack', 'attack', ['spell'], { primarySkillId: 'other' });
    expect(attackPrimarySkill(attack, [spell, other, attack])).toBe(spell);
    expect(effectiveAttackRank(attack, [spell, other, attack])).toBe(3);
  });
});

describe('granted Attacks', () => {
  it('creates a Weapon Attack with structured defaults and the owned Skill rank', async () => {
    const defaults = {
      skillName: ' bow ', stat: 'dexterity', die: '1d6', damageStat: 'strength',
      damageBonus: 1, damageType: 'Piercing', range: '100 feet',
    };
    const source = new DCCItem({
      id: 'weapon', type: 'weapon', name: 'Bow',
      system: { linkedItemIds: [], attackDefaults: defaults },
    });
    const skill = item('bow-skill', 'skill', [], { rank: 4 });
    skill.name = 'Bow';
    const actor = actorWith(source, skill);
    await source._onCreate({}, {}, undefined);
    const attack = grantedAttack(source, actor.items.contents);
    expect(attack.system).toMatchObject({
      stat: 'dexterity', die: '1d6', damageStat: 'strength', damageBonus: 1,
      damageType: 'Piercing', range: '100 feet', primarySkillId: skill.id,
    });
    expect(attackSource(attack, actor.items.contents)).toBe(source);
    expect(effectiveAttackRank(attack, actor.items.contents)).toBe(4);
    attack.system.die = '2d6';
    source.system.attackDefaults.die = '1d8';
    expect(await createGrantedAttack(source)).toBe(attack);
    expect(attack.system.die).toBe('2d6');
  });

  it('warns when a Weapon Skill is missing and still creates an editable Rank 0 Attack', async () => {
    const source = item('weapon', 'weapon', [], { attackDefaults: { skillName: 'Bow', die: '1d6' } });
    const actor = actorWith(source);
    const ui = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    try {
      const attack = await createGrantedAttack(source);
      expect(effectiveAttackRank(attack, actor.items.contents)).toBe(0);
      expect(attack.system.primarySkillId).toBe('');
      expect(attack.system.pendingSkillName).toBe('Bow');
      expect(attackSkillMissing(attack, actor.items.contents)).toBe(true);
      expect(warn).toHaveBeenCalledWith('DCC.ItemSheet.WeaponSkillMissing');
    } finally {
      globalThis.ui = ui;
    }
  });

  it('keeps duplicate matching Skills unresolved rather than choosing an arbitrary one', async () => {
    const weapon = item('weapon', 'weapon', [], { attackDefaults: { skillName: 'Bow' } });
    const first = { ...item('one', 'skill'), name: 'Bow' };
    const second = { ...item('two', 'skill'), name: 'bow' };
    const actor = actorWith(weapon, first, second);
    const warn = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn } });
    try {
      const attack = await createGrantedAttack(weapon);
      expect(attack.system).toMatchObject({ primarySkillId: '', pendingSkillName: 'Bow' });
      attack.system.rank = 8;
      expect(effectiveAttackRank(attack, actor.items.contents)).toBe(0);
      expect(warn).toHaveBeenCalledWith('DCC.ItemSheet.WeaponSkillAmbiguous');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('flags older unlinked Weapon Skills without changing a manually entered Attack rank', () => {
    const weapon = item('weapon', 'weapon', ['attack'], { attackDefaults: { skillName: 'Bow' } });
    const attack = item('attack', 'attack', ['weapon'], { rank: 3 });
    const items = [weapon, attack];
    expect(attackSkillMissing(attack, items)).toBe(true);
    expect(effectiveAttackRank(attack, items)).toBe(3);
    attack.system.pendingSkillName = '';
    expect(attackSkillMissing(attack, items)).toBe(false);
  });

  it('shares concurrent creation for one Weapon but gives separate Weapon copies their own Attacks', async () => {
    const first = item('first', 'weapon');
    const second = item('second', 'weapon');
    first.name = second.name = 'Bow';
    const actor = actorWith(first, second);
    const [attack, duplicate, other] = await Promise.all([
      createGrantedAttack(first), createGrantedAttack(first), createGrantedAttack(second),
    ]);
    expect(duplicate).toBe(attack);
    expect(other).not.toBe(attack);
    expect(attackSource(attack, actor.items.contents)).toBe(first);
    expect(attackSource(other, actor.items.contents)).toBe(second);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(2);
  });

  it('removes a newly created Attack if linking fails and permits a retry', async () => {
    const source = item('weapon', 'weapon');
    const actor = actorWith(source);
    actor.updateEmbeddedDocuments.mockRejectedValueOnce(new Error('Link failed'));
    await expect(createGrantedAttack(source)).rejects.toThrow('Link failed');
    expect(actor.items.contents).toEqual([source]);
    expect(await createGrantedAttack(source)).toBe(grantedAttack(source, actor.items.contents));
  });

  it.each([
    ['Stick of Good Goblin Dynamite', '2d6', '5ft Blast radius +5ft Splash'],
    ['Stick of Basic Dynamite', '1d6', '0ft Blast radius +5ft Splash'],
  ])('creates and links the configured %s Attack once, without an ability damage bonus', async (name, die, range) => {
    const source = new DCCItem({
      id: 'dynamite', type: 'gear', name,
      system: { linkedItemIds: [], description: '<p>Explosive.</p>' },
      flags: { 'dungeon-crawler-carl': { grantedAttack: {
        die, damageType: 'Bludgeoning', range,
      } } },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    const attack = grantedAttack(source, actor.items.contents);
    expect(attack.system).toMatchObject({
      stat: '', mobToHitNone: true, primarySkillId: '', die, damageStat: '', damageBonus: 0,
      damageType: 'Bludgeoning', range,
      description: source.system.description,
    });
    expect(attackSource(attack, actor.items.contents)).toBe(source);
    expect(source.system.linkedItemIds).toEqual([attack.id]);
    await source._onCreate({}, {}, undefined);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it('does not grant an Attack to ordinary Gear and rejects invalid configured defaults', async () => {
    const source = new DCCItem({
      id: 'gear', type: 'gear', name: 'Gear', system: { linkedItemIds: [] },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    source.flags = { 'dungeon-crawler-carl': { grantedAttack: { die: '2d6' } } };
    await expect(source._onCreate({}, {}, undefined)).rejects.toThrow('Invalid Attack defaults');
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('lets a Race application manage Attack creation synchronously', async () => {
    const source = new DCCItem({
      id: 'source', type: 'skill', name: 'Bow',
      system: { rank: 0, isAttack: true, linkedItemIds: [] },
    });
    const actor = actorWith(source);
    await source._onCreate({}, { dccSkipGrantedAttack: true }, undefined);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('creates and links one Attack from an owned Skill/Spell, idempotently', async () => {
    const source = item('spell', 'spell', [], { stat: 'intelligence', rank: 3, isAttack: true });
    source.name = 'Magic Missile';
    source.img = 'missile.svg';
    const actor = actorWith(source);

    const attack = await createGrantedAttack(source);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledWith('Item', [{
      type: 'attack',
      name: 'Magic Missile',
      img: 'icons/weapons/swords/swords-short.webp',
      system: {
        stat: 'intelligence', rank: 3, primarySkillId: 'spell',
        die: '', damageStat: '', damageBonus: 0, damageType: '', range: '', description: '',
      },
    }]);
    expect(grantedAttack(source, actor.items.contents)).toBe(attack);
    expect(attack.system.linkedItemIds).toEqual([source.id]);
    expect(source.system.linkedItemIds).toEqual([attack.id]);

    expect(await createGrantedAttack(source)).toBe(attack);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it('unlinks and deletes only the granted Attack when the flag is disabled', async () => {
    const source = item('skill', 'skill', ['attack'], { rank: 2, isAttack: false });
    const attack = item('attack', 'attack', ['skill']);
    attack.delete = vi.fn(async () => {});
    actorWith(source, attack);

    expect(await removeGrantedAttack(source)).toBe(attack);
    expect(source.system.linkedItemIds).toEqual([]);
    expect(attack.system.linkedItemIds).toEqual([]);
    expect(attack.delete).toHaveBeenCalledWith({ dccLinkedCascade: true });
  });

  it('copies structured damage defaults from a dropped attack Skill only at creation', async () => {
    const defaults = { die: '1d6', damageStat: 'strength', damageBonus: 2, damageType: 'Slashing' };
    const source = new DCCItem({
      id: 'source', type: 'skill', name: 'Axe',
      system: {
        stat: 'strength', rank: 3, isAttack: true, linkedItemIds: [],
        attackDefaults: defaults,
      },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    const attack = grantedAttack(source, actor.items.contents);
    expect(attack.system).toMatchObject({ ...defaults, stat: 'strength', rank: 3, primarySkillId: 'source' });
    attack.system.die = '2d6';
    source.system.attackDefaults = { ...defaults, die: '1d8' };
    expect(await createGrantedAttack(source)).toBe(attack);
    expect(attack.system.die).toBe('2d6');
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it('copies Skill notes and range and gives passive damage effects no To-Hit Ability', async () => {
    const source = item('source', 'skill', [], {
      stat: 'dexterity', checkType: 'passive', isAttack: true,
      description: '<p>Multiply damage by Rank.</p>', range: 'Touch',
      attackDefaults: { die: '', damageStat: '', damageBonus: 0, damageType: '' },
    });
    actorWith(source);
    const attack = await createGrantedAttack(source);
    expect(attack.system).toMatchObject({
      stat: '', die: '', range: 'Touch', description: '<p>Multiply damage by Rank.</p>',
    });
  });

  it('copies a dropped Spell damage, range, and notes without overwriting existing Attacks', async () => {
    const defaults = { die: '1d4', damageStat: 'intelligence', damageBonus: 0, damageType: 'Force' };
    const description = '<p>Base Damage: 1d4 + Int Force</p>';
    const source = new DCCItem({
      id: 'source', type: 'spell', name: 'Magic Missile',
      system: {
        stat: 'intelligence', rank: 2, isAttack: true, linkedItemIds: [],
        range: 'Within your line of sight', description, attackDefaults: defaults,
      },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    const attack = grantedAttack(source, actor.items.contents);
    expect(attack.system).toMatchObject({
      ...defaults, stat: 'intelligence', rank: 2, primarySkillId: source.id,
      range: source.system.range, description,
    });
    expect(attack.img).toBe('icons/weapons/swords/swords-short.webp');
    attack.system.die = '2d4';
    source.system.attackDefaults = { ...defaults, die: '1d8' };
    expect(await createGrantedAttack(source)).toBe(attack);
    expect(attack.system.die).toBe('2d4');
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });

  it.each(['skill', 'spell', 'weapon'])('does not copy edited Attack damage back to its granting %s', async type => {
    const defaults = { die: '1d6', damageStat: 'strength', damageBonus: 0, damageType: 'Slashing' };
    const source = new DCCItem({
      id: 'source', type,
      system: { isAttack: true, linkedItemIds: [], attackDefaults: defaults },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    const created = grantedAttack(source, actor.items.contents);
    expect(created.system).toMatchObject(defaults);

    const attack = new DCCItem({ id: created.id, type: 'attack', system: structuredClone(created.system) });
    attack.parent = actor;
    actor.items.contents[actor.items.contents.indexOf(created)] = attack;
    const originalSource = structuredClone(source.system);
    actor.updateEmbeddedDocuments.mockClear();
    const editedDamage = { die: '2d8', damageStat: 'dexterity', damageType: 'Fire' };
    Object.assign(attack.system, editedDamage);
    await attack._onUpdate({ system: editedDamage }, {}, undefined);

    expect(attack.system).toMatchObject(editedDamage);
    expect(source.system).toEqual(originalSource);
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe('DCCItem linked deletion', () => {
  it.each(['weapon', 'spell'])('deletes the Attack when its %s is removed', async type => {
    const source = new DCCItem({ id: 'source', type, system: { linkedItemIds: ['attack'] } });
    const attack = item('attack', 'attack', ['source']);
    const actor = actorWith(source, attack);
    await source._preDelete({}, {});
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith('Item', ['attack'], { dccLinkedCascade: true });
  });

  it.each(['weapon', 'spell'])('unlinks but preserves the %s when only its Attack is deleted', async type => {
    const source = item('source', type, ['attack'], { isAttack: true });
    const attack = new DCCItem({ id: 'attack', type: 'attack', system: { linkedItemIds: ['source'] } });
    const actor = actorWith(source, attack);
    await attack._preDelete({}, {});
    expect(source.system.linkedItemIds).toEqual([]);
    expect(attack.system.linkedItemIds).toEqual([]);
    expect(actor.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    if (type === 'spell') expect(source.system.isAttack).toBe(false);
  });

  it('creates a granted Attack when an attack-marked Skill/Spell is dropped on an Actor', async () => {
    const source = new DCCItem({
      id: 'source',
      type: 'spell',
      name: 'Magic Missile',
      img: 'missile.svg',
      system: { stat: 'intelligence', rank: 3, isAttack: true, linkedItemIds: [] },
    });
    const actor = actorWith(source);

    await source._onCreate({}, {}, undefined);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
    expect(grantedAttack(source, actor.items.contents)?.name).toBe('Magic Missile');
  });

  it('removes the generated Attack when an owned source is no longer marked as an Attack', async () => {
    const source = new DCCItem({
      id: 'source',
      type: 'skill',
      name: 'Bow',
      system: { stat: 'dexterity', rank: 2, isAttack: true, linkedItemIds: [] },
    });
    const actor = actorWith(source);
    await source._onCreate({}, {}, undefined);
    const attack = grantedAttack(source, actor.items.contents);

    source.system.isAttack = false;
    await source._onUpdate({ system: { isAttack: false } }, {}, undefined);
    expect(attack.delete).toHaveBeenCalledWith({ dccLinkedCascade: true });
    expect(grantedAttack(source, actor.items.contents)).toBeNull();
  });

  it('deletes the mutually linked component with a recursion guard', async () => {
    const source = new DCCItem({
      id: 'source',
      type: 'skill',
      system: { linkedItemIds: ['attack'] },
    });
    const attack = item('attack', 'attack', ['source']);
    const actor = actorWith(source, attack);

    await source._preDelete({ reason: 'test' }, {});
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith(
      'Item',
      ['attack'],
      { reason: 'test', dccLinkedCascade: true },
    );
  });
});
