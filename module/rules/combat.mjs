// Attack assembly + mob static-target math + mana-on-cast arithmetic. Ported
// from character-sheet/source/sections/_combat.pug:187-217 and
// character-sheet/source/javascript/_spells.js:16.
// No Foundry globals — see foundry/module/rules/ conventions.
//
// Core Rulebook Table 37: Rank damage dice are not base damage.
export const rankDamageDie = rank => {
  const value = Math.floor(Number(rank));
  if (!Number.isFinite(value) || value < 1) return '';
  const table = [
    [1, '1'], [2, '1d2'], [4, '1d4'], [6, '1d6'], [8, '1d8'],
    [10, '1d10'], [12, '1d12'], [14, '1d8+1d6'], [16, '2d8'],
    [18, '1d10+1d8'], [20, '2d10'],
  ];
  return table.findLast(([minimum]) => value >= minimum)[1];
};

// To-Hit and Damage are materialized per attack so the roll-button labels ARE
// the values (e.g. "To Hit +10", "Damage 2d8+4 Slashing").
export const attackToHit = (statModifier, rank, misc) => (+statModifier || 0) + (+rank || 0) + (+misc || 0);

export const combineDamageDice = expression => {
  const value = String(expression ?? '');
  const term = '(?:\\d+[dD]\\d+|\\d+)';
  if (!new RegExp(`^\\s*[+-]?\\s*${term}(?:\\s*[+-]\\s*${term})*\\s*$`).test(value)) return value;

  const terms = [];
  const diceBySize = new Map();
  let combined = false;
  for (const match of value.matchAll(/([+-]?)\s*(\d+[dD]\d+|\d+)/g)) {
    const [, sign, text] = match;
    const die = /^(\d+)([dD])(\d+)$/.exec(text);
    if (die && sign !== '-') {
      const count = Number(die[1]);
      const existing = diceBySize.get(die[3]);
      if (!Number.isSafeInteger(count) || (existing && !Number.isSafeInteger(existing.count + count))) return value;
      if (existing) {
        existing.count += count;
        combined = true;
        continue;
      }
      const entry = { sign, text, count, notation: die[2], size: die[3] };
      diceBySize.set(die[3], entry);
      terms.push(entry);
    } else {
      terms.push({ sign, text });
    }
  }
  if (!combined) return value;
  return terms.map((entry, index) => {
    const sign = entry.sign || (index ? '+' : '');
    return `${sign}${entry.count === undefined ? entry.text : `${entry.count}${entry.notation}${entry.size}`}`;
  }).join('');
};

export const damageLabel = (die, flat, type) => {
  const f = +flat || 0;
  if (!die && f === 0) return 'No damage';
  const modifier = f === 0 ? '' : `${f > 0 ? '+' : '-'}${Math.abs(f)}`;
  const damageType = String(type ?? '').trim();
  const typeLabel = damageType.charAt(0).toUpperCase() + damageType.slice(1);
  return [`${die || ''}${modifier}`, typeLabel].filter(Boolean).join(' ');
};

// ── Mob / NPC math ──
// Asymmetric combat: crawlers roll all d20s. A mob exposes static targets —
// To-Hit and Evade (both + Floor) — that crawlers roll against; the GM rolls
// only mob damage.
export const mobToHit = (statModifier, floor) => 10 + (+statModifier || 0) + (+floor || 0);

export const mobAttackBase = (statModifier, rank) => 10 + attackToHit(statModifier, rank, 0);

export const mobEvade = (base, floor) => (+base || 0) + (+floor || 0);

// Current mana after spending `cost`, never below 0.
export const manaAfterCast = (current, cost) => Math.max(0, (+current || 0) - (+cost || 0));

// ── Roll formulas ──
// `head ± |n|` with a signed flat term, so a debuffed bonus never reads "+ -2".
// A zero term is dropped; a blank head leaves just the number.
export const signedFormula = (head, n) => {
  const v = Number.isFinite(+n) ? +n : 0;
  const h = String(head ?? '').trim();
  if (!h) return String(v);
  if (v === 0) return h;
  return `${h} ${v < 0 ? '-' : '+'} ${Math.abs(v)}`;
};

// Skill / to-hit / cast check: 1d20 + bonus.
export const checkFormula = (bonus) => signedFormula('1d20', bonus);

// Damage: die(s) + damageBase. A modifier-only dice string starts with a sign,
// so prefix 0 for a valid Foundry formula (`0+1d4`, not bare `+1d4`).
export const damageFormula = (die, damageBase) => {
  const dice = String(die ?? '').trim();
  return signedFormula(/^[+-]/.test(dice) ? `0${dice}` : dice, damageBase);
};

// ── Spell cast ──
// R20 _spells.js castOutputFields + doCast: an unaffordable cast still rolls but
// keeps the mana (cost 4 / mana 3 leaves 3); an exact-cost cast is affordable.
// Auto-enable (Settings, default on) enables the spell on every cast, affordable
// or not, as R20's doCast does.
export const castPlan = ({ manaValue, costEffective, enabled, autoEnable } = {}) => {
  const before = +manaValue || 0;
  const cost = +costEffective || 0;
  const insufficient = cost > before;
  return {
    insufficient,
    manaAfter: insufficient ? before : manaAfterCast(before, cost),
    enable: !!autoEnable && !enabled,
  };
};
