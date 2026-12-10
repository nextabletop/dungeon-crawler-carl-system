import { describe, it, expect } from 'vitest';
import { deriveCreature, deriveVehicle } from '../../module/rules/derive.mjs';
import { damageFormula } from '../../module/rules/combat.mjs';

// Port of R20 recalcAll (character-sheet/source/javascript/_engine.js:313-442).

const stats = (over = {}) => Object.fromEntries(
  ['strength', 'intelligence', 'constitution', 'dexterity', 'charisma'].map((s) => [s, { base: over[s] ?? 1 }]),
);

const pc = (over = {}) => ({
  type: 'pc', level: 1, floor: 1, healthBar: 10, armor: 0, moveBase: 20, stepBase: 10,
  stats: stats(), manaStat: 'intelligence', modifiers: [], items: [], ...over,
});

const attack = (id, name, system = {}) => ({
  id, type: 'attack', name,
  system: { stat: 'strength', rank: 0, die: '1d6', damageStat: '', damageBonus: 0, damageType: 'slashing', linkedItemIds: [], ...system },
});
const skill = (id, name, system = {}) => ({
  id, type: 'skill', name, system: { stat: 'dexterity', rank: 0, enabled: true, class: '', ...system },
});
const spell = (id, name, system = {}) => ({
  id, type: 'spell', name,
  system: {
    stat: 'intelligence', rank: 0, enabled: true, class: '', manaCost: 0,
    ...system,
  },
});

describe('deriveCreature — stats, health, defenses', () => {
  it('fresh PC: all stat mods 1, healthPoints 10/10, evade 1, move 20, step 10, manaMax 1', () => {
    const d = deriveCreature(pc());
    for (const s of Object.values(d.stats)) expect(s).toEqual({ base: 1, enhancement: 1, modifier: 1 });
    expect(d.healthBarSlots).toBe(10);
    expect(d.healthBar).toBe(10);
    expect(d.healthPoints).toEqual({ value: 10, max: 10 });
    expect(d.evade).toBe(1);
    expect(d.damageResistance).toBe(0);
    expect(d.move).toBe(20);
    expect(d.step).toBe(10);
    expect(d.manaMax).toBe(1);
    expect(d.unresolved).toEqual([]);
  });

  it('CON base 50 -> con mod 6 -> healthPoints.max 60', () => {
    const d = deriveCreature(pc({ stats: stats({ constitution: 50 }) }));
    expect(d.stats.constitution.modifier).toBe(6);
    expect(d.healthPoints.max).toBe(60);
    expect(d.healthPoints.value).toBe(60);
  });

  it.each(['strength', 'intelligence', 'constitution', 'dexterity', 'charisma'])('uses the selected %s modifier for health', (healthStat) => {
    const d = deriveCreature(pc({ healthStat, healthBar: 6, stats: stats({ [healthStat]: 20 }) }));
    expect(d.healthModifier).toBe(5);
    expect(d.healthPoints).toEqual({ value: 30, max: 50 });
  });

  it('uses the modified selected Stat and defaults old actors to Constitution', () => {
    const source = pc({ healthBar: 6, stats: stats({ constitution: 6, charisma: 10 }) });
    expect(deriveCreature(source).healthPoints).toEqual({ value: 18, max: 30 });
    const selected = deriveCreature({ ...source, healthStat: 'charisma', modifiers: [{ target: 'charisma', value: '10' }] });
    expect(selected.healthPoints).toEqual({ value: 30, max: 50 });
    expect(selected.stats.constitution.modifier).toBe(3);
  });

  it('flat stat modifier: strength +2 on base 1 -> enhancement 3 -> modifier 2', () => {
    const d = deriveCreature(pc({ modifiers: [{ target: 'strength', value: '2' }] }));
    expect(d.stats.strength).toEqual({ base: 1, enhancement: 3, modifier: 2 });
  });

  it('percent stat modifier: strength 100% on base 10 -> enhancement 20 -> modifier 5', () => {
    const d = deriveCreature(pc({ stats: stats({ strength: 10 }), modifiers: [{ target: 'strength', value: '100%' }] }));
    expect(d.stats.strength).toEqual({ base: 10, enhancement: 20, modifier: 5 });
  });

  it('mob level 3 -> healthBarSlots 3, healthBar 10 clamped to 3', () => {
    const d = deriveCreature(pc({ type: 'mob', level: 3, healthBar: 10 }));
    expect(d.healthBarSlots).toBe(3);
    expect(d.healthBar).toBe(3);
    expect(d.healthPoints).toEqual({ value: 3, max: 3 });
  });

  it('manaMax reads the configured mana stat enhancement plus mana modifiers', () => {
    const d = deriveCreature(pc({ stats: stats({ charisma: 12 }), manaStat: 'charisma', modifiers: [{ target: 'mana', value: '3' }] }));
    expect(d.manaMax).toBe(15);
  });

  it('evade uses the enhanced dex mod; damageResistance/move/step apply their modifiers', () => {
    const d = deriveCreature(pc({
      stats: stats({ dexterity: 10 }), armor: 2, moveBase: 30,
      modifiers: [{ target: 'evade', value: '1' }, { target: 'damage_resistance', value: '50%' }, { target: 'move', value: '5' }, { target: 'step', value: '2' }],
    }));
    expect(d.evade).toBe(5);
    expect(d.damageResistance).toBe(3);
    expect(d.move).toBe(35);
    expect(d.step).toBe(12);
    expect(d.moveBonus).toBe(5);
    expect(d.stepBonus).toBe(2);
  });

  it('fresh creature returns moveBonus 0 and stepBonus 0', () => {
    const d = deriveCreature(pc());
    expect(d.moveBonus).toBe(0);
    expect(d.stepBonus).toBe(0);
  });

  it('movement bonuses reflect flat and percentage effects on the editable bases', () => {
    const d = deriveCreature(pc({
      moveBase: 20, stepBase: 10,
      modifiers: [
        { target: 'move', value: '5' }, { target: 'move', value: '50%' },
        { target: 'step', value: '-3' }, { target: 'step', value: '-50%' },
      ],
    }));
    expect(d).toMatchObject({ move: 37, moveBonus: 17, step: 3, stepBonus: -7 });
  });

  it('mob strip uses editable bases plus Floor and combines effective Move and Step', () => {
    const d = deriveCreature(pc({ type: 'mob', level: 5, floor: 3, stats: stats({ strength: 20, dexterity: 6 }) }));
    expect(d).toMatchObject({ mobEvade: 13, mobSurprise: 13, mobMove: 30 });
    const modified = deriveCreature(pc({
      type: 'mob', floor: 3, mobEvadeBase: 8, surpriseBase: 0,
      moveBase: 20, stepBase: 10,
      modifiers: [{ target: 'evade', value: '2' }, { target: 'evade', value: '50%' },
        { target: 'move', value: '50%' }, { target: 'step', value: '-3' }],
    }));
    expect(modified).toMatchObject({ mobEvade: 18, mobSurprise: 3, mobMove: 37 });
    expect(deriveCreature(pc({ type: 'mob', floor: 3, mobEvadeBase: 0, surpriseBase: null })))
      .toMatchObject({ mobEvade: 3, mobSurprise: 13 });
  });

  it('derives each Mob Attack from its own base, attack modifiers and Floor', () => {
    const items = [
      attack('a', 'Claw', { mobToHitBase: 13 }),
      attack('b', 'Bite', { mobToHitBase: 0 }),
      attack('c', 'Aura', { mobToHitBase: 12, mobToHitNone: true }),
      attack('d', 'Automatic', { stat: 'strength', rank: 2, mobToHitBase: null }),
    ];
    const d = deriveCreature(pc({
      type: 'mob', floor: 3, stats: stats({ strength: 20 }), items,
      modifiers: [{ target: 'item:Claw:to_hit', value: '2' }, { target: 'item:Claw:to_hit', value: '50%' },
        { target: 'item:Aura:to_hit', value: '100' }],
    }));
    expect(d.items.a).toMatchObject({ toHit: 7, mobToHit: 20, mobToHitNone: false, damageLabel: '1d6 Slashing' });
    expect(d.items.b).toMatchObject({ toHit: -10, mobToHit: 3 });
    expect(d.items.c).toMatchObject({ toHit: 0, mobToHit: null, mobToHitNone: true });
    expect(d.items.d).toMatchObject({ toHit: 7, mobToHit: 20 });
    const changed = deriveCreature(pc({ type: 'mob', floor: 5, stats: stats({ strength: 1 }), items }));
    expect(changed.items.a.mobToHit).toBe(18);
  });

  it('uses live Stat and linked Rank for Crawler Mob attack rolls, without changing Mob damage', () => {
    const items = [
      skill('foot', 'Foot Soldier', { rank: 6 }),
      skill('pug', 'Pugilism', { rank: 10 }),
      attack('a', 'Foot Soldier', { primarySkillId: 'foot', mobToHitBase: 20, damageStat: 'strength', damageBonus: 4 }),
      attack('b', 'Pugilism', { stat: 'dexterity', primarySkillId: 'pug', mobToHitBase: 24, damageStat: 'strength', damageBonus: 4,
        skillUses: [{ skillId: 'foot', stat: 'strength' }] }),
      attack('none', 'Aura', { mobToHitNone: true }),
    ];
    const source = pc({ type: 'mob', floor: 3, mobCrawlerAttacks: true,
      stats: stats({ strength: 16, dexterity: 11 }), items });
    const d = deriveCreature(source);
    expect(d.items.a).toMatchObject({ toHit: 10, damageBase: 4 });
    expect(d.items.b).toMatchObject({ toHit: 14, damageBase: 4 });
    expect(d.items.b.skillUses[0].toHit).toBe(10);
    expect(d.items.none.mobToHitNone).toBe(true);
    const changed = deriveCreature({ ...source, floor: 9, stats: stats({ strength: 20, dexterity: 11 }),
      modifiers: [{ target: 'item:Foot Soldier:rank', value: '2' }] });
    expect(changed.items.a.toHit).toBe(13);
    expect(changed.items.b.toHit).toBe(14);
    expect(deriveCreature({ ...source, mobCrawlerAttacks: false }).items.a.mobToHit).toBe(23);
  });

  it('passes unresolved modifiers through as-is', () => {
    const d = deriveCreature(pc({ modifiers: [{ target: 'item:Nope:to_hit', value: '1' }] }));
    expect(d.unresolved).toHaveLength(1);
    expect(d.unresolved[0]).toMatchObject({ target: 'item:Nope:to_hit', reason: 'noItem' });
  });
});

