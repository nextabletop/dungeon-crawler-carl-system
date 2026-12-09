import { describe, it, expect, vi, beforeEach } from 'vitest';

// Glue test for DCCActor's roll entry points: which formulas/fields reach
// postCard and which updates follow a cast. The real card is a live gate.
vi.mock('../../module/rolls/card.mjs', () => ({
  postCard: vi.fn(async (actor, fields, formulas) => ({ fields, formulas })),
}));
const { postCard } = await import('../../module/rolls/card.mjs');
const { default: DCCActor } = await import('../../module/documents/actor.mjs');

const makeActor = (system = {}) => {
  const actor = new DCCActor({ type: 'pc', name: 'Carl', system: { mana: { value: 5, max: 10 }, autoEnableCast: true, ...system } });
  actor.update = vi.fn(async () => actor);
  actor.items = { contents: [] };
  return actor;
};
let nextId = 0;
const makeItem = (type, name, system = {}, derived = {}) => {
  const item = { id: `i${++nextId}`, type, name, system: { ...system, derived } };
  item.update = vi.fn(async () => item);
  return item;
};

beforeEach(() => postCard.mockClear());

/** Owned item: parented to `actor`. */
const own = (actor, item) => {
  item.parent = actor;
  actor.items ??= { contents: [] };
  if (!actor.items.contents.includes(item)) actor.items.contents.push(item);
  return item;
};

describe('rollSkill', () => {
  it('rolls 1d20 + skillBonus tagged with the check type', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('skill', 'Knives', { checkType: 'opposed' }, { skillBonus: 4 })));
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Knives', tag: 'DCC.CheckType.opposed' });
    expect(formulas).toEqual({ roll: '1d20 + 4' });
  });

  describe('rollSkillCheck', () => {
    it('rolls a utility d20 against base Rank and reports equality as Success without changing Rank', async () => {
      const actor = makeActor();
      const skill = own(actor, makeItem('skill', 'Bow', {
        rank: 7,
      }, { rankEffective: 10 }));
      await actor.rollSkillCheck(skill);
      const [, fields, formulas] = postCard.mock.calls[0];
      expect(formulas).toEqual({ roll: '1d20' });
      expect(fields).toBeTypeOf('function');
      expect(fields({ check: { total: 7, d20: 7 } })).toEqual({
        name: 'Bow',
        tag: 'DCC.Advance.SkillCheck',
        dc: 7,
        result: 'DCC.Advance.Success',
        utility: true,
      });
      expect(skill.system.rank).toBe(7);
      expect(skill.update).not.toHaveBeenCalled();
    });

    it('reports Failure below base Rank', async () => {
      const actor = makeActor();
      await actor.rollSkillCheck(own(actor, makeItem('spell', 'Rootfoot', { rank: 7 })));
      const fields = postCard.mock.calls[0][1];
      expect(fields({ check: { total: 6, d20: 6 } }).result).toBe('DCC.Advance.Failure');
    });

    it('refuses Passive, unowned, non-skill, and non-PC rows', async () => {
      const actor = makeActor();
      await actor.rollSkillCheck(own(actor, makeItem('skill', 'Aura', { rank: 2, checkType: 'passive' })));
      await actor.rollSkillCheck(makeItem('skill', 'Unowned', { rank: 2 }));
      await actor.rollSkillCheck(own(actor, makeItem('weapon', 'Sword', { rank: 2 })));
      const mob = new DCCActor({ type: 'mob', name: 'Goblin', system: {} });
      await mob.rollSkillCheck(own(mob, makeItem('skill', 'Sneak', { rank: 2 })));
      expect(postCard).not.toHaveBeenCalled();
    });
  });
  it('an Opposed skill names the opposing stat in its tag', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('skill', 'Persuade', {
      checkType: 'opposed', opposedStat: 'charisma',
    }, { skillBonus: 4 })));
    expect(postCard.mock.calls[0][1].tag).toBe('CHA-DCC.CheckType.opposed');
  });
  it('a Passive skill posts its description without a d20', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('skill', 'Powerful', {
      checkType: 'passive', description: '<p>Multiply damage.</p><p>Rank 2: +1</p>',
    }, { skillBonus: 2 })));
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Powerful', tag: 'DCC.CheckType.passive', note: 'Multiply damage.\nRank 2: +1' });
    expect(formulas).toEqual({});
  });
  it('a spell routes to castSpell (spends mana)', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 })));
    expect(postCard.mock.calls[0][1].cost).toBe(3);
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
  });
  it('no derived bonus -> no card', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('skill', 'X')));
    expect(postCard).not.toHaveBeenCalled();
  });
});

describe('rollUntrainedSkill', () => {
  const makeCrawler = () => {
    const actor = makeActor({ stats: { dexterity: { modifier: 3 }, strength: { modifier: -2 } } });
    actor.isOwner = true;
    actor.createEmbeddedDocuments = vi.fn();
    return actor;
  };

  it.each([
    ['Attack', true, 'dexterity', '2d20kl1 + 3'],
    ['Utility', false, 'strength', '2d20kl1 - 2'],
  ])('rolls an unowned %s Skill without adding it', async (name, isAttack, stat, formula) => {
    const actor = makeCrawler();
    const skill = makeItem('skill', name, { isAttack, stat, rank: 7, checkType: 'opposed', opposedStat: 'charisma' });
    await actor.rollUntrainedSkill(skill);
    expect(postCard.mock.calls[0][1]).toEqual({
      name, tag: 'CHA-DCC.CheckType.opposed', advantage: 'DCC.Untrained.CardLabel',
    });
    expect(postCard.mock.calls[0][2]).toEqual({ roll: formula });
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(actor.update).not.toHaveBeenCalled();
    expect(skill.update).not.toHaveBeenCalled();
  });

  it('rejects Passive Skills, Spells, invalid Stats and Skills already owned', async () => {
    const actor = makeCrawler();
    const tests = [
      makeItem('skill', 'Passive', { stat: 'dexterity', checkType: 'passive' }),
      makeItem('spell', 'Spell', { stat: 'dexterity' }),
      makeItem('skill', 'Invalid', { stat: 'luck' }),
      makeItem('skill', '  owned ', { stat: 'dexterity' }),
    ];
    own(actor, makeItem('skill', 'Owned', { rank: 1 }));
    for (const skill of tests) await expect(actor.rollUntrainedSkill(skill)).rejects.toThrow();
    actor.isOwner = false;
    await expect(actor.rollUntrainedSkill(makeItem('skill', 'Other', { stat: 'dexterity' }))).rejects.toThrow();
    expect(postCard).not.toHaveBeenCalled();
  });

  it('reports an unavailable derived Stat modifier', async () => {
    const actor = makeCrawler();
    await expect(actor.rollUntrainedSkill(makeItem('skill', 'Bow', { stat: 'charisma' })))
      .rejects.toThrow('DCC.Untrained.InvalidStat');
    expect(postCard).not.toHaveBeenCalled();
  });
});

