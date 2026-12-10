import { afterEach, describe, expect, it, vi } from 'vitest';

foundry.applications.api = { HandlebarsApplicationMixin: base => base };
foundry.applications.sheets = { ItemSheet: class {
  async _onRender() {}
  async _prepareContext() { return { editable: this.isEditable }; }
} };
const { default: ItemSheet } = await import('../../module/applications/item-sheet.mjs');
const { default: DCCItem } = await import('../../module/documents/item.mjs');
const actions = ItemSheet.DEFAULT_OPTIONS.actions;

const makeSheet = (contents = []) => {
  const sheet = new ItemSheet();
  sheet.isEditable = true;
  sheet.element = { querySelector: () => null };
  sheet.document = {
    type: 'achievement',
    system: { _source: { contents } },
    update: vi.fn(),
  };
  sheet._flushItemForm = vi.fn(async () => sheet.isEditable);
  return sheet;
};

afterEach(() => vi.unstubAllGlobals());

describe.each(['weapon', 'spell'])('%s Attack controls', type => {
  it.each([true, false])('opens the actual linked Attack without creating a duplicate (editable: %s)', async editable => {
    const sheet = makeSheet();
    sheet.isEditable = editable;
    sheet.render = vi.fn();
    Object.assign(sheet.document, {
      id: 'source', type, system: { isAttack: true, linkedItemIds: ['attack'] },
    });
    const attack = {
      id: 'attack', type: 'attack', system: { linkedItemIds: ['source'] },
      sheet: { render: vi.fn() },
    };
    const createEmbeddedDocuments = vi.fn();
    sheet.document.parent = { items: { contents: [sheet.document, attack] }, createEmbeddedDocuments };
    await actions.editGrantedAttack.call(sheet);
    expect(attack.sheet.render).toHaveBeenCalledWith({ force: true });
    expect(createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(sheet._flushItemForm).toHaveBeenCalledTimes(editable ? 1 : 0);
  });

  it('does not create an Attack through a read-only source sheet', async () => {
    const sheet = makeSheet();
    sheet.isEditable = false;
    Object.assign(sheet.document, { id: 'source', type, system: { isAttack: true, linkedItemIds: [] } });
    const createEmbeddedDocuments = vi.fn();
    sheet.document.parent = { items: { contents: [sheet.document] }, createEmbeddedDocuments };
    const error = vi.fn();
    vi.stubGlobal('ui', { notifications: { error } });
    await actions.editGrantedAttack.call(sheet);
    expect(createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('Weapon Skill controls', () => {
  const weaponSheet = (primarySkillId = '', pendingSkillName = 'Bow') => {
    const sheet = makeSheet();
    const attack = {
      id: 'attack', type: 'attack',
      system: { linkedItemIds: ['weapon'], primarySkillId, pendingSkillName },
      update: vi.fn(async changes => {
        attack.system.primarySkillId = changes['system.primarySkillId'];
        attack.system.pendingSkillName = changes['system.pendingSkillName'];
      }),
    };
    const skill = { id: 'bow', name: 'Bow', type: 'skill', system: {} };
    Object.assign(sheet.document, {
      id: 'weapon', type: 'weapon',
      system: { _source: {}, schema: { fields: {} }, linkedItemIds: ['attack'] },
      effects: { contents: [] }, getRollData: () => ({}),
    });
    sheet.document.parent = { items: { contents: [sheet.document, attack, skill] } };
    sheet.render = vi.fn();
    return { sheet, attack, skill };
  };

  it('updates the linked Attack directly and preserves its other fields', async () => {
    const { sheet, attack } = weaponSheet();
    attack.system.die = '2d6';
    sheet.element.querySelector = () => ({ value: 'bow' });
    await actions.setWeaponSkill.call(sheet);
    expect(attack.update).toHaveBeenCalledWith({ 'system.primarySkillId': 'bow', 'system.pendingSkillName': '' });
    expect(attack.system.die).toBe('2d6');
    expect(sheet.render).toHaveBeenCalledOnce();
  });

  it('allows clearing an unresolved Skill, but rejects stale selections', async () => {
    const { sheet, attack } = weaponSheet();
    sheet.element.querySelector = () => ({ value: '' });
    await actions.setWeaponSkill.call(sheet);
    expect(attack.update).toHaveBeenCalledWith({ 'system.primarySkillId': '', 'system.pendingSkillName': '' });
    const error = vi.fn();
    vi.stubGlobal('ui', { notifications: { error } });
    sheet.element.querySelector = () => ({ value: 'deleted' });
    await actions.setWeaponSkill.call(sheet);
    expect(attack.update).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledOnce();
  });

  it('does not change the Attack from a read-only Weapon sheet', async () => {
    const { sheet, attack } = weaponSheet();
    sheet.isEditable = false;
    sheet.element.querySelector = () => ({ value: 'bow' });
    await actions.setWeaponSkill.call(sheet);
    expect(attack.update).not.toHaveBeenCalled();
  });

  it('offers searchable visible world and compendium Skill names for an unowned Weapon', async () => {
    const pack = {
      documentName: 'Item', visible: true,
      getIndex: vi.fn(async () => [
        { name: 'Bow', type: 'skill' }, { name: 'Crossbow', type: 'skill' }, { name: 'Armor', type: 'gear' },
      ]),
    };
    vi.stubGlobal('game', {
      ...game,
      items: { contents: [{ name: 'Bow', type: 'skill' }, { name: 'Hidden', type: 'skill', visible: false }] },
      packs: new Map([['skills', pack]]),
    });
    vi.stubGlobal('CONFIG', { ...CONFIG, Item: { typeLabels: { weapon: 'weapon' } } });
    foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: async text => text } } };
    const { sheet } = weaponSheet();
    sheet.document.parent = null;
    sheet.document.system.linkedItemIds = [];
    const context = await sheet._prepareContext({});
    expect(context.sourceAttack.skillNames).toEqual(['Bow', 'Crossbow']);
    expect(pack.getIndex).toHaveBeenCalledWith({ fields: ['type'] });
  });

  it('keeps an unresolved name visible even after a matching Skill is added', async () => {
    vi.stubGlobal('CONFIG', { ...CONFIG, Item: { typeLabels: { weapon: 'weapon', skill: 'skill' } } });
    foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: async text => text } } };
    const { sheet } = weaponSheet();
    const context = await sheet._prepareContext({});
    expect(context.sourceAttack).toMatchObject({ skillMissing: true, skillId: '__pending__', pendingName: 'Bow' });
    expect(context.sourceAttack.skillOptions).toHaveProperty('bow');
  });
});