describe('deriveCreature — Attacks', () => {
  const base = () => pc({ stats: stats({ dexterity: 10 }), items: [attack('w1', 'Dagger', { stat: 'dexterity', rank: 2, die: '1d4', damageBonus: 1, damageType: 'piercing' })] });

  it('toHit = dexterityModifier 4 + rank 2 = 6; damage label and mob target', () => {
    const d = deriveCreature(base());
    expect(d.items.w1.toHit).toBe(6);
    expect(d.items.w1.damageBase).toBe(1);
    expect(d.items.w1.damageLabel).toBe('1d4+1 Piercing');
    expect(d.items.w1.mobToHit).toBe(10 + 6 + 1);
  });

  it('uses independent Crawler abilities for to hit and damage', () => {
    const d = deriveCreature(pc({
      stats: stats({ dexterity: 10, strength: 6 }),
      items: [
        attack('mixed', 'Thrown', {
          stat: 'dexterity', damageStat: 'strength', rank: 2, damageBonus: 1,
        }),
        attack('same', 'Maul', {
          stat: 'strength', damageStat: 'strength', rank: 2, damageBonus: 1,
        }),
      ],
    }));
    expect(d.items.mixed).toMatchObject({ toHit: 6, damageBase: 4, damageLabel: '1d6+4 Slashing' });
    expect(d.items.same).toMatchObject({ toHit: 5, damageBase: 4, damageLabel: '1d6+4 Slashing' });
  });

  it('does not add a damage ability to Mobs or blank Crawler damage abilities', () => {
    const crawler = deriveCreature(pc({
      stats: stats({ strength: 10 }),
      items: [attack('crawler', 'Flat', { damageBonus: 2 })],
    }));
    const mob = deriveCreature(pc({
      type: 'mob',
      stats: stats({ strength: 10 }),
      items: [attack('mob', 'Flat', { damageStat: 'strength', damageBonus: 2 })],
    }));
    expect(crawler.items.crawler.damageBase).toBe(2);
    expect(mob.items.mob.damageBase).toBe(2);
  });

  it('item:Dagger:to_hit 1 -> 7', () => {
    const i = base();
    i.modifiers = [{ target: 'item:Dagger:to_hit', value: '1' }];
    expect(deriveCreature(i).items.w1.toHit).toBe(7);
  });

  it('group:attacks:stat=dexterity:damage 10% -> damage unchanged (percent damage dropped)', () => {
    const i = base();
    i.modifiers = [{ target: 'group:attacks:stat=dexterity:damage', value: '10%' }];
    const d = deriveCreature(i);
    expect(d.items.w1.damageBase).toBe(1);
    expect(d.unresolved[0]).toMatchObject({ reason: 'percentDamage' });
  });

  it('flat damage mod adds to damageBase', () => {
    const i = base();
    i.modifiers = [{ target: 'group:attacks:damage', value: '2' }];
    const d = deriveCreature(i);
    expect(d.items.w1.damageBase).toBe(3);
    expect(d.items.w1.damageLabel).toBe('1d4+3 Piercing');
  });

  it('dice damage modifiers remain roll-time dice instead of becoming a flat bonus', () => {
    const i = base();
    i.modifiers = [{ target: 'group:attacks:damage', value: '+1d6' }];
    const d = deriveCreature(i);
    expect(d.items.w1).toMatchObject({
      damageBase: 1,
      damageModifierDice: '+1d6',
      damageDice: '1d4+1d6',
      damageLabel: '1d4+1d6+1 Piercing',
    });
  });

  it('adds cumulative tier dice at effective Rank alongside Attack modifiers', () => {
    const items = [
      attack('a', 'Punch', { primarySkillId: 's', die: '1d2', damageBonus: 3 }),
      skill('s', 'Pugilism', { rank: 9, upgradeTiers: [
        { rank: 5, damageDie: '+2d2' }, { rank: 10, damageDie: '1d2' },
        { rank: 15, damageDie: '+1d2' },
      ] }),
    ];
    const result = modifiers => deriveCreature(pc({ items, modifiers })).items.a;
    expect(result([]).damageDice).toBe('3d2');
    expect(result([{ target: 'item:Pugilism:rank', value: '-5' }]).damageDice).toBe('1d2');
    expect(result([
      { target: 'item:Pugilism:rank', value: '1' },
      { target: 'group:attacks:damage', value: '+1d4' },
    ])).toMatchObject({ damageDice: '4d2+1d4', damageBase: 3 });
  });

  it('combines unlocked tier dice in the displayed and rolled damage for each Skill use', () => {
    const tiers = [
      { rank: 5, damageDie: '1d6' },
      { rank: 10, damageDie: '1d6' },
      { rank: 15, damageDie: '1d6' },
    ];
    const items = [
      attack('a', 'Slash', { primarySkillId: 's', die: '1d6', damageBonus: 1, skillUses: [{ skillId: 'other' }] }),
      skill('s', 'Slash', { rank: 15, upgradeTiers: tiers }),
      skill('other', 'Other', { rank: 10, upgradeTiers: tiers }),
    ];
    const result = deriveCreature(pc({ items })).items.a;
    expect(result).toMatchObject({ damageDice: '4d6', damageLabel: '4d6+1 Slashing' });
    expect(damageFormula(result.damageDice, result.damageBase)).toBe('4d6 + 1');
    expect(result.skillUses[0]).toMatchObject({ damageDice: '3d6', damageLabel: '3d6+1 Slashing' });
  });

  it('unlocks and scales Rank damage dice on ordinary Attack Skills', () => {
    const items = [
      attack('a', 'Bow', { primarySkillId: 's', die: '1d6' }),
      skill('s', 'Bow', { rank: 9, upgradeTiers: [
        { rank: 5, damageDie: '1d6' },
        { rank: 10, damageDie: '1d6', rankDamageDice: 1 },
        { rank: 15, damageDie: '1d6' },
      ] }),
    ];
    const result = () => deriveCreature(pc({ items })).items.a.damageDice;
    expect(result()).toBe('2d6');
    items[1].system.rank = 10;
    expect(result()).toBe('3d6+1d10');
    items[1].system.rank = 15;
    expect(result()).toBe('5d6+1d8');
    items[1].system.rank = 16;
    expect(result()).toBe('4d6+2d8');
  });

  it('accumulates multiple unlocked Rank damage dice', () => {
    const items = [
      attack('a', 'Slingshot', { primarySkillId: 's', die: '1d2' }),
      skill('s', 'Slingshot', { rank: 15, upgradeTiers: [
        { rank: 5, damageDie: '1d2' },
        { rank: 10, damageDie: '1d2', rankDamageDice: 1 },
        { rank: 15, damageDie: '1d2', rankDamageDice: 1 },
      ] }),
    ];
    expect(deriveCreature(pc({ items })).items.a.damageDice).toBe('4d2+2d8+2d6');
  });

  it('applies a selected Iron Punch using separate effective effect and Attack Ranks', () => {
    const items = [
      attack('a', 'Pugilism', { primarySkillId: 'pug', damageEffectId: 'iron', die: '1d2' }),
      skill('pug', 'Pugilism', { rank: 6, upgradeTiers: [{ rank: 5, damageDie: '+2d2' }] }),
      skill('iron', 'Iron Punch', { rank: 4, damageEffectFor: 'Pugilism', attackDefaults: { die: '1d2' },
        upgradeTiers: [{ rank: 5, rankDamageDice: 1 }, { rank: 15, rankDamageDice: 1 }] }),
    ];
    const result = modifiers => deriveCreature(pc({ items, modifiers })).items.a;
    expect(result([])).toMatchObject({ damageDice: '4d2', damageEffectName: 'Iron Punch' });
    expect(result([{ target: 'item:Iron Punch:rank', value: '1' }]).damageDice).toBe('4d2+1d6');
    expect(result([{ target: 'item:Iron Punch:rank', value: '11' }, { target: 'item:Pugilism:rank', value: '8' }]).damageDice)
      .toBe('4d2+2d8+2d6');
    expect(deriveCreature(pc({ items: [items[0], items[1]] })).items.a.damageEffectInvalid).toBe(true);
    expect(result([{ target: 'item:Iron Punch:rank', value: '-4' }]))
      .toMatchObject({ damageEffectInvalid: true, damageDice: '3d2' });
    expect(deriveCreature(pc({ items: [items[0], { ...items[1], name: 'Wrasslin' }, items[2]] })).items.a)
      .toMatchObject({ damageEffectInvalid: true, damageDice: '3d2' });
  });

  it('uses the Attack Skill Rank for Skullcracker Rank dice', () => {
    const items = [
      attack('a', 'Headbutt', { primarySkillId: 's', damageEffectId: 'e', die: '1d4' }),
      skill('s', 'Noggin Nocker', { rank: 6 }),
      skill('e', 'Skullcracker', { rank: 15, damageEffectFor: 'Noggin Nocker', damageEffectMode: 'skullcracker',
        attackDefaults: { die: '1d4' }, upgradeTiers: [
          { rank: 5, damageDie: '+1d4' }, { rank: 10, rankDamageDice: 1 }, { rank: 15, rankDamageDice: 1 },
        ] }),
    ];
    expect(deriveCreature(pc({ items })).items.a)
      .toMatchObject({ damageEffectMode: 'skullcracker', damageDice: '3d4+2d6' });
  });

  it('Powerful Strike multiplies only base dice, leaving Rank dice, buffs and flat bonuses outside', () => {
    const items = [
      attack('a', 'Headbutt', { primarySkillId: 's', damageEffectId: 'e', die: '1d4', damageBonus: 3 }),
      skill('s', 'Noggin Nocker', { rank: 10, upgradeTiers: [
        { rank: 5, damageDie: '1d4' }, { rank: 10, damageDie: '1d4', rankDamageDice: 1 },
      ] }),
      skill('e', 'Powerful Strike', { rank: 2, damageEffectFor: 'Foot Soldier; Noggin Nocker; Pugilism', damageEffectMode: 'powerfulStrike' }),
    ];
    const result = deriveCreature(pc({ items, modifiers: [
      { target: 'item:Powerful Strike:rank', value: '1' },
      { target: 'group:attacks:damage', value: '+1d6' },
    ] })).items.a;
    expect(result).toMatchObject({
      damageEffectMode: 'powerfulStrike', damageEffectRank: 3,
      damageFormula: '(3d4) * 3+1d6+1d10 + 3',
    });
    expect(result.damageLabel).toBe('(3d4) * 3+1d6+1d10 + 3 Slashing');
  });

  it('applies Powerful Strike independently to compatible alternate Skill uses', () => {
    const items = [
      attack('a', 'Attack', {
        primarySkillId: 's', damageEffectId: 'e', die: '1d4',
        skillUses: [{ skillId: 'alt' }, { skillId: 'invalid' }],
      }),
      skill('s', 'Foot Soldier', { rank: 1 }),
      skill('alt', 'Pugilism', { rank: 5, upgradeTiers: [{ rank: 5, damageDie: '2d2' }] }),
      skill('invalid', 'Unarmed Combat', { rank: 5 }),
      skill('e', 'Powerful Strike', {
        rank: 3, damageEffectFor: 'Foot Soldier; Noggin Nocker; Pugilism', damageEffectMode: 'powerfulStrike',
      }),
    ];
    const result = deriveCreature(pc({ items })).items.a;
    expect(result.damageFormula).toBe('(1d4) * 3');
    expect(result.skillUses[0]).toMatchObject({ damageEffectInvalid: false, damageFormula: '(1d4+2d2) * 3' });
    expect(result.skillUses[1].damageEffectInvalid).toBe(true);
  });

  it('keeps flat terms outside Powerful Strike and rejects unsupported base expressions', () => {
    const items = [
      attack('a', 'Foot Soldier', { primarySkillId: 's', damageEffectId: 'e', die: '1d4+2', damageBonus: -1 }),
      skill('s', 'Foot Soldier', { rank: 1 }),
      skill('e', 'Powerful Strike', { rank: 3, damageEffectFor: 'Foot Soldier', damageEffectMode: 'powerfulStrike' }),
    ];
    expect(deriveCreature(pc({ items })).items.a.damageFormula).toBe('(1d4) * 3 + 1');
    items[0].system.die = '1d4 * 2';
    const invalid = deriveCreature(pc({ items })).items.a;
    expect(invalid.damageEffectFormulaInvalid).toBe(true);
    expect(invalid.damageFormula).toBeUndefined();
  });

  it.each([[1, 2], [4, 2], [5, 3], [14, 3], [15, 4]])(
    'Smush at Rank %i multiplies all damage by %i',
    (rank, multiplier) => {
      const items = [
        attack('a', 'Foot Soldier', { primarySkillId: 's', damageEffectId: 'e', die: '1d4', damageBonus: 3 }),
        skill('s', 'Foot Soldier', { rank: 5, upgradeTiers: [{ rank: 5, damageDie: '1d4' }] }),
        skill('e', 'Smush', { rank, damageEffectFor: 'Foot Soldier', damageEffectMode: 'smush' }),
      ];
      const result = deriveCreature(pc({ items, modifiers: [{ target: 'group:attacks:damage', value: '+1d6' }] })).items.a;
      expect(result.damageFormula).toBe(`(2d4+1d6 + 3) * ${multiplier}`);
    },
  );

  it('uses the linked Spell or alternate Skill tier dice independently and respects Mob No Damage', () => {
    const items = [
      attack('a', 'Magic', { die: 'none', linkedItemIds: ['s'], skillUses: [
        { skillId: 'other' }, { skillId: 'missing' },
      ] }),
      spell('s', 'Magic', { rank: 5, linkedItemIds: ['a'], upgradeTiers: [{ rank: 5, damageDie: '1d6' }] }),
      skill('other', 'Other', { rank: 5, upgradeTiers: [{ rank: 5, damageDie: '+1d4' }] }),
    ];
    const d = deriveCreature(pc({ items })).items.a;
    expect(d).toMatchObject({ damageDice: '+1d6', noDamage: false });
    expect(d.skillUses[0]).toMatchObject({ damageDice: '+1d4', noDamage: false });
    expect(d.skillUses[1]).toMatchObject({ damageDice: '', noDamage: true, missing: true });
    const mob = deriveCreature(pc({ type: 'mob', items: [
      { ...items[0], system: { ...items[0].system, mobNoDamage: true } }, ...items.slice(1),
    ] })).items.a;
    expect(mob.noDamage).toBe(true);
    expect(mob.skillUses[0].noDamage).toBe(true);
  });

  it.each(['', ' ', 'none', ' NONE ', 'No Damage', '-', '—'])(
    'derives a Mob with die %j and no modifiers as No Damage', die => {
      const d = deriveCreature(pc({ type: 'mob', items: [attack('a', 'Aura', {
        die, skillUses: [{ label: 'alternate' }],
      })] })).items.a;
      expect(d).toMatchObject({ noDamage: true, damageDice: '', damageLabel: '' });
      expect(d.skillUses[0]).toMatchObject({ noDamage: true, damageDice: '', damageLabel: '' });
    },
  );

  it.each([
    [{ die: '1d6', mobNoDamage: true, damageBonus: 4 }, [{ target: 'group:attacks:damage', value: '+1d4' }]],
    [{ die: 'none', mobNoDamage: true, damageBonus: 0 }, []],
  ])('explicit Mob No Damage overrides damage fields and modifiers', (system, modifiers) => {
    const d = deriveCreature(pc({ type: 'mob', items: [attack('a', 'Aura', {
      ...system, skillUses: [{ label: 'alternate' }],
    })], modifiers })).items.a;
    expect(d.noDamage).toBe(true);
    expect(d.skillUses[0].noDamage).toBe(true);
  });

  it.each([
    ['none', 3, [], '', 3],
    ['No Damage', -2, [], '', -2],
    ['-', 0, [{ target: 'group:attacks:damage', value: '2' }], '', 2],
    ['—', 0, [{ target: 'group:attacks:damage', value: '+1d4' }], '+1d4', 0],
    ['', 0, [{ target: 'group:attacks:damage', value: '-1d4' }], '-1d4', 0],
  ])('Mob sentinel die %j permits flat or dice damage and is excluded from formulas', (die, damageBonus, modifiers, damageDice, damageBase) => {
    const d = deriveCreature(pc({ type: 'mob', items: [attack('a', 'Aura', { die, damageBonus })], modifiers })).items.a;
    expect(d).toMatchObject({ noDamage: false, damageDice, damageBase });
  });

  it('a flat modifier that cancels the bonus derives No Damage', () => {
    const d = deriveCreature(pc({
      type: 'mob', items: [attack('a', 'Aura', { die: '', damageBonus: 2 })],
      modifiers: [{ target: 'group:attacks:damage', value: '-2' }],
    })).items.a;
    expect(d).toMatchObject({ noDamage: true, damageBase: 0 });
  });

  it('treats blank and sentinel dice without modifiers as No Damage for Crawlers', () => {
    for (const die of ['', 'none']) {
      const d = deriveCreature(pc({ items: [attack('a', 'Aura', { die, mobNoDamage: true })] })).items.a;
      expect(d).toMatchObject({ noDamage: true, damageDice: '' });
    }
    const withDamage = deriveCreature(pc({ items: [attack('a', 'Aura', { die: '1d6', mobNoDamage: true })] })).items.a;
    expect(withDamage).toMatchObject({ noDamage: false, damageDice: '1d6' });
  });

  it.each([
    ['none', 3, [], '', 3],
    ['none', 0, [{ target: 'group:attacks:damage', value: '+1d4' }], '+1d4', 0],
  ])('Crawler sentinel die preserves flat and dice damage', (die, damageBonus, modifiers, damageDice, damageBase) => {
    const d = deriveCreature(pc({ items: [attack('a', 'Aura', { die, damageBonus })], modifiers })).items.a;
    expect(d).toMatchObject({ noDamage: false, damageDice, damageBase });
  });

  it('an Attack linked to Knives uses its effective Rank through stable IDs', () => {
    const items = [
      attack('w1', 'Dagger', { stat: 'dexterity', rank: 0, linkedItemIds: ['s1'] }),
      skill('s1', 'Knives', { stat: 'dexterity', rank: 3, linkedItemIds: ['w1'] }),
    ];
    const d = deriveCreature(pc({ items }));
    expect(d.items.w1.toHit).toBe(1 + 3);
    const d2 = deriveCreature(pc({ items, modifiers: [{ target: 'group:skills:rank', value: '1' }] }));
    expect(d2.items.s1.rankEffective).toBe(4);
    expect(d2.items.w1.toHit).toBe(1 + 4);
  });

  it('uses Rank 0 while a Weapon Skill is unresolved, then uses the selected Skill and its modifiers', () => {
    const weaponAttack = attack('a', 'Bow', { stat: 'dexterity', rank: 6, pendingSkillName: 'Bow' });
    const bow = skill('s', 'Bow', { rank: 3 });
    const modifiers = [{ target: 'group:skills:rank', value: '1' }];
    const unresolved = deriveCreature(pc({ items: [weaponAttack, bow], modifiers }));
    expect(unresolved.items.a).toMatchObject({ rank: 0, toHit: 1 });
    weaponAttack.system.primarySkillId = 's';
    weaponAttack.system.pendingSkillName = '';
    const resolved = deriveCreature(pc({ items: [weaponAttack, bow], modifiers }));
    expect(resolved.items.a).toMatchObject({ rank: 4, toHit: 5 });
  });

  it('a Crawler Attack with no Ability has no To-Hit but retains Rank and damage', () => {
    const d = deriveCreature(pc({
      items: [attack('a', 'Iron Punch', { stat: '', rank: 7, die: '1d2+1d6' })],
      modifiers: [{ target: 'group:attacks:to_hit', value: '5' }],
    })).items.a;
    expect(d).toMatchObject({
      rank: 7,
      hasToHit: false,
      toHit: null,
      damageDice: '1d2+1d6',
    });
  });

  it('exposes the rank the attack used (linked skill base rank, else its own)', () => {
    const items = [
      attack('w1', 'Dagger', { stat: 'dexterity', rank: 0, linkedItemIds: ['s1'] }),
      skill('s1', 'Knives', { stat: 'dexterity', rank: 3, linkedItemIds: ['w1'] }),
      attack('w2', 'Club', { rank: 2 }),
      attack('w3', 'Stick', { rank: 2, linkedItemIds: ['missing'] }),
    ];
    const d = deriveCreature(pc({ items }));
    expect(d.items.w1.rank).toBe(3);
    expect(d.items.w2.rank).toBe(2);
    expect(d.items.w3.rank).toBe(2);
  });

  it('an Attack with a stale source link falls back to its own Rank', () => {
    const d = deriveCreature(pc({ items: [attack('w1', 'Club', { rank: 2, linkedItemIds: ['missing'] })] }));
    expect(d.items.w1.toHit).toBe(3);
  });

  it('derives primary and alternate Skill uses by stable ID with inherited Attack modifiers and damage', () => {
    const items = [
      attack('a1', 'Dagger', {
        stat: 'strength',
        primarySkillId: 's1',
        skillUses: [
          { label: 'thrown', skillId: 's2', stat: 'dexterity', range: '20ft' },
          { label: 'improvised', skillId: 'missing', stat: '', range: '' },
        ],
        range: '5ft',
        die: '1d4',
        damageBonus: 1,
        damageType: 'piercing',
      }),
      skill('s1', 'Dagger', { rank: 2 }),
      skill('s2', 'Throwing', { rank: 4 }),
    ];
    const d = deriveCreature(pc({
      stats: stats({ strength: 10, dexterity: 20 }),
      items,
      modifiers: [
        { target: 'group:skills:rank', value: '1' },
        { target: 'item:Dagger:to_hit', value: '2' },
      ],
    }));
    expect(d.items.a1).toMatchObject({
      primarySkillId: 's1',
      primarySkillName: 'Dagger',
      primarySkillMissing: false,
      rank: 3,
      toHit: 9,
    });
    expect(d.items.a1.skillUses[0]).toMatchObject({
      label: 'thrown',
      skillId: 's2',
      skillName: 'Throwing',
      missing: false,
      stat: 'dexterity',
      rank: 5,
      toHit: 12,
      range: '20ft',
      damageLabel: '1d4+1 Piercing',
    });
    expect(d.items.a1.skillUses[1]).toMatchObject({
      label: 'improvised',
      missing: true,
      stat: 'strength',
      rank: 0,
      toHit: 6,
      range: '5ft',
      damageLabel: '1d4+1 Piercing',
    });
  });

  it('an explicit missing primary Skill rolls at Rank 0 instead of the stored Attack Rank', () => {
    const d = deriveCreature(pc({
      stats: stats({ strength: 10 }),
      items: [attack('a1', 'Club', { rank: 4, primarySkillId: 'missing' })],
    }));
    expect(d.items.a1).toMatchObject({
      rank: 0,
      toHit: 4,
      primarySkillId: 'missing',
      primarySkillMissing: true,
    });
  });

  it('a Spell-linked Attack gets group:attacks:to_hit and linked effective Rank', () => {
    const items = [
      spell('sp1', 'Fireball', { rank: 2, linkedItemIds: ['a1'] }),
      attack('a1', 'Fireball Attack', {
        stat: 'intelligence', linkedItemIds: ['sp1'], die: '2d6', damageBonus: 1, damageType: 'fire',
      }),
    ];
    const d = deriveCreature(pc({ items, modifiers: [{ target: 'group:attacks:to_hit', value: '1' }] }));
    expect(d.items.a1.toHit).toBe(1 + 2 + 1);
    expect(d.items.a1.damageBase).toBe(1);
    expect(d.items.a1.damageLabel).toBe('2d6+1 Fire');
  });

  it('a Spell has no embedded attack-derived keys', () => {
    const d = deriveCreature(pc({ items: [spell('sp1', 'Heal', { rank: 1 })] }));
    expect(d.items.sp1.toHit).toBeUndefined();
    expect(d.items.sp1.damageLabel).toBeUndefined();
  });
});