describe('rollAttack', () => {
  it('invalidates an aimed hit when the target or actor changes and respects natural 20', async () => {
    const savedTargets = game.user.targets;
    const savedUi = globalThis.ui;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    const target = { document: { uuid: 'Scene.s.Token.a' }, actor: { type: 'pc', system: {} } };
    game.user.targets = new Set([target]);
    try {
      const actor = makeActor();
      const aiming = own(actor, makeItem('skill', 'Aiming', {
        rank: 1, attackDefaults: { die: '1d4' }, upgradeTiers: [],
      }));
      const attack = own(actor, makeItem('attack', 'Crossbow', { attackKind: 'ranged', aimingSkillId: aiming.id }, {
        toHit: 0, damageBase: 0, damageDice: '1d6',
      }));
      const options = { checkOptions: { mode: 'adv', modifier: 0, difficulty: 100 } };
      const critical = { message: {}, check: { total: 20, dice: [{ faces: 20, results: [{ result: 20, active: true }] }] } };
      postCard.mockResolvedValueOnce(critical);
      await actor.rollAttack(attack, 'toHit', options);
      target.document.uuid = 'Scene.s.Token.b';
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      target.document.uuid = 'Scene.s.Token.a';
      await actor._onUpdate({}, {}, game.user.id);
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      postCard.mockResolvedValueOnce(critical);
      await actor.rollAttack(attack, 'toHit', options);
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls.at(-1)[2]).toEqual({ damage: '1d6+1d4' });
    } finally { game.user.targets = savedTargets; globalThis.ui = savedUi; }
  });

  it('requires a single visible target or an explicit Difficulty for Aiming', async () => {
    const savedTargets = game.user.targets;
    const savedUi = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    try {
      const actor = makeActor();
      const aiming = own(actor, makeItem('skill', 'Aiming', {
        rank: 1, attackDefaults: { die: '1d4' }, upgradeTiers: [],
      }));
      const attack = own(actor, makeItem('attack', 'Bow', { attackKind: 'ranged', aimingSkillId: aiming.id }, {
        toHit: 1, damageBase: 0, damageDice: '1d6',
      }));
      game.user.targets = new Set();
      expect(await actor.rollAttack(attack)).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Aiming.DifficultyRequired');
      const options = { checkOptions: { mode: 'normal', modifier: 0, difficulty: 10 } };
      postCard.mockResolvedValueOnce({ message: {}, check: { total: 11, dice: [{ faces: 20, results: [{ result: 10, active: true }] }] } });
      await actor.rollAttack(attack, 'toHit', options);
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls.at(-1)[2]).toEqual({ damage: '1d6+1d4' });
      game.user.targets = new Set([{ document: { uuid: 'hidden', hidden: true } }]);
      expect(await actor.rollAttack(attack, 'toHit', options)).toBeNull();
      game.user.targets = new Set([{ document: { uuid: 'a' } }, { document: { uuid: 'b' } }]);
      expect(await actor.rollAttack(attack, 'toHit', options)).toBeNull();
    } finally { game.user.targets = savedTargets; globalThis.ui = savedUi; }
  });

  it('requires a resolved successful aimed attack before adding its damage', async () => {
    const savedTargets = game.user.targets;
    const savedUi = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    const target = { document: { uuid: 'Scene.s.Token.t' }, actor: { type: 'mob', system: { mobEvade: 15 } } };
    game.user.targets = new Set([target]);
    try {
      const actor = makeActor();
      const bow = own(actor, makeItem('skill', 'Bow', { description: '<p>Ranged Attack, Dex</p>', checkType: 'evade' }));
      const aiming = own(actor, makeItem('skill', 'Aiming', {
        rank: 5, attackDefaults: { die: '1d4' }, upgradeTiers: [{ rank: 5, damageDie: '1d4' }],
      }, { rankEffective: 5 }));
      const attack = own(actor, makeItem('attack', 'Bow', { primarySkillId: bow.id, aimingSkillId: aiming.id }, {
        toHit: 4, damageBase: 1, damageDice: '1d6',
      }));
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Aiming.SuccessRequired');
      postCard.mockResolvedValueOnce({ message: {}, check: { total: 17, dice: [{ faces: 20, results: [{ result: 8, active: true }] }] } });
      await actor.rollAttack(attack);
      expect(postCard.mock.calls.at(-1)[2]).toEqual({ roll: '2d20kl1 + 9' });
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls.at(-1)[2]).toEqual({ damage: '1d6+1d4+1d4 + 1' });
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Aiming.SuccessRequired');
      target.actor.system.mobEvade = undefined;
      expect(await actor.rollAttack(attack)).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Aiming.DifficultyRequired');
      postCard.mockResolvedValueOnce({ message: {}, check: { total: 3, dice: [{ faces: 20, results: [{ result: 1, active: true }] }] } });
      await actor.rollAttack(attack, 'toHit', { checkOptions: { mode: 'normal', modifier: 0, difficulty: 10 } });
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Aiming.SuccessRequired');
    } finally { game.user.targets = savedTargets; globalThis.ui = savedUi; }
  });

  it('blocks Skullcracker when the selected target is not the same size', async () => {
    const savedTargets = game.user.targets;
    const savedUi = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    const target = { document: {}, actor: { system: { size: '3' } } };
    game.user.targets = new Set([target]);
    try {
      const actor = makeActor({ size: 'M' });
      const attack = own(actor, makeItem('attack', 'Noggin Nocker', {}, {
        toHit: 4, damageBase: 0, damageDice: '2d4', damageEffectMode: 'skullcracker',
      }));
      expect(await actor.rollAttack(attack)).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Skullcracker.differentSize');
      target.actor.system.size = '4';
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls.at(-1)[2]).toEqual({ damage: '2d4' });
    } finally { game.user.targets = savedTargets; globalThis.ui = savedUi; }
  });

  it('snapshots selected targets for to-hit, but not damage or non-attack Skills', async () => {
    const savedTargets = game.user.targets;
    game.user.targets = new Set([{
      document: { name: 'Goblin' }, actor: { type: 'mob', system: { mobEvade: 15 } },
    }]);
    try {
      const actor = makeActor();
      const attack = own(actor, makeItem('attack', 'Dagger', {}, {
        toHit: 4, damageBase: 1, damageDice: '1d4',
      }));
      await actor.rollAttack(attack, 'toHit');
      expect(postCard.mock.calls.at(-1)[3].attackTargets).toMatchObject([{ difficulty: 15 }]);
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls.at(-1)[3]).not.toHaveProperty('attackTargets');
      await actor.rollSkill(own(actor, makeItem('skill', 'Stealth', {}, { skillBonus: 3 })));
      expect(postCard.mock.calls.at(-1)[3]).not.toHaveProperty('attackTargets');
    } finally { game.user.targets = savedTargets; }
  });

  it('passes targeted attack Spells through the cast path and spends mana once', async () => {
    const savedTargets = game.user.targets;
    game.user.targets = new Set([{
      document: { name: 'Goblin' }, actor: { type: 'mob', system: { mobEvade: 15 } },
    }]);
    try {
      const actor = makeActor();
      const spell = own(actor, makeItem('spell', 'Zap', {
        isAttack: true, checkType: 'evade', enabled: true,
      }, { skillBonus: 4, manaCostEffective: 3 }));
      actor.update.mockImplementation(async () => {
        game.user.targets.clear();
        return actor;
      });
      await actor.castSpell(spell);
      expect(postCard.mock.calls.at(-1)[3].attackTargets).toMatchObject([{ difficulty: 15 }]);
      expect(actor.update).toHaveBeenCalledOnce();
      expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
      game.user.targets.add({ document: { name: 'Goblin' }, actor: { type: 'mob', system: { mobEvade: 15 } } });
      spell.system.checkType = 'opposed';
      await actor.castSpell(spell);
      expect(postCard.mock.calls.at(-1)[3].attackTargets).toMatchObject([{ difficulty: null }]);
    } finally { game.user.targets = savedTargets; }
  });

  it('uses Mob Evade for a Weapon attack even when its linked Skill is opposed', async () => {
    const savedTargets = game.user.targets;
    game.user.targets = new Set([{
      document: { name: 'Goblin' }, actor: { type: 'mob', system: { mobEvade: 15 } },
    }]);
    try {
      const actor = makeActor();
      const weapon = own(actor, makeItem('weapon', 'Sword'));
      const skill = own(actor, makeItem('skill', 'Sword', { checkType: 'opposed' }, { skillBonus: 3 }));
      const attack = own(actor, makeItem('attack', 'Sword', {
        primarySkillId: skill.id, linkedItemIds: [weapon.id],
      }, { toHit: 4 }));
      weapon.system.linkedItemIds = [attack.id];
      await actor.rollAttack(attack);
      expect(postCard.mock.calls.at(-1)[3].attackTargets).toMatchObject([{ difficulty: 15 }]);
    } finally { game.user.targets = savedTargets; }
  });

  it('leaves a missing Skill defense pending instead of assuming Evade', async () => {
    const savedTargets = game.user.targets;
    game.user.targets = new Set([{
      document: { name: 'Goblin' }, actor: { type: 'mob', system: { mobEvade: 15 } },
    }]);
    try {
      const actor = makeActor();
      const attack = own(actor, makeItem('attack', 'Attack', { primarySkillId: 'missing' }, { toHit: 4 }));
      await actor.rollAttack(attack);
      expect(postCard.mock.calls.at(-1)[3].attackTargets).toMatchObject([{ difficulty: null }]);
    } finally { game.user.targets = savedTargets; }
  });

  it('identifies a selected Damage Effect on the card and refuses a stale effect', async () => {
    const actor = makeActor();
    const attack = own(actor, makeItem('attack', 'Pugilism', { damageType: 'bludgeoning' }, {
      toHit: 6, damageBase: 2, damageDice: '1d2+1d2+1d4', damageEffectName: 'Iron Punch',
    }));
    await actor.rollAttack(attack, 'damage');
    expect(postCard.mock.calls[0][1].name).toBe('Pugilism - Iron Punch');
    expect(postCard.mock.calls[0][2]).toEqual({ damage: '1d2+1d2+1d4 + 2' });
    const savedUi = globalThis.ui;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    try {
      attack.system.derived.damageEffectInvalid = true;
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(ui.notifications.warn).toHaveBeenCalledOnce();
      expect(postCard).toHaveBeenCalledOnce();
    } finally { globalThis.ui = savedUi; }
  });

  it('blocks Powerful Strike rolls when the base damage expression is unsupported', async () => {
    const savedUi = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    try {
      const actor = makeActor();
      const attack = own(actor, makeItem('attack', 'Foot Soldier', {}, {
        toHit: 4, damageBase: 2, damageDice: '1d4 * 2', damageEffectFormulaInvalid: true,
      }));
      expect(await actor.rollAttack(attack)).toBeNull();
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(warn).toHaveBeenCalledWith('DCC.ItemSheet.InvalidPowerfulStrikeFormula');
      expect(postCard).not.toHaveBeenCalled();
    } finally { globalThis.ui = savedUi; }
  });

  it('requires an eligible target for both Smush attack and damage and uses the derived formula', async () => {
    const savedTargets = game.user.targets;
    const savedUi = globalThis.ui;
    const warn = vi.fn();
    globalThis.ui = { notifications: { warn } };
    const target = { actor: { system: { healthBarDisplay: 2, healthBarSlots: 10 } }, document: {} };
    try {
      const actor = makeActor();
      const attack = own(actor, makeItem('attack', 'Foot Soldier', {}, {
        toHit: 4, damageBase: 2, damageDice: '1d4', damageFormula: '(1d4 + 2) * 2',
        damageEffectMode: 'smush', damageEffectRank: 1, damageEffectName: 'Smush',
      }));
      game.user.targets = new Set();
      expect(await actor.rollAttack(attack)).toBeNull();
      expect(warn).toHaveBeenCalledWith('DCC.Smush.target');
      game.user.targets.add(target);
      await actor.rollAttack(attack);
      await actor.rollAttack(attack, 'damage');
      expect(postCard.mock.calls[1][2]).toEqual({ damage: '(1d4 + 2) * 2' });
      target.actor.system.healthBarDisplay = 3;
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('DCC.Smush.aboveThreshold');
      expect(postCard).toHaveBeenCalledTimes(2);
    } finally {
      game.user.targets = savedTargets;
      globalThis.ui = savedUi;
    }
  });
  it('rolls a Crawler Mob attack bonus without adding Floor', async () => {
    const mob = new DCCActor({ type: 'mob', name: 'Carl', system: { mobCrawlerAttacks: true, floor: 3 } });
    const attack = own(mob, makeItem('attack', 'Foot Soldier', {}, { toHit: 10 }));
    await mob.rollAttack(attack);
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 10' });
  });
  it('to-hit: 1d20 + toHit', async () => {
    const actor = makeActor();
    await actor.rollAttack(own(actor, makeItem('attack', 'Dagger', { die: '1d4', damageType: 'piercing' }, { toHit: 4, damageBase: 0 })), 'toHit');
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Dagger', tag: 'DCC.Roll.ToHit' });
    expect(formulas).toEqual({ roll: '1d20 + 4' });
  });
  it('does not roll a Crawler Attack with no To-Hit', async () => {
    const actor = makeActor();
    const attack = own(actor, makeItem('attack', 'Iron Punch', {}, {
      hasToHit: false, toHit: null, damageBase: 0, damageDice: '1d2+1d6',
    }));
    expect(await actor.rollAttack(attack, 'toHit')).toBeNull();
    expect(await actor.useHotlistItem(attack)).toBeNull();
    expect(postCard).not.toHaveBeenCalled();
  });
  it('damage: die + damageBase with the damage type', async () => {
    const actor = makeActor();
    await actor.rollAttack(own(actor, makeItem('attack', 'Dagger', { die: '1d4', damageType: 'piercing' }, { toHit: 4, damageBase: 2, damageDice: '1d4' })), 'damage');
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Dagger', tag: 'DCC.Roll.Damage', type: 'piercing' });
    expect(formulas).toEqual({ damage: '1d4 + 2' });
  });
  it('damage with a blank die rolls damageBase alone', async () => {
    const actor = makeActor();
    await actor.rollAttack(own(actor, makeItem('attack', 'Punch', { die: '', damageType: '' }, { damageBase: 3, damageDice: '' })), 'damage');
    expect(postCard.mock.calls[0][2]).toEqual({ damage: '3' });
  });
  it('damage includes roll-time modifier dice from derivation', async () => {
    const actor = makeActor();
    const item = makeItem('attack', 'Dagger', { die: '1d4' }, {
      damageBase: 2, damageModifierDice: '+1d6', damageDice: '1d4+1d6',
    });
    await actor.rollAttack(own(actor, item), 'damage');
    expect(postCard.mock.calls[0][2]).toEqual({ damage: '1d4+1d6 + 2' });
  });
  it.each([
    ['', 3, '3'],
    ['+1d4', 0, '0+1d4'],
    ['-1d4', 2, '0-1d4 + 2'],
  ])('Mob damage rolls normalized dice %j with base %i', async (damageDice, damageBase, formula) => {
    const mob = new DCCActor({ type: 'mob', name: 'Goblin', system: {} });
    const attack = own(mob, makeItem('attack', 'Aura', { die: 'none' }, {
      noDamage: false, damageBase, damageDice,
    }));
    await mob.rollAttack(attack, 'damage');
    expect(postCard.mock.calls[0][2]).toEqual({ damage: formula });
  });
  it('a Spell-linked Attack rolls its own damage fields', async () => {
    const attack = makeItem('attack', 'Firebolt', { die: '2d6', damageType: 'fire' }, { damageBase: 1, damageDice: '2d6' });
    const actor = makeActor();
    await actor.rollAttack(own(actor, attack), 'damage');
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields.type).toBe('fire');
    expect(formulas).toEqual({ damage: '2d6 + 1' });
  });
  it('a Spell-linked Attack to-hit casts the source Spell (dual entry)', async () => {
    const actor = makeActor();
    const spell = own(actor, makeItem('spell', 'Firebolt', { enabled: true }, { skillBonus: 2, manaCostEffective: 1 }));
    const attack = own(actor, makeItem('attack', 'Firebolt Attack', {
      linkedItemIds: [spell.id],
    }, { toHit: 9 }));
    spell.system.linkedItemIds = [attack.id];
    await actor.rollAttack(attack, 'toHit');
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 2' });
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 4 });
  });
  it('rolls a Crawler Mob Spell Attack bonus while spending the Spell mana', async () => {
    const mob = new DCCActor({ type: 'mob', name: 'Elle', system: {
      mobCrawlerAttacks: true, mana: { value: 5, max: 12 },
    } });
    mob.update = vi.fn(async () => mob);
    const spell = own(mob, makeItem('spell', 'Frost Scar', { enabled: true }, { skillBonus: 4, manaCostEffective: 2 }));
    const attack = own(mob, makeItem('attack', 'Frost Scar', { linkedItemIds: [spell.id] }, { toHit: 7 }));
    spell.system.linkedItemIds = [attack.id];
    await mob.rollAttack(attack, 'toHit');
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 7' });
    expect(mob.update).toHaveBeenCalledWith({ 'system.mana.value': 3 });
  });
  it('an alternate Skill Use rolls its own To-Hit, name, and range', async () => {
    const actor = makeActor();
    const attack = own(actor, makeItem('attack', 'Dagger', {}, {
      toHit: 5,
      skillUses: [{ label: 'thrown', toHit: 9, range: '20ft', damageBase: 2, damageDice: '1d4' }],
    }));
    await actor.rollAttack(attack, 'toHit', { skillUseIndex: 0 });
    expect(postCard.mock.calls[0][1]).toEqual({
      name: 'Dagger (thrown)',
      tag: 'DCC.Roll.ToHit',
      range: '20ft',
    });
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 9' });
  });
  it('an alternate Skill Use rolls its own unlocked damage dice', async () => {
    const actor = makeActor();
    const attack = own(actor, makeItem('attack', 'Dagger', { damageType: 'piercing' }, {
      damageBase: 2,
      damageDice: '1d4',
      skillUses: [{ label: 'thrown', toHit: 9, range: '20ft', damageBase: 2, damageDice: '1d4+1d6' }],
    }));
    await actor.rollAttack(attack, 'damage', { skillUseIndex: 0 });
    expect(postCard.mock.calls[0][1]).toEqual({
      name: 'Dagger (thrown)',
      tag: 'DCC.Roll.Damage',
      type: 'piercing',
      range: '20ft',
    });
    expect(postCard.mock.calls[0][2]).toEqual({ damage: '1d4+1d6 + 2' });
  });
  it('uses the selected Skill Use No Damage state rather than the primary state', async () => {
    const savedUi = globalThis.ui;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    try {
      const actor = makeActor();
      const attack = own(actor, makeItem('attack', 'Aura', {}, {
        noDamage: true, damageBase: 0, damageDice: '',
        skillUses: [
          { noDamage: false, damageBase: 0, damageDice: '+1d4' },
          { noDamage: true, damageBase: 0, damageDice: '' },
        ],
      }));
      await actor.rollAttack(attack, 'damage', { skillUseIndex: 0 });
      expect(postCard.mock.calls[0][2]).toEqual({ damage: '0+1d4' });
      await actor.rollAttack(attack, 'damage', { skillUseIndex: 1 });
      expect(postCard).toHaveBeenCalledOnce();
      expect(ui.notifications.warn).toHaveBeenCalledOnce();
    } finally { globalThis.ui = savedUi; }
  });
  it('an alternate use of a Spell-granted Attack rolls normally without casting the source Spell', async () => {
    const actor = makeActor();
    const spell = own(actor, makeItem('spell', 'Magic Missile', { linkedItemIds: [] }, {
      skillBonus: 3, manaCostEffective: 2,
    }));
    const attack = own(actor, makeItem('attack', 'Magic Missile', { linkedItemIds: [spell.id] }, {
      toHit: 3,
      skillUses: [{ label: 'aimed', toHit: 7, range: '' }],
    }));
    spell.system.linkedItemIds = [attack.id];
    await actor.rollAttack(attack, 'toHit', { skillUseIndex: 0 });
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 7' });
    expect(actor.update).not.toHaveBeenCalled();
  });
  it('does not roll a Mob Attack with no To-Hit, but still rolls its damage', async () => {
    const mob = new DCCActor({ type: 'mob', name: 'Goblin', system: {} });
    const attack = own(mob, makeItem('attack', 'Aura', { damageType: 'fire' }, {
      toHit: 0, mobToHitNone: true, damageBase: 2, damageDice: '1d6',
      skillUses: [{ label: 'alternate', toHit: 0, mobToHitNone: true }],
    }));
    expect(await mob.rollAttack(attack, 'toHit')).toBeNull();
    expect(await mob.rollAttack(attack, 'toHit', { skillUseIndex: 0 })).toBeNull();
    expect(postCard).not.toHaveBeenCalled();
    await mob.rollAttack(attack, 'damage');
    expect(postCard).toHaveBeenCalledTimes(1);
    expect(postCard.mock.calls[0][2]).toEqual({ damage: '1d6 + 2' });
  });
  it('refuses primary and alternate No Damage Mob rolls with a notification', async () => {
    const savedUi = globalThis.ui;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    try {
      const mob = new DCCActor({ type: 'mob', name: 'Goblin', system: {} });
      const attack = own(mob, makeItem('attack', 'Aura', {}, {
        noDamage: true, damageBase: 0, damageDice: '',
        skillUses: [{ label: 'alternate', noDamage: true }],
      }));
      expect(await mob.rollAttack(attack, 'damage')).toBeNull();
      expect(await mob.rollAttack(attack, 'damage', { skillUseIndex: 0 })).toBeNull();
      expect(postCard).not.toHaveBeenCalled();
      expect(ui.notifications.warn).toHaveBeenCalledTimes(2);
      expect(ui.notifications.warn).toHaveBeenCalledWith('DCC.Roll.NoDamageWarning');
    } finally {
      globalThis.ui = savedUi;
    }
  });
  it.each(['pc', 'vehicle'])('refuses no-damage rolls for %s', async type => {
    const actor = new DCCActor({ type, system: {} });
    const attack = own(actor, makeItem('attack', 'Aura', {}, { noDamage: true, damageBase: 0, damageDice: '' }));
    const savedUi = globalThis.ui;
    globalThis.ui = { notifications: { warn: vi.fn() } };
    try {
      expect(await actor.rollAttack(attack, 'damage')).toBeNull();
      expect(ui.notifications.warn).toHaveBeenCalledOnce();
      expect(postCard).not.toHaveBeenCalled();
    } finally { globalThis.ui = savedUi; }
  });
  it.each([
    [true, true, { range: '20ft', notes: 'Reach. · Push.' }],
    [true, false, { range: '20ft' }],
    [false, true, { notes: 'Reach. · Push.' }],
    [false, false, {}],
  ])('applies independent chat settings to both Attack rolls (%s, %s)', async (showRangeInChat, showNotesInChat, extras) => {
    const actor = makeActor({ showRangeInChat, showNotesInChat });
    const attack = own(actor, makeItem('attack', 'Spear', {
      range: ' 20ft ', description: '<p>Reach.</p><p>Push.</p>',
    }, { toHit: 4, damageBase: 1, damageDice: '1d6' }));
    await actor.rollAttack(attack, 'toHit');
    await actor.rollAttack(attack, 'damage');
    const fields = postCard.mock.calls.map(call => call[1]);
    for (const card of fields) {
      expect(card.range).toBe(extras.range);
      expect(card.notes).toBe(extras.notes);
    }
  });
  it('alternate To-Hit and Damage use the selected range and parent notes under the same settings', async () => {
    const actor = makeActor({ showNotesInChat: true });
    const attack = own(actor, makeItem('attack', 'Dagger', {
      range: '5ft', description: '<p>Sharp.</p>',
    }, {
      toHit: 4, damageBase: 1, damageDice: '1d4',
      skillUses: [{ label: 'thrown', toHit: 6, range: '20ft', damageBase: 1, damageDice: '1d4' }],
    }));
    for (const which of ['toHit', 'damage']) await actor.rollAttack(attack, which, { skillUseIndex: 0 });
    for (const call of postCard.mock.calls) expect(call[1]).toMatchObject({ range: '20ft', notes: 'Sharp.' });
    actor.system.showRangeInChat = false;
    actor.system.showNotesInChat = false;
    await actor.rollAttack(attack, 'toHit', { skillUseIndex: 0 });
    expect(postCard.mock.calls[2][1]).not.toHaveProperty('range');
    expect(postCard.mock.calls[2][1]).not.toHaveProperty('notes');
  });
});

