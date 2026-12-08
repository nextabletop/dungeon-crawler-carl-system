# Carl RPG Feature Comparison

## Purpose and scope

Identify the functionality in `carl-rpg` that `dungeon-crawler-carl` needs to match, while preserving the official system's existing data and workflows. This is a feature comparison and planning aid, not a finding that either system's interpretation of the rules is authoritative.

Compared on 2026-12-07:

- **Reference:** `carl-rpg`, commit `45e9063d6dd2`; its manifest says version `0.5.0`, although its changelog contains later version headings.
- **Target:** `dungeon-crawler-carl-system`, commit `87844fd4678a`, manifest version `1.2.0`.
- Both manifests target Foundry v14. The target's official Starter Set and Core Rulebook content is distributed in separate modules, not built into the system.

The assessment is based on repository source, templates, documentation and tests; no live Foundry playthrough or test suite was run for this report. **Missing** means no corresponding system-specific implementation was found, not that Foundry core or a module cannot provide a related capability. **Partial** means the target has a related capability but does not yet cover the reference workflow. Items marked **Verify** need a behavioral or product decision before implementation.

**License:** The reference's [license](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/LICENSE.txt) includes a Commons Clause condition for changes and additions from 2026-11-11 onward, and separately addresses compendium content. Review permissions before reusing or distributing reference code, assets, or content; use this report to define independently implemented behavior rather than copying implementation.

