import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {db} from '../game-server.js';
import {BALANCE} from '../public/engine.js';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('the Roblox port carries every card and chemistry link (run scripts/build-roblox-data.mjs after changing players)', () => {
  const cards = read('roblox/src/shared/Cards.lua');
  for (const c of db.cards) assert.ok(cards.includes(`id = "${c.id}", name = ${JSON.stringify(c.name)}`), c.name);
  assert.equal((cards.match(/\] = \{value = /g) || []).length, Object.keys(db.chemistry).length);
});
test('the Roblox rules use the same balance numbers as the website', () => {
  const engine = read('roblox/src/shared/Engine.lua');
  for (const [k, v] of Object.entries(BALANCE)) assert.match(engine, new RegExp(`${k} = ${v}[,}]`), k);
});
test('the Roblox place file holds the current scripts (run scripts/build-roblox-place.mjs after changing them)', () => {
  const place = read('roblox/FinalWhistle.rbxlx');
  for (const f of ['shared/Engine.lua', 'shared/Cards.lua', 'shared/Match.lua', 'shared/Shop.lua', 'shared/Photos.lua', 'server/Lobby.lua', 'server/MatchServer.server.lua', 'client/MatchClient.client.lua'])
    assert.ok(place.includes(read('roblox/src/' + f)), f);
});