describe('castSpell', () => {
  it('affordable: card with cost, mana spent, spell enabled', async () => {
    const actor = makeActor({ mana: { value: 5, max: 10 } });
    const spell = makeItem('spell', 'Zap', { enabled: false, checkType: 'unopposed' }, { skillBonus: 1, manaCostEffective: 3 });
    await actor.castSpell(own(actor, spell));
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Zap', tag: 'DCC.CheckType.unopposed', cost: 3, insufficient: false });
    expect(formulas).toEqual({ roll: '1d20 + 1' });
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
    expect(spell.update).toHaveBeenCalledTimes(1);
    expect(spell.update).toHaveBeenCalledWith({ 'system.enabled': true });
  });
  it('insufficient: card flagged, mana untouched', async () => {
    const actor = makeActor({ mana: { value: 0, max: 0 }, autoEnableCast: false });
    const spell = makeItem('spell', 'Zap', { enabled: false }, { skillBonus: 1, manaCostEffective: 3 });
    await actor.castSpell(own(actor, spell));
    expect(postCard.mock.calls[0][1].insufficient).toBe(true);
    expect(actor.update).not.toHaveBeenCalled();
    expect(spell.update).not.toHaveBeenCalled();
  });
  it('already enabled: no item update', async () => {
    const actor = makeActor();
    const spell = makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 1 });
    await actor.castSpell(own(actor, spell));
    expect(spell.update).not.toHaveBeenCalled();
  });
  it('a Passive spell spends mana and posts no d20', async () => {
    const actor = makeActor();
    const spell = makeItem('spell', 'Aura', {
      enabled: true, checkType: 'passive',
    }, { skillBonus: 2, manaCostEffective: 3 });
    await actor.castSpell(own(actor, spell));
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Aura', tag: 'DCC.CheckType.passive', cost: 3, insufficient: false });
    expect(formulas).toEqual({});
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
  });
  it.each(['Puddle Jumper Spell', 'Torch Spell'])('%s casts from the hotlist without a roll and preserves its Ability', async name => {
    const actor = makeActor();
    const spell = own(actor, makeItem('spell', name, {
      stat: 'intelligence', enabled: true, checkType: 'passive',
    }, { skillBonus: 1, manaCostEffective: 2 }));
    await actor.useHotlistItem(spell);
    expect(postCard.mock.calls[0][2]).toEqual({});
    expect(postCard.mock.calls[0][1]).toMatchObject({
      name, tag: 'DCC.CheckType.passive', cost: 2, insufficient: false,
    });
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 3 });
    expect(spell.system.stat).toBe('intelligence');
    expect(spell.update).not.toHaveBeenCalled();
  });
  it('a spell cast includes populated Duration and Cooldown metadata', async () => {
    const actor = makeActor();
    const spell = makeItem('spell', 'Rootfoot', {
      enabled: true, duration: '2 rounds', cooldown: 'Once per scene',
    }, { skillBonus: 2, manaCostEffective: 1 });
    await actor.castSpell(own(actor, spell));
    expect(postCard.mock.calls[0][1]).toEqual({
      name: 'Rootfoot',
      tag: 'DCC.CheckType.opposed',
      duration: '2 rounds',
      cooldown: 'Once per scene',
      cost: 1,
      insufficient: false,
    });
  });
  it('a spell cast omits blank Duration and Cooldown metadata', async () => {
    const actor = makeActor();
    const spell = makeItem('spell', 'Zap', {
      enabled: true, duration: ' ', cooldown: '',
    }, { skillBonus: 2, manaCostEffective: 1 });
    await actor.castSpell(own(actor, spell));
    expect(postCard.mock.calls[0][1]).not.toHaveProperty('duration');
    expect(postCard.mock.calls[0][1]).not.toHaveProperty('cooldown');
  });
  it('Spell, linked Attack, and hotlist cast paths share own extras and spend mana once per cast', async () => {
    const actor = makeActor({ showNotesInChat: true });
    const spell = own(actor, makeItem('spell', 'Zap', {
      enabled: true, range: '30ft', description: '<p>Own note.</p>', duration: '2 rounds', cooldown: 'Once',
    }, { skillBonus: 3, manaCostEffective: 1 }));
    const attack = own(actor, makeItem('attack', 'Zap Attack', {
      linkedItemIds: [spell.id], range: '60ft', description: '<p>Attack note.</p>',
    }, { toHit: 3 }));
    spell.system.linkedItemIds = [attack.id];
    await actor.castSpell(spell);
    await actor.rollAttack(attack, 'toHit');
    await actor.useHotlistItem(spell);
    await actor.useHotlistItem(attack);
    for (const call of postCard.mock.calls) expect(call[1]).toMatchObject({
      range: '30ft', notes: 'Own note.', duration: '2 rounds', cooldown: 'Once',
    });
    expect(actor.update).toHaveBeenCalledTimes(4);
  });
  it('a Passive Spell retains its description when roll notes are disabled', async () => {
    const actor = makeActor({ showNotesInChat: true });
    const spell = own(actor, makeItem('spell', 'Aura', {
      enabled: true, checkType: 'passive', range: ' ', description: '<p></p>',
      duration: '2 rounds', cooldown: 'After rest',
    }, { skillBonus: 2, manaCostEffective: 1 }));
    const attack = own(actor, makeItem('attack', 'Aura Attack', {
      linkedItemIds: [spell.id], range: '5ft', description: '<p>Fallback.</p>',
    }, { toHit: 2 }));
    spell.system.linkedItemIds = [attack.id];
    await actor.castSpell(spell);
    expect(postCard.mock.calls[0][1]).toMatchObject({
      range: '5ft', notes: 'Fallback.', duration: '2 rounds', cooldown: 'After rest',
    });
    expect(postCard.mock.calls[0][2]).toEqual({});
    actor.system.showRangeInChat = false;
    actor.system.showNotesInChat = false;
    await actor.castSpell(spell);
    expect(postCard.mock.calls[1][1]).not.toHaveProperty('range');
    expect(postCard.mock.calls[1][1].notes).toBe('Fallback.');
    expect(postCard.mock.calls[1][1]).toMatchObject({ duration: '2 rounds', cooldown: 'After rest' });
  });
  it('an unaffordable cast still includes chat extras and does not spend mana', async () => {
    const actor = makeActor({ mana: { value: 0, max: 0 }, autoEnableCast: false, showNotesInChat: true });
    const spell = own(actor, makeItem('spell', 'Zap', {
      range: '10ft', description: '<p>Shock.</p>', duration: '1 round',
    }, { skillBonus: 1, manaCostEffective: 2 }));
    await actor.castSpell(spell);
    expect(postCard.mock.calls[0][1]).toMatchObject({
      range: '10ft', notes: 'Shock.', duration: '1 round', insufficient: true,
    });
    expect(actor.update).not.toHaveBeenCalled();
  });
  it('Mob Spell casts use the same chat extras without inventing mana costs', async () => {
    const actor = makeActor({ mana: undefined, showNotesInChat: true });
    actor.type = 'mob';
    const spell = own(actor, makeItem('spell', 'Zap', {
      enabled: true, range: '10ft', description: '<p>Shock.</p>',
    }, { skillBonus: 1, manaCostEffective: 2 }));
    await actor.castSpell(spell);
    expect(postCard.mock.calls[0][1]).toMatchObject({ range: '10ft', notes: 'Shock.' });
    expect(postCard.mock.calls[0][1]).not.toHaveProperty('cost');
  });
  it('not a spell -> nothing', async () => {
    const actor = makeActor();
    await actor.castSpell(own(actor, makeItem('skill', 'Knives', {}, { skillBonus: 1 })));
    expect(postCard).not.toHaveBeenCalled();
  });
});

