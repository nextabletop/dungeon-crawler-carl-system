import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseUntrainedSkill } from '../../module/applications/skill-choices.mjs';

foundry.applications.api = { DialogV2: { wait: vi.fn() } };
foundry.utils.escapeHTML = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;');

const skill = (name, checkType = 'opposed') => ({
  id: name, name, type: 'skill', system: { checkType, stat: 'dexterity' },
});
const actor = () => ({ items: new Map([['owned', skill('Owned')]]) });
const makePack = () => {
  const items = new Map([
    ['attack', skill('Attack')],
    ['passive', skill('Passive', 'passive')],
    ['owned', skill('Owned')],
    ['spell', { id: 'spell', name: 'Spell', type: 'spell', system: {} }],
  ]);
  return {
    collection: 'core.skills', title: 'Core <Skills>', visible: true, documentName: 'Item',
    getIndex: vi.fn(async () => new Map(Array.from(items, ([id, item]) => [id, { ...item, _id: id }]))),
    getDocument: vi.fn(async id => items.get(id)),
  };
};
const select = value => {
  foundry.applications.api.DialogV2.wait.mockImplementation(async dialog =>
    dialog.buttons[0].callback(null, { form: { elements: { namedItem: () => ({ value }) } } }));
};

describe('untrained Skill selection', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers active unowned world and visible compendium Skills, and loads the selection', async () => {
    const pack = makePack();
    const hidden = { ...makePack(), visible: false };
    const world = new Map([
      ['utility', skill('Utility')],
      ['passive', skill('World Passive', 'passive')],
      ['hidden', { ...skill('Hidden'), visible: false }],
    ]);
    select('0');
    const chosen = await chooseUntrainedSkill(actor(), new Map([['core', pack], ['hidden', hidden]]), world);
    const dialog = foundry.applications.api.DialogV2.wait.mock.calls[0][0];
    expect(dialog.content).toContain('Attack (Core &lt;Skills>)');
    expect(dialog.content).toContain('DCC.Untrained.WorldSkill');
    expect(dialog.content).not.toContain('Passive');
    expect(dialog.content).not.toContain('Spell');
    expect(dialog.content).not.toContain('Owned');
    expect(dialog.content).not.toContain('Hidden');
    expect(pack.getIndex).toHaveBeenCalledWith({ fields: ['type', 'system.checkType', 'system.stat', 'system.opposedStat'] });
    expect(hidden.getIndex).not.toHaveBeenCalled();
    expect(pack.getDocument).toHaveBeenCalledWith('attack');
    expect(chosen.name).toBe('Attack');
  });

  it('returns a selected world Skill and handles cancellation', async () => {
    const world = new Map([['Utility', skill('Utility')]]);
    select('0');
    expect(await chooseUntrainedSkill(actor(), new Map(), world)).toBe(world.get('Utility'));
    foundry.applications.api.DialogV2.wait.mockResolvedValueOnce(null);
    expect(await chooseUntrainedSkill(actor(), new Map(), world)).toBeNull();
  });

  it('deduplicates equivalent Skills across world and compendiums, preferring the world Skill', async () => {
    const world = new Map([['Attack', skill('Attack')]]);
    const first = makePack();
    const second = makePack();
    second.title = 'Other Skills';
    select('0');
    expect(await chooseUntrainedSkill(actor(), new Map([['first', first], ['second', second]]), world))
      .toBe(world.get('Attack'));
    const content = foundry.applications.api.DialogV2.wait.mock.calls[0][0].content;
    expect(content.match(/<option value="\d+">/g)).toHaveLength(1);
    expect(first.getDocument).not.toHaveBeenCalled();
    expect(second.getDocument).not.toHaveBeenCalled();
  });

  it('keeps same-named Skills with different roll definitions distinguishable', async () => {
    const first = makePack();
    const second = makePack();
    second.getIndex.mockResolvedValue(new Map([['attack', {
      _id: 'attack', name: 'Attack', type: 'skill', system: { stat: 'strength', checkType: 'evade' },
    }]]));
    select('0');
    await chooseUntrainedSkill(actor(), new Map([['first', first], ['second', second]]), new Map());
    const content = foundry.applications.api.DialogV2.wait.mock.calls[0][0].content;
    expect(content.match(/<option value="\d+">/g)).toHaveLength(2);
    expect(content).toContain('DCC.StatAbbr.dexterity, DCC.CheckType.opposed');
    expect(content).toContain('DCC.StatAbbr.strength, DCC.CheckType.evade');
  });

  it('reports no choices, a missing selection, and a disappeared Skill', async () => {
    await expect(chooseUntrainedSkill(actor(), new Map(), new Map())).rejects.toThrow('DCC.Untrained.NoSkills');
    select('');
    await expect(chooseUntrainedSkill(actor(), new Map(), new Map([['utility', skill('Utility')]])))
      .rejects.toThrow('DCC.Untrained.SelectSkill');
    const pack = makePack();
    pack.getDocument.mockResolvedValueOnce(null);
    select('0');
    await expect(chooseUntrainedSkill(actor(), new Map([['core', pack]]), new Map()))
      .rejects.toThrow('DCC.Untrained.Unavailable');
    const world = new Map([['Utility', skill('Utility')]]);
    foundry.applications.api.DialogV2.wait.mockImplementationOnce(async () => {
      world.clear();
      return '0';
    });
    await expect(chooseUntrainedSkill(actor(), new Map(), world)).rejects.toThrow('DCC.Untrained.Unavailable');
  });
});
