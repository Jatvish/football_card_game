import test from 'node:test';
import assert from 'node:assert/strict';
import {matchStats} from '../public/stats.js';
test('match stats count attacks, goals, stops and the finisher who scored',()=>{
 const card=(id,name)=>({id,name});
 const h=[
  {number:1,attacker:0,goal:true,margin:3,attack:80,defense:70,attackChem:2,attackCards:[card('a','Ann')],defenseCards:[card('d','Dee')],abilities:[{id:'a',triggered:true},{id:'d',triggered:false}]},
  {number:2,attacker:1,goal:false,margin:-2,attack:60,defense:75,attackChem:0,attackCards:[card('b','Bo')],defenseCards:[card('e','Eve')],abilities:[{id:'e',triggered:true}]},
  {number:3,attacker:0,goal:true,margin:1,attack:70,defense:66,attackChem:4,attackCards:[card('a','Ann')],defenseCards:[card('d','Dee')],abilities:[]}
 ];
 const s=matchStats(h,[{name:'Me'},{name:'Rival'}]);
 assert.deepEqual([s.sides[0].attacks,s.sides[0].goals,s.sides[0].conversion,s.sides[0].attackPower,s.sides[0].bestMargin,s.sides[0].chemistry,s.sides[0].abilities],[2,2,100,75,3,3,2]);
 assert.deepEqual([s.sides[1].attacks,s.sides[1].goals,s.sides[1].stops,s.sides[1].defencePower,s.sides[1].abilities],[1,0,0,68,0]);
 assert.equal(s.sides[0].stops,1);
 assert.deepEqual(s.scorers,[{name:'Ann',side:0,goals:2}]);
 assert.deepEqual(s.timeline.map(t=>t.goal),[true,false,true]);
});