describe('roll options and ownership', () => {
  const speaker = { alias: 'Crew: Carl' };
  it('forwards options (speaker) to postCard for every entry point, incl. spell reroutes', async () => {
    const actor = makeActor();
    await actor.rollSkill(own(actor, makeItem('skill', 'K', {}, { skillBonus: 1 })), { speaker });
    await actor.rollAttack(own(actor, makeItem('attack', 'W', { die: '1d4' }, { toHit: 1, damageBase: 0 })), 'toHit', { speaker });
    await actor.rollAttack(own(actor, makeItem('attack', 'W', { die: '1d4' }, { toHit: 1, damageBase: 0, damageDice: '1d4' })), 'damage', { speaker });
    await actor.rollSkill(own(actor, makeItem('spell', 'S', { enabled: true }, { skillBonus: 1, manaCostEffective: 0 })), { speaker });
    const spell = own(actor, makeItem('spell', 'S', { enabled: true }, { skillBonus: 1, manaCostEffective: 0 }));
    const attack = own(actor, makeItem('attack', 'S Attack', { linkedItemIds: [spell.id] }, { toHit: 1 }));
    spell.system.linkedItemIds = [attack.id];
    await actor.rollAttack(attack, 'toHit', { speaker });
    expect(postCard).toHaveBeenCalledTimes(5);
    for (const call of postCard.mock.calls) expect(call[3]).toEqual({ speaker });
  });
  it('an item owned by another actor rolls nothing', async () => {
    const actor = makeActor();
    const other = makeActor();
    await actor.rollSkill(own(other, makeItem('skill', 'K', {}, { skillBonus: 1 })));
    await actor.rollAttack(own(other, makeItem('attack', 'W', {}, { toHit: 1 })));
    await actor.castSpell(own(other, makeItem('spell', 'S', {}, { skillBonus: 1 })));
    await actor.rollSkill(makeItem('skill', 'Unowned', {}, { skillBonus: 1 }));
    expect(postCard).not.toHaveBeenCalled();
  });
});