describe('Non-attack Spell controls', () => {
  it.each([true, false])('does not create an Attack for a non-attack Spell (editable: %s)', async editable => {
    const sheet = makeSheet();
    sheet.isEditable = editable;
    Object.assign(sheet.document, { type: 'spell', system: { isAttack: false } });
    const createEmbeddedDocuments = vi.fn();
    sheet.document.parent = { items: { contents: [sheet.document] }, createEmbeddedDocuments };
    await actions.editGrantedAttack.call(sheet);
    expect(createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('does not recreate an Attack when flushing the form disables Is Attack', async () => {
    const sheet = makeSheet();
    Object.assign(sheet.document, { type: 'spell', system: { isAttack: true } });
    const createEmbeddedDocuments = vi.fn();
    sheet.document.parent = { items: { contents: [sheet.document] }, createEmbeddedDocuments };
    sheet._flushItemForm.mockImplementation(async () => {
      sheet.document.system.isAttack = false;
      return true;
    });
    await actions.editGrantedAttack.call(sheet);
    expect(createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe('Achievement reward contents', () => {
  it('uses the gold flag for Achievements and the brown pouch for Gear', () => {
    expect(DCCItem.getDefaultArtwork({ type: 'achievement' })).toEqual({
      img: 'icons/sundries/flags/banner-yellow.webp',
    });

    expect(DCCItem.getDefaultArtwork({ type: 'gear' })).toEqual({
      img: 'icons/containers/bags/pouch-simple-brown.webp',
    });
  });

  it.each([true, false])('only prepares Loot Box contents and edit actions for a GM (%s)', async isGM => {
    vi.stubGlobal('game', { ...game, user: { isGM } });
    vi.stubGlobal('CONFIG', { ...CONFIG, Item: { typeLabels: { lootBox: 'TYPES.Item.lootBox' } } });
    foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: async text => text } } };
    const sheet = makeSheet([{ name: 'Secret reward', uuid: '' }]);
    sheet.document.type = 'lootBox';
    sheet.document.system.schema = { fields: {} };
    sheet.document.effects = { contents: [] };
    sheet.document.getRollData = () => ({});
    sheet.document.parent = { type: 'pc', isOwner: true };
    const context = await sheet._prepareContext({});
    expect(context.canSeeContents).toBe(isGM);
    expect(context.canEditContents).toBe(isGM);
    expect(context.rewardContents.map(row => row.name)).toEqual(isGM ? ['Secret reward'] : []);
    expect(context.canOpenBox).toBe(true);
    await actions.addRewardContent.call(sheet);
    expect(sheet.document.update).toHaveBeenCalledTimes(isGM ? 1 : 0);
  });

  it.each([
    ['attack', 'icons/weapons/swords/swords-short.webp'],
    ['weapon', 'icons/weapons/swords/sword-guard-worn-purple.webp'],
    ['skill', 'icons/sundries/books/book-simple-brown.webp'],
    ['spell', 'icons/magic/symbols/runes-star-orange.webp'],
  ])('uses the configured default artwork for newly created %s Items', (type, img) => {
    expect(DCCItem.getDefaultArtwork({ type })).toEqual({ img });
  });

  it('adds a row that accepts a manual name without an Item link', async () => {
    const sheet = makeSheet([{ name: 'Pink glitter', uuid: '' }]);
    await actions.addRewardContent.call(sheet);
    expect(sheet.document.update).toHaveBeenCalledWith({
      'system.contents': [{ name: 'Pink glitter', uuid: '' }, { name: '', uuid: '' }],
    });
  });

  it('unlinks only the selected reward and retains its manual name', async () => {
    const untouched = { name: 'Pliers', uuid: 'Item.pliers' };
    const sheet = makeSheet([{ name: 'My reward', uuid: 'Item.glitter' }, untouched]);
    await actions.unlinkRewardContent.call(sheet, null, { dataset: { contentIndex: '0' } });
    expect(sheet.document.update).toHaveBeenCalledWith({
      'system.contents': [{ name: 'My reward', uuid: '' }, untouched],
    });
  });

  it.each([
    ['My custom reward', 'My custom reward'],
    ['', 'Pink glitter'],
  ])('links a dropped Item while preserving or initializing the name %j', async (name, expectedName) => {
    const sheet = makeSheet([{ name, uuid: '' }]);
    const item = { documentName: 'Item', type: 'gear', name: 'Pink glitter', uuid: 'Item.glitter' };
    vi.stubGlobal('fromUuid', vi.fn(async () => item));
    let drop;
    foundry.applications.ux = {
      TextEditor: { implementation: { getDragEventData: () => ({ type: 'Item', uuid: item.uuid }) } },
      DragDrop: { implementation: class {
        constructor({ callbacks }) { drop = callbacks.drop; }
        bind() {}
      } },
    };
    await sheet._onRender({}, {});
    await drop({
      currentTarget: sheet.element,
      target: { closest: () => ({ dataset: { contentIndex: '0' } }) },
    });
    expect(sheet.document.update).toHaveBeenCalledWith({
      'system.contents': [{ name: expectedName, uuid: item.uuid }],
    });
  });

  it('does not alter rewards on a read-only sheet or if pending fields fail validation', async () => {
    const sheet = makeSheet([{ name: 'My reward', uuid: 'Item.glitter' }]);
    sheet.isEditable = false;
    await actions.addRewardContent.call(sheet);
    await actions.unlinkRewardContent.call(sheet, null, { dataset: { contentIndex: '0' } });
    expect(sheet.document.update).not.toHaveBeenCalled();
    sheet.isEditable = true;
    sheet._flushItemForm.mockResolvedValue(false);
    await actions.addRewardContent.call(sheet);
    await actions.unlinkRewardContent.call(sheet, null, { dataset: { contentIndex: '0' } });
    expect(sheet.document.update).not.toHaveBeenCalled();
  });

  it('claims mixed named and linked rewards once without creating blank Items', async () => {
    const sheet = makeSheet([
      { name: '  Pink glitter  ', uuid: '' },
      { name: 'Linked reward', uuid: 'Item.pliers' },
      { name: '', uuid: '' },
    ]);
    const actor = { type: 'pc', name: 'Crawler', createEmbeddedDocuments: vi.fn() };
    sheet.document.parent = actor;
    sheet.document.update.mockImplementation(async update => {
      sheet.document.system._source.claimed = update['system.claimed'];
    });
    const linkedData = { name: 'Pliers', type: 'gear', system: { quantity: 2 } };
    game.items = { fromCompendium: vi.fn(() => linkedData) };
    vi.stubGlobal('fromUuid', vi.fn(async () => ({ documentName: 'Item', type: 'gear' })));
    vi.stubGlobal('ui', { notifications: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } });
    await actions.claimRewards.call(sheet);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledWith('Item', [
      { name: 'Pink glitter', type: 'gear', img: 'icons/containers/bags/pouch-simple-brown.webp' },
      linkedData,
    ]);
    expect(sheet.document.update).toHaveBeenCalledWith({ 'system.claimed': true });
    await actions.claimRewards.call(sheet);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce();
  });

  it('claims a manual-only reward without needing to resolve an Item', async () => {
    const sheet = makeSheet([{ name: 'A bucket of pink glitter', uuid: '' }]);
    sheet.document.parent = { type: 'pc', createEmbeddedDocuments: vi.fn() };
    vi.stubGlobal('fromUuid', vi.fn());
    vi.stubGlobal('ui', { notifications: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } });
    await actions.claimRewards.call(sheet);
    expect(sheet.document.parent.createEmbeddedDocuments).toHaveBeenCalledWith('Item', [
      { name: 'A bucket of pink glitter', type: 'gear', img: 'icons/containers/bags/pouch-simple-brown.webp' },
    ]);
    expect(fromUuid).not.toHaveBeenCalled();
    expect(ui.notifications.error).not.toHaveBeenCalled();
  });
});
