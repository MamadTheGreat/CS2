/** CS2 Lobby — Google Apps Script backend.
 * Configure the three values below before deployment. Keep ADMIN_PIN private.
 */
const CONFIG = {
  SPREADSHEET_ID: 'PASTE_GOOGLE_SHEET_ID_HERE',
  DRIVE_FOLDER_ID: 'PASTE_GOOGLE_DRIVE_FOLDER_ID_HERE',
  ADMIN_PIN: 'CHANGE_THIS_ADMIN_PIN'
};
const SHEETS = { players: 'Players', teams: 'Teams', maps: 'Maps', matches: 'Matches', rounds: 'Rounds', lobby: 'Lobby' };

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('CS2 Lobby | Match Room')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setup() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const headers = {
    Players: ['id','name','teamId','image','createdAt'], Teams: ['id','name','tag','image','createdAt'],
    Maps: ['id','name','image','active','createdAt'],
    Matches: ['id','date','mapId','mapName','team1Id','team1Name','team2Id','team2Name','score1','score2','winnerId','notes','statsJson','createdAt'],
    Rounds: ['id','matchId','roundNo','winnerId','createdAt'],
    Lobby: ['id','stateJson','updatedAt']
  };
  Object.keys(headers).forEach(name => { let sh=ss.getSheetByName(name); if(!sh) sh=ss.insertSheet(name); if(sh.getLastRow()===0) sh.appendRow(headers[name]); sh.setFrozenRows(1); });
  const teamSheet = ss.getSheetByName(SHEETS.teams);
  const teamRows = teamSheet.getDataRange().getValues();
  ensureTeam_(teamSheet, 'team-fartang', 'فرتنگ / Fartang', 'Fartang', ['Fartang','فرتنگ']);
  ensureTeam_(teamSheet, 'team-bahare', 'بهاره / Bahare', 'Bahare', ['Bahare','بهاره']);
  const mapSheet = ss.getSheetByName(SHEETS.maps);
  [
    ['map-dust-ii','Dust II'],['map-mirage','Mirage'],['map-train','Train'],['map-nuke','Nuke'],
    ['map-overpass','Overpass'],['map-inferno','Inferno'],['map-ancient','Ancient'],
    ['map-vertigo','Vertigo'],['map-anubis','Anubis']
  ].forEach(([id,name]) => ensureMap_(mapSheet,id,name));
  return 'Setup complete';
}

function getAppData() {
  const data = {};
  Object.keys(SHEETS).forEach(k => data[k] = rows_(SHEETS[k]));
  data.lobbyState = data.lobby.length ? publicLobby_(safeJson_(data.lobby[0].stateJson, {})) : {};
  delete data.lobby;
  return data;
}

function verifyAdmin(pin) { requireAdmin_(pin); return true; }

function adminSave(payload) {
  requireAdmin_(payload.pin);
  const type=payload.type, item=payload.item || {};
  if (!SHEETS[type] || type==='lobby' || type==='rounds') throw new Error('نوع اطلاعات نامعتبر است.');
  const sh=sheet_(SHEETS[type]);
  if (type==='players') savePlayer_(sh,item);
  else if(type==='teams') append_(sh,[uid_(), clean_(item.name,60), clean_(item.tag,8), image_(item.image), new Date()]);
  else if(type==='maps') append_(sh,[uid_(), clean_(item.name,60), image_(item.image), true, new Date()]);
  else if(type==='matches') saveMatch_(sh,item);
  return getAppData();
}

function adminDelete(payload) {
  requireAdmin_(payload.pin);
  const key=payload.type, sh=sheet_(SHEETS[key]);
  if(!sh || !['players','teams','maps','matches'].includes(key)) throw new Error('درخواست نامعتبر است.');
  const vals=sh.getDataRange().getValues();
  for(let i=1;i<vals.length;i++) if(String(vals[i][0])===String(payload.id)) { sh.deleteRow(i+1); break; }
  return getAppData();
}

function saveLobby(state) {
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const sh=sheet_(SHEETS.lobby), current=sh.getLastRow()>1?safeJson_(sh.getRange(2,2).getValue(),{}):{};
    const next=lobbyAction_(current,state||{}), json=JSON.stringify(next);
    if(sh.getLastRow()<2) append_(sh,['active',json,new Date()]); else sh.getRange(2,2,1,2).setValues([[json,new Date()]]);
  } finally { lock.releaseLock(); }
  return getAppData();
}