describe('castSpell guard and order', () => {
  it('spends mana before posting the card', async () => {
    const actor = makeActor({ mana: { value: 5, max: 10 } });
    const order = [];
    actor.update.mockImplementation(async () => { order.push('update'); return actor; });
    postCard.mockImplementationOnce(async () => { order.push('card'); return {}; });
    await actor.castSpell(own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 })));
    expect(order).toEqual(['update', 'card']);
  });
  it('concurrent casts of one spell: the second is dropped (one cost)', async () => {
    const actor = makeActor({ mana: { value: 5, max: 10 } });
    let release;
    postCard.mockImplementationOnce(() => new Promise(r => { release = () => r({}); }));
    const spell = own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 }));
    const first = actor.castSpell(spell);
    const second = await actor.castSpell(spell);
    expect(second).toBeNull();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await first;
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(postCard).toHaveBeenCalledTimes(1);
    // guard released: a later cast goes through
    await actor.castSpell(spell);
    expect(postCard).toHaveBeenCalledTimes(2);
  });
  it('concurrent casts of two different spells: the second is dropped (guard is per actor)', async () => {
    const actor = makeActor({ mana: { value: 5, max: 10 } });
    let release;
    postCard.mockImplementationOnce(() => new Promise(r => { release = () => r({}); }));
    const zap = own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 }));
    const bolt = own(actor, makeItem('spell', 'Bolt', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 }));
    const first = actor.castSpell(zap);
    expect(await actor.castSpell(bolt)).toBeNull();
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await first;
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(postCard).toHaveBeenCalledTimes(1);
  });
  it('the guard is per actor: another actor can cast meanwhile', async () => {
    const a = makeActor();
    const b = makeActor();
    let release;
    postCard.mockImplementationOnce(() => new Promise(r => { release = () => r({}); }));
    const first = a.castSpell(own(a, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1 })));
    await b.castSpell(own(b, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1 })));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await first;
    expect(postCard).toHaveBeenCalledTimes(2);
  });
  it('the guard is released when the card throws', async () => {
    const actor = makeActor();
    const spell = own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 0 }));
    postCard.mockImplementationOnce(async () => { throw new Error('boom'); });
    await expect(actor.castSpell(spell)).rejects.toThrow('boom');
    await actor.castSpell(spell);
    expect(postCard).toHaveBeenCalledTimes(2);
  });
  it('a Mob spends its mana and reports the cost when casting', async () => {
    const mob = new DCCActor({ type: 'mob', name: 'Goblin', system: { mana: { value: 5, max: 10 } } });
    mob.update = vi.fn();
    const spell = own(mob, makeItem('spell', 'Hex', { enabled: true, checkType: 'opposed' }, { skillBonus: 2, manaCostEffective: 3 }));
    await expect(mob.castSpell(spell)).resolves.toBeDefined();
    expect(mob.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
    const [, fields, formulas] = postCard.mock.calls[0];
    expect(fields).toMatchObject({ name: 'Hex', tag: 'DCC.CheckType.opposed', cost: 3, insufficient: false });
    expect(formulas).toEqual({ roll: '1d20 + 2' });
  });
});