describe('deriveCreature — skills and spells', () => {
  it('group:skills:rank 1 -> rankEffective +1, skillBonus = statModifier + rankEffective', () => {
    const d = deriveCreature(pc({
      stats: stats({ dexterity: 10 }),
      items: [skill('s1', 'Sneak', { stat: 'dexterity', rank: 2 })],
      modifiers: [{ target: 'group:skills:rank', value: '1' }],
    }));
    expect(d.items.s1.rankEffective).toBe(3);
    expect(d.items.s1.skillBonus).toBe(7);
    expect(d.items.s1.manaCostEffective).toBeUndefined();
  });

  it('a Passive skill or spell uses effective Rank only, without its Stat Mod', () => {
    const d = deriveCreature(pc({
      stats: stats({ dexterity: 50, intelligence: 100 }),
      items: [
        skill('s1', 'Powerful', { stat: 'dexterity', rank: 2, checkType: 'passive' }),
        spell('sp1', 'Aura', { stat: 'intelligence', rank: 3, checkType: 'passive' }),
      ],
      modifiers: [{ target: 'group:skills:rank', value: '1' }],
    }));
    expect(d.items.s1).toMatchObject({ rankEffective: 3, skillBonus: 3 });
    expect(d.items.sp1).toMatchObject({ rankEffective: 4, skillBonus: 4 });
  });

  it('spell manaCost 10 with item:Fireball:mana_cost -50% -> 5', () => {
    const d = deriveCreature(pc({
      items: [spell('sp1', 'Fireball', { manaCost: 10 })],
      modifiers: [{ target: 'item:Fireball:mana_cost', value: '-50%' }],
    }));
    expect(d.items.sp1.manaCostEffective).toBe(5);
  });
});

