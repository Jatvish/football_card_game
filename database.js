import {createHash,randomBytes,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {GameError} from './public/engine.js';
import {COINS,PACKS,packById,drawPack,dailyMarket,tierOf,matchCoins,masteryLevel,trainingCost,divisionFor,promotionCoins,WEEKLY,weekStart,daysLeftInWeek,ACHIEVEMENTS,achievementById,TIERS} from './public/economy.js';
import {readdir} from 'node:fs/promises';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const scrypt=promisify(scryptCallback);
const root=dirname(fileURLToPath(import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
const APP_TIME_ZONE=process.env.APP_TIME_ZONE||'Asia/Kolkata';
const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:APP_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`};
const dateKey=value=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
const starterPicks={F:[4,8,11],M:[3,7,10],D:[4,7,10,13],G:[2,5]};
const starterCardIds=cards=>Object.entries(starterPicks).flatMap(([category,indices])=>{
  const pool=cards.filter(c=>c.category===category).sort((a,b)=>b.ovr-a.ovr);
  return indices.map(i=>pool[Math.min(i,pool.length-1)]?.id).filter(Boolean);
});
const validSquad=(ids,owned,cards)=>{
  if(!Array.isArray(ids)||ids.length!==12||new Set(ids).size!==12||ids.some(id=>!owned.includes(id)))return false;
  const counts=Object.fromEntries(['F','M','D','G'].map(cat=>[cat,ids.filter(id=>cards.find(c=>c.id===id)?.category===cat).length]));
  return counts.F===3&&counts.M===3&&counts.D===4&&counts.G===2;
};
const achievementCatalog=Object.fromEntries(ACHIEVEMENTS.map(({id,name,description,coins})=>[id,{name,description,coins}]));

// TLS settings for the Postgres pool. The server certificate is always verified
// (hostname and chain) whenever TLS is used. Neon and most hosted providers use a
// public CA that Node already trusts; for a private CA, put the PEM text in
// PG_CA_CERT. sslmode is read here and removed from the URL, because pg would
// otherwise let the URL's sslmode override these settings.
function poolConnection(connectionString,env=process.env){
  const url=new URL(connectionString);
  const mode=(url.searchParams.get('sslmode')||'').toLowerCase();
  for(const key of ['sslmode','sslrootcert','uselibpqcompat'])url.searchParams.delete(key);
  const ca=env.PG_CA_CERT?String(env.PG_CA_CERT).replace(/\\n/g,'\n'):undefined;
  if(mode==='disable')return {connectionString:url.toString(),ssl:false};
  // allow and prefer only mean "TLS if offered", which pg cannot do, so they don't force TLS on their own.
  const wantsTls=['require','verify-ca','verify-full'].includes(mode)||Boolean(ca)||/\.neon\.tech$/i.test(url.hostname);
  return {connectionString:url.toString(),ssl:wantsTls?{rejectUnauthorized:true,...(ca?{ca}:{})}:undefined};
}

export async function createDatabase(cards,connectionString=process.env.DATABASE_URL){
  if(!connectionString)return null;
  const {Pool}=await import('pg');
  const pool=new Pool({...poolConnection(connectionString),max:Number(process.env.PG_POOL_MAX||5),idleTimeoutMillis:30000,connectionTimeoutMillis:10000});
  await pool.query('SELECT 1');
  // Apply every migration in name order; each one is written to be safe to re-run.
  for(const file of (await readdir(join(root,'migrations'))).filter(f=>f.endsWith('.sql')).sort())
    await pool.query(await readFile(join(root,'migrations',file),'utf8'));

  async function transaction(fn){
    const client=await pool.connect();
    try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result}
    catch(error){await client.query('ROLLBACK');throw error}
    finally{client.release()}
  }
  async function hashPassword(password){
    const salt=randomBytes(16).toString('hex');
    const derived=await scrypt(password,salt,64);
    return `${salt}:${Buffer.from(derived).toString('hex')}`;
  }
  async function passwordMatches(password,stored){
    const [salt,hash]=String(stored||'').split(':');if(!salt||!hash)return false;
    const actual=Buffer.from(await scrypt(password,salt,64)),expected=Buffer.from(hash,'hex');
    return actual.length===expected.length&&timingSafeEqual(actual,expected);
  }
  async function newSession(client,accountId){
    const token=randomBytes(32).toString('base64url');
    await client.query(`INSERT INTO fw_sessions(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '30 days')`,[sha(token),accountId]);
    return token;
  }
  async function getDaily(client,accountId,lock=false){
    const day=today();
    await client.query(`INSERT INTO fw_daily_progress(account_id,day) VALUES($1,$2) ON CONFLICT DO NOTHING`,[accountId,day]);
    const result=await client.query(`SELECT * FROM fw_daily_progress WHERE account_id=$1 AND day=$2 ${lock?'FOR UPDATE':''}`,[accountId,day]);
    return result.rows[0];
  }
  async function grantLevelCards(client,accountId,oldXp,newXp){
    const oldLevel=Math.floor(oldXp/250)+1,newLevel=Math.floor(newXp/250)+1,unlocked=[];
    for(let level=oldLevel+1;level<=newLevel;level++){
      const result=await client.query(`SELECT card_id FROM fw_cards WHERE account_id=$1`,[accountId]);
      const owned=new Set(result.rows.map(x=>x.card_id));
      const locked=cards.filter(c=>!owned.has(c.id));if(!locked.length)break;
      const pick=locked[Math.floor(Math.random()*locked.length)];
      await client.query(`INSERT INTO fw_cards(account_id,card_id,source) VALUES($1,$2,'manager-level') ON CONFLICT DO NOTHING`,[accountId,pick.id]);
      unlocked.push(pick.id);
    }
    return unlocked;
  }
  async function profileWith(client,accountId,username){
    const [p,ownedRows,daily,masteryRows]=await Promise.all([
      client.query('SELECT * FROM fw_ranked_profiles WHERE account_id=$1',[accountId]),
      client.query('SELECT card_id FROM fw_cards WHERE account_id=$1 ORDER BY unlocked_at,card_id',[accountId]),
      getDaily(client,accountId),
      client.query('SELECT card_id,xp,appearances,goals,defensive_stops FROM fw_card_mastery WHERE account_id=$1',[accountId])
    ]);
    const row=p.rows[0];
    if(!row)throw Error('Ranked profile was not found.');
    const mastery=Object.fromEntries(masteryRows.rows.map(x=>[x.card_id,{xp:x.xp,level:Math.floor(x.xp/100)+1,appearances:x.appearances,goals:x.goals,defensiveStops:x.defensive_stops}]));
    return {username,owned:ownedRows.rows.map(x=>x.card_id),squad:row.squad||[],mastery,xp:row.xp,coins:row.coins??0,bestDivision:row.best_division??10,rating:row.rating,wins:row.wins,losses:row.losses,streak:row.streak,bestStreak:row.best_streak,packs:row.packs,achievements:row.achievements||[],level:Math.floor(row.xp/250)+1,daily:{date:dateKey(daily.day),plays:daily.matches,wins:daily.wins,goals:daily.goals,midfielderGoals:daily.midfielder_goals,defensiveStops:daily.defensive_stops,spinClaimed:daily.spin_claimed,spinResult:daily.spin_result,claimed:daily.claimed_missions||[]}};
  }
  async function register(username,password){
    const clean=String(username||'').trim();
    if(!/^[a-zA-Z0-9_]{3,18}$/.test(clean))throw new GameError('Choose a username with 3–18 letters, numbers or underscores.');
    if(typeof password!=='string'||password.length<10||password.length>128)throw new GameError('Password must contain at least 10 characters.');
    const passwordHash=await hashPassword(password),starter=starterCardIds(cards);
    return transaction(async client=>{
      let account;
      try{const result=await client.query('INSERT INTO fw_accounts(username,password_hash) VALUES($1,$2) RETURNING id,username',[clean.toLowerCase(),passwordHash]);account=result.rows[0]}
      catch(error){if(error.code==='23505')throw new GameError('That username is already taken.');throw error}
      const squad=starter;
      await client.query('INSERT INTO fw_ranked_profiles(account_id,squad) VALUES($1,$2::jsonb)',[account.id,JSON.stringify(squad)]);
      for(const id of starter)await client.query(`INSERT INTO fw_cards(account_id,card_id,source) VALUES($1,$2,'starter')`,[account.id,id]);
      const token=await newSession(client,account.id);
      return {token,user:{username:account.username},profile:await profileWith(client,account.id,account.username)};
    });
  }
  async function login(username,password){
    const result=await pool.query('SELECT id,username,password_hash FROM fw_accounts WHERE username=$1',[String(username||'').trim().toLowerCase()]);
    const account=result.rows[0];if(!account||!await passwordMatches(String(password||''),account.password_hash))throw new GameError('Username or password is incorrect.');
    return transaction(async client=>({token:await newSession(client,account.id),user:{username:account.username},profile:await profileWith(client,account.id,account.username)}));
  }
  async function session(token){
    if(typeof token!=='string'||token.length<30||token.length>100)return null;
    const result=await pool.query(`SELECT a.id,a.username FROM fw_sessions s JOIN fw_accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now()`,[sha(token)]);
    return result.rows[0]||null;
  }
  async function logout(token){if(token)await pool.query('DELETE FROM fw_sessions WHERE token_hash=$1',[sha(token)]);}
  async function getProfile(account){return profileWith(pool,account.id,account.username)}
  async function setSquad(account,ids){
    const profile=await getProfile(account);
    if(!validSquad(ids,profile.owned,cards))throw new GameError('Your squad must use only owned cards: 3 forwards, 3 midfielders, 4 defenders and 2 goalkeepers.');
    await pool.query('UPDATE fw_ranked_profiles SET squad=$2::jsonb,updated_at=now() WHERE account_id=$1',[account.id,JSON.stringify(ids)]);
    return getProfile(account);
  }
  async function claimSpin(account){
    return transaction(async client=>{
      const daily=await getDaily(client,account.id,true);
      if(daily.spin_claimed)throw new GameError('Your daily spin has already been claimed. Come back tomorrow.');
      const outcomes=[{type:'xp',amount:30,label:'30 Manager XP',weight:28},{type:'xp',amount:50,label:'50 Manager XP',weight:25},{type:'xp',amount:80,label:'80 Manager XP',weight:16},{type:'pack',amount:1,label:'One player pack',weight:18},{type:'xp',amount:120,label:'120 Manager XP',weight:8},{type:'pack',amount:2,label:'Two player packs',weight:5}];
      const total=outcomes.reduce((n,x)=>n+x.weight,0);let roll=Math.random()*total,reward=outcomes.at(-1);
      for(const item of outcomes){roll-=item.weight;if(roll<0){reward=item;break}}
      const p=await client.query('SELECT xp FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      const oldXp=p.rows[0].xp,newXp=oldXp+(reward.type==='xp'?reward.amount:0),packs=reward.type==='pack'?reward.amount:0;
      await client.query('UPDATE fw_ranked_profiles SET xp=$2,packs=packs+$3,updated_at=now() WHERE account_id=$1',[account.id,newXp,packs]);
      const unlocked=await grantLevelCards(client,account.id,oldXp,newXp);
      const wheelOutcomes=outcomes.map(({type,amount,label,weight})=>({type,amount,label,weight}));
      const spinResult={...reward,unlocked,outcomes:wheelOutcomes};
      await client.query('UPDATE fw_daily_progress SET spin_claimed=true,spin_result=$2::jsonb WHERE account_id=$1 AND day=$3',[account.id,JSON.stringify(spinResult),dateKey(daily.day)]);
      return {reward:spinResult,profile:await profileWith(client,account.id,account.username),outcomes:wheelOutcomes};
    });
  }
  async function openPack(account){
    return transaction(async client=>{
      const p=await client.query('SELECT packs FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      if(!p.rows[0]||p.rows[0].packs<1)throw new GameError('You do not have a player pack yet. Claim your daily spin; some spins award player packs.');
      const own=await client.query('SELECT card_id FROM fw_cards WHERE account_id=$1',[account.id]);
      const owned=new Set(own.rows.map(x=>x.card_id));
      const locked=cards.filter(c=>!owned.has(c.id));
      if(!locked.length)throw new GameError('You already own every player card.');
      const picks=[];
      for(let i=0;i<3&&locked.length;i++){
        const available=locked.filter(c=>!picks.includes(c));if(!available.length)break;
        // Packs guarantee one high-rated card when possible, then add two varied cards.
        let pool=available;
        if(i===0){const premium=available.filter(c=>c.ovr>=88);if(premium.length)pool=premium}
        const card=pool[Math.floor(Math.random()*pool.length)];picks.push(card);
      }
      for(const c of picks)await client.query(`INSERT INTO fw_cards(account_id,card_id,source) VALUES($1,$2,'player-pack') ON CONFLICT DO NOTHING`,[account.id,c.id]);
      await client.query('UPDATE fw_ranked_profiles SET packs=packs-1,updated_at=now() WHERE account_id=$1',[account.id]);
      return {cards:picks.map(c=>({id:c.id,name:c.name,position:c.position,ovr:c.ovr,rarity:c.ovr>=92?'Legendary':c.ovr>=88?'Elite':c.ovr>=84?'Rare':'Player'})),profile:await profileWith(client,account.id,account.username)};
    });
  }
  async function recordRankedResult(account,matchId,result){
    return transaction(async client=>{
      // Lock daily progress then the profile (same order as the daily spin) to
      // serialize per-account rewards without introducing a lock-order deadlock.
      const daily=await getDaily(client,account.id,true);
      const p=await client.query('SELECT * FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      const row=p.rows[0];if(!row)throw Error('Ranked profile was not found.');
      const duplicate=await client.query('SELECT 1 FROM fw_ranked_matches WHERE account_id=$1 AND match_id=$2',[account.id,matchId]);
      if(duplicate.rowCount)return {profile:await profileWith(client,account.id,account.username),reward:null};
      const won=!!result.won,score=Number.isInteger(result.ratingDelta)?result.ratingDelta:(won?24:-10),oldXp=row.xp,baseXp=won?110:(result.forfeit?0:60);
      // A forfeited match records the loss but does not count toward daily missions.
      const next={matches:daily.matches+(result.forfeit?0:1),wins:daily.wins+(won?1:0),goals:daily.goals+result.goals,midfielder_goals:daily.midfielder_goals+result.midfielderGoals,defensive_stops:daily.defensive_stops+result.defensiveStops};
      const missions=[
        ['play1',next.matches>=1,25,'Play one ranked match'],
        ['win1',next.wins>=1,35,'Win one ranked match'],
        ['goals2',next.goals>=2,30,'Score two goals'],
        ['midgoal',next.midfielder_goals>=1,25,'Score with a midfielder'],
        ['stops2',next.defensive_stops>=2,25,'Make two defensive stops'],
        ['wins2',next.wins>=2,50,'Win two ranked matches']
      ];
      const claimed=Array.isArray(daily.claimed_missions)?daily.claimed_missions:[];
      const newlyCompleted=missions.filter(([id,done])=>done&&!claimed.includes(id));
      const bonusXp=newlyCompleted.reduce((sum,m)=>sum+m[2],0),xp=baseXp+bonusXp,newXp=oldXp+xp;
      // Coins: the match result and goals, each newly completed mission, and each new Manager Level.
      const levelsGained=Math.floor(newXp/250)-Math.floor(oldXp/250);
      const newRating=Math.max(0,row.rating+ratingDeltaFor(result,won)),bestBefore=row.best_division??10,division=divisionFor(newRating);
      const promotion=promotionCoins(bestBefore,newRating),bestAfter=Math.min(bestBefore,division.id);
      const coins=matchCoins(result)+COINS.mission*newlyCompleted.length+COINS.levelUp*Math.max(0,levelsGained)+promotion;
      const ratingDelta=score,wins=row.wins+(won?1:0),losses=row.losses+(won?0:1),streak=won?row.streak+1:0,bestStreak=Math.max(row.best_streak,streak);
      const unlocked=await grantLevelCards(client,account.id,oldXp,newXp);
      // Card mastery first, so a player who reaches training level 4 in this match counts for Head Coach.
      for(const item of result.cardMastery||[]){
        await client.query(`INSERT INTO fw_card_mastery(account_id,card_id,xp,appearances,goals,defensive_stops) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(account_id,card_id) DO UPDATE SET xp=fw_card_mastery.xp+EXCLUDED.xp,appearances=fw_card_mastery.appearances+EXCLUDED.appearances,goals=fw_card_mastery.goals+EXCLUDED.goals,defensive_stops=fw_card_mastery.defensive_stops+EXCLUDED.defensive_stops,updated_at=now()`,[account.id,item.cardId,item.xp,item.appearances,item.goals,item.defensiveStops]);
      }
      const achievements=new Set(row.achievements||[]),newAchievements=[];
      const addAchievement=id=>{if(!achievements.has(id)){achievements.add(id);newAchievements.push({id,...achievementCatalog[id]})}};
      if(wins>=1)addAchievement('first_win');if(streak>=3)addAchievement('streak_3');if(wins>=10)addAchievement('wins_10');if(wins>=50)addAchievement('wins_50');
      if(!result.forfeit&&result.goals>=3)addAchievement('hat_trick');if(won&&!result.forfeit&&result.scoreAgainst===0)addAchievement('clean_sheet');if(bestAfter<=1)addAchievement('division_1');
      for(const id of await clubMilestones(client,account.id))addAchievement(id);

      if(missions.every(([id,done])=>done||claimed.includes(id)))addAchievement('mission_hero');
      const achievementCoins=newAchievements.reduce((n,a)=>n+(a.coins||0),0);
      const newClaimed=[...claimed,...newlyCompleted.map(m=>m[0])];
      await client.query(`UPDATE fw_daily_progress SET matches=$2,wins=$3,goals=$4,midfielder_goals=$5,defensive_stops=$6,claimed_missions=$7::jsonb WHERE account_id=$1 AND day=$8`,[account.id,next.matches,next.wins,next.goals,next.midfielder_goals,next.defensive_stops,JSON.stringify(newClaimed),dateKey(daily.day)]);
      await client.query(`UPDATE fw_ranked_profiles SET xp=$2,rating=greatest(0,rating+$3),wins=$4,losses=$5,streak=$6,best_streak=$7,achievements=$8::jsonb,coins=coins+$9,best_division=$10,updated_at=now() WHERE account_id=$1`,[account.id,newXp,ratingDelta,wins,losses,streak,bestStreak,JSON.stringify([...achievements]),coins+achievementCoins,bestAfter]);
      await client.query(`INSERT INTO fw_ranked_matches(account_id,match_id,won,score_for,score_against,goals,midfielder_goals,defensive_stops,mvp_card_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[account.id,matchId,won,result.scoreFor,result.scoreAgainst,result.goals,result.midfielderGoals,result.defensiveStops,result.mvpCardId||null]);
      // Weekly events count finished matches only (a forfeit counts nothing).
      if(!result.forfeit)await client.query(`INSERT INTO fw_weekly_progress(account_id,week,matches,wins,goals,clean_sheets) VALUES($1,$2,1,$3,$4,$5) ON CONFLICT(account_id,week) DO UPDATE SET matches=fw_weekly_progress.matches+1,wins=fw_weekly_progress.wins+EXCLUDED.wins,goals=fw_weekly_progress.goals+EXCLUDED.goals,clean_sheets=fw_weekly_progress.clean_sheets+EXCLUDED.clean_sheets`,[account.id,weekStart(today()),won?1:0,result.goals||0,result.scoreAgainst===0?1:0]);
      return {profile:await profileWith(client,account.id,account.username),reward:{match:matchId,won,xp,coins:coins+achievementCoins,achievementCoins,promotion:promotion?{coins:promotion,division:division.name}:null,division:division.name,rating:ratingDelta,streak,unlocked,missions:newlyCompleted.map(m=>({id:m[0],name:m[3],xp:m[2]})),achievements:newAchievements,mvpCardId:result.mvpCardId||null}};
    });
  }
  // Shop: the catalogue, today's market and the player's balance.
  async function shop(account){
    const day=today();
    const bought=await pool.query(`SELECT cards FROM fw_shop_purchases WHERE account_id=$1 AND day=$2 AND item LIKE 'market:%'`,[account.id,day]);
    const boughtToday=new Set(bought.rows.flatMap(r=>(r.cards||[]).map(c=>c.id)));
    return {day,packs:PACKS,market:dailyMarket(cards,day).map(m=>({...m,boughtToday:boughtToday.has(m.id)})),profile:await getProfile(account)};
  }
  // Spend coins inside one transaction: lock the profile, check the balance,
  // record the purchase, then add the cards. Duplicates turn into coins.
  async function spend(account,item,price,picks,client){
    const p=await client.query('SELECT coins FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
    if(!p.rows[0])throw Error('Ranked profile was not found.');
    if(p.rows[0].coins<price)throw new GameError(`You need ${(price-p.rows[0].coins).toLocaleString('en-US')} more coins for that. Play Ranked matches and complete missions to earn coins.`);
    const own=await client.query('SELECT card_id FROM fw_cards WHERE account_id=$1',[account.id]);
    const owned=new Set(own.rows.map(x=>x.card_id)),seen=new Set(),results=[];
    let coinsBack=0;
    for(const c of picks){
      const duplicate=owned.has(c.id)||seen.has(c.id),tier=tierOf(c);seen.add(c.id);
      if(duplicate)coinsBack+=tier.quickSell;
      else await client.query(`INSERT INTO fw_cards(account_id,card_id,source) VALUES($1,$2,'shop') ON CONFLICT DO NOTHING`,[account.id,c.id]);
      results.push({id:c.id,name:c.name,position:c.position,ovr:c.ovr,tier:tier.id,duplicate,coins:duplicate?tier.quickSell:0});
    }
    await client.query('UPDATE fw_ranked_profiles SET coins=coins-$2+$3,updated_at=now() WHERE account_id=$1',[account.id,price,coinsBack]);
    await client.query('INSERT INTO fw_shop_purchases(account_id,item,price,cards,coins_back,day) VALUES($1,$2,$3,$4::jsonb,$5,$6)',[account.id,item,price,JSON.stringify(results.map(r=>({id:r.id,duplicate:r.duplicate}))),coinsBack,today()]);
    return {cards:results,price,coinsBack};
  }
  async function buyPack(account,packId,random=Math.random){
    const pack=packById(packId);if(!pack)throw new GameError('That pack is not in the shop.');
    return transaction(async client=>{
      const result=await spend(account,'pack:'+pack.id,pack.price,drawPack(pack,cards,random),client);
      const achievements=await awardMilestones(client,account.id);
      return {...result,pack:pack.id,achievements,profile:await profileWith(client,account.id,account.username)};
    });
  }
  async function buyCard(account,cardId){
    const day=today(),offer=dailyMarket(cards,day).find(m=>m.id===cardId);
    if(!offer)throw new GameError('That player is not in today\'s market. The market changes every day.');
    return transaction(async client=>{
      await client.query('SELECT 1 FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      const owned=await client.query('SELECT 1 FROM fw_cards WHERE account_id=$1 AND card_id=$2',[account.id,cardId]);
      if(owned.rowCount)throw new GameError('You already own that player.');
      const result=await spend(account,'market:'+cardId,offer.price,[cards.find(c=>c.id===cardId)],client);
      const achievements=await awardMilestones(client,account.id);
      return {...result,achievements,profile:await profileWith(client,account.id,account.username)};
    });
  }
  // Club milestones that can be reached outside a match: collection size, an Icon, a trained player.
  async function clubMilestones(client,accountId){
    const own=await client.query('SELECT card_id FROM fw_cards WHERE account_id=$1',[accountId]),ids=own.rows.map(r=>r.card_id),out=[];
    const iconMin=TIERS.find(t=>t.id==='icon').min;
    if(ids.length>=25)out.push('collection_25');if(ids.length>=cards.length)out.push('collection_50');
    if(ids.some(id=>(cards.find(c=>c.id===id)?.ovr||0)>=iconMin))out.push('first_icon');
    const m=await client.query('SELECT max(xp)::int AS xp FROM fw_card_mastery WHERE account_id=$1',[accountId]);if(masteryLevel(m.rows[0].xp||0)>=4)out.push('trainer');
    return out;
  }
  // Award any milestones newly reached after a purchase, training or event claim; pays their coins.
  async function awardMilestones(client,accountId){
    const p=await client.query('SELECT achievements FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[accountId]);
    const have=new Set(p.rows[0]?.achievements||[]),fresh=(await clubMilestones(client,accountId)).filter(id=>!have.has(id));
    if(!fresh.length)return [];
    const coins=fresh.reduce((n,id)=>n+(achievementById(id)?.coins||0),0);
    await client.query('UPDATE fw_ranked_profiles SET achievements=$2::jsonb,coins=coins+$3,updated_at=now() WHERE account_id=$1',[accountId,JSON.stringify([...have,...fresh]),coins]);
    return fresh.map(id=>({id,...achievementCatalog[id]}));
  }
  // Weekly events: progress on each objective and which rewards were claimed.
  function weeklyView(row,day){
    const claimed=row?.claimed||[];
    return {week:weekStart(day),daysLeft:daysLeftInWeek(day),objectives:WEEKLY.map(o=>{const progress=Math.min(o.target,row?.[o.stat]||0);return {...o,progress,done:progress>=o.target,claimed:claimed.includes(o.id)}})};
  }
  async function weekly(account){
    const day=today(),r=await pool.query('SELECT * FROM fw_weekly_progress WHERE account_id=$1 AND week=$2',[account.id,weekStart(day)]);
    return {...weeklyView(r.rows[0],day),profile:await getProfile(account)};
  }
  async function claimWeekly(account,id,random=Math.random){
    const objective=WEEKLY.find(o=>o.id===id);if(!objective)throw new GameError('That event objective does not exist.');
    const day=today(),week=weekStart(day);
    return transaction(async client=>{
      // Lock the profile before the weekly row, the same order a match save uses, so the two can't deadlock.
      await client.query('SELECT 1 FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      const r=await client.query('SELECT * FROM fw_weekly_progress WHERE account_id=$1 AND week=$2 FOR UPDATE',[account.id,week]);
      const row=r.rows[0],view=weeklyView(row,day).objectives.find(o=>o.id===id);
      if(view.claimed)throw new GameError('You have already claimed that reward this week.');
      if(!view.done)throw new GameError(`Finish "${objective.name}" first (${view.progress}/${objective.target}).`);
      await client.query('UPDATE fw_weekly_progress SET claimed=claimed||$3::jsonb WHERE account_id=$1 AND week=$2',[account.id,week,JSON.stringify([id])]);
      let result={cards:[],coinsBack:0};
      if(objective.reward.pack){const pack=packById(objective.reward.pack);result={...await spend(account,'event:'+id,0,drawPack(pack,cards,random),client),pack:pack.id}}
      if(objective.reward.coins){
        await client.query('UPDATE fw_ranked_profiles SET coins=coins+$2,updated_at=now() WHERE account_id=$1',[account.id,objective.reward.coins]);
        await client.query('INSERT INTO fw_shop_purchases(account_id,item,price,coins_back,day) VALUES($1,$2,0,$3,$4)',[account.id,'event:'+id,objective.reward.coins,day]);
      }
      const after=await client.query('SELECT * FROM fw_weekly_progress WHERE account_id=$1 AND week=$2',[account.id,week]);
      const achievements=await awardMilestones(client,account.id);
      return {...result,achievements,objective:id,coins:objective.reward.coins||0,...weeklyView(after.rows[0],day),profile:await profileWith(client,account.id,account.username)};
    });
  }
  // Training: raise an owned card's mastery by one level for coins.
  async function trainCard(account,cardId){
    const card=cards.find(c=>c.id===cardId);if(!card)throw new GameError('That player is not in the game.');
    return transaction(async client=>{
      const p=await client.query('SELECT coins FROM fw_ranked_profiles WHERE account_id=$1 FOR UPDATE',[account.id]);
      if(!p.rows[0])throw Error('Ranked profile was not found.');
      const owned=await client.query('SELECT 1 FROM fw_cards WHERE account_id=$1 AND card_id=$2',[account.id,cardId]);
      if(!owned.rowCount)throw new GameError('You can only train players in your club.');
      const m=await client.query('SELECT xp FROM fw_card_mastery WHERE account_id=$1 AND card_id=$2',[account.id,cardId]);
      const xp=m.rows[0]?.xp||0,level=masteryLevel(xp),cost=trainingCost(level);
      if(cost===null)throw new GameError(`${card.name} is already at the top training level.`);
      if(p.rows[0].coins<cost)throw new GameError(`You need ${(cost-p.rows[0].coins).toLocaleString('en-US')} more coins to train ${card.name}.`);
      const gain=level*100-xp;
      await client.query(`INSERT INTO fw_card_mastery(account_id,card_id,xp) VALUES($1,$2,$3) ON CONFLICT(account_id,card_id) DO UPDATE SET xp=fw_card_mastery.xp+EXCLUDED.xp,updated_at=now()`,[account.id,cardId,gain]);
      await client.query('UPDATE fw_ranked_profiles SET coins=coins-$2,updated_at=now() WHERE account_id=$1',[account.id,cost]);
      await client.query('INSERT INTO fw_shop_purchases(account_id,item,price,cards,day) VALUES($1,$2,$3,$4::jsonb,$5)',[account.id,'train:'+cardId,cost,JSON.stringify([{id:cardId,level:level+1}]),today()]);
      const achievements=await awardMilestones(client,account.id);
      return {card:cardId,level:level+1,cost,achievements,profile:await profileWith(client,account.id,account.username)};
    });
  }
  // All-time table: every manager who has played Ranked, by rating, plus where the caller stands.
  async function allTimeLeaderboard(account){
    const ranked=`SELECT a.id,a.username,p.rating,p.wins,p.losses,p.best_division,rank() OVER (ORDER BY p.rating DESC,p.wins DESC) AS rank FROM fw_ranked_profiles p JOIN fw_accounts a ON a.id=p.account_id WHERE p.wins+p.losses>0`;
    const top=await pool.query(`SELECT * FROM (${ranked}) t ORDER BY rank,username LIMIT 25`);
    const me=account?await pool.query(`SELECT * FROM (${ranked}) t WHERE id=$1`,[account.id]):{rows:[]};
    const row=x=>({rank:Number(x.rank),username:x.username,rating:x.rating,wins:x.wins,losses:x.losses});
    return {leaderboard:top.rows.map(row),you:me.rows[0]?row(me.rows[0]):null};
  }
  async function leaderboard(){
    const result=await pool.query(`SELECT a.username,p.rating,count(*) FILTER(WHERE m.won)::int AS wins,count(*) FILTER(WHERE NOT m.won)::int AS losses FROM fw_ranked_matches m JOIN fw_accounts a ON a.id=m.account_id JOIN fw_ranked_profiles p ON p.account_id=a.id WHERE m.created_at>=date_trunc('week',now()) GROUP BY a.id,a.username,p.rating ORDER BY wins DESC,p.rating DESC,count(*) DESC LIMIT 10`);
    return result.rows.map((x,i)=>({rank:i+1,username:x.username,rating:x.rating,wins:x.wins,losses:x.losses}));
  }
  return {pool,register,login,session,logout,getProfile,setSquad,claimSpin,openPack,recordRankedResult,shop,buyPack,buyCard,trainCard,weekly,claimWeekly,leaderboard,allTimeLeaderboard,close:()=>pool.end()};
}

// Rating change for a result, matching the score used in recordRankedResult.
const ratingDeltaFor=(result,won)=>Number.isInteger(result.ratingDelta)?result.ratingDelta:(won?24:-10);
export const dbInternals={starterCardIds,validSquad,achievementCatalog,dateKey,poolConnection};