describe('useHotlistItem', () => {
  const speaker = { alias: 'Crew: Carl' };
  it('spell -> castSpell (mana spent)', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('spell', 'Zap', { enabled: true }, { skillBonus: 1, manaCostEffective: 3 })));
    expect(postCard.mock.calls[0][1]).toMatchObject({ name: 'Zap', cost: 3 });
    expect(actor.update).toHaveBeenCalledWith({ 'system.mana.value': 2 });
  });
  it('Attack -> to-hit roll', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('attack', 'Dagger', { die: '1d4' }, { toHit: 4, damageBase: 0 })));
    expect(postCard.mock.calls[0][1]).toEqual({ name: 'Dagger', tag: 'DCC.Roll.ToHit' });
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 4' });
  });
  it('skill -> skill check', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('skill', 'Knives', { checkType: 'opposed' }, { skillBonus: 2 })));
    expect(postCard.mock.calls[0][2]).toEqual({ roll: '1d20 + 2' });
  });
  it('gear -> a roll-less card with the plain-text description', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('gear', 'Rations', { description: '<p>Eat &amp; heal</p>' })), { speaker });
    const [, fields, formulas, options] = postCard.mock.calls[0];
    expect(fields).toEqual({ name: 'Rations', tag: 'TYPES.Item.gear', note: 'Eat & heal' });
    expect(formulas).toEqual({});
    expect(options).toEqual({ speaker });
  });
  it('gear without a description -> card with no note', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('gear', 'Rope', {})));
    expect(postCard.mock.calls[0][1]).toEqual({ name: 'Rope', tag: 'TYPES.Item.gear', note: '' });
  });
  it('forwards options for rolls too', async () => {
    const actor = makeActor();
    await actor.useHotlistItem(own(actor, makeItem('attack', 'W', {}, { toHit: 1 })), { speaker });
    expect(postCard.mock.calls[0][3]).toEqual({ speaker });
  });
  it('an item not owned by this actor -> null, nothing posted', async () => {
    const actor = makeActor();
    expect(await actor.useHotlistItem(own(makeActor(), makeItem('gear', 'Rope', {})))).toBeNull();
    expect(await actor.useHotlistItem(makeItem('gear', 'Rope', {}))).toBeNull();
    expect(postCard).not.toHaveBeenCalled();
  });
});