describe('deriveVehicle', () => {
  const veh = (over = {}) => ({ kind: 'vehicle', size: 4, speed: 2, constitutionModifier: null, armor: 0, healthBar: 4, modifiers: [], items: [], ...over });

  it('size 4, constitutionModifier null -> healthPoints.max 20; speed 2 -> move 100, cruise 20, penalty -2', () => {
    const d = deriveVehicle(veh());
    expect(d.constitutionModifierEffective).toBe(5);
    expect(d.healthBarSlots).toBe(4);
    expect(d.healthPoints).toEqual({ value: 20, max: 20 });
    expect(d.move).toBe(100);
    expect(d.cruise).toBe(20);
    expect(d.penalty).toBe(-2);
    expect(d.step).toBeUndefined();
  });

  it("constitutionModifier '' defaults to 5; an explicit constitutionModifier is used", () => {
    expect(deriveVehicle(veh({ constitutionModifier: '' })).constitutionModifierEffective).toBe(5);
    expect(deriveVehicle(veh({ constitutionModifier: 3 })).healthPoints.max).toBe(12);
  });

  it.each(['vehicle', 'mount'])('preserves explicit zero Constitution Modifier for a %s', (kind) => {
    const d = deriveVehicle(veh({ kind, constitutionModifier: 0, healthBar: 3 }));
    expect(d.constitutionModifierEffective).toBe(0);
    expect(d.healthBar).toBe(3);
    expect(d.healthPoints).toEqual({ value: 0, max: 0 });
  });

  it('vehicle Attack rank 2 -> toHit 2 (no stat mod)', () => {
    const d = deriveVehicle(veh({ items: [attack('w1', 'Gun', { stat: 'dexterity', rank: 2, die: '2d8', damageBonus: 0, damageType: 'piercing' })] }));
    expect(d.items.w1.toHit).toBe(2);
    expect(d.items.w1.damageBase).toBe(0);
    expect(d.items.w1.damageLabel).toBe('2d8 Piercing');
  });

  it('derives vehicle No Damage and keeps modifier-only damage rollable', () => {
    const empty = deriveVehicle(veh({ items: [attack('w1', 'Aura', { die: 'none' })] })).items.w1;
    expect(empty).toMatchObject({ noDamage: true, damageDice: '', damageLabel: '' });
    const modified = deriveVehicle(veh({
      items: [attack('w1', 'Aura', { die: 'none' })],
      modifiers: [{ target: 'group:attacks:damage', value: '+1d4' }],
    })).items.w1;
    expect(modified).toMatchObject({ noDamage: false, damageDice: '+1d4' });
  });

  it('a mount gets step 10', () => {
    expect(deriveVehicle(veh({ kind: 'mount' })).step).toBe(10);
  });

  it('damageResistance = applyModifiers(armor, bonus.damage_resistance, percent.damage_resistance)', () => {
    expect(deriveVehicle(veh({ armor: 4, modifiers: [{ target: 'damage_resistance', value: '1' }] })).damageResistance).toBe(5);
  });

  it('size is truncated to an integer and clamped to 1..8; healthBar clamps to the slots', () => {
    const a = deriveVehicle(veh({ size: 2.5, healthBar: 8 }));
    expect(a.size).toBe(2);
    expect(a.healthBarSlots).toBe(2);
    expect(a.healthBar).toBe(2);
    const b = deriveVehicle(veh({ size: 9 }));
    expect(b.size).toBe(8);
    expect(b.healthBarSlots).toBe(8);
    expect(deriveVehicle(veh({ size: 0 })).size).toBe(1);
  });

  it('passes unresolved through as-is', () => {
    const d = deriveVehicle(veh({ modifiers: [{ target: 'bogus', value: '1' }] }));
    expect(d.unresolved[0]).toMatchObject({ target: 'bogus', reason: 'parse' });
  });
});

// Every number anywhere in a derived result must be finite (no NaN/Infinity).
const allFinite = (v) => {
  if (typeof v === 'number') return Number.isFinite(v);
  if (v && typeof v === 'object') return Object.values(v).every(allFinite);
  return true;
};
const CREATURE_KEYS = [
  'stats', 'healthBarSlots', 'healthBar', 'healthPoints', 'healthModifier', 'manaMax', 'evade', 'damageResistance', 'move', 'step',
  'moveBonus', 'stepBonus', 'evadeBonus', 'evadeDice', 'evadeBuffLabel', 'evadeRollLabel',
  'damageResistanceBonus', 'mobEvade', 'mobSurprise', 'mobMove', 'items', 'unresolved',
];
const VEHICLE_KEYS = ['size', 'constitutionModifierEffective', 'healthBarSlots', 'healthBar', 'healthPoints', 'damageResistance', 'damageResistanceBonus', 'move', 'cruise', 'penalty', 'items', 'unresolved'];

describe('deriveCreature — review hardening', () => {
  it('returns evadeBonus and flat damageResistanceBonus, default 0', () => {
    expect(deriveCreature(pc())).toMatchObject({ evadeBonus: 0, damageResistanceBonus: 0 });
    const d = deriveCreature(pc({ modifiers: [{ target: 'evade', value: '2' }, { target: 'damage_resistance', value: '3' }, { target: 'damage_resistance', value: '50%' }] }));
    expect(d.evadeBonus).toBe(2);
    expect(d.damageResistanceBonus).toBe(3);
  });

  it('uses only Dexterity for Crawler Evade, independently of Intelligence', () => {
    const lowInt = deriveCreature(pc({ stats: stats({ dexterity: 5, intelligence: 1 }) }));
    const highInt = deriveCreature(pc({ stats: stats({ dexterity: 5, intelligence: 150 }) }));
    for (const result of [lowInt, highInt]) {
      expect(result).toMatchObject({
        evade: 2, evadeBonus: 0, evadeDice: '', evadeBuffLabel: '0', evadeRollLabel: '+2',
      });
    }
  });

  it('includes percentage effects in the displayed Evade buff contribution', () => {
    const result = deriveCreature(pc({
      stats: stats({ dexterity: 10 }),
      modifiers: [{ target: 'evade', value: '25%' }],
    }));
    expect(result).toMatchObject({ evade: 5, evadeBonus: 1, evadeBuffLabel: '1', evadeRollLabel: '+5' });
  });

  it('keeps stacked signed dice as roll-time terms and displays them alongside flat buffs', () => {
    const result = deriveCreature(pc({
      stats: stats({ dexterity: 10 }),
      modifiers: [
        { target: 'evade', value: '2' },
        { target: 'evade', value: '+1d4' },
        { target: 'evade', value: '- 2D6' },
      ],
    }));
    expect(result).toMatchObject({
      evade: 6, evadeBonus: 2, evadeDice: '+1d4-2d6', evadeBuffLabel: '2+1d4-2d6', evadeRollLabel: '+6+1d4-2d6',
    });
  });

  it.each([
    ['+1d4', '1d4', '+4+1d4'],
    ['-1d4', '-1d4', '+4-1d4'],
  ])('displays a dice-only Evade buff %s', (value, buffLabel, rollLabel) => {
    const result = deriveCreature(pc({ stats: stats({ dexterity: 10 }), modifiers: [{ target: 'evade', value }] }));
    expect(result).toMatchObject({ evade: 4, evadeBonus: 0, evadeBuffLabel: buffLabel, evadeRollLabel: rollLabel });
  });

  it('keeps Mob static Evade independent of Dexterity', () => {
    const result = deriveCreature(pc({ type: 'mob', floor: 2, mobEvadeBase: 4, stats: stats({ dexterity: 10 }) }));
    expect(result.mobEvade).toBe(6);
  });

  it("a prototype-key stat ('constructor') reads stat mod 0, not a function", () => {
    const d = deriveCreature(pc({ items: [
      skill('s1', 'Odd', { stat: 'constructor', rank: 2 }),
      attack('w1', 'Odd Stick', { stat: '__proto__', rank: 1 }),
    ] }));
    expect(d.items.s1.skillBonus).toBe(2);
    expect(d.items.w1.toHit).toBe(1);
    expect(allFinite(d)).toBe(true);
  });

  it('duplicate skill names all receive modifiers while a stable link selects one source', () => {
    const items = [
      skill('s1', 'K', { rank: 2, linkedItemIds: ['w1'] }),
      skill('s2', 'k ', { rank: 7 }),
      attack('w1', 'Blade', { stat: 'strength', rank: 0, linkedItemIds: ['s1'] }),
    ];
    const d = deriveCreature(pc({ items, modifiers: [{ target: 'item:K:rank', value: '1' }] }));
    expect(d.items.s1.rankEffective).toBe(3);
    expect(d.items.s2.rankEffective).toBe(8);
    expect(d.items.w1.toHit).toBe(1 + 3);
  });
});

