import test from 'node:test';
import assert from 'node:assert/strict';
import {tutorialTip} from '../public/prefs.js';
test('the tutorial shows one tip per phase, and none once seen',()=>{
 const base={stage:'playing',you:0,attacker:0,phase:'select',submitted:false};
 assert.equal(tutorialTip(base).id,'attack');
 assert.equal(tutorialTip({...base,attacker:1}).id,'defend');
 assert.equal(tutorialTip({...base,submitted:true}),null,'nothing while waiting for the rival');
 assert.equal(tutorialTip({...base,phase:'marking',attacker:1}).id,'mark');
 assert.equal(tutorialTip({...base,phase:'marking'}).id,'marked');
 assert.equal(tutorialTip({...base,phase:'result'}).id,'result');
 assert.equal(tutorialTip({...base,stage:'shootout'}).id,'pens');
 assert.equal(tutorialTip({...base,stage:'ended'}).id,'end');
 assert.equal(tutorialTip({...base,stage:'lobby'}),null);
 assert.equal(tutorialTip(base,['attack']),null);
});