function saveMatch_(sh,m) {
  const id=uid_(), t1=clean_(m.team1Id,80), t2=clean_(m.team2Id,80);
  const players=Array.isArray(m.players)?m.players:[];
  const stats=players.map(p=>({playerId:clean_(p.playerId,80),kills:num_(p.kills),deaths:num_(p.deaths),assists:num_(p.assists),hs:num_(p.hs),damage:num_(p.damage),adr:num_(p.adr),teamId:clean_(p.teamId,80)}));
  append_(sh,[id,new Date(m.date || Date.now()),clean_(m.mapId,80),clean_(m.mapName,60),t1,clean_(m.team1Name,60),t2,clean_(m.team2Name,60),num_(m.score1),num_(m.score2),m.score1===m.score2?'':(num_(m.score1)>num_(m.score2)?t1:t2),clean_(m.notes,300),JSON.stringify(stats),new Date()]);
  (Array.isArray(m.rounds)?m.rounds:[]).forEach((r,i)=>append_(sheet_(SHEETS.rounds),[uid_(),id,i+1,clean_(r.winnerId,80),new Date()]));
}

function image_(dataUrl) {
  if (!dataUrl) return '';
  if (typeof dataUrl!=='string' || dataUrl.length>2200000 || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl)) throw new Error('تصویر معتبر نیست یا حجم آن زیاد است (حداکثر حدود ۱.۵ مگابایت).');
  const parts=dataUrl.split(','), mime=parts[0].match(/data:(.*);base64/)[1], bytes=Utilities.base64Decode(parts[1]);
  const blob=Utilities.newBlob(bytes,mime,'cs2-'+uid_());
  return DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID).createFile(blob).getUrl();
}
function rows_(name) { const sh=sheet_(name), v=sh.getDataRange().getValues(); if(v.length<2)return []; return v.slice(1).filter(r=>r[0]).map(r=>{const o={};v[0].forEach((h,i)=>o[h]=r[i] instanceof Date?r[i].toISOString():r[i]); if(o.statsJson)o.stats=safeJson_(o.statsJson,[]); return o;}); }
function sheet_(name) { if(CONFIG.SPREADSHEET_ID==='PASTE_GOOGLE_SHEET_ID_HERE') throw new Error('ابتدا شناسه Google Sheet را در CONFIG وارد کنید.'); const sh=SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(name); if(!sh)throw new Error('برگه '+name+' پیدا نشد؛ تابع setup را یک‌بار اجرا کنید.'); return sh; }
function append_(sh,row){sh.appendRow(row);}
function requireAdmin_(pin){if(!pin || String(pin)!==CONFIG.ADMIN_PIN)throw new Error('کد ادمین صحیح نیست.');}
function safeJson_(s,fallback){try{return JSON.parse(s||'');}catch(e){return fallback;}}
function uid_(){return Utilities.getUuid();}
function clean_(x,max){return String(x||'').trim().replace(/[<>]/g,'').slice(0,max);}
function num_(x){const n=Number(x);return Number.isFinite(n)?Math.max(0,n):0;}