describe('deriveCreature — garbage in', () => {
  const check = (d) => {
    expect(Object.keys(d).sort()).toEqual([...CREATURE_KEYS].sort());
    expect(Object.keys(d.stats).sort()).toEqual(['charisma', 'constitution', 'dexterity', 'intelligence', 'strength']);
    expect(allFinite(d)).toBe(true);
  };

  it('no-arg call and {} input', () => {
    for (const d of [deriveCreature(), deriveCreature({})]) {
      check(d);
      expect(d.healthBarSlots).toBe(10);
      expect(d.items).toEqual({});
      expect(d.unresolved).toEqual([]);
    }
  });

  it('missing stats object and missing stat keys read as base 0 -> mod 1', () => {
    const a = deriveCreature(pc({ stats: undefined }));
    check(a);
    expect(a.stats.strength).toEqual({ base: 0, enhancement: 0, modifier: 1 });
    const b = deriveCreature(pc({ stats: { strength: { base: 20 } } }));
    check(b);
    expect(b.stats.strength.modifier).toBe(5);
    expect(b.stats.dexterity).toEqual({ base: 0, enhancement: 0, modifier: 1 });
  });

  it('NaN and string numbers', () => {
    const d = deriveCreature(pc({
      level: 'x', floor: NaN, healthBar: '7', armor: '3', moveBase: 'abc', stepBase: NaN,
      stats: stats({ strength: '20', dexterity: NaN }),
      items: [attack('w1', 'W', { rank: '2', damageBonus: 'z' }), spell('sp1', 'S', { rank: NaN, manaCost: '4' })],
    }));
    check(d);
    expect(d.healthBar).toBe(7);
    expect(d.damageResistance).toBe(3);
    expect(d.stats.strength.modifier).toBe(5);
    expect(d.items.w1.toHit).toBe(5 + 2);
    expect(d.items.w1.damageBase).toBe(0);
    expect(d.items.sp1.manaCostEffective).toBe(4);
  });

  it("unknown manaStat falls back to intelligence", () => {
    const d = deriveCreature(pc({ stats: stats({ intelligence: 9 }), manaStat: 'luck' }));
    check(d);
    expect(d.manaMax).toBe(9);
  });

  it('gear items are absent from items; a skill with an unknown stat gets stat mod 0', () => {
    const d = deriveCreature(pc({ items: [
      { id: 'g1', type: 'gear', name: 'Rope', system: {} },
      skill('s1', 'Weird', { stat: 'luck', rank: 3 }),
    ] }));
    check(d);
    expect(d.items.g1).toBeUndefined();
    expect(d.items.s1.skillBonus).toBe(3);
  });

  it('non-iterable lists (number, plain object) and strings derive nothing', () => {
    for (const bad of [5, { a: skill('s1', 'X') }, 'nope']) {
      const d = deriveCreature(pc({ items: bad, modifiers: bad }));
      check(d);
      expect(d.items).toEqual({});
      expect(d.unresolved).toEqual([]);
    }
  });

  it('accepts a Map (e.g. an EmbeddedCollection) of items, same result as the array', () => {
    const list = [
      attack('w1', 'Dagger', { stat: 'dexterity', rank: 0, linkedItemIds: ['s1'] }),
      skill('s1', 'Knives', { rank: 3, linkedItemIds: ['w1'] }),
      spell('sp1', 'Fireball', { manaCost: 10 }),
    ];
    const modifiers = [{ target: 'item:Fireball:mana_cost', value: '-50%' }];
    const fromMap = deriveCreature(pc({ items: new Map(list.map((it) => [it.id, it])), modifiers: new Set(modifiers) }));
    expect(fromMap).toEqual(deriveCreature(pc({ items: list, modifiers })));
    expect(fromMap.items.w1.toHit).toBe(1 + 3);
    const vMap = deriveVehicle({ size: 4, items: new Map([['w1', attack('w1', 'Gun', { rank: 2 })]]) });
    expect(vMap.items.w1.toHit).toBe(2);
  });

  it('null items/modifiers, items without an id, and non-array lists are ignored', () => {
    const d = deriveCreature(pc({
      items: [null, { type: 'skill', name: 'NoId', system: { rank: 1 } }, skill('s1', 'Ok', { rank: 1 })],
      modifiers: [null, undefined, { target: 'strength', value: '2' }],
    }));
    check(d);
    expect(Object.keys(d.items)).toEqual(['s1']);
    expect(d.stats.strength.enhancement).toBe(3);
    check(deriveCreature(pc({ items: 'nope', modifiers: 5 })));
  });
});

