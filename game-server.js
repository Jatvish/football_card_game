import http from 'node:http';
import {randomBytes,randomInt,createHash} from 'node:crypto';
import {gzipSync,brotliCompressSync,constants as zlibConstants} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {attack,defense,evaluate,lineups,requiredCards,validateLineup,penaltyChance,abilityOutlook,GameError} from './public/engine.js';
import {createDatabase,dbInternals} from './database.js';
import {trainingBoost} from './public/economy.js';
import {createV2} from './v2-server.js';
const root=dirname(fileURLToPath(import.meta.url));
export const db=JSON.parse(await readFile(join(root,'data/players.json'),'utf8'));
export const database=await createDatabase(db.cards);
const byId=new Map(db.cards.map(c=>[c.id,c]));
// Compression and caching. Text files are compressed once and kept in memory with an ETag,
// so repeat visits get a 304 and phones download roughly a quarter of the bytes.
const COMPRESSIBLE=/\.(js|css|html|json)$/;
export function encodingFor(header=''){const h=String(header).toLowerCase();return /\bbr\b/.test(h)?'br':/\bgzip\b/.test(h)?'gzip':null}
export function packAsset(bytes,compress){
 const etag='"'+createHash('sha1').update(bytes).digest('base64url').slice(0,20)+'"';
 if(!compress)return {raw:bytes,etag};
 return {raw:bytes,etag,gzip:gzipSync(bytes,{level:9}),br:brotliCompressSync(bytes,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:11}})};
}
// Send a cached asset: 304 when the browser already has it, otherwise the smallest encoding it accepts.
export function sendAsset(req,res,asset,headers){
 // Each encoding is a different set of bytes, so each gets its own ETag.
 const enc=asset.gzip?encodingFor(req.headers['accept-encoding']):null,body=enc?asset[enc]:asset.raw,etag=enc?asset.etag.slice(0,-1)+'-'+enc+'"':asset.etag;
 res.setHeader('ETag',etag);res.setHeader('Vary','Accept-Encoding');
 if(String(req.headers['if-none-match']||'').split(/\s*,\s*/).includes(etag)){res.writeHead(304,headers);return res.end()}
 res.writeHead(200,{...headers,...(enc?{'Content-Encoding':enc}:{}),'Content-Length':body.length});
 res.end(req.method==='HEAD'?undefined:body);
}
// A player's own copy of a card (trained Ranked cards carry boosted stats).
const cardOf=(p,id)=>p.cards.find(c=>c.id===id)||byId.get(id);
// Ranked cards trained by the manager get +boost on every attribute, capped at 99.
export function boosted(card,boost){
 if(!boost)return card;
 return {...card,trained:boost,stats:Object.fromEntries(Object.entries(card.stats).map(([k,v])=>[k,Math.min(99,v+boost)]))};
}
const sum=cs=>cs.reduce((s,c)=>s+c.ovr,0),token=()=>randomBytes(24).toString('hex');
// Ranked rating change by Coach AI difficulty: an easy win is worth little and an easy loss costs more.
export const RANKED_RATING={rookie:{win:6,loss:-14},pro:{win:16,loss:-12},legend:{win:26,loss:-8}};
export const rankedRatingDelta=(difficulty,won)=>(RANKED_RATING[difficulty]||RANKED_RATING.pro)[won?'win':'loss'];
function draftOnce(){
 const squads=[[],[]];
 for(const [category,count] of [['F',3],['M',3],['D',4],['G',2]]){
  const pool=db.cards.filter(c=>c.category===category);
  for(let i=pool.length-1;i>0;i--){const j=randomInt(i+1);[pool[i],pool[j]]=[pool[j],pool[i]]}
  const dealt=pool.slice(0,count*2).sort((a,b)=>b.ovr-a.ovr),groups=[[],[]];
  for(let i=0;i<dealt.length;i+=2){
   const delta=sum(groups[0])-sum(groups[1]);
   const lower=delta===0?(sum(squads[0])===sum(squads[1])?randomInt(2):sum(squads[0])<sum(squads[1])?0:1):delta<0?0:1;
   groups[lower].push(dealt[i]);groups[1-lower].push(dealt[i+1]);
  }
  squads.forEach((s,i)=>s.push(...groups[i]));
 }
 return squads;
}
export function draft(){
 for(let trial=0;trial<1000;trial++){
  const squads=draftOnce();
  const gaps=['F','M','D','G'].map(cat=>Math.abs(sum(squads[0].filter(c=>c.category===cat))-sum(squads[1].filter(c=>c.category===cat))));
  if(Math.abs(sum(squads[0])-sum(squads[1]))<=8&&gaps.every(g=>g<=8))return squads;
 }
 throw new GameError('Unable to deal a balanced squad. Please retry.',503);
}
export function player(name,bot=false){return {name:String(name||'Manager').trim().slice(0,24)||'Manager',token:token(),bot,cards:[],uses:{},spent:[],lineup:null,activated:[],score:0,ready:false,rematch:false,penalty:null}}
export function newRoom(name,practice=false,mode='full',options={}){
 if(!['quick','full','ranked','penalties'].includes(mode))throw new GameError('Choose a valid game mode.');
 if(mode==='ranked'&&!practice)throw new GameError('Ranked collection matches are currently played against Coach AI.');
 const squads=draft(),players=[player(name),practice?player(mode==='ranked'?'Ranked Coach':'Coach AI',true):null];
 if(mode==='ranked'){
  const ids=options.squad;
  if(!Array.isArray(ids)||ids.length!==12||new Set(ids).size!==12)throw new GameError('Choose exactly 12 different owned players for your ranked squad.');
  const cards=ids.map(id=>byId.get(id));
  if(cards.some(c=>!c))throw new GameError('Your ranked squad contains an unknown player.');
  const counts=Object.fromEntries(['F','M','D','G'].map(cat=>[cat,cards.filter(c=>c.category===cat).length]));
  if(counts.F!==3||counts.M!==3||counts.D!==4||counts.G!==2)throw new GameError('Ranked squads need 3 forwards, 3 midfielders, 4 defenders and 2 goalkeepers.');
  squads[0]=cards.map(c=>boosted(c,options.boosts?.[c.id]||0));
 }
 players[0].cards=squads[0];if(players[1])players[1].cards=squads[1];
 const quick=mode==='quick';
 const difficulty=['rookie','pro','legend'].includes(options.difficulty)?options.difficulty:'pro';
 const room={mode,cap:quick?2:3,turnLimit:quick?6:12,difficulty,code:randomBytes(3).toString('hex').toUpperCase(),match:token(),players,reserve:squads[1],first:randomInt(2),turn:0,stage:practice?'playing':'lobby',phase:'select',history:[],last:null,winner:null,shootout:null,lastSeen:Date.now(),rankAccount:null,rankProfile:null,rankReward:null,rankResultPromise:null,rankResultPersistedMatch:null,forfeit:null};
 if(practice&&mode==='penalties')startShootout(room);
 return room;
}
export function startShootout(r){
 r.stage='shootout';r.phase='penalty';r.shootout={first:r.first,scores:[0,0],attempts:[0,0],history:[],used:[[],[]]};
 r.players.forEach(p=>{p.penalty=null;p.ready=false});
}
const attackingIndex=r=>(r.first+r.turn)%2;
export function snapshot(r,idx){
 const p=r.players[idx],op=r.players[1-idx],ai=attackingIndex(r),kind=idx===ai?'attack':'defense';
 return {mode:r.mode,cap:r.cap,turnLimit:r.turnLimit,difficulty:r.difficulty,code:r.code,match:r.match,you:idx,turn:r.turn,stage:r.stage,phase:r.phase,attacker:ai,first:r.first,
  players:r.players.map(x=>x?{name:x.name,score:x.score,ready:x.ready,rematch:x.rematch,bot:x.bot}:null),
  cards:p.cards,uses:p.uses,spent:p.spent,submitted:!!p.lineup,opponentSubmitted:!!op?.lineup,ownLineup:p.lineup,ownActivated:p.activated,
  required:r.stage==='playing'&&r.phase==='select'?requiredCards(p,kind,r.cap):[],
  revealed:r.phase==='marking'?{attack:r.players[ai].lineup.map(id=>cardOf(r.players[ai],id)),defense:r.players[1-ai].lineup.map(id=>cardOf(r.players[1-ai],id)),activated:r.players.flatMap(p=>p.activated)}:null,
  history:r.history,last:r.last,winner:r.winner,forfeit:r.forfeit,
  shootout:r.shootout?{round:Math.floor(r.shootout.history.length/2)+1,kick:r.shootout.history.length+(r.phase==='penalty-result'?0:1),shooter:(r.shootout.first+r.shootout.history.length)%2,attempts:r.shootout.attempts,scores:r.shootout.scores,history:r.shootout.history,submitted:!!p.penalty,opponentSubmitted:!!op.penalty,used:r.shootout.used[idx]}:null,
  squadTotals:r.players.map(x=>x?sum(x.cards):null),ranked:idx===r.rankAccount?.player&&r.rankProfile?{profile:r.rankProfile,reward:r.rankReward}:null};
}
export function select(r,idx,b){
 if(r.stage!=='playing'||r.phase!=='select')throw new GameError('Card selection is closed.');
 const p=r.players[idx];if(p.lineup)throw new GameError('Your lineup is already locked.');
 validateLineup(p,b.ids,idx===attackingIndex(r)?'attack':'defense',r.cap);
 const activated=b.activated||[];
 if(!Array.isArray(activated)||new Set(activated).size!==activated.length||activated.some(id=>!b.ids.includes(id)||p.spent.includes(id)))throw new GameError('Activate only selected cards with an unused ability.');
 p.lineup=[...b.ids];p.activated=[...activated];if(r.players.every(p=>p.lineup))r.phase='marking';
}
export function mark(r,idx,marks){
 if(r.stage!=='playing'||r.phase!=='marking'||idx===attackingIndex(r))throw new GameError('It is not your marking phase.');
 if(!Array.isArray(marks)||marks.length!==2||marks.some(x=>!Number.isInteger(x)||x<0||x>2)||marks[0]===marks[1])throw new GameError('Mark two different attackers.');
 const ai=attackingIndex(r),a=r.players[ai],d=r.players[1-ai];
 const A=a.lineup.map(id=>cardOf(a,id)),D=d.lineup.map(id=>cardOf(d,id));
 const result=evaluate(A,D,marks,db.chemistry,[...a.activated,...d.activated]);
 if(result.goal)a.score++;
 for(const p of [a,d]){for(const id of p.lineup)p.uses[id]=(p.uses[id]||0)+1;p.spent.push(...p.activated);p.ready=false}
 r.last={number:r.turn+1,attacker:ai,...result,attackCards:A,defenseCards:D,marks};
 r.history.push(r.last);r.turn++;r.phase='result';
}
export function advance(r){
 r.players.forEach(p=>{p.lineup=null;p.activated=[];p.ready=false});
 if(r.turn===r.turnLimit){
  if(['full','ranked'].includes(r.mode)&&r.players.some(p=>p.cards.some(c=>p.uses[c.id]!==3)))throw Error('Roster accounting invariant failed.');
  if(r.players[0].score===r.players[1].score)startShootout(r);
  else {r.stage='ended';r.phase='ended';r.winner=r.players[0].score>r.players[1].score?0:1}
 }else r.phase='select';
}
export function penalty(r,idx,b,random=()=>randomInt(1000000)/1000000){
 if(r.stage!=='shootout'||r.phase!=='penalty')throw new GameError('No penalty selection in progress.');
 const p=r.players[idx],s=r.shootout,shooter=(s.first+s.history.length)%2;
 if(p.penalty)throw new GameError('Your penalty choice is already locked.');
 if(idx===shooter){
  const taker=p.cards.find(c=>c.id===b.taker&&['F','M'].includes(c.category));
  if(!taker||s.used[idx].includes(taker.id))throw new GameError('Choose an eligible unused penalty taker.');
  if(!['left','center','right'].includes(b.aim))throw new GameError('Choose a shot direction.');
  p.penalty={taker,aim:b.aim};
 }else{
  const keeper=p.cards.find(c=>c.id===b.keeper&&c.category==='G');
  if(!keeper)throw new GameError('Choose your goalkeeper.');
  if(!['left','center','right'].includes(b.dive))throw new GameError('Choose a dive direction.');
  p.penalty={keeper,dive:b.dive};
 }
 if(!r.players.every(x=>x.penalty))return;
 const a=r.players[shooter].penalty,d=r.players[1-shooter].penalty;
 const chance=penaltyChance(a.taker,d.keeper,a.aim,d.dive),goal=random()<chance;
 if(goal)s.scores[shooter]++;
 s.attempts[shooter]++;s.used[shooter].push(a.taker.id);
 s.history.push({number:s.history.length+1,player:shooter,taker:a.taker.name,keeper:d.keeper.name,takerId:a.taker.id,keeperId:d.keeper.id,aim:a.aim,dive:d.dive,chance,goal});
 if(s.used[shooter].length===6)s.used[shooter]=[];
 r.players.forEach(x=>{x.penalty=null;x.ready=false});r.phase='penalty-result';
 const remaining=s.attempts.map(n=>Math.max(0,5-n));
 const early=Math.max(...s.attempts)<=5&&(s.scores[0]>s.scores[1]+remaining[1]||s.scores[1]>s.scores[0]+remaining[0]);
 const sudden=s.attempts[0]>=5&&s.attempts[0]===s.attempts[1]&&s.scores[0]!==s.scores[1];
 if(early||sudden){r.stage='ended';r.phase='ended';r.winner=s.scores[0]>s.scores[1]?0:1}
}
export function nextPenalty(r,idx){
 if(r.stage!=='shootout'||r.phase!=='penalty-result')throw new GameError('No penalty result to continue from.');
 r.players[idx].ready=true;
 if(r.players.every(p=>p.ready)){r.phase='penalty';r.players.forEach(p=>p.ready=false)}
}
// A manager who leaves a running match concedes it. Ranked records this as a loss.
export function forfeit(r,idx){
 if(!['playing','shootout'].includes(r.stage)||!r.players[1-idx])return false;
 r.players.forEach(p=>{if(p){p.lineup=null;p.activated=[];p.penalty=null;p.ready=false}});
 r.stage='ended';r.phase='ended';r.winner=1-idx;r.forfeit=idx;
 return true;
}
// Coach AI ability choices. An armed ability is used up even when it misses,
// so stronger coaches only arm what is likely to pay off.
function botActivations(p,cards,kind,level){
 const chance={rookie:{ready:.6,depends:.5,never:.3},pro:{ready:1,depends:.45,never:0},legend:{ready:1,depends:0,never:0}}[level]||{ready:1,depends:.45,never:0};
 const likely=c=>{const s=c.stats;return {control:s.dribbling>=90,aerial:s.aerial>=85,burst:s.pace>=92,recovery:s.pace>=86,sweeper:s.reflexes>=88,reflex:s.reflexes>=88}[c.ability]};
 return cards.filter((c,i)=>{
  if(p.spent.includes(c.id))return false;
  const outlook=abilityOutlook(c,i,kind,cards);
  if(level==='legend'&&outlook==='depends')return !!likely(c);
  return Math.random()<chance[outlook];
 }).map(c=>c.id);
}
export function runBot(r){
 const idx=r.players.findIndex(p=>p?.bot);if(idx<0)return;const p=r.players[idx];
 if(r.stage==='playing'){
  if(r.phase==='select'&&!p.lineup){
   const kind=idx===attackingIndex(r)?'attack':'defense';
   // Own squad only: never read the human's hidden lineup.
   const options=lineups(p,kind,r.cap).map(cs=>({cs,value:(kind==='attack'?attack:defense)(cs,db.chemistry).value})).sort((a,b)=>b.value-a.value);
   const level=r.difficulty;
   const pick=level==='rookie'?options[Math.floor(Math.random()*Math.max(1,Math.ceil(options.length*.55)))]:level==='pro'?options[Math.floor(Math.random()*Math.min(3,options.length))]:options[0];
   const ids=pick.cs.map(c=>c.id);select(r,idx,{ids,activated:botActivations(p,pick.cs,kind,level)});
  }
  if(r.phase==='marking'&&idx!==attackingIndex(r)){
   const a=r.players[1-idx].lineup.map(id=>cardOf(r.players[1-idx],id)),d=p.lineup.map(id=>cardOf(p,id)),choices=[];
   for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(i!==j)choices.push([i,j]);
   const active=r.players.flatMap(x=>x.activated);
   choices.sort((x,y)=>evaluate(a,d,x,db.chemistry,active).margin-evaluate(a,d,y,db.chemistry,active).margin);
   // Legend always finds the best markers, Pro usually does, Rookie often misreads the attack.
   const level=r.difficulty,roll=Math.random();
   const pickIndex=level==='legend'?0:level==='pro'?(roll<.7?0:1+randomInt(2)):(roll<.35?0:randomInt(choices.length));
   mark(r,idx,choices[pickIndex]);
  }
  if(r.phase==='result')p.ready=true;
 }
 if(r.stage==='shootout'){
  if(r.phase==='penalty-result')p.ready=true;
  else if(r.phase==='penalty'&&!p.penalty){
   const shooter=(r.shootout.first+r.shootout.history.length)%2;
   if(idx===shooter){
    const candidates=p.cards.filter(c=>['F','M'].includes(c.category)&&!r.shootout.used[idx].includes(c.id)).sort((a,b)=>b.stats.finishing-a.stats.finishing);
    penalty(r,idx,{taker:candidates[0].id,aim:['left','center','right'][randomInt(3)]});
   }else penalty(r,idx,{keeper:p.cards.find(c=>c.category==='G').id,dive:['left','center','right'][randomInt(3)]});
   if(r.phase==='penalty-result')p.ready=true;
  }
 }
}
function rankedPerformance(r,account){
 const index=r.players.findIndex(p=>p&&!p.bot&&p.accountId===account.id);
 if(index<0)throw Error('Ranked manager was not found in the completed match.');
 const stats=new Map(),mastery=new Map();
 const add=(id,value)=>stats.set(id,(stats.get(id)||0)+value);
 const masteryRow=card=>{
  if(!card)return null;const row=mastery.get(card.id)||{cardId:card.id,xp:0,appearances:0,goals:0,defensiveStops:0};mastery.set(card.id,row);return row;
 };
 const appear=card=>{const row=masteryRow(card);if(row){row.appearances++;row.xp+=10}};
 const record=(card,values={})=>{const row=masteryRow(card);if(row){row.goals+=values.goals||0;row.defensiveStops+=values.defensiveStops||0;row.xp+=values.xp||0}};
 let goals=0,midfielderGoals=0,defensiveStops=0;
 for(const h of r.history){
  if(h.attacker===index){
   for(const c of h.attackCards)appear(c);
   if(h.goal){goals++;add(h.attackCards[0].id,5);add(h.attackCards[1].id,2);add(h.attackCards[2].id,1);record(h.attackCards[0],{goals:1,xp:30});record(h.attackCards[1],{xp:12});record(h.attackCards[2],{xp:8});if(h.attackCards[1].category==='M')midfielderGoals++}
   else {add(h.attackCards[1].id,1);add(h.attackCards[2].id,1)}
  }else{
   for(const c of h.defenseCards)appear(c);
   if(!h.goal){defensiveStops++;add(h.defenseCards[2].id,4);add(h.defenseCards[0].id,2);add(h.defenseCards[1].id,2);record(h.defenseCards[0],{defensiveStops:1,xp:18});record(h.defenseCards[1],{defensiveStops:1,xp:18});record(h.defenseCards[2],{defensiveStops:1,xp:24})}
   for(let i=0;i<(h.duels||[]).length;i++){const duel=h.duels[i];if(duel.value>0)add(h.defenseCards[i]?.id,Math.min(2,duel.value))}
  }
  for(const event of h.abilities||[])if(event.triggered&&r.players[index].cards.some(c=>c.id===event.id)){add(event.id,2+Number(event.value||0)/10);record(r.players[index].cards.find(c=>c.id===event.id),{xp:10})}
 }
 const mvpCardId=[...stats.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||r.players[index].cards[0]?.id;
 return {won:r.winner===index,forfeit:r.forfeit===index,difficulty:r.difficulty,ratingDelta:rankedRatingDelta(r.difficulty,r.winner===index),scoreFor:r.players[index].score,scoreAgainst:r.players[1-index].score,goals,midfielderGoals,defensiveStops,mvpCardId,cardMastery:[...mastery.values()]};
}

// Persist a completed Ranked result once, even if both the action response and
// the polling endpoint observe full time at nearly the same moment.
export async function persistRankedResult(r,store=database){
 if(!store||r.mode!=='ranked'||r.stage!=='ended'||!r.rankAccount)return null;
 if(r.rankResultPersistedMatch===r.match)return {profile:r.rankProfile,reward:r.rankReward};
 if(!r.rankResultPromise){
  const match=r.match,account=r.rankAccount,performance=rankedPerformance(r,account);
  const saved=result=>{if(r.match===match){r.rankProfile=result.profile;r.rankReward=result.reward;r.rankResultPersistedMatch=match;}return result};
  const promise=store.recordRankedResult(account,match,performance).then(saved)
   .catch(error=>{
    // Keep the result safe even if the room moves on (rematch, leave, cleanup):
    // it is retried from a queue that does not depend on the room or on polling.
    if(r.rankResultPromise===promise)r.rankResultPromise=null;
    r.rankQueuedMatch=match;queueSave({store,account,match,performance,onSaved:saved});
    throw error;
   });
  r.rankResultPromise=promise;
 }
 return r.rankResultPromise;
}

// Save a finished Ranked result without making the player wait for the database.
// If the database is down, the match screen keeps working and the save is retried
// on later polls, at most every 15 seconds.
export function persistInBackground(r,store=database){
 if(!store||r.mode!=='ranked'||r.stage!=='ended'||!r.rankAccount||r.rankResultPersistedMatch===r.match)return;
 if(r.rankResultPromise||r.rankQueuedMatch===r.match)return;
 persistRankedResult(r,store).catch(error=>console.error('Could not save Ranked result, will retry',r.match,error.message));
}

// Ranked results whose save failed, retried every 15 seconds for up to an hour.
// The database ignores a match it already has, so a retry can never count twice.
const pendingSaves=new Map();let retryTimer=null;
function queueSave(job){
 if(!pendingSaves.has(job.match))pendingSaves.set(job.match,{...job,attempts:0,busy:false});
 if(!retryTimer){retryTimer=setInterval(()=>retryPendingSaves(),15000);retryTimer.unref?.()}
}
export const pendingSaveCount=()=>pendingSaves.size;
export async function retryPendingSaves(){
 for(const [match,job] of pendingSaves){
  if(job.busy)continue;job.busy=true;
  try{const result=await job.store.recordRankedResult(job.account,match,job.performance);pendingSaves.delete(match);job.onSaved(result)}
  catch(error){if(++job.attempts>=240){pendingSaves.delete(match);console.error('Gave up saving Ranked result',match,error.message)}}
  finally{job.busy=false}
 }
 if(!pendingSaves.size&&retryTimer){clearInterval(retryTimer);retryTimer=null}
}

// The player's address for rate limits. Behind Render's proxy every request comes
// from an internal address, so set CLIENT_IP_HEADER=true-client-ip there: Render's
// edge overwrites that header with the real client address. The header is only
// read when the request arrives from a private proxy address, so a player who
// reaches the server directly cannot set it themselves.
const PRIVATE_PEER=/^(::ffff:)?(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd][0-9a-f]{2}:/i;
export function clientIp(req,env=process.env){
 const peer=req.socket?.remoteAddress||'unknown',header=String(env.CLIENT_IP_HEADER||'').trim().toLowerCase();
 if(!header||!PRIVATE_PEER.test(peer))return peer;
 const value=String(req.headers[header]||'').split(',')[0].trim();
 return /^[0-9a-f.:]{2,45}$/i.test(value)?value:peer;
}

// Fixed-window counters for rate limits, keyed by address or username.
export function createLimiter(){
 const buckets=new Map();
 const hit=(key,limit,windowMs,now=Date.now())=>{
  let b=buckets.get(key);if(!b||now-b.start>windowMs){b={start:now,count:0,windowMs};buckets.set(key,b)}
  b.count++;return b.count<=limit;
 };
 const blocked=(key,limit,now=Date.now())=>{const b=buckets.get(key);return !!b&&now-b.start<=b.windowMs&&b.count>=limit};
 const clear=key=>buckets.delete(key);
 const sweep=(now=Date.now())=>{for(const [k,b] of buckets)if(now-b.start>b.windowMs)buckets.delete(k)};
 return {hit,blocked,clear,sweep,size:()=>buckets.size};
}
export const AUTH_LIMITS={loginPerUser:8,loginPerIp:30,loginWindowMs:15*60000,registerPerIp:5,registerWindowMs:60*60000};

export function createApp(options={}){
 const store=options.database===undefined?database:options.database;
 const rooms=new Map(),limits=createLimiter(),v2=createV2({db,draft,store,ratingDelta:won=>rankedRatingDelta('pro',won),validSquad:dbInternals.validSquad,trainingBoost});
 const cleanup=setInterval(()=>{for(const [c,r] of rooms)if(Date.now()-r.lastSeen>7200000){
   // An abandoned Ranked match counts as a loss instead of vanishing.
   if(r.mode==='ranked'&&r.rankAccount&&forfeit(r,r.rankAccount.player))persistInBackground(r,store);
   rooms.delete(c);
  }limits.sweep();v2.sweep()},60000);cleanup.unref();
 // JSON replies over 1 KB are gzipped when the browser accepts it (the match state is polled every 1.8 s).
 const json=(res,status,data)=>{
  const text=JSON.stringify(data),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Accept-Encoding'};
  if(text.length>1024&&encodingFor(res.req?.headers['accept-encoding'])){const z=gzipSync(text,{level:5});res.writeHead(status,{...headers,'Content-Encoding':'gzip','Content-Length':z.length});return res.end(z)}
  res.writeHead(status,headers);res.end(text);
 };
 const assets=new Map();
 const asset=async(file)=>{if(!assets.has(file)){const p=readFile(join(root,'public',file)).then(b=>packAsset(b,COMPRESSIBLE.test(file)));assets.set(file,p);p.catch(()=>assets.delete(file))}return assets.get(file)};
 const cardsAsset=packAsset(Buffer.from(JSON.stringify(db)),true);
 const body=async req=>{let bytes=0,chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>12000)throw new GameError('Request too large.',413);chunks.push(chunk)}const value=JSON.parse(Buffer.concat(chunks).toString()||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw new GameError('Invalid request.');return value};
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  try{
   const path=new URL(req.url,'http://localhost').pathname;
   if(path==='/health')return json(res,200,{ok:true,version:'2.4',cards:db.cards.length,rooms:rooms.size,database:!!store});
   if(path==='/api/cards'&&req.method==='GET')return sendAsset(req,res,cardsAsset,{'Content-Type':'application/json','Cache-Control':'no-cache'});
   if(path.startsWith('/api/')){
    if(req.method!=='POST')return json(res,405,{error:'Use POST.'});
    if(req.headers.origin){let host=null;try{host=new URL(req.headers.origin).host}catch{}if(host!==req.headers.host)return json(res,403,{error:'Cross-origin request rejected.'})}
    const b=await body(req);
    // The Updated game (toggle at the top of the page) has its own rooms and rules.
    if(path.startsWith('/api/v2/')){if(path==='/api/v2/create'&&!limits.hit('create:'+clientIp(req),30,60000))return json(res,429,{error:'Room limit reached. Try again shortly.'});return json(res,200,await v2.handle(path,b))}
    if(path==='/api/auth/register'||path==='/api/auth/login'||path==='/api/auth/me'||path==='/api/auth/logout'||path==='/api/profile/squad'||path==='/api/rewards/spin'||path==='/api/rewards/open-pack'||path==='/api/leaderboard'||path.startsWith('/api/shop')||path==='/api/events'||path==='/api/events/claim'){
     if(!store)return json(res,503,{error:'Account and Ranked features need a PostgreSQL database. Add DATABASE_URL in your Render environment settings.'});
     const ip=clientIp(req);
     if(path==='/api/auth/register'){
      if(!limits.hit('register:'+ip,AUTH_LIMITS.registerPerIp,AUTH_LIMITS.registerWindowMs))return json(res,429,{error:'Too many new accounts from this network. Please try again later.'});
      return json(res,201,await store.register(b.username,b.password));
     }
     if(path==='/api/auth/login'){
      // Count failed sign-ins per username from each address, and per address overall. Keying the
      // username count on the address too means a stranger's wrong guesses can't lock the real owner out.
      const user='login-user:'+String(b.username||'').trim().toLowerCase().slice(0,40)+'@'+ip,addr='login-ip:'+ip;
      if(limits.blocked(user,AUTH_LIMITS.loginPerUser)||limits.blocked(addr,AUTH_LIMITS.loginPerIp))return json(res,429,{error:'Too many sign-in attempts. Please wait 15 minutes and try again.'});
      try{const result=await store.login(b.username,b.password);limits.clear(user);return json(res,200,result)}
      catch(error){if(error instanceof GameError){limits.hit(user,AUTH_LIMITS.loginPerUser,AUTH_LIMITS.loginWindowMs);limits.hit(addr,AUTH_LIMITS.loginPerIp,AUTH_LIMITS.loginWindowMs)}throw error}
     }
     const account=await store.session(b.authToken);
     if(path==='/api/auth/logout'){if(account)await store.logout(b.authToken);return json(res,200,{ok:true})}
     if(!account)return json(res,401,{error:'Please sign in again to access your club.'});
     if(path==='/api/auth/me')return json(res,200,{user:{username:account.username},profile:await store.getProfile(account)});
     if(path==='/api/profile/squad')return json(res,200,{profile:await store.setSquad(account,b.squad)});
     if(path==='/api/rewards/spin')return json(res,200,await store.claimSpin(account));
     if(path==='/api/rewards/open-pack')return json(res,200,await store.openPack(account));
     if(path==='/api/leaderboard')return json(res,200,b.scope==='all'?await store.allTimeLeaderboard(account):{leaderboard:await store.leaderboard()});
     if(path==='/api/shop')return json(res,200,await store.shop(account));
     if(path==='/api/shop/buy-pack')return json(res,200,await store.buyPack(account,String(b.pack||'')));
     if(path==='/api/shop/buy-card')return json(res,200,await store.buyCard(account,String(b.card||'')));
     if(path==='/api/events')return json(res,200,await store.weekly(account));
     if(path==='/api/events/claim')return json(res,200,await store.claimWeekly(account,String(b.id||'')));
     if(path==='/api/shop/train')return json(res,200,await store.trainCard(account,String(b.card||'')));
     return json(res,404,{error:'Unknown action.'});
    }
    if(path==='/api/create'){
     if(!limits.hit('create:'+clientIp(req),30,60000)||rooms.size>=1000)return json(res,429,{error:'Room limit reached. Try again shortly.'});
     let rankAccount=null,rankProfile=null,mode=b.mode||'full',squad=b.squad;
     if(mode==='ranked'){
      if(!store)return json(res,503,{error:'Ranked requires a configured PostgreSQL database. Add DATABASE_URL in Render settings.'});
      rankAccount=await store.session(b.authToken);
      if(!rankAccount)return json(res,401,{error:'Sign in before starting Ranked.'});
      rankProfile=await store.getProfile(rankAccount);
      if(!dbInternals.validSquad(squad,rankProfile.owned,db.cards))return json(res,400,{error:'Your Ranked squad must use only cards in your collection: 3 forwards, 3 midfielders, 4 defenders and 2 goalkeepers.'});
      b.name=rankAccount.username;
     }
     // Trained cards (mastery level 4, 7 and 10) play with +1, +2 or +3 on every attribute in Ranked.
     const boosts=rankProfile?Object.fromEntries(Object.entries(rankProfile.mastery||{}).map(([id,m])=>[id,trainingBoost(m.level||1)]).filter(([,b])=>b>0)):undefined;
     const r=newRoom(b.name,b.practice===true,mode,{squad,difficulty:b.difficulty,boosts});
     if(rankAccount){r.rankAccount={...rankAccount,player:0};r.players[0].accountId=rankAccount.id;r.rankProfile=rankProfile}
     while(rooms.has(r.code))r.code=randomBytes(3).toString('hex').toUpperCase();rooms.set(r.code,r);runBot(r);
     return json(res,200,{code:r.code,token:r.players[0].token,state:snapshot(r,0)});
    }
    const r=rooms.get(String(b.code||'').trim().toUpperCase());if(!r)return json(res,404,{error:'Room expired or server restarted. Create a new match.'});
    if(path==='/api/join'){
     if(r.players[1])return json(res,409,{error:'This room already has two players.'});
     const p=player(b.name);p.cards=r.reserve;r.players[1]=p;if(r.mode==='penalties')startShootout(r);else r.stage='playing';r.lastSeen=Date.now();return json(res,200,{code:r.code,token:p.token,state:snapshot(r,1)});
    }
    const idx=r.players.findIndex(p=>p&&!p.bot&&p.token===b.token);if(idx<0)return json(res,403,{error:'Invalid room session.'});r.lastSeen=Date.now();
    if(path==='/api/state'){persistInBackground(r,store);return json(res,200,snapshot(r,idx))}
    if(path==='/api/leave'){
     if(r.stage==='lobby'){rooms.delete(r.code);return json(res,200,{ok:true})}
     forfeit(r,idx);persistInBackground(r,store);return json(res,200,snapshot(r,idx));
    }
    if(b.match!==r.match||b.turn!==r.turn)return json(res,409,{error:'The match moved on. Your screen is refreshing.'});
    if(path==='/api/play')select(r,idx,b);
    else if(path==='/api/mark')mark(r,idx,b.marks);
    else if(path==='/api/next'){
     // The final possession does not increment r.turn. Ignore a duplicate
     // "Continue to full time" submission after the first one already ended
     // regulation or opened penalties, rather than showing a misleading error.
     if(r.phase!=='result'){
      if(r.turn===r.turnLimit&&['ended','shootout'].includes(r.stage))return json(res,200,snapshot(r,idx));
      throw new GameError('No result to continue from.');
     }
     r.players[idx].ready=true;if(r.players.every(p=>p.ready))advance(r);
    }else if(path==='/api/penalty'){
     if(b.kick!==r.shootout?.history.length+1)throw new GameError('That penalty has ended.');penalty(r,idx,b);
    }else if(path==='/api/penalty-next'){
     if(b.kick!==r.shootout?.history.length)throw new GameError('That penalty result has ended.');nextPenalty(r,idx);
    }else if(path==='/api/rematch'){
     if(r.stage!=='ended')throw new GameError('Finish the match first.');if(r.forfeit!==null)throw new GameError('Your opponent left this room. Start a new match.');r.players[idx].rematch=true;r.players.filter(p=>p.bot).forEach(p=>p.rematch=true);
     if(r.players.every(p=>p.rematch)){
      const squads=draft();r.match=token();r.rankReward=null;r.rankResultPromise=null;r.first=1-r.first;r.turn=0;r.stage='playing';r.phase='select';r.history=[];r.last=null;r.winner=null;r.shootout=null;r.forfeit=null;
      r.players=r.players.map((p,i)=>({...player(p.name,p.bot),...(p.accountId?{accountId:p.accountId}:{}),token:p.token,cards:r.mode==='ranked'&&i===0?p.cards:squads[i]}));
      if(r.mode==='penalties')startShootout(r);
     }
    }else return json(res,404,{error:'Unknown action.'});
    runBot(r);persistInBackground(r,store);return json(res,200,snapshot(r,idx));
   }
   if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed.'});
   if(path==='/v2')return res.writeHead(301,{Location:'/v2/'}),res.end();
   const file=path==='/'?'index.html':path==='/v2/'?'v2/index.html':path.slice(1);const photo=/^players\/[A-Z][0-9]{2}\.webp$/.test(file);if(!photo&&!['index.html','app.js','engine.js','replay.js','deal.js','economy.js','walkout.js','sound.js','stats.js','prefs.js','styles.css','v2/index.html','v2/app.js','v2/rules.js','v2/v2.css'].includes(file))return json(res,404,{error:'Not found.'});
   return sendAsset(req,res,await asset(file),{'Content-Type':file.endsWith('.webp')?'image/webp':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':photo?'public, max-age=604800':'no-cache'});
  }catch(e){
   // Only messages written for players are sent back. Anything unexpected is
   // logged here with a short reference the player can quote.
   if(res.headersSent)return res.end();
   if(e instanceof GameError)return json(res,e.status||400,{error:e.message});
   if(e instanceof SyntaxError)return json(res,400,{error:'Invalid JSON.'});
   if(e?.code==='ENOENT')return json(res,404,{error:'Not found.'});
   const ref=randomBytes(4).toString('hex');
   console.error(`[${ref}] ${req.method} ${req.url}`,e);
   json(res,500,{error:`Something went wrong on our side. Please try again. (Ref ${ref})`});
  }
 });server.on('close',()=>clearInterval(cleanup));return server;
}