function ensureTeam_(sh,id,name,tag,aliases) {
  const values=sh.getDataRange().getValues(); let row=-1,oldId='';
  for(let i=1;i<values.length;i++) if(aliases.some(a=>(String(values[i][1]||'')+' '+String(values[i][2]||'')).toLowerCase().includes(a.toLowerCase()))) {row=i+1;oldId=String(values[i][0]);break;}
  if(row<0) { append_(sh,[id,name,tag,'',new Date()]); return; }
  sh.getRange(row,1,1,5).setValues([[id,name,tag,values[row-1][3]||'',values[row-1][4]||new Date()]]);
  if(oldId && oldId!==id) remapTeamId_(oldId,id);
}
function ensureMap_(sh,id,name) {
  const values=sh.getDataRange().getValues();
  for(let i=1;i<values.length;i++) if(String(values[i][0])===id || String(values[i][1]).toLowerCase()===name.toLowerCase()) {
    const oldId=String(values[i][0]);
    if(oldId!==id) { sh.getRange(i+1,1).setValue(id); remapMapId_(oldId,id); }
    if(String(values[i][1])!==name) sh.getRange(i+1,2).setValue(name);
    if(values[i][3]!==false) sh.getRange(i+1,4).setValue(true);
    return;
  }
  append_(sh,[id,name,'',true,new Date()]);
}
function remapMapId_(from,to) {
  if(!from)return;
  const sh=sheet_(SHEETS.matches),v=sh.getDataRange().getValues(),col=v[0].indexOf('mapId');
  for(let i=1;i<v.length;i++)if(String(v[i][col])===from)sh.getRange(i+1,col+1).setValue(to);
}
function remapTeamId_(from,to) {
  const players=sheet_(SHEETS.players), pv=players.getDataRange().getValues();
  for(let i=1;i<pv.length;i++) if(String(pv[i][2])===from) players.getRange(i+1,3).setValue(to);
  const matches=sheet_(SHEETS.matches), mv=matches.getDataRange().getValues(), headers=mv[0];
  const t1=headers.indexOf('team1Id'),t2=headers.indexOf('team2Id'),winner=headers.indexOf('winnerId'),stats=headers.indexOf('statsJson');
  for(let i=1;i<mv.length;i++) {
    if(String(mv[i][t1])===from) matches.getRange(i+1,t1+1).setValue(to);
    if(String(mv[i][t2])===from) matches.getRange(i+1,t2+1).setValue(to);
    if(String(mv[i][winner])===from) matches.getRange(i+1,winner+1).setValue(to);
    const list=safeJson_(mv[i][stats],[]); let changed=false;
    list.forEach(x=>{if(String(x.teamId)===from){x.teamId=to;changed=true;}});
    if(changed) matches.getRange(i+1,stats+1).setValue(JSON.stringify(list));
  }
  const rounds=sheet_(SHEETS.rounds), rv=rounds.getDataRange().getValues();
  for(let i=1;i<rv.length;i++) if(String(rv[i][3])===from) rounds.getRange(i+1,4).setValue(to);
}
function savePlayer_(sh,item) {
  const name=clean_(item.name,60),teamId=clean_(item.teamId,80); if(!name)throw new Error('نام بازیکن را وارد کنید.');
  const values=sh.getDataRange().getValues();
  if(item.id) for(let i=1;i<values.length;i++) if(String(values[i][0])===String(item.id)) {
    const image=item.image?image_(item.image):values[i][3];
    sh.getRange(i+1,1,1,5).setValues([[values[i][0],name,teamId,image,values[i][4]||new Date()]]); return;
  }
  append_(sh,[uid_(),name,teamId,image_(item.image),new Date()]);
}
function publicLobby_(state) {
  if(!state || !state.step)return {};
  const out=JSON.parse(JSON.stringify(state));
  if(out.step==='pick' && !(out.submitted&&out.submitted.A&&out.submitted.B)) {
    out.picks={A:[],B:[]}; out.bans=[]; delete out.secretPicks;
  }
  return out;
}
function weightedDraw_(items,weight) {
  const total=items.reduce((sum,item)=>sum+weight(item),0); if(!items.length||total<=0)return null;
  let roll=Math.random()*total;
  for(let i=0;i<items.length;i++){roll-=weight(items[i]);if(roll<0)return items[i];}
  return items[items.length-1];
}
function resolveLobby_(s) {
  const picks=s.picks,bans=s.bans||[];
  const unique=side=>picks[side].filter(id=>!picks[side==='A'?'B':'A'].includes(id)&&!bans.includes(id));
  const drawTwo=side=>{const pool=unique(side),out=[];while(pool.length&&out.length<2){const id=weightedDraw_(pool,x=>5-picks[side].indexOf(x));out.push(id);pool.splice(pool.indexOf(id),1);}return out.sort((x,y)=>picks[side].indexOf(x)-picks[side].indexOf(y));};
  const a=drawTwo('A'),b=drawTwo('B'),shared=picks.A.filter(id=>picks.B.includes(id)&&!bans.includes(id));
  if(a.length!==2||b.length!==2||!shared.length)throw new Error('ترکیب باقی‌مانده برای 5 مپ کامل نیست.');
  const common=weightedDraw_(shared,id=>(5-picks.A.indexOf(id))+(5-picks.B.indexOf(id)));
  const start=Math.random()<.5?'A':'B',other=start==='A'?'B':'A',first=start==='A'?a:b,second=start==='A'?b:a;
  s.result=[first[0],second[0],first[1],second[1],common];s.resultSides=[start,other,start,other,'shared'];s.orderStart=start;s.step='done';
}
function lobbyAction_(current,action) {
  let s=JSON.parse(JSON.stringify(current||{})); const act=action.action;
  const maps=rows_(SHEETS.maps).filter(x=>x.active!==false).map(x=>String(x.id));
  if(act==='reset'){const first=Math.random()<.5?'A':'B';return {step:'pick',turn:first,firstPicker:first,submitted:{A:false,B:false},secretPicks:{},picks:{A:[],B:[]},bans:[]};}
  if(act==='submit') {
    const side=action.side,p=action.picks;
    if(!['A','B'].includes(side)||!Array.isArray(p)||p.length!==5||new Set(p).size!==5||p.some(id=>!maps.includes(String(id))))throw new Error('برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.');
    if(s.step&&s.step!=='pick')throw new Error('مرحله انتخاب تمام شده است.');
    if(s.turn&&side!==s.turn)throw new Error('نوبت انتخاب تیم دیگر است.');
    s.step='pick';s.secretPicks=s.secretPicks||{};s.submitted=s.submitted||{A:false,B:false};
    if(s.submitted[side])throw new Error('انتخاب این تیم قبلا ثبت شده است.');
    s.firstPicker=s.firstPicker||s.turn||side;s.secretPicks[side]=p.map(String);s.submitted[side]=true;s.turn=side==='A'?'B':'A';
    if(s.submitted.A&&s.submitted.B){s.picks=s.secretPicks;s.overlap=s.picks.A.filter(id=>s.picks.B.includes(id)).length;s.bans=[];s.bannedBy={};
      if(s.overlap>3){s.step='repair';s.repairRemaining=s.overlap-3;const other=s.firstPicker==='A'?'B':'A';s.repairQueue=s.overlap===4?[s.firstPicker]:[s.firstPicker,other];s.replaceTurn=s.repairQueue[0];}
      else{s.step='ban';s.turn=s.firstPicker;}
    }
  } else if(act==='replace') {
    if(s.step!=='repair'||action.side!==s.replaceTurn)throw new Error('جایگزینی در این مرحله مجاز نیست.');
    const i=s.picks[s.replaceTurn].indexOf(action.remove), shared=s.picks.A.includes(action.remove)&&s.picks.B.includes(action.remove);
    if(i<0||!shared||!maps.includes(String(action.add))||s.picks.A.includes(action.add)||s.picks.B.includes(action.add))throw new Error('یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.');
    s.picks[s.replaceTurn][i]=String(action.add);s.repairQueue.shift();s.repairRemaining--;s.overlap=s.picks.A.filter(id=>s.picks.B.includes(id)).length;
    if(!s.repairRemaining){s.step='ban';s.turn=s.firstPicker;delete s.replaceTurn;}else s.replaceTurn=s.repairQueue[0];
  } else if(act==='ban') {
    if(s.step!=='ban'||action.side!==s.turn)throw new Error('اکنون نوبت این تیم برای بن نیست.');
    const id=String(action.mapId),shared=s.picks.A.filter(x=>s.picks.B.includes(x)),other=s.turn==='A'?'B':'A';
    const opponentOnly=s.picks[other].filter(x=>!s.picks[s.turn].includes(x)),commonBans=s.bans.filter(x=>shared.includes(x)).length;
    const legal=shared.length===1?opponentOnly.includes(id):shared.length===2?(opponentOnly.includes(id)||(shared.includes(id)&&commonBans<1)):shared.includes(id);
    if(!legal||s.bans.includes(id))throw new Error('این بن ترکیب نهایی را نامتوازن می‌کند.');
    s.bans.push(id);s.bannedBy[id]=s.turn;if(s.bans.length===1)s.turn=other;else resolveLobby_(s);
  } else throw new Error('درخواست درفت نامعتبر است.');
  return s;
}
