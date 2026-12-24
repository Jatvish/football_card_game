// Builds roblox/FinalWhistle.rbxlx, a place file that opens straight in Roblox Studio.
// It holds the same scripts as roblox/default.project.json (for Rojo users).
// Run: node scripts/build-roblox-data.mjs && node scripts/build-roblox-place.mjs
import fs from 'node:fs';
const src = p => fs.readFileSync(new URL('../roblox/src/' + p, import.meta.url), 'utf8');
let ref = 0;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const item = (cls, name, children = '', source = null) => `<Item class="${cls}" referent="RBX${ref++}"><Properties><string name="Name">${esc(name)}</string>${source === null ? '' : `<ProtectedString name="Source"><![CDATA[${source}]]></ProtectedString>`}</Properties>${children}</Item>`;
for (const f of ['shared/Engine.lua', 'shared/Cards.lua', 'shared/Match.lua', 'shared/Shop.lua', 'shared/Photos.lua', 'server/Lobby.lua', 'server/MatchServer.server.lua', 'client/MatchClient.client.lua'])
  if (src(f).includes(']]>')) throw new Error(f + ' contains ]]>');
const xml = `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
${item('ReplicatedStorage', 'ReplicatedStorage', item('Folder', 'FinalWhistle', ['Engine', 'Cards', 'Match', 'Shop', 'Photos'].map(n => item('ModuleScript', n, '', src('shared/' + n + '.lua'))).join('')))}
${item('ServerScriptService', 'ServerScriptService', item('Script', 'MatchServer', '', src('server/MatchServer.server.lua')) + item('ModuleScript', 'Lobby', '', src('server/Lobby.lua')))}
${item('StarterPlayer', 'StarterPlayer', item('StarterPlayerScripts', 'StarterPlayerScripts', item('LocalScript', 'MatchClient', '', src('client/MatchClient.client.lua'))))}
</roblox>
`;
fs.writeFileSync(new URL('../roblox/FinalWhistle.rbxlx', import.meta.url), xml);
console.log('Wrote roblox/FinalWhistle.rbxlx');
