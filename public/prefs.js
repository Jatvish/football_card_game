// Player settings kept on this device: reduced motion and the first-match tutorial.
const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

// Motion: 'auto' follows the device setting, 'reduced' turns off big animations everywhere.
export const motionPref = () => get('fw-motion', 'auto');
export function setMotionPref(v) { set('fw-motion', v); applyMotion(); }
export const reducedMotion = () => motionPref() === 'reduced' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export function applyMotion() { document.documentElement.classList.toggle('reduce-motion', motionPref() === 'reduced'); }

// Tutorial: which tips were seen, and whether it was finished or skipped.
export const tutorialDone = () => get('fw-tutorial', '') === 'done';
export const tutorialSeen = () => { try { return JSON.parse(get('fw-tutorial-seen', '[]')); } catch { return []; } };
export function markTip(id) { const s = new Set(tutorialSeen()); s.add(id); set('fw-tutorial-seen', JSON.stringify([...s])); }
export function finishTutorial() { set('fw-tutorial', 'done'); }
export function resetTutorial() { set('fw-tutorial', ''); set('fw-tutorial-seen', '[]'); }

// The tip for where a match stands, or null. Pure, so it can be tested.
export function tutorialTip(state, seen = []) {
  if (!state || state.stage === 'lobby') return null;
  const you = state.you, attacking = state.attacker === you;
  let tip = null;
  if (state.stage === 'ended') tip = {id: 'end', title: 'Full time!', text: 'That is a whole match. Sign in and play Ranked to earn coins, open packs and train your players.'};
  else if (state.stage === 'shootout') tip = {id: 'pens', title: 'Penalties', text: 'Pick a corner. When you shoot, aim away from the keeper. When you keep, dive where you think they will shoot.'};
  else if (state.phase === 'result') tip = {id: 'result', title: 'How that was decided', text: 'A goal goes in when the attack beats the defence. The bars and duels show where it was won or lost. Tap Next possession to carry on.'};
  else if (state.phase === 'marking') tip = attacking
    ? {id: 'marked', title: 'They are marking you', text: 'The rival picks two of your attackers to mark. Marked players lose power, so the one left free is your best chance.'}
    : {id: 'mark', title: 'Choose who to mark', text: 'Tap two attackers to mark them. They lose power against your defenders. Leave free the one you fear least.'};
  else if (state.phase === 'select' && !state.submitted) tip = attacking
    ? {id: 'attack', title: 'You are attacking', text: 'Fill Finisher, Creator and Runner with forwards or midfielders. Each card plays a set number of times, so save some stars. Stuck? Tap Suggest, then Lock lineup.'}
    : {id: 'defend', title: 'You are defending', text: 'Pick two defenders and a goalkeeper to stop the rival attack. Tap Suggest for a sensible pick, then Lock lineup.'};
  return tip && !seen.includes(tip.id) ? tip : null;
}