Sources: [reference manifest](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/system.json), [target manifest](../system.json), [reference feature overview](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/README.md), [Core Rulebook module](https://github.com/nextabletop/foundry-dcc-core-rulebook/blob/3cc26806b8dbdcc0858491c8a0a6724c29cde743/module.json), and [Starter Set module](https://github.com/nextabletop/foundry-dcc-starter-set/blob/107aa4becfa83d3bf381106ae6b61816cb50b578/module.json).

## Existing target behavior to preserve

- The target uses a canonical Attack Item for offensive actions, with links to Skills, Spells and gear; don't replace it merely to match the reference's item types. [Attack rolls](../module/documents/actor.mjs)
- Existing Active Effect modifiers, race/class drops and choices, skill and spell ranks, hotlist, health bar, and player-facing sheets are a baseline, not missing features. [Race/class application](../module/rules/race.mjs)
- Its Vehicle/Mount and crew workflows already support crew-linked skills and attacks, driving, ramming, and racing; compare capabilities before changing those flows. [Crew rules](../module/rules/crew.mjs), [vehicle rules](../module/rules/vehicle.mjs)
- Its GM Screen has a Crawler roster, safehouse gate, floor-end counter and guarded undo. The actor model implements end-session, end-floor, level-up and advancement-undo operations, but the PC header controls are currently commented out. Extend these rather than losing them. [GM Screen](../module/data/actor/gmscreen.mjs), [PC header](../templates/actor/pc/header.hbs), [advancement actions](../module/documents/actor.mjs)
- Existing published module packs and manually maintained actors, items and adventures must keep their IDs, links and authored fixes. Do not assume the fan system's compendium contents can replace official content.

## Characters, items and companions

Reference: [character creation](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/apps/crawler-creation.mjs), [character model](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/data/character.mjs), [item model](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/data/item.mjs), [pet model](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/data/pet.mjs), [vehicle model](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/data/vehicle.mjs). Target: [PC sheet](../module/applications/pc-sheet.mjs), [item models](../module/data/item/_module.mjs), [actor models](../module/data/actor/_module.mjs).

| Feature | Target status and work needed | Nex Notes |
| --- | --- | --- |
| Crawler sheets | **Partial:** both have PC sheets, derived stats, inventory, Skills, Spells and a hotlist. Compare individual fields and workflows rather than reproducing the reference layout. |
| Untrained and temporary Skills | **Partial:** target supports unowned active Skill checks and temporary Skills from configurable gear or named DCC Skill modifiers on gear, retained after a base Rank increase or independent Race/Class grant. Gear effects and temporary Skills apply only while the item occupies a worn slot; items in the pack are inactive and have no separate Active checkbox. Tutorial-floor learning is not automated; existing Rank 0 Skill and Attack rolls are unchanged. | Updated - Add functionality |
| Skill/Spell upgrades | **Partial:** target has rank, marks, modifiers, casting, mana and configurable rank tiers showing locked/unlocked status using effective Rank. Unlocked tier damage dice apply to linked Attacks; other descriptions remain informational. Iron Punch can be selected on Pugilism, using Pugilism's Rank for its Rank damage dice and Iron Punch's Rank for unlocks; Stunned remains manual. Legacy upgrade text is converted on creation or when an existing editable Item sheet opens; the original data is retained and existing character damage dice are not populated automatically. Further work: (1) apply other configured tier modifiers to Skills, Spells and linked Attack Items; (2) track round, scene and timed cooldowns with early-use warnings, retaining manual cooldowns; (3) support explicit activation and expiration for ongoing Spells; and (4) add specific effects such as healing, debuffs and shields as their underlying workflows become available. Preserve authored content and manually maintained Items. |
| Race and Class | **Partial:** target already supports drops, choices, grants, modifiers, replacement and rollback. Compare eligibility, level-gated grants and day/night-specific effects; decide whether floor restrictions should be enforced or remain a GM choice. |

| Gear-granted spells and light | **Partial:** target links gear, Skills, Spells and Attacks; reference additionally tracks inherent spells and updates token light from held gear or active spells, restoring previous light when removed. Preserve linked and unlinked token settings. [Reference light](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/held-light.mjs), [target links](../module/rules/item-links.mjs) | | Consumables | **Partial:** target has a Skill Potion use workflow and direct slot healing; reference supports broader healing, mana, cures, buffs, permanent potions, scrolls and spellbooks, including use counts and Potion Sickness. Add use and consumption rules without replacing existing Skill Potion behavior. [Target Skill Potion](../module/rules/skill-potion.mjs), [reference consumables](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/consumables.mjs) | | Benefits and worship | **Partial:** target has Race/Class benefits and generic effects; reference also tracks deity, tier, worship, tithes, penance and boons. Decide which religious and other character-detail workflows are required. [Reference worship](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/worship.mjs) | | Pets | **Missing:** reference has a separate Pet Actor, bond/ownership, commands and progression. Target's Mount is a Vehicle kind, not a Pet; add a separate companion workflow if parity is desired. | | Vehicles and mounts | **Partial:** target already has Vehicle/Mount, crew roles, driver/gunner rolls, ramming and racing. Reference additionally models occupancy, cargo, parked state, boarding and upgrades. Preserve target crew and mount workflows. | | Vehicle health | **Divergent; verify rules:** reference vehicles derive 10 slots worth their Size, with a slot-value override; target derives a slot count from Size and uses a separate Constitution modifier, default 5. This changes actual damage and maximum health, so agree on the official rule and migration before changing it. [Reference](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/data/vehicle.mjs), [target](../module/data/actor/vehicle.mjs) |

## Rolls, combat and conditions

Reference: [combat phases](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/combat-phases.mjs), [combat tracker](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/apps/combat-tracker.mjs), [attack targets](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/attack-targets.mjs), [damage pipeline](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/damage-pipeline.mjs), [conditions](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/conditions.mjs). Target: [roll actions](../module/documents/actor.mjs), [roll cards](../module/rolls/card.mjs), [combat math](../module/rules/combat.mjs), [health math](../module/rules/health.mjs).

| Feature | Target status and work needed |
| --- | --- |
| Basic rolls and cards | **Partial:** normal clicks make quick rolls; Shift-click offers Advantage/Disadvantage, a situational modifier and optional Difficulty for supported checks. Enhanced cards show a breakdown and, with Difficulty, a success degree. Preserve separate attack and damage rolls and safe cancellation before spell costs. |
| Difficulty and opposed checks | **Partial:** checks support manually entered Difficulty and success degrees; selecting opponents and calculating opposed Difficulty remain to do. Manual Difficulty results currently appear immediately, before the planned GM reveal. |
| Targeted attacks | **Missing:** snapshot selected targets and resolve per-target difficulty, outcomes, area/splash cases and chat-card actions. Target's Attack Items and separate to-hit/damage rolls are not a target-resolution workflow. |
| Evade and reactions | **Partial:** target derives and rolls Evade and supports static Mob targets; add one reaction resolving the relevant incoming attacks, plus per-target Evade outcomes and related action costs. |
| Damage and healing | **Partial:** target already applies a single numeric hit through DR into whole health slots and can heal slots. Add targetable chat-card application, typed damage, resistance, vulnerability, immunity and shield pools; verify mixed-type ordering and prevent duplicate applications. |
| Combat phases and actions | **Missing:** optional PvE Declaration, Reaction, Resolution, Crawler Actions and cleanup, plus surprise, action tracking and an appropriate PvP/core-turn fallback. The target has no custom phase tracker. |
| Combat interactions | **Missing:** Intervene, Shield Block, Taunt and redirect/catch interactions, including action costs and revision/undo of results. Validate permissions and multiple players interacting with the same card. |
| AI Favor and success degrees | **Partial:** target tracks AI Favor and reports degrees for manually entered Difficulty; AI Favor rerolls, GM-controlled reveal and per-target results remain to do. |
| Debuffs and conditions | **Partial:** target has generic Active Effects and modifier changes, but no equivalent condition lifecycle was found. Add specific penalties, stacking, expiration, cures and on-hit application while retaining generic effects. |
| Injuries and combat end | **Missing:** reference tracks qualifying failed Evades and applies injuries after combat, including escalation and rest-based removal. Keep final reroll/undo results authoritative. [Reference injuries](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/combat-injuries.mjs) |
| Timing and cooldowns | **Partial:** target stores some cooldown/duration text; reference tracks timed/round/scene/floor durations and notifies owners. Model time, round end, out-of-combat expiry and scene/floor resets. [Reference expiry](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/expiry.mjs) |
| Mob attack behavior | **Partial:** target has static Mob targets, Mob Attacks and a separate Crawler-Mob mode; reference adds declaration, on-hit debuffs and situational target effects. Preserve both target Mob modes. |
| Size and armor piercing | **Missing:** add situational size effects and armor-piercing/anti-piercing to contextual rolls and damage; confirm ambiguous multi-target and range rulings against the official rules. |

### Roll enhancement To Do

The quick-roll and Shift-click options are in place. The remaining work is:

- [ ] **Result lifecycle and AI Favor:** Let the GM explicitly reveal outcomes after the reroll opportunity, including for manually entered Difficulty (currently revealed immediately). Permit an eligible Crawler to spend AI Favor to reroll once per Check before the GM announces the result; a natural 1 cannot be rerolled. Recalculate outcomes from the final roll and prevent repeated spending or rerolls.
- [ ] **Targeting:** Use selected Foundry targets, snapshot the relevant tokens, calculate the appropriate opposed or attack Difficulty, and show results per target. Publicly show outcomes when revealed, but keep hidden target difficulties and other hidden data GM-only.
- [ ] **Evade and area attacks:** Add responses to incoming attacks and resolve each affected target. Support area and splash damage, successful Evade reductions, rounding and GM adjudication of missed area attacks according to the Core Rulebook.
- [ ] **Damage application:** Provide GM-only per-target application, respecting typed damage, defenses and the existing Health Bar rules. Prevent duplicate applications and handle simultaneous actions safely.
- [ ] **Validate multiplayer workflows:** Test GM/player permissions, private and blind rolls, hidden targets, linked and unlinked tokens, disconnects, simultaneous actions and repeated clicks. Preserve ordinary Mob static targets, Crawler-Mob rolls, vehicle/crew workflows, separate To-Hit and Damage actions, and spell mana/cancellation behavior.

## GM tools, time and downtime

Reference: [GM toolbox](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/apps/gm-toolbox.mjs), [floor clock](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/floor-clock.mjs), [rest](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/rest.mjs), [grinding](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/grind-session.mjs). Target: [GM Screen](../module/data/actor/gmscreen.mjs), [advancement](../module/rules/advancement.mjs).

| Feature | Target status and work needed |
| --- | --- |
| GM toolbox | **Partial:** the GM Screen has roster, safehouse, floor end and undo, but not the reference's combined downtime, rewards, clock and party tools. Extend it or provide an integrated toolbox. |
| Two-hour session timer | **Missing:** add a real-world timer and reminder, then a GM-confirmed action to select eligible Crawlers and resolve level/low-rank advancement. Keep real-world time separate from Foundry world time. |
| Floor end and advancement | **Partial:** the target has individual session/floor advancement and GM authorization; the reference offers a party-level resolution and popularity changes. Reconcile who initiates writes and retain the target's undo and safehouse gates. |
| Floor collapse clock | **Missing:** GM-configured per-floor countdown based on Foundry world time, visible to players, with warnings and the game's 30-hour day. Support editing/stopping without erasing other floors. |
| Rest and mending | **Missing:** selected-party short/long/full-day rests and hourly mending, including recovery, eligible condition removal and an explicit choice whether to advance world time. Preserve existing per-actor healing. |
| Grinding | **Missing:** multi-Crawler skill and level progress, carried-over hours, Endurance checks and Fatigued, map bonuses and lowest-level handling. Confirm reference-specific rulings against official rules. |
| Boss and Crawler kills | **Missing:** GM-selected recipients, level awards and optional appropriate loot boxes; handle a victim without an Actor. |
| Party checks | **Missing:** select participants and a Skill, resolve individual results and show party outcome, including opposed checks. |
| Scene cooldown reset | **Missing:** a GM action to end once-per-scene cooldowns; depends on modeling cooldowns. |
| Day/night | **Missing:** GM-controlled world state and dependent race, spell-cost and Mob behavior, including unlinked tokens. The reference intentionally does not infer day/night from clock time. [Reference implementation](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/day-night.mjs) |

## Achievements, loot and treasure

Reference: [achievement library](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/achievement-library.mjs), [award workflow](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/achievements.mjs), [loot generator](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/loot.mjs), [opening session](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/opening-session.mjs), [treasure chests](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/loot-box.mjs).

| Feature | Target status and work needed |
| --- | --- |
| Achievement library | **Partial:** Achievements are now Items: GMs create them in the sidebar or a compendium (description, Reward line, manually named reward contents with optional Item links) and drop them onto Crawler sheets; the PC Achievements tab lists owned copies with contents beneath their reward descriptions. Drop an Item onto a reward row to link it; unlinking preserves the typed name. Claim Rewards grants rewards once: linked Items are copied, and unlinked names create ordinary Gear Items in inventory. Blank rows are ignored. The Core Rulebook module ships the achievement library. Grade/category metadata, a searchable library window and an award/revoke workflow remain missing. Preserve GM-only secrets. |
| Achievement notifications | **Partial:** Crawlers keep earned Achievement Items on their sheet. Owner-specific splash, delivery after reconnect and optional public chat posts remain missing. |
| Unopened loot boxes | **Missing:** award boxes from achievements, boss kills or GM; hide contents from players and allow the GM to prepare contents or defer random generation. |
| Box and magic-item generation | **Missing:** tier/theme tables, consumables, gold, magic item choices and working item bonuses; support GM-controlled table overrides. Confirm reference defaults that are developer interpretations rather than prescribed rules. |
| Group opening | **Missing:** synchronized one-Crawler-at-a-time reveal, owner/GM actions, GM skip/end and delivery of contents to inventory. Handle reconnects, simultaneous clicks and failures without duplicate awards. |
| Shared treasure chests | **Missing:** placeable chest, private preparation, public reveal, item transfer, gold taking/splitting and reuse. Enforce permissions and guard concurrent claims. |
| Presentation | **Missing:** optional sounds and player-side controls for achievement, level-up and loot reveals. |

## Content, import and world integration

| Feature | Target status and work needed |
| ------- | ----------------------------- |

| Custom Roll Tables | **Partial:** official modules include tables; no equivalent automatic world/world-compendium/system override lookup was found for character creation and loot generation. Define precedence and permissions. [Reference lookup](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/packs.mjs) | | AI text on tokens and map pins | **Missing:** GM-configurable Mob hover text and journal-linked AI tooltip pins, with fog, ownership and secret-content visibility respected. [Token tooltip](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/apps/ai-text-tooltip.mjs), [map pins](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/apps/ai-tooltip-pins.mjs) | | Content update safety | **Partial:** target has a health-token migration and official module packs; reference records source identity and runs broader world migrations. Plan versioned, idempotent migrations for new models and protect existing manual edits and compendium IDs. [Target migration](../module/health-bar-migration.mjs), [reference migrations](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/migration.mjs) | | Pack authoring and validation | **Different workflow:** the reference builds LevelDB packs from tracked JSON, extracts in-world changes back to source, and validates compendium links. Consider equivalent checks without overwriting the target's manually corrected content. [Build](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/tools/build-packs.mjs), [extract](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/tools/unpack-packs.mjs), [link check](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/tools/check-pack-links.mjs) | | Distributed assets | **Verify:** package and validate scene backgrounds, thumbnails, token art and journals under module-relative paths; test fresh installs and adventure imports on hosting, not only the author's world. |

## Suggested delivery order

1. **Foundation and decisions:** establish the official rules contract, map Actor/Item schemas and official compendiums, design migration and permissions, and settle conflicting behavior.
2. **Player and combat foundations:** close character, equipment, rolls, targeting, damage and condition gaps before layering interactive combat and time-dependent effects on them.
3. **GM and campaign operations:** add party progression, downtime, clocks, day/night and combat tracking while preserving the existing GM Screen.
4. **Rewards and imports:** build achievements, loot and treasure atop the item/effect model; decide whether PDF import adds value to official modules and implement CrawlerForge import if required.
5. **Release validation:** migrate representative existing worlds, test player/GM multiplayer flows, and verify official module content in a fresh local and hosted world. Compare the remaining rows again before release.

This order is a proposed dependency sequence, not a commitment that every reference feature or optional integration is required for the first release.

## Implementation and verification principles

- Resolve rule disagreements against the official books and product owner; document intentional differences instead of blindly reproducing reference assumptions.
- Deliver shared models and permission-safe workflows before features that depend on them. The target currently declares `socket: false`; multiplayer workflows may need a deliberately designed communication and authorization mechanism. Do not trust client-supplied identities or apply actions twice.
- Preserve existing worlds, scene-token overrides, Actor and Item IDs, compendium UUIDs, effects and manually maintained content. Back up test worlds and validate migrations, repeat runs and rollback.
- Add focused rules and data tests plus live GM/player checks for permissions, multiple clients, unlinked tokens, hidden information, disconnects and simultaneous actions. Test the actual release packages in a fresh world.

## Deferred

| Feature | Target status and work needed | Nex's notes |
| --- | --- | --- |
| Session and floor progression | **Partial:** target has per-actor advancement, marks, rank caps and undo; reference adds group-driven and grinding workflows. The target's advancement buttons and pending/stat-point indicators are commented out in the PC header; decide whether and how to expose them. | Renegade didn't purchase character advancement support |
| Spending stat points | **Partial:** target accrues stat points on level-up but no dedicated spending dialog was found. Add validated allocation while preserving saferoom and GM Screen gates. | Defer - Renegade didn't purchase character advancement support |
| Guided creation | **Missing:** add a first-floor wizard for human/animal choices, backgrounds and Skills, starting attack and equipment, stats, story fields and review. Support GM-configurable methods and tables. | Defer - Renegade didn't purchase character builder support |
| Inventory and equipment | **Partial:** target supports slots, accessories, quantities, active items and hotlist. Reference adds inventory folders, hands/two-handed rules, slot eligibility, armor stacking and held-item interactions; compare before extending. |

## Will Not Do

| Feature | Target status and work needed | Nex's notes |
| --- | --- | --- |
| CrawlerForge import | **Missing:** import its event-log export, honor retractions, match compendium content, flag unmatched entries, map equipment and report unresolved data without double-applying grants. [Importer](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/helpers/crawlerforge-import.mjs) |
| PDF import | **Missing; product decision:** the reference imports supported owned PDFs into GM-only world compendiums, maps to Scenes, matches existing items and skips user-edited documents on reimport. Decide whether this is needed alongside official modules; unsupported editions and licensing need clear handling. [Importer](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/module/pdf-import/importer.mjs), [supported import workflow](https://github.com/SobranDM/carl-rpg/blob/45e9063d6dd2c1ccda6981f7049201f4defa60d3/wiki/Importing.md) |
| Bundled compendiums | **Different distribution:** the reference bundles Skills/Spells, Races/Classes, gear, consumables and Roll Tables; the target uses official content modules. Inventory required records and capabilities instead of duplicating packs or assuming names and IDs match. |