describe('deriveVehicle — garbage in', () => {
  const check = (d) => {
    expect(Object.keys(d).sort()).toEqual([...VEHICLE_KEYS].sort());
    expect(allFinite(d)).toBe(true);
  };

  it('no-arg call and {} input', () => {
    for (const d of [deriveVehicle(), deriveVehicle({})]) {
      check(d);
      expect(d.size).toBe(1);
      expect(d.constitutionModifierEffective).toBe(5);
      expect(d.healthPoints).toEqual({ value: 0, max: 5 });
      expect(Object.is(d.penalty, 0)).toBe(true);
    }
  });

  it('NaN and string numbers; null items/modifiers; gear and id-less items skipped', () => {
    const d = deriveVehicle({
      kind: 'vehicle', size: '3', speed: 'fast', constitutionModifier: 'x', armor: NaN, healthBar: '2',
      items: [null, { id: 'g1', type: 'gear', name: 'Tarp', system: {} }, { type: 'attack', name: 'NoId', system: {} },
        attack('w1', 'Gun', { rank: 'z' })],
      modifiers: [null, { target: 'damage_resistance', value: '1' }],
    });
    check(d);
    expect(d.size).toBe(3);
    expect(d.constitutionModifierEffective).toBe(0);
    expect(d.damageResistance).toBe(1);
    expect(d.damageResistanceBonus).toBe(1);
    expect(Object.keys(d.items)).toEqual(['w1']);
    expect(d.items.w1.toHit).toBe(0);
  });

  it('speed 0 gives penalty +0, not -0', () => {
    expect(Object.is(deriveVehicle({ speed: 0 }).penalty, 0)).toBe(true);
    expect(deriveVehicle({ speed: 3 }).penalty).toBe(-3);
  });
});
