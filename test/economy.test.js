import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {TIERS,PACKS,tierOf,slotOdds,drawPack,dailyMarket,matchCoins,COINS,packById} from '../public/economy.js';
const cards=JSON.parse(await readFile(new URL('../data/players.json',import.meta.url),'utf8')).cards;
const rank=id=>TIERS.findIndex(t=>t.id===id);

test('every card has a tier and every tier has cards',()=>{
 for(const t of TIERS)assert.ok(cards.some(c=>tierOf(c).id===t.id),t.id);
 assert.ok(TIERS.every((t,i)=>i===0||t.price<TIERS[i-1].price&&t.quickSell<TIERS[i-1].quickSell),'better tiers cost and sell for more');
});
test('published odds add up to 100% for every slot',()=>{
 for(const p of PACKS)for(const slot of [0,1]){const sum=Object.values(slotOdds(p,slot)).reduce((s,x)=>s+x,0);assert.ok(Math.abs(sum-100)<0.2,p.id+' slot '+slot)}
});
test('pack draws respect sizes and guarantees, with no repeated card in a pack',()=>{
 for(const p of PACKS)for(let n=0;n<400;n++){
  const picks=drawPack(p,cards);assert.equal(picks.length,p.cards);assert.equal(new Set(picks).size,p.cards);
  if(p.guarantee)assert.ok(rank(tierOf(picks[0]).id)<=rank(p.guarantee),p.id+' first card meets its guarantee');
  if(p.id==='icon')assert.ok(['legend','icon'].includes(tierOf(picks[0]).id));
 }
 const counts={};for(let n=0;n<4000;n++)for(const c of drawPack(packById('standard'),cards))counts[tierOf(c).id]=(counts[tierOf(c).id]||0)+1;
 const gold=counts.gold/12000;assert.ok(gold>0.55&&gold<0.65,'Gold share near its 60% weight: '+gold.toFixed(3));
});
test('the daily market is the same all day, changes between days and always has a Legend or Icon',()=>{
 const a=dailyMarket(cards,'2026-12-23'),b=dailyMarket(cards,'2026-12-23'),others=['2026-12-24','2026-12-25','2026-12-26'].map(d=>dailyMarket(cards,d));
 assert.deepEqual(a,b);assert.equal(a.length,6);assert.equal(new Set(a.map(m=>m.id)).size,6);
 assert.ok(others.some(m=>JSON.stringify(m)!==JSON.stringify(a)));
 for(let d=1;d<=60;d++){const m=dailyMarket(cards,'2027-01-'+String(d%28+1).padStart(2,'0')+'x'+d);assert.ok(m.some(x=>['legend','icon'].includes(x.tier)))}
 for(const m of a)assert.equal(m.price,tierOf(cards.find(c=>c.id===m.id)).price);
});
test('match coins reward results and goals, and nothing for leaving',()=>{
 assert.equal(matchCoins({won:true,goals:3}),COINS.rankedWin+3*COINS.perGoal);
 assert.equal(matchCoins({won:false,goals:1}),COINS.rankedLoss+COINS.perGoal);
 assert.equal(matchCoins({won:false,forfeit:true,goals:2}),0);
});
import {TRAINING,trainingCost,trainingBoost,masteryLevel,DIVISIONS,divisionFor,nextDivision,promotionCoins} from '../public/economy.js';
test('training costs rise per level and boost every three levels up to +3',()=>{
 assert.equal(masteryLevel(0),1);assert.equal(masteryLevel(250),3);
 assert.deepEqual([1,2,3,4,5,6,7,8,9,10].map(trainingBoost),[0,0,0,1,1,1,2,2,2,3]);
 assert.equal(trainingCost(1),TRAINING.costPerLevel);assert.equal(trainingCost(9),9*TRAINING.costPerLevel);assert.equal(trainingCost(10),null);
});
test('divisions follow rating and pay each promotion once',()=>{
 assert.equal(divisionFor(1000).id,10);assert.equal(divisionFor(1040).id,9);assert.equal(divisionFor(5000).id,0);
 assert.equal(nextDivision(1000).id,9);assert.equal(nextDivision(5000),null);
 assert.equal(promotionCoins(10,1039),0);assert.equal(promotionCoins(10,1040),DIVISIONS.find(d=>d.id===9).reward);
 assert.equal(promotionCoins(10,1100),300+400,'skipping a division pays both');assert.equal(promotionCoins(8,1100),0,'already reached');
});
import {WEEKLY,weekStart,daysLeftInWeek} from '../public/economy.js';
test('weekly events reset on Monday',()=>{
 assert.equal(weekStart('2026-12-22'),'2026-12-21');assert.equal(weekStart('2026-12-21'),'2026-12-21');assert.equal(weekStart('2026-12-27'),'2026-12-21');assert.equal(weekStart('2027-01-01'),'2026-12-28');
 assert.equal(daysLeftInWeek('2026-12-21'),7);assert.equal(daysLeftInWeek('2026-12-27'),1);
 assert.equal(new Set(WEEKLY.map(o=>o.id)).size,WEEKLY.length);
});
