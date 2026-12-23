// Runs against a real PostgreSQL database when TEST_DATABASE_URL is set, for example
// TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/fwtest npm test
// Without it these tests are skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDatabase} from '../database.js';
import {GameError} from '../public/engine.js';
import {COINS,PACKS,dailyMarket,tierOf} from '../public/economy.js';

const url=process.env.TEST_DATABASE_URL;
const cards=JSON.parse(await readFile(new URL('../data/players.json',import.meta.url),'utf8')).cards;
const skip=!url&&'TEST_DATABASE_URL is not set';
const name=()=>'t'+Math.random().toString(36).slice(2,12);
let store;
const ach=r=>(r.achievements||[]).reduce((n,a)=>n+a.coins,0);
test.before(async()=>{if(url){store=await createDatabase(cards,url);await createDatabase(cards,url).then(s=>s.close())}});
test.after(async()=>{await store?.close()});

test('new accounts start with coins and see three packs and a six-card market',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1');assert.equal(reg.profile.coins,COINS.start);
 const account=await store.session(reg.token),shop=await store.shop(account);
 assert.equal(shop.packs.length,PACKS.length);assert.equal(shop.market.length,6);
 assert.ok(shop.market.some(m=>cards.find(c=>c.id===m.id).ovr>=96));
});
test('buying a pack spends coins, adds new cards and turns duplicates into coins',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 await store.pool.query('UPDATE fw_ranked_profiles SET coins=20000 WHERE account_id=$1',[account.id]);
 // Own every card except one Icon. Tiers are listed best first, so a roll near 1 draws Gold
 // and near 0 draws Icon; an all-Gold draw is then all duplicates.
 const icon=cards.find(c=>tierOf(c).id==='icon');
 for(const c of cards)if(c.id!==icon.id)await store.pool.query(`INSERT INTO fw_cards(account_id,card_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[account.id,c.id]);
 const first=await store.buyPack(account,'standard',()=>0.99);
 assert.equal(first.cards.length,3);assert.equal(new Set(first.cards.map(c=>c.id)).size,3,'no card twice in one pack');
 assert.ok(first.cards.every(c=>c.duplicate&&c.tier==='gold'&&c.coins===150));
 assert.deepEqual(first.achievements.map(a=>a.id).sort(),['collection_25','first_icon'],'milestones reached by owning the cards pay once');
 assert.equal(first.profile.coins,20000-1200+450+ach(first));
 const second=await store.buyPack(account,'icon',()=>0.01),got=second.cards[0];
 assert.equal(got.tier,'icon');assert.equal(got.duplicate,got.id!==icon.id);
 assert.equal(second.achievements.map(a=>a.id).join(),got.duplicate?'':'collection_50');
 assert.equal(second.profile.coins,20000-1200+450+ach(first)-7500+(got.duplicate?1200:0)+ach(second));
 assert.ok(second.profile.owned.includes(got.id));
 const log=await store.pool.query('SELECT item,price,coins_back FROM fw_shop_purchases WHERE account_id=$1 ORDER BY id',[account.id]);
 assert.deepEqual(log.rows.map(r=>[r.item,r.price,r.coins_back]),[['pack:standard',1200,450],['pack:icon',7500,got.duplicate?1200:0]]);
});
test('purchases are refused without enough coins and for unknown packs',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 await assert.rejects(store.buyPack(account,'icon'),e=>e instanceof GameError&&/more coins/.test(e.message));
 await assert.rejects(store.buyPack(account,'free-stuff'),e=>e instanceof GameError);
 assert.equal((await store.getProfile(account)).coins,COINS.start,'nothing was charged');
});
test('the daily market sells each player once, and never one you own',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 await store.pool.query('UPDATE fw_ranked_profiles SET coins=100000 WHERE account_id=$1',[account.id]);
 const shop=await store.shop(account),offer=shop.market.find(m=>!reg.profile.owned.includes(m.id));
 const bought=await store.buyCard(account,offer.id);
 assert.equal(bought.profile.coins,100000-offer.price+ach(bought));assert.ok(bought.profile.owned.includes(offer.id));
 await assert.rejects(store.buyCard(account,offer.id),/already own/);
 const notToday=cards.find(c=>!shop.market.some(m=>m.id===c.id));
 await assert.rejects(store.buyCard(account,notToday.id),/not in today's market/);
 assert.equal((await store.shop(account)).market.find(m=>m.id===offer.id).boughtToday,true);
});
test('two purchases at once cannot spend the same coins twice',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 await store.pool.query('UPDATE fw_ranked_profiles SET coins=1500 WHERE account_id=$1',[account.id]);
 const results=await Promise.allSettled([store.buyPack(account,'standard'),store.buyPack(account,'standard')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const log=await store.pool.query(`SELECT count(*)::int AS n FROM fw_shop_purchases WHERE account_id=$1 AND item LIKE 'pack:%'`,[account.id]);
 assert.equal(log.rows[0].n,1,'charged exactly once');
 assert.equal((await store.getProfile(account)).coins,1500-1200+results.find(r=>r.status==='fulfilled').value.coinsBack+ach(results.find(r=>r.status==='fulfilled').value));
});
test('Ranked results pay coins for the result, goals and missions, but not for a forfeit',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 const base={scoreFor:2,scoreAgainst:1,goals:2,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 const win=await store.recordRankedResult(account,'m1',{...base,won:true,ratingDelta:16});
 const missions=win.reward.missions.length;
 assert.equal(win.reward.achievementCoins,200,'First Whistle');
 assert.equal(win.reward.coins,COINS.rankedWin+2*COINS.perGoal+COINS.mission*missions+200);
 assert.equal(win.profile.coins,COINS.start+win.reward.coins);
 const quit=await store.recordRankedResult(account,'m2',{...base,won:false,forfeit:true,goals:0,ratingDelta:-12});
 assert.equal(quit.reward.coins,0);
});

test('training raises mastery one level for coins, and promotions pay once',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token),id=reg.profile.owned[0];
 await store.pool.query('UPDATE fw_ranked_profiles SET coins=1000 WHERE account_id=$1',[account.id]);
 const t1=await store.trainCard(account,id);assert.equal(t1.level,2);assert.equal(t1.profile.mastery[id].level,2);assert.equal(t1.profile.coins,700);
 const t2=await store.trainCard(account,id);assert.equal(t2.level,3);assert.equal(t2.profile.coins,100);
 await assert.rejects(store.trainCard(account,id),/more coins/);
 const notOwned=cards.find(c=>!reg.profile.owned.includes(c.id));await assert.rejects(store.trainCard(account,notOwned.id),/only train players in your club/);
 const base={scoreFor:1,scoreAgainst:0,goals:1,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 const up=await store.recordRankedResult(account,'p1',{...base,won:true,ratingDelta:45});
 assert.deepEqual(up.reward.promotion,{coins:300,division:'Division 9'});assert.equal(up.profile.bestDivision,9);
 const down=await store.recordRankedResult(account,'p2',{...base,won:false,goals:0,ratingDelta:-14});
 const again=await store.recordRankedResult(account,'p3',{...base,won:true,ratingDelta:16});
 assert.equal(again.reward.promotion,null,'returning to a division already reached pays nothing');
});

test('weekly events track finished Ranked matches and pay each reward once',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 const base={scoreFor:2,scoreAgainst:0,goals:2,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 for(let i=0;i<5;i++)await store.recordRankedResult(account,'w'+i,{...base,won:i<3,ratingDelta:i<3?10:-10});
 await store.recordRankedResult(account,'wf',{...base,won:false,forfeit:true,ratingDelta:-20});
 const w=await store.weekly(account),get=id=>w.objectives.find(o=>o.id===id);
 assert.deepEqual([get('play5').progress,get('win3').progress,get('goals10').progress,get('clean2').progress],[5,3,10,2],'the forfeit counts nothing');
 const coinsBefore=w.profile.coins,c=await store.claimWeekly(account,'play5');
 assert.equal(c.profile.coins,coinsBefore+600);assert.equal(c.objectives.find(o=>o.id==='play5').claimed,true);
 await assert.rejects(store.claimWeekly(account,'play5'),/already claimed/);
 await assert.rejects(store.claimWeekly(account,'win8'),/Finish "Win 8 Ranked matches" first \(3\/8\)/);
 const p=await store.claimWeekly(account,'clean2',()=>0.5);assert.equal(p.cards.length,4);assert.equal(p.pack,'premium');
});

test('match achievements pay coins once, and the all-time table ranks by rating',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 const base={scoreFor:3,scoreAgainst:0,goals:3,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 const a=await store.recordRankedResult(account,'a1',{...base,won:true,ratingDelta:5000});
 assert.deepEqual(a.reward.achievements.map(x=>x.id).sort(),['clean_sheet','division_1','first_win','hat_trick']);
 assert.equal(a.reward.achievementCoins,200+250+300+2000);
 const b=await store.recordRankedResult(account,'a2',{...base,won:true,ratingDelta:1});
 const again=b.reward.achievements.map(x=>x.id);for(const id of ['clean_sheet','division_1','first_win','hat_trick'])assert.ok(!again.includes(id),id+' pays only once');
 const table=await store.allTimeLeaderboard(account);
 const ratings=table.leaderboard.map(r=>r.rating);assert.deepEqual(ratings,[...ratings].sort((x,y)=>y-x),'sorted by rating');
 const higher=await store.pool.query('SELECT count(*)::int AS n FROM fw_ranked_profiles WHERE wins+losses>0 AND rating>$1',[table.you.rating]);
 assert.equal(table.you.username,reg.profile.username);assert.equal(table.you.rank,higher.rows[0].n+1);
});

test('players who were already high-rated before divisions existed are not paid for their current division',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 await store.pool.query('UPDATE fw_ranked_profiles SET rating=1650,best_division=10 WHERE account_id=$1',[account.id]);
 await createDatabase(cards,url).then(s=>s.close());// startup runs the migrations again
 assert.equal((await store.getProfile(account)).bestDivision,2);
 const base={scoreFor:0,scoreAgainst:1,goals:0,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 const loss=await store.recordRankedResult(account,'old1',{...base,won:false,ratingDelta:-12});
 assert.equal(loss.reward.promotion,null);
});

test('claiming a weekly reward while a match is being saved does not deadlock',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token);
 const base={scoreFor:1,scoreAgainst:0,goals:1,midfielderGoals:0,defensiveStops:0,mvpCardId:null,cardMastery:[]};
 for(let i=0;i<5;i++)await store.recordRankedResult(account,'d'+i,{...base,won:false,ratingDelta:-1});
 for(let round=0;round<5;round++){
  const results=await Promise.allSettled([store.recordRankedResult(account,'dx'+round,{...base,won:false,ratingDelta:-1}),round===0?store.claimWeekly(account,'play5'):store.weekly(account)]);
  assert.deepEqual(results.map(r=>r.status),['fulfilled','fulfilled'],results.map(r=>r.reason?.message).join(' '));
 }
});

test('a player reaching training level 4 during a match earns Head Coach in that match',{skip},async()=>{
 const reg=await store.register(name(),'correct-horse-1'),account=await store.session(reg.token),id=reg.profile.owned[0];
 await store.pool.query('INSERT INTO fw_card_mastery(account_id,card_id,xp) VALUES($1,$2,290)',[account.id,id]);
 const base={scoreFor:1,scoreAgainst:1,goals:1,midfielderGoals:0,defensiveStops:0,mvpCardId:null};
 const r=await store.recordRankedResult(account,'hc1',{...base,won:false,ratingDelta:-1,cardMastery:[{cardId:id,xp:20,appearances:1,goals:1,defensiveStops:0}]});
 assert.ok(r.reward.achievements.some(a=>a.id==='trainer'));
});
