import {
  esc, slug, ymd, pd, today, addDays,
  PAL, PR, STAGES, REP, DN, STC, PRC, TW, TK, HM,
  slots, stepsOf, nextStep, liveSteps, isClock, clocks, toggleSlot, fmtTime, slName, repLabel,
  avg, lvl, whoL, asg, each, isEither, allDone,
  nextDue, datePresets, dateWord, parseAdd
} from "./rules.js";

const $=s=>document.querySelector(s);
const LS={get(k,d){try{const v=localStorage.getItem('chores.'+k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('chores.'+k,JSON.stringify(v))}catch(e){}}};
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)).replace(/-/g,'').slice(0,20);
const S={db:null,ok:false,tasks:new Map(),people:new Map(),projects:new Map(),got:0,
  me:LS.get('me',''),who:new Set(LS.get('who2',[])),proj:new Set(LS.get('proj',[])),rec:false,showDone:false,upcoming:LS.get('upcoming',false),sort:LS.get('sort2','priority'),rev:LS.get('rev',false),grp:LS.get('grp2','sort'),
  month:today().slice(0,8)+'01',sel:today(),
  pmode:LS.get('pmode','separate'),scope:LS.get('scope','home')};
// Personal items carry priv:true in memory only; they are stored under private/{your email}/.
const inScope=x=>S.pmode==='mixed'||!!x.priv===(S.scope==='mine');
const myEmail=()=>window.__fb?.email?.()||'';
const pathOf=(col,x)=>x?.priv?`private/${myEmail()}/${col}/${x.id}`:`${col}/${x.id}`;

const person=id=>S.people.get(id);
const proj=id=>S.projects.get(id);
const allIds=()=>peopleL().map(p=>p.id);
const whoKey=t=>isEither(t)?'either':whoL(t).length>1?'both':whoL(t)[0];
const whoHint=t=>({either:'Whoever gets to it first checks it off.',both:'Each of you checks it off, like a monthly settle-up.'})[whoKey(t)]||'';
const REM=[[-1,'Off'],[0,'At time'],[15,'15 min'],[60,'1 hr'],[120,'2 hr'],[1440,'1 day']];const remDef=()=>LS.get('remDef',15);const remOf=t=>typeof t.remind==='number'?t.remind:15;
// Who checked off each time slot (credit goes to whoever checks it).
const slotsBy=(t,arr)=>{const m={...(t.slotsBy||{})};for(const k of Object.keys(m))if(!arr.includes(k))delete m[k];for(const k of arr)if(!m[k]&&S.me)m[k]=S.me;return m};
const EMG={general:'📋',house:'🏠',home:'🏠',groceries:'🛒',grocery:'🛒',yard:'🌿',garden:'🌿',errands:'🚗',car:'🚗',meds:'💊',bills:'💸',money:'💸',pets:'🐾',kitchen:'🍳',laundry:'🧺',cleaning:'🧹',baby:'🍼',trash:'🗑️'};
const emo=p=>p?(p.emoji||EMG[(p.name||'').toLowerCase().trim()]||Object.entries(EMG).find(([k])=>(p.name||'').toLowerCase().includes(k))?.[1]||''):'';
const catName=p=>p?((emo(p)?emo(p)+' ':'')+p.name):'';
const EMOJIS=['🏠','🧹','🧺','🍳','🍽️','🛒','🧼','🛁','🗑️','🌿','🪴','🌳','🐶','🐱','🐾','💊','🩺','🍼','🚗','⛽','🔧','🛠️','💡','📦','📬','💸','🧾','📋','📅','🎁','🎉','✈️','🏋️','📚','💻','🧸'];
const pcol=t=>person(whoL(t)[0])?.color||'#9a958a';
const overdue=t=>t.stage!=='done'&&t.due&&t.due<today();
const byName=(a,b)=>(a.name||'').localeCompare(b.name||'');
const peopleL=(all)=>[...S.people.values()].filter(p=>all||!p.archived).sort((a,b)=>(a.order||0)-(b.order||0)||byName(a,b));
const projL=(all)=>[...S.projects.values()].filter(p=>(all||!p.archived)&&inScope(p)).sort(byName);
function dueLabel(t){if(!t.due)return'';const td=today();let s=t.due===td?'Today':t.due===addDays(td,1)?'Tomorrow':t.due===addDays(td,-1)?'Yesterday':pd(t.due).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});if(t.time)s+=' '+fmtTime(t.time);return s}
function toast(m,undo){const e=$('#toast');e.textContent='';const s=document.createElement('span');s.textContent=m;e.append(s);
  if(undo){const b=document.createElement('button');b.type='button';b.textContent='Undo';b.onclick=()=>{e.hidden=true;undo()};e.append(b)}
  e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,undo?6000:3200)}

function visible(){
  const cut=Date.now()-7*864e5;
  return [...S.tasks.values()].filter(t=>{
    if(!inScope(t))return false;
    if(t.priv){if(S.pmode==='mixed'&&S.who.size&&!(S.who.has('me')||S.who.has(S.me)))return false}
    else{const w=whoL(t);if(S.who.size&&!((S.who.has('me')&&S.me&&(w.includes(S.me)||isEither(t)))||(S.who.has('none')&&isEither(t))||w.some(x=>S.who.has(x))||liveSteps(t).some(x=>x.who&&(S.who.has(x.who)||S.who.has('me')&&x.who===S.me))))return false;}
    const f=[...S.proj].filter(id=>{const p=proj(id);return p&&inScope(p)});if(f.length&&!f.includes(t.projectId||''))return false;
    if(S.rec&&!t.repeat)return false;
    if(S.q&&!((t.title||'')+' '+(t.notes||'')+' '+stepsOf(t).map(x=>x.title).join(' ')).toLowerCase().includes(S.q))return false;
    if(t.stage==='done'&&!S.showDone&&(t.completedAt||0)<cut)return false;
    return true});
}
const timeK=t=>{const x=t.time||'';if(/^\d/.test(x))return x.split(',')[0].padStart(5,'0');const s=slots(t);return s.length?TK[s[0]]:'99'};
const dueK=t=>(t.due||'9999-99-99')+timeK(t);
const cmp=(a,b)=>{const dn=(a.stage==='done')-(b.stage==='done');if(dn)return dn;const pr=avg(b)-avg(a),du=dueK(a)<dueK(b)?-1:dueK(a)>dueK(b)?1:0;
  const k=S.sort==='priority'?(pr||du):(du||pr);return (S.rev?-k:k)||((a.sortOrder||0)-(b.sortOrder||0))};

/* ---------- writes ---------- */
const q=new Map();
function chain(key,fn){const p=(q.get(key)||Promise.resolve()).then(fn).catch(e=>toast('Couldn’t save: '+(e&&e.message||'try again')));q.set(key,p);return p}
function save(id,patch){const t=S.tasks.get(id);if(!t||!S.db)return;S.tasks.set(id,{...t,...patch});render();const path=pathOf('tasks',t);chain(id,()=>S.db.doc(path).update(patch))}
// Categories and assignees differ between Home and Personal, so they reset on a move.
function moveTask(id){const old=S.tasks.get(id);if(!old||!S.db)return;const to=!old.priv;
  const next={...old,priv:to,projectId:'',...asg(to||!S.me?[]:[S.me]),doneBy:[],remSent:old.remSent||[]};
  const {id:_,priv,...data}=next;const from=pathOf('tasks',old),dest=pathOf('tasks',next);
  S.tasks.set(id,next);closeSheet();render();chain(id,()=>S.db.move(from,dest,data));toast('Moved to '+(to?'Personal':'Home'))}
function create(t){if(!S.db)return toast('Not connected to storage');if(t.time&&!t.due)t={...t,due:today()};if(t.time&&typeof t.remind!=='number')t={...t,remind:remDef()};const {id,priv,...rest}=t;S.tasks.set(id,t);render();const path=pathOf('tasks',t);chain(id,()=>S.db.doc(path).set(rest))}
function needMe(){if(S.me)return false;openMe();toast('Pick who you are first, so the check-off counts for you');return true}
function setStage(t,stage,extra={}){
  if(stage==='done'&&t.stage!=='done'){
    let spawned='';
    if(t.repeat){const series=t.seriesId||t.id;
      const open=[...S.tasks.values()].some(x=>x.id!==t.id&&(x.seriesId===series)&&x.stage!=='done');
      if(!open){let d=nextDue(t.due||today(),t.repeat);while(d<today())d=nextDue(d,t.repeat);spawned=`${series}_${d}`;
        create({id:spawned,...(t.priv?{priv:true}:{}),title:t.title,notes:t.notes||'',projectId:t.projectId||'',...asg(whoL(t)),createdBy:t.createdBy||'',stage:'todo',due:d,time:t.time||'',repeat:t.repeat,votes:t.votes||{},seriesId:series,...(stepsOf(t).length?{inOrder:!!t.inOrder,steps:stepsOf(t).map(x=>({id:x.id,title:x.title,who:x.who||'',done:false}))}:{}),...(t.mode?{mode:t.mode}:{}),...(typeof t.remind==='number'?{remind:t.remind}:{}),...(t.nag?{nag:t.nag}:{}),sortOrder:Date.now(),createdAt:Date.now(),completedAt:null});
      }}
    save(t.id,{stage:'done',completedAt:Date.now(),completedBy:each(t)?whoL(t):[S.me||whoL(t)[0]].filter(Boolean),spawned,...extra});
    return spawned;
  } else {
    if(t.stage==='done'&&stage!=='done'&&t.spawned){const copy=S.tasks.get(t.spawned);if(copy&&copy.stage==='todo'){const path=pathOf('tasks',copy);S.tasks.delete(copy.id);chain(copy.id,()=>S.db.doc(path).delete())}}
    save(t.id,{stage,completedAt:stage==='done'?(t.completedAt||Date.now()):null,...(t.stage==='done'&&stage!=='done'?{slotsDone:[],slotsBy:{},doneBy:[],spawned:'',...(t.missed?{missed:false}:{}),...(stepsOf(t).length?{steps:stepsOf(t).map(x=>({...x,done:false,by:''}))}:{})}:{}),...extra});return'';
  }
}
function complete(t,extra={}){const prev={stage:t.stage||'todo',completedAt:t.completedAt||null,slotsDone:t.slotsDone||[],slotsBy:t.slotsBy||{},doneBy:t.doneBy||[],completedBy:t.completedBy||[],spawned:t.spawned||'',...(t.steps?{steps:t.steps}:{})};
  const sp=setStage(t,'done',extra);const nx=sp&&S.tasks.get(sp);
  toast('Done: '+t.title+(nx?' · next '+dueLabel(nx):''),()=>{save(t.id,prev);if(sp&&S.tasks.has(sp)){const path=pathOf('tasks',S.tasks.get(sp));S.tasks.delete(sp);render();chain(sp,()=>S.db.doc(path).delete())}})}

// Save a changed step list, finishing or reopening the chore to match.
function setSteps(t,steps){const all=steps.length&&steps.every(x=>x.done);
  if(all&&t.stage!=='done'){const by=[...new Set(steps.map(x=>x.by).filter(Boolean))];complete(t,{steps,completedBy:by.length?by:[S.me].filter(Boolean)})}
  else if(!all&&t.stage==='done')setStage(t,'todo',{steps});
  else save(t.id,{steps})}
function checkStep(t,sid){const before=stepsOf(t),x=before.find(y=>y.id===sid);if(!x)return;const done=!x.done;
  const steps=before.map(y=>y.id===sid?{...y,done,by:done?S.me:''}:y);setSteps(t,steps);
  if(done&&!steps.every(y=>y.done))toast(x.title+' done',()=>setSteps(S.tasks.get(t.id),before))}

/* ---------- quick add ---------- */
const WD=['sun','mon','tue','wed','thu','fri','sat'];
S.fopen='';S.allv=LS.get('allv','list');S.qOpen=false;S.layout='fab';
function applyLayout(){const b=document.body;b.classList.remove('lay-bottom','lay-fab','lay-top','add-open');b.classList.add('lay-'+S.layout)}applyLayout();
S.cal=LS.get('cal2','week');
const freshDraft=()=>({assignee:null,due:'',projectId:'',pr:0,time:'',repeat:'',steps:null,inOrder:false});
S.draft=freshDraft();S.drawer=LS.get('drawer',false);
function defaultWho(){const one=S.who.size===1?[...S.who][0]:'';return one==='me'?S.me:one==='none'?'':one}
const draftPriv=()=>!!myEmail()&&(S.pmode==='mixed'?!!S.draft.priv:S.scope==='mine');
function defaultProj(priv){const l=projL().filter(p=>!!p.priv===!!priv),gen=l.find(x=>x.name.toLowerCase()==='general');return (S.proj.size===1&&l.some(p=>S.proj.has(p.id))?[...S.proj][0]:'')||gen?.id||''}
$('#addForm').addEventListener('submit',e=>{e.preventDefault();const inp=$('#addIn');const v=inp.value.trim();if(!v){inp.focus();return}
  if(!S.me){openMe();toast('Pick who you are first');return}
  const p=v===S.draft.raw?{title:v,assignees:[],projectId:'',pr:0,due:''}:parseAdd(v,peopleL(),projL());if(!p.title)return toast('Give the chore a name');const d=S.draft;
  const dw=defaultWho();const who=p.assignees.length?p.assignees:(d.assignee!==null?d.assignee:(dw?[dw]:[]));
  const priv=p.projectId?!!proj(p.projectId)?.priv:draftPriv();
  const dp=proj(d.projectId),pid=p.projectId||(dp&&!!dp.priv===priv?d.projectId:'')||defaultProj(priv);
  const t={id:uid(),title:p.title,notes:'',projectId:pid,...asg(priv||d.mode==='any'&&!p.assignees.length?[]:who),...(priv?{priv:true}:{}),createdBy:S.me,stage:'todo',due:p.due||d.due||'',time:d.time||'',repeat:d.repeat||'',...(d.mode==='each'||p.assignees.length>1?{mode:'each'}:{}),...(typeof d.remind==='number'?{remind:d.remind}:{}),...(d.nag?{nag:d.nag}:{}),...(d.steps?.length?{steps:d.steps,inOrder:!!d.inOrder}:{}),votes:{[S.me]:p.pr||d.pr||2},sortOrder:Date.now(),createdAt:Date.now(),completedAt:null};
  if(t.repeat)t.seriesId=t.id;
  create(t);inp.value='';S.draft={...freshDraft(),priv:S.draft.priv};if(S.layout==='fab'&&matchMedia('(max-width:600px)').matches){document.body.classList.remove('add-open');S.qOpen=false;inp.blur()}renderQuick();toast('Added “'+t.title+'”'+(t.due?' · '+dueLabel(t):''));});
function renderQuick(){const d=S.draft,td=today(),on=b=>b?'on':'';
  $('#addSave')?.classList.toggle('empty',!$('#addIn').value.trim());
  const show=S.qOpen||!!$('#addIn').value||!!d.due&&S.qOpen;$('#hint').hidden=!show;if(!show){S.qPop='';$('#qk').innerHTML='';return}
  const dw=defaultWho();const who=d.assignee===null?(dw?[dw]:[]):d.assignee;
  const pre=datePresets();
  const custom=d.due&&!pre.some(x=>x[0]===d.due);
  const chip=(k,v,label,c,isOn)=>`<button type="button" class="cq ${on(isOn)}" data-qa="${k}" data-qv="${esc(v)}" aria-pressed="${isOn}">${c?`<i style="--c:${esc(c)}"></i>`:''}${esc(label)}</button>`;
  const dpv=draftPriv();const meChip=S.pmode==='mixed'&&myEmail()?chip('priv','1','🔒 Just me','',dpv):'';
  const whoPerson=who.length===1?person(who[0]):null;
  const whoLabel=dpv?'🔒 Just me':whoPerson?whoPerson.name:who.length>1&&d.mode!=='any'?'Both':'Either';
  const whoColor=dpv?'':whoPerson?whoPerson.color:'';
  const dateLabel=d.due?(pre.find(x=>x[0]===d.due)?.[1]||dueLabel({due:d.due})):'Anytime';
  const dj=proj(d.projectId);const pj=(dj&&!!dj.priv===dpv?d.projectId:'')||defaultProj(dpv);
  const extra=[d.projectId&&proj(d.projectId)?catName(proj(d.projectId)):'',d.time?fmtTime(d.time):'',d.repeat?repLabel(d.repeat):'',d.pr&&d.pr!==2?PR[d.pr]:''].filter(Boolean);
  const pop=S.qPop||'';
  let h=d.steps?.length?`<div class="qr"><b>Steps</b><span class="meta" style="font-size:14px">${d.steps.map(x=>esc(x.title)).join(d.inOrder?' → ':' · ')}</span><button type="button" class="cq more" data-nosteps aria-label="Remove steps">✕</button></div>`:'';
  h+=`<div class="qstrip">
    <button type="button" class="qp ${pop==='who'?'open':''} ${whoPerson||dpv?'set':''}" data-qpop="who" aria-expanded="${pop==='who'}">${whoColor?`<i style="--c:${esc(whoColor)}"></i>`:''}${esc(whoLabel)} <span class="car">▾</span></button>
    <button type="button" class="qp ${pop==='date'?'open':''} ${d.due?'set':''}" data-qpop="date" aria-expanded="${pop==='date'}">${esc(dateLabel)} <span class="car">▾</span></button>
    <button type="button" class="qp ${pop==='more'?'open':''} ${extra.length?'set':''}" data-qpop="more" aria-expanded="${pop==='more'}">${extra.length?esc(extra.join(' · ')):'More'} <span class="car">${pop==='more'?'▴':'▾'}</span></button>
  </div>`;
  if(pop==='who'){
    h+=`<div class="qpop"><div class="qr">${dpv?meChip:`${peopleL().map(p=>chip('assignee',p.id,p.name,p.color,who.length===1&&who[0]===p.id)).join('')}${chip('assignee','','Either','',!who.length||who.length>1&&d.mode==='any')}${peopleL().length>1?chip('assignee','both','Both','',who.length>1&&d.mode!=='any'):''}${meChip}`}</div></div>`;
  }else if(pop==='date'){
    h+=`<div class="qpop"><div class="qr">${pre.map(([v,n])=>chip('due',v,n,'',d.due===v)).join('')}<label class="cq ${on(custom)}">${custom?esc(dueLabel({due:d.due})):'Pick date…'}<input type="date" id="qDate" value="${custom?esc(d.due):''}" aria-label="Pick a due date"></label></div></div>`;
  }else if(pop==='more'){
    const rem=typeof d.remind==='number'?d.remind:remDef();
    h+=`<div class="qpop">
      <div class="qr"><b>Category</b>${projL().filter(p=>!!p.priv===dpv).map(p=>chip('projectId',p.id,catName(p),'',pj===p.id)).join('')}<button type="button" class="cq more" data-newcat="draft">+ New</button></div>
      <div class="qr"><b>Time</b><input type="time" id="qTime" value="${isClock(d.time)?d.time.split(',')[0]:''}" aria-label="Exact time">${isClock(d.time)?`<input type="time" id="qTime2" value="${d.time.split(',')[1]||''}" aria-label="Second time (optional)" title="Second time">`:''}${[['','Any time'],['morning','Morning'],['afternoon','Afternoon'],['evening','Evening'],['night','Night']].map(([v,n])=>chip('time',v,n,'',v?d.time.split(',').includes(v):!d.time)).join('')}</div>
      ${d.time?`<div class="qr"><b>Remind</b>${REM.map(([m,n])=>chip('remind',m,n,'',rem===m)).join('')}</div>
      <div class="qr"><b>If not done</b>${[[0,'Off'],[30,'30 min'],[60,'1 hr'],[120,'2 hr']].map(([m,n])=>chip('nag',m,n,'',(d.nag||0)===m)).join('')}</div>`:''}
      <div class="qr"><b>Repeat</b>${[['','No'],['daily','Daily'],['weekdays','Weekdays'],['weekly','Weekly'],['biweekly','Every 2 wks'],['monthly','Monthly']].map(([v,n])=>chip('repeat',v,n,'',d.repeat===v)).join('')}${d.repeat&&!['daily','weekdays','weekly','biweekly','monthly'].includes(d.repeat)?chip('repeat',d.repeat,repLabel(d.repeat),'',true):''}</div>
      <div class="qr"><b>Priority</b>${[1,2,3,4].map(n=>chip('pr',n,PR[n],'',(d.pr||2)===n)).join('')}</div></div>`;
  }
  $('#qk').innerHTML=h;}
document.addEventListener('change',e=>{if(e.target.id==='qDate'){S.draft.due=e.target.value;S.qPop='';renderQuick()}else if(e.target.id==='qTime'||e.target.id==='qTime2')S.draft.time=clocks($('#qTime').value,$('#qTime2')?.value)});
// Redraw after the time picker closes, not while it's open.
document.addEventListener('focusout',e=>{if(e.target.id==='qTime'||e.target.id==='qTime2')setTimeout(()=>{if(!/^qTime/.test(document.activeElement?.id||''))renderQuick()},150)});

/* voice */
{const mic=$('#mic'),hint=$('#vhint'),inp=$('#addIn');const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let rec=null,stop=()=>{};
 const say=m=>{hint.textContent=m;hint.hidden=!m};
 // Household names (people, category words, capitalised words in the note) win over sound-alikes: Sophia→Sofia, Johnny→Joni.
 let note='';const loadNote=()=>window.__fb?.voice?.({op:'getNote'}).then(r=>{note=r.note||''}).catch(()=>{});
 const snd=w=>w.toLowerCase().replace(/ph/g,'f').replace(/(?<=[aeiou])h/g,'').replace(/(ie|ey|y)$/,'i').replace(/(.)\1+/g,'$1');
 const fixNames=t=>{const vocab=[...peopleL().map(p=>p.name),...[note,...[...S.projects.values()].map(p=>p.name)].join(' ').match(/\b\p{Lu}\p{Ll}{2,}/gu)||[]];
  return t.replace(/\p{L}{3,}/gu,w=>vocab.some(v=>v.toLowerCase()===w.toLowerCase())?w:vocab.find(v=>snd(v)===snd(w))||w)};
 // "in 20 minutes" is worked out here, from the phone's clock.
 const NUM={a:1,an:1,one:1,two:2,three:3,four:4,five:5,ten:10,fifteen:15,twenty:20,thirty:30,'forty five':45,'forty-five':45};
 const REL=/\bin (half an hour|(\d+|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty[- ]five) ?(minutes?|mins?|m|hours?|hrs?|h))\b/i;
 const relative=t=>{const m=t.match(REL);if(!m)return null;
  const mins=m[2]===undefined?30:(NUM[m[2].toLowerCase()]||+m[2])*(m[3][0].toLowerCase()==='h'?60:1);
  const d=new Date(Date.now()+mins*6e4);return{due:ymd(d),time:String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}};
 // Drop "can you remind me to…" and the like from titles.
 const tidy=t=>{const x=t.replace(new RegExp(REL.source,'ig'),' ')
   .replace(/\b(?:(?:can|could|will|would) you )?(?:please )?(?:remind (?:me|us)|set (?:me )?(?:a )?reminder|add (?:a )?(?:chore|task|to-?do|reminder))(?: (?:to|for|that))?\b/ig,' ')
   .replace(/\s+/g,' ').trim().replace(/^(?:(?:hey|ok|okay|so|um)[, ]+)*(?:(?:can|could|will|would) you )?(?:please )?(?:(?:i|we) (?:need|have) to )?/i,'').trim();
  return x?x[0].toUpperCase()+x.slice(1):t};
 const fill=async text=>{
  text=fixNames(text);
  if(!window.__fb?.voice)return say('Voice didn’t load. Close the app and open it again.');
  mic.disabled=true;say('Reading “'+text+'”…');
  try{const ppl=peopleL(),cats=[...S.projects.values()].filter(p=>!p.archived);
   const known=visible().filter(t=>t.stage!=='done').sort(cmp).slice(0,80).map(t=>({id:t.id,title:t.title}));
   const {chore:c}=await window.__fb.voice({text,existing:known,today:today(),now:new Date().toTimeString().slice(0,5),weekday:pd(today()).toLocaleDateString('en-US',{weekday:'long'}),me:person(S.me)?.name||'',
    people:ppl.map(p=>p.name),categories:cats.filter(p=>!p.priv).map(p=>p.name),personalCategories:cats.filter(p=>p.priv).map(p=>p.name)});
   if(c.action==='change'&&c.changeIds?.length){mic.disabled=false;say('');inp.value='';closeAdd();return openChange(c)}
   if(c.action==='group'&&c.groupMembers?.length){mic.disabled=false;say('');inp.value='';closeAdd();return openGroup(c)}
   const who=ppl.filter(p=>c.who.includes(p.name)).map(p=>p.id);const rel=relative(text);
   const match=priv=>cats.find(p=>!!p.priv===priv&&p.name===c.category);
   const priv=!!myEmail()&&(c.personal||!!match(true)&&!match(false));
   if(S.pmode!=='mixed'){S.scope=priv?'mine':'home';LS.set('scope',S.scope)}
   const cl=c.time.split(',').map(x=>x.trim()),time=cl.every(x=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(x))?clocks(...cl.slice(0,2).map(x=>x.padStart(5,'0'))):toggleSlot(c.time.split(',').filter(w=>TW[w]).join(','),'');
   const repeat=/^(daily|weekdays|weekends|weekly|biweekly|monthly|quarterly|yearly|every:\d{1,2}:[dwm]|days:[0-6](,[0-6])*)$/.test(c.repeat)?c.repeat:'';
   S.draft={...freshDraft(),raw:tidy(fixNames(c.title.trim())),assignee:priv||who.length>1&&c.mode!=='each'?[]:who,mode:!priv&&who.length>1&&c.mode==='each'?'each':'',due:/^\d{4}-\d\d-\d\d$/.test(c.due)?c.due:'',time,...rel,...(rel?{remind:0}:{}),repeat,pr:c.priority,priv,projectId:match(priv)?.id||'',...(c.steps?.length&&!repeat?{steps:c.steps.slice(0,12).filter(x=>x.title.trim()).map(x=>({id:uid(),title:x.title.trim(),who:ppl.find(p=>p.name===x.who&&!priv)?.id||'',done:false})),inOrder:!!c.inOrder}:{})};
   inp.value=S.draft.raw;S.qOpen=true;S.drawer=true;render();
   if(S.draft.steps?.length)say(S.draft.steps.length+' steps'+(S.draft.inOrder?', in order':'')+'. Check the details, then tap Add.');else
   say((who.length>1?(c.mode==='each'?'Both of you check it off. ':'Either of you can check it off. '):'')+'Check the details, then tap Add.');
  }catch(e){say(e&&e.message||'Voice didn’t work. Try again.')}
  mic.disabled=false};
 const listen=()=>{
  if(!SR){inp.focus();return say('Use your keyboard’s microphone: say what, who, when, how often. Then tap 🎤.')}
  let heard='',base='',quiet,want=true,failed=false;
  const idle=mic.textContent;
  // Stops when you tap again, or after a long silence in case the tap is forgotten.
  const arm=()=>{clearTimeout(quiet);quiet=setTimeout(stop,10000)};
  stop=()=>{want=false;rec?.stop()};
  const finish=()=>{clearTimeout(quiet);rec=null;mic.classList.remove('on');mic.textContent=idle;
   if(failed)return;if(heard)fill(heard);else say('Didn’t catch that. Tap 🎤 to try again.')};
  const session=()=>{rec=new SR();rec.lang=navigator.language||'en-US';rec.interimResults=true;rec.continuous=true;
   rec.onresult=e=>{heard=fixNames((base+' '+[...e.results].map(r=>r[0].transcript).join(' ')).replace(/\s+/g,' ').trim());inp.value=heard;say('Listening… “'+heard+'” — tap ✓ when done.');arm()};
   rec.onerror=e=>{if(e.error!=='no-speech'&&e.error!=='aborted'){want=false;if(!heard){failed=true;inp.focus();say('Couldn’t listen. Use your keyboard’s microphone, then tap 🎤.')}}};
   // Phones end a session at every pause, so start another one until you say you're done.
   rec.onend=()=>{if(want){base=heard;try{session();return}catch(_){}}finish()};
   rec.start()};
  loadNote();mic.classList.add('on');mic.textContent='✓';say('Listening… say what, who, when, how often, then tap ✓.');arm();session()};
 mic.addEventListener('click',()=>{
  if(!S.db)return;
  if(rec){stop();return}
  const typed=inp.value.trim();if(typed&&typed!==S.draft.raw)return fill(typed);
  listen()});
 // Floating mic: open the add box and start listening in the same tap (browsers require the tap).
 $('#micFab').addEventListener('click',()=>{
  if(!S.db||rec)return;
  inp.value='';S.draft=freshDraft();document.body.classList.add('add-open');S.qOpen=true;renderQuick();listen()});
 $('#addForm').addEventListener('submit',()=>say(''));$('#addClose').addEventListener('click',()=>{if(rec){rec.onend=()=>{};rec.abort();rec=null;mic.classList.remove('on');mic.textContent='🎤'}say('')})}

/* shortcut dropdown */
{const inp=$('#addIn'),ul=$('#sug');let sg={items:[],i:0,s:0,e:0};
 const close=()=>{ul.hidden=true;sg.items=[];inp.setAttribute('aria-expanded','false')};
 function upd(){const v=inp.value,c=inp.selectionStart??v.length;let s=c;while(s>0&&!/\s/.test(v[s-1]))s--;const tok=v.slice(s,c),q=tok.slice(1).toLowerCase();let items=[];
  if(tok[0]==='@')items=peopleL().filter(p=>slug(p.name).startsWith(q)).map(p=>({ins:'@'+slug(p.name),label:p.name,c:p.color,k:'Assign to'}));
  else if(tok[0]==='#')items=projL().filter(p=>slug(p.name).startsWith(q)).map(p=>({ins:'#'+slug(p.name),label:catName(p),c:p.color,k:'Category'}));
  else if(tok[0]==='!')items=[4,3,2,1].filter(n=>!q||String(n)===q).map(n=>({ins:'!'+n,label:PR[n],c:PRC[n],k:'Priority'}));
  else if(tok[0]==='^'||(tok.length>=3&&/^(tod|tom|mon|tue|wed|thu|fri|sat|sun)/i.test(tok))){const ws=['today','tomorrow','monday','tuesday','wednesday','thursday','friday','saturday','sunday'].filter(w=>w.startsWith(tok.replace('^','').toLowerCase()));items=ws.map(w=>({ins:w,label:w[0].toUpperCase()+w.slice(1),c:'var(--ink)',k:'Due '+dueLabel({due:dateWord(w)})}))}
  if(!items.length)return close();sg={items,i:0,s,e:c};
  ul.innerHTML=items.map((x,i)=>`<li role="option" data-i="${i}" class="${i?'':'on'}"><i style="--c:${esc(x.c)}"></i>${esc(x.label)}<span>${esc(x.k)}</span></li>`).join('');ul.hidden=false;inp.setAttribute('aria-expanded','true')}
 function pick(i){const x=sg.items[i];if(!x)return;const v=inp.value;const before=v.slice(0,sg.s)+x.ins+' ';inp.value=before+v.slice(sg.e).replace(/^\s+/,'');inp.focus();inp.setSelectionRange(before.length,before.length);close()}
 const hi=()=>ul.querySelectorAll('li').forEach((li,i)=>li.classList.toggle('on',i===sg.i));
 inp.addEventListener('input',upd);inp.addEventListener('click',upd);inp.addEventListener('blur',()=>setTimeout(close,150));
 inp.addEventListener('keydown',e=>{if(ul.hidden)return;
  if(e.key==='ArrowDown'){e.preventDefault();sg.i=(sg.i+1)%sg.items.length;hi()}
  else if(e.key==='ArrowUp'){e.preventDefault();sg.i=(sg.i-1+sg.items.length)%sg.items.length;hi()}
  else if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();pick(sg.i)}
  else if(e.key==='Escape'){close()}});
 ul.addEventListener('pointerdown',e=>{const li=e.target.closest('li');if(!li)return;e.preventDefault();pick(+li.dataset.i)});}
/* ---------- render ---------- */
function view(){readLink();const h=location.hash.slice(1)||S.view||'';return h==='board'||h==='calendar'?h:'chores'}
$('#tabs').addEventListener('click',e=>{const a=e.target.closest('a[data-v]');if(!a)return;e.preventDefault();S.view=a.dataset.v;try{location.hash=a.dataset.v}catch(_){}render()});
function renderScope(){const w=$('#scopeW');w.hidden=S.pmode==='mixed'||!myEmail();
  w.innerHTML=[['home','Home'],['mine','Personal']].map(([k,n])=>`<button type="button" class="${S.scope===k?'on':''}" data-scope="${k}" aria-pressed="${S.scope===k}">${n}</button>`).join('')}
let lastF='';
function syncFilters(){if(!S.db||!myEmail()||S.got<3)return;
  const f={who:[...S.who],proj:[...S.proj],upcoming:!!S.upcoming,rec:!!S.rec,pmode:S.pmode,scope:S.scope,sort:S.sort,rev:!!S.rev};
  const s=JSON.stringify(f);if(s===lastF)return;lastF=s;
  S.db.doc(`private/${myEmail()}/prefs/filters`).set({...f,updatedAt:Date.now()}).catch(()=>{})}
function render(){renderScope();renderTop();renderFilters();renderQuick();
  const v=view();
  document.querySelectorAll('#tabs a').forEach(a=>a.classList.toggle('on',a.dataset.v===v));
  const m=$('#view');
  if(!S.db){m.innerHTML=S.ok===null?`<div class="msg">Can’t reach the database yet. Check your connection; this page will update when it connects.</div>`:`<div class="msg">Loading your chores…</div>`;return}
  if(S.got<3){m.innerHTML='<div class="msg">Loading your chores…</div>';return}
  syncFilters();
  if(!S.people.size){m.innerHTML=setupHTML();return}
  m.innerHTML=(v==='calendar'?calHTML():v==='board'?boardHTML():todayHTML());openLink();}
function renderTop(){{const me=person(S.me),b=$('#meBtn2');b.textContent=me?(me.name||'?').trim().charAt(0).toUpperCase():'?';b.classList.toggle('me',!!me);b.style.setProperty('--c',me?.color||'');b.setAttribute('aria-label',me?'You are '+me.name+'. Change':'Who are you?')}
  const me=person(S.me);$('#meBtn').textContent=me?'I’m '+me.name:'Who are you?';
  if(!S.db||S.got<3){$('#stat').textContent=S.ok===null?'Offline':'Connecting…';return}
  const mine=[...S.tasks.values()].filter(t=>inScope(t)&&!tucked(t)&&t.stage!=='done'&&(t.priv||!S.me||isEither(t)||whoL(t).includes(S.me)));
  const td=mine.filter(t=>t.due===today()).length,od=mine.filter(overdue).length;
  $('#stat').innerHTML=`${me?'You have':'Household has'} <b>${td}</b> due today`+(od?` · <b class="o">${od} overdue</b>`:'')+` · ${mine.length} open`;
  if('setAppBadge'in navigator){const n=td+od;(n?navigator.setAppBadge(n):navigator.clearAppBadge()).catch(()=>{})}
}
function renderFilters(){
  // [what to clear, label]; everything that changes which chores are listed shows up here.
  const on=[...[...S.who].map(k=>['who:'+k,k==='me'?'Mine':k==='none'?'Either':person(k)?.name||'?']),
    ...[...S.proj].map(proj).filter(p=>p&&inScope(p)).map(p=>['proj:'+p.id,catName(p)]),
    ...(S.q?[['q:','“'+S.q+'”']]:[]),...(S.rec?[['rec:','Repeating only']]:[]),...(S.upcoming?[['upcoming:','+ Upcoming routines']]:[]),...(S.showDone?[['showDone:','+ Older done']]:[])];
  const btn=$('#fbtn');btn.innerHTML=`Filter${on.length?' · '+on.length:''} <span class="car">${S.fopen?'▴':'▾'}</span>`;btn.classList.toggle('act',!!on.length);btn.classList.toggle('open',!!S.fopen);btn.setAttribute('aria-expanded',!!S.fopen);
  $('#fsum').innerHTML=S.fopen?'':on.map(([k,l])=>`<button type="button" class="chip-f" data-clr="${esc(k)}" aria-label="Remove filter ${esc(l)}">${esc(l)} <span class="cx">✕</span></button>`).join('');
  $('#fpanel').hidden=!S.fopen;
  $('#more').innerHTML=`<button class="chip-f ${S.upcoming?'on':''}" data-tog="upcoming" aria-pressed="${S.upcoming}">Show upcoming routines</button><button class="chip-f ${S.rec?'on':''}" data-tog="rec" aria-pressed="${S.rec}">↻ Repeating only</button><button class="chip-f ${S.showDone?'on':''}" data-tog="showDone" aria-pressed="${S.showDone}">Show done older than a week</button>`;
  const w=[['me','Mine',''],...peopleL().map(p=>[p.id,p.name,p.color]),['none','Either','']];
  $('#who').innerHTML=`<button class="chip-f ${S.who.size?'':'on'}" data-who="">Everyone</button>`+w.map(([k,n,c])=>`<button class="chip-f ${S.who.has(k)?'on':''}" data-who="${esc(k)}" aria-pressed="${S.who.has(k)}">${c?`<i style="--c:${esc(c)}"></i>`:''}${esc(n)}</button>`).join('');
  const ps=projL();
  $('#filt').innerHTML=`<button class="chip-f ${S.proj.size?'':'on'}" data-proj="">All categories</button>`+ps.map(p=>`<button class="chip-f ${S.proj.has(p.id)?'on':''}" data-proj="${esc(p.id)}" aria-pressed="${S.proj.has(p.id)}">${esc(catName(p))}</button>`).join('')+
   `<button class="chip-f" data-newcat="filter" style="border-style:dashed">+ Category</button>`;}
function metaHTML(t,showProj,inToday){const ws=whoL(t).map(person).filter(Boolean),pj=proj(t.projectId);const bits=[];
  if(each(t)&&!stepsOf(t).length&&t.stage!=='done'&&slots(t).length<2)bits.push(ws.map(p=>{const on=(t.doneBy||[]).includes(p.id);return `<button type="button" class="slot ${on?'on':''}" data-by="${esc(t.id)}:${esc(p.id)}" aria-pressed="${on}" style="border-color:${esc(p.color)}">${esc(p.name)}</button>`}).join(''));
  else if(t.priv){if(S.pmode==='mixed')bits.push('<span>🔒 Personal</span>')}
  else if(!isEither(t)&&ws.length)bits.push(ws.map(p=>`<span class="who" style="--c:${esc(p.color)}">${esc(p.name)}</span>`).join(''));
  if(showProj&&pj)bits.push(emo(pj)?`<span title="${esc(pj.name)}" aria-label="${esc(pj.name)}">${esc(emo(pj))}</span>`:`<span class="pj">${esc(pj.name)}</span>`);
  if(t.missed)bits.push('<span class="od">Missed</span>');
  if(inToday&&t.due===today()){if(t.time)bits.push(`<span>${esc(fmtTime(t.time))}</span>`)}
  else if(t.due)bits.push(`<span class="${overdue(t)?'od':''}">${overdue(t)?'Overdue · ':''}${esc(dueLabel(t))}</span>`);
  else if(t.time)bits.push(`<span>${esc(fmtTime(t.time))}</span>`);
  if(t.repeat)bits.push(`<span title="${esc(repLabel(t.repeat))}" aria-label="${esc(repLabel(t.repeat))}">↻</span>`);
  const st=stepsOf(t);if(st.length&&t.stage!=='done'){const n=nextStep(t),w=n&&person(n.who);if(n)bits.push(`<span class="nxt">Next: ${esc(n.title)}${w?' ('+esc(w.name)+')':''}</span>`)}
  const sl=slots(t);if(sl.length>1&&!st.length&&t.stage!=='done')bits.push(sl.map(w=>`<button type="button" class="slot ${(t.slotsDone||[]).includes(w)?'on':''}" data-slot="${esc(t.id)}:${w}" aria-pressed="${(t.slotsDone||[]).includes(w)}">${slName(w)}</button>`).join(''));
  if(t.stage==='doing'||t.stage==='blocked')bits.push(`<span class="stg">${t.stage==='doing'?'In progress':'Blocked'+(t.waiting?' · waiting on '+esc(t.waiting):'')}</span>`);
  if(overdue(t))bits.push(`<button type="button" class="snz" data-snooze="${esc(t.id)}" aria-label="Move to tomorrow">Tomorrow →</button>`);
  return bits.join('')}
function progress(t){const sl=slots(t),pp=whoL(t),st=stepsOf(t);if(st.length)return{n:st.filter(x=>x.done).length,of:st.length,step:nextStep(t)};if(sl.length>1){const n=sl.filter(x=>(t.slotsDone||[]).includes(x)).length;return{n,of:sl.length,next:sl.find(x=>!(t.slotsDone||[]).includes(x))}}
  if(each(t)){const n=pp.filter(x=>(t.doneBy||[]).includes(x)).length;return{n,of:pp.length}}return null}
function rowHTML(t,showProj,inToday){const l=lvl(t);const pg=t.stage!=='done'&&progress(t);
  const lab=t.stage==='done'?'Mark not done':pg&&pg.step?'Check off '+pg.step.title:pg&&pg.next?'Check off '+slName(pg.next).toLowerCase():pg?'Mark done for you':'Mark done';
  const m=metaHTML(t,showProj,inToday);
  return `<div class="row ${t.stage==='done'?'done':''}" data-open="${esc(t.id)}"><button class="chk ${pg&&pg.n?'part':''}" ${pg?`style="--p:${pg.n/pg.of}"`:''} data-toggle="${esc(t.id)}" aria-label="${esc(lab)}"></button><div class="rt"><div class="tt">${esc(t.title)}</div>${m?`<div class="meta">${m}</div>`:''}</div>${l>2?`<span class="pri p${l}" title="${PR[l]} priority" aria-label="${PR[l]} priority">${l===4?'!!':'!'}</span>`:''}</div>`}
function doneBox(items,label){if(!items.length)return'';return `<details class="donebox" id="t-done" data-donebox ${S.doneOpen?'open':''}><summary>${label} (${items.length})</summary><div class="rcard">${items.map(t=>rowHTML(t,true)).join('')}</div></details>`}
// Routines stay out of the way until they're due. Calendar, search and "Recurring only" still show them.
const tucked=t=>!S.upcoming&&!S.rec&&!S.q&&!!t.repeat&&t.due>today()&&(t.stage||'todo')==='todo';
const current=()=>visible().filter(t=>!tucked(t));
function listHTML(){const all=current().sort(cmp),ts=all.filter(t=>t.stage!=='done'),dn=all.filter(t=>t.stage==='done').sort((a,b)=>(b.completedAt||0)-(a.completedAt||0));
  if(!ts.length)return `<div class="msg">${dn.length?'Everything here is done.':S.tasks.size?'Nothing matches these filters.':'No chores yet. Add the first one above.'}</div>`+doneBox(dn,'Done');
  const byCat=S.grp==='cat';let groups;
  if(byCat){const m=new Map();for(const t of ts){const p=proj(t.projectId),k=p?p.id:'';if(!m.has(k))m.set(k,{name:p?catName(p):'No category',c:'var(--line)',items:[]});m.get(k).items.push(t)}groups=[...m.values()]}
  else{const td=today(),m=new Map();
    const key=S.sort==='priority'?t=>{if(overdue(t))return['Overdue','var(--red)'];const l=lvl(t);return[PR[l],'var(--line)']}
      :t=>!t.due?['No date','var(--line)']:t.due<td?['Overdue','var(--red)']:t.due===td?['Today','var(--ink)']:t.due===addDays(td,1)?['Tomorrow','var(--mut)']:t.due<=addDays(td,7)?['Next 7 days','var(--mut)']:['Later','var(--line)'];
    for(const t of ts){const [n,c]=key(t);if(!m.has(n))m.set(n,{name:n,c,items:[]});m.get(n).items.push(t)}groups=[...m.values()];if(S.sort==='priority'&&!S.rev)groups.sort((a,b)=>(b.name==='Overdue')-(a.name==='Overdue'))}
  return groups.filter(g=>g.items.length).map(g=>`<section class="grp"><h2><i style="--c:${esc(g.c)}"></i>${esc(g.name)} <span>${g.items.length}</span></h2><div class="rcard">${g.items.map(t=>rowHTML(t,!byCat)).join('')}</div></section>`).join('')+doneBox(dn,'Done')}
function todayHTML(){const td=today(),all=current(),open=all.filter(t=>t.stage!=='done');
  const isFocus=t=>overdue(t)||t.due===td||lvl(t)>=3;
  const focus=open.filter(isFocus).sort((a,b)=>(overdue(b)-overdue(a))||(b.due===td)-(a.due===td)||cmp(a,b));
  const rest=open.filter(t=>!isFocus(t));
  const soon=rest.filter(t=>t.due>td&&t.due<=addDays(td,3)).sort(cmp);
  const later=rest.filter(t=>!t.due||t.due>addDays(td,3)).sort(cmp);
  const doneT=all.filter(t=>t.stage==='done'&&!t.missed&&t.completedAt&&ymd(new Date(t.completedAt))===td);
  const nt=tidyItems().length;
  const sec=(cls,title,items,empty,id)=>`<section class="tsec ${cls}" id="${id}"><h2>${title} <span>${items.length}</span></h2>${items.length?`<div class="rcard">${items.map(t=>rowHTML(t,true,id==='t-today')).join('')}</div>`:`<div class="meta">${empty}</div>`}</section>`;
  const wk=Date.now()-7*864e5,cnt={};for(const t of S.tasks.values())if(!t.priv&&!t.missed&&t.stage==='done'&&(t.completedAt||0)>=wk){const sb=Object.values(t.slotsBy||{}),stp=stepsOf(t).map(x=>x.by).filter(Boolean),by=stp.length?stp:sb.length?sb:(t.completedBy&&t.completedBy.length)?t.completedBy:whoL(t);by.forEach(p=>cnt[p]=(cnt[p]||0)+1)}
  const max=Math.max(1,...Object.values(cnt));
  const tally=peopleL().map(p=>`<div><span>${esc(p.name)}</span><i style="--c:${esc(p.color)};width:${Math.max(4,Math.round((cnt[p.id]||0)/max*100))}%"></i><em>${cnt[p.id]||0}</em></div>`).join('');
  const dayStr=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
  const digest=`<section class="tsec digest-sec" id="t-today">
    <div class="dig-top"><div><h2>Today</h2><span class="meta">${esc(dayStr)}</span></div>${nt?`<button type="button" class="chip-f sm tidyb" data-tidy>🧹 Tidy up · ${nt}</button>`:''}</div>
    ${focus.length?`<div class="rcard digest-card">${focus.map(t=>rowHTML(t,true,true)).join('')}</div>`:`<div class="rcard digest-empty">Nothing overdue, due today, or marked important. Nice.</div>`}
  </section>`;
  const hasRest=soon.length||later.length;
  const divider=hasRest?`<div class="sec-div"><span>Coming up &amp; later</span></div>`:'';
  return `${digest}${divider}
  ${soon.length?sec('','Coming up',soon,'','t-soon'):''}
  ${later.length?sec('','Later',later,'','t-later'):''}
  ${doneT.length?'':'<div id="t-done"></div>'}${doneBox(doneT.sort((a,b)=>(b.completedAt||0)-(a.completedAt||0)),'Done today')}
  ${S.pmode!=='mixed'&&S.scope==='mine'?'':`<section class="tsec"><h2>Done in the last 7 days</h2><div class="rcard"><div class="tal">${tally}</div></div></section>`}`}
function weekHTML(byDay,td){const s=pd(S.sel);s.setDate(s.getDate()-s.getDay());let out='';
  for(let i=0;i<7;i++){const d=new Date(s);d.setDate(s.getDate()+i);const k=ymd(d);const items=(byDay[k]||[]).sort(cmp);
    out+=`<div class="wday ${k===td?'tod':''} ${k===S.sel?'sel':''}" data-drop="date:${k}" data-day="${k}"><div class="wh"><b>${d.toLocaleDateString(undefined,{weekday:'short'})}</b> <span class="dn">${d.getDate()}</span></div>${items.map(t=>chipHTML(t).replace('class="ch','class="ch wk')).join('')||'<span class="we">—</span>'}</div>`}
  return `<div class="week">${out}</div>`}
function calHTML(){
  const first=pd(S.month),start=new Date(first);start.setDate(1-first.getDay());
  const td=today(),ts=visible();const byDay={};const un=[];
  for(const t of ts){if(!t.due){if(t.stage!=='done')un.push(t);continue}const d=overdue(t)?td:t.due;(byDay[d]=byDay[d]||[]).push(t)}
  let cells='';for(const w of['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])cells+=`<div class="wd">${w}</div>`;
  for(let i=0;i<42;i++){const d=new Date(start);d.setDate(start.getDate()+i);const k=ymd(d);const items=(byDay[k]||[]).sort(cmp);
    cells+=`<div class="day ${d.getMonth()!==first.getMonth()?'oth':''} ${k===td?'tod':''} ${k===S.sel?'sel':''}" data-drop="date:${k}" data-day="${k}"><span class="dn">${d.getDate()}</span>${items.slice(0,3).map(chipHTML).join('')}${items.length>3?`<span class="more">+${items.length-3}</span>`:''}</div>`}
  const sel=(byDay[S.sel]||[]).sort(cmp),wk=S.cal==='week';
  const ws=pd(S.sel);ws.setDate(ws.getDate()-ws.getDay());const we=new Date(ws);we.setDate(ws.getDate()+6);
  const title=wk?`${ws.toLocaleDateString(undefined,{month:'short',day:'numeric'})} – ${we.toLocaleDateString(undefined,{month:ws.getMonth()===we.getMonth()?undefined:'short',day:'numeric'})}`:first.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  return `<div class="calh"><div class="seg calm"><button type="button" data-cal="month" class="${wk?'':'on'}">Month</button><button type="button" data-cal="week" class="${wk?'on':''}">Week</button></div><h2>${esc(title)}</h2><button class="nb" data-mon="-1" aria-label="Previous month">‹</button><button class="nb" data-mon="0">Today</button><button class="nb" data-mon="1" aria-label="Next month">›</button></div>
  ${wk?weekHTML(byDay,td):`<div class="cal">${cells}</div>`}
  ${wk?'':`<div class="agenda"><h3>${esc(dueLabel({due:S.sel}))}</h3>${sel.length?`<div class="rcard">${sel.map(t=>rowHTML(t,true).replace('class="row','data-drag="'+esc(t.id)+'" class="row')).join('')}</div>`:'<div class="meta">Nothing due. Tap a day, then add a chore above to schedule it there.</div>'}</div>`}
  <details class="fold tray-fold" data-drop="date:"><summary>Unscheduled <span>${un.length?`${un.length} · drag onto a day`:'None'}</span></summary><div class="tw">${un.sort(cmp).map(chipHTML).join('')||'<span class="meta">Every open chore has a date.</span>'}</div></details>`}
// Shared chores (Either or Both) get both people's colours.
const mixOf=t=>{if(t.priv||!(isEither(t)||whoL(t).length>1))return null;const c=(isEither(t)?peopleL():whoL(t).map(person).filter(Boolean)).map(p=>p.color);return c.length>1?c:null};
function chipHTML(t){const m=mixOf(t);return `<div class="ch ${m?'mix':''} ${overdue(t)?'od':''} ${t.stage==='done'?'dn2':''}" style="--c:${esc(m?m[0]:pcol(t))}${m?';--c2:'+esc(m[1]):''}" data-drag="${esc(t.id)}" data-open="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</div>`}
const GRIP='<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="2" cy="2" r="1.6"/><circle cx="8" cy="2" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="2" cy="14" r="1.6"/><circle cx="8" cy="14" r="1.6"/></svg>';
function nestHTML(t){const st=stepsOf(t);if(!st.length)return'';const nx=nextStep(t);
  return `<ul class="nest">${st.map(x=>{const wait=t.inOrder&&!x.done&&x.id!==nx?.id,w=person(x.who);return `<li class="${x.done?'sdone':''} ${wait?'wait':''}"><button type="button" data-cs="${esc(t.id)}" data-sid="${esc(x.id)}" aria-pressed="${!!x.done}" aria-label="${x.done?'Mark not done':'Check off'} ${esc(x.title)}" ${wait?'disabled':''}>${x.done?'✓':''}</button><span>${esc(x.title)}${w?` <em>${esc(w.name)}</em>`:''}</span></li>`}).join('')}</ul>`}
// Drag one chore onto another to make it (and any steps it has) steps of that chore.
function nestInto(id,targetId){const c=S.tasks.get(id),t=S.tasks.get(targetId);if(!c||!t||id===targetId||!S.db)return;
  if(c.repeat)return toast('Repeating chores keep their own schedule, so they can’t be nested');
  if(!!c.priv!==!!t.priv)return toast('Home and Personal chores can’t be nested together');
  if(t.stage==='done')return toast('That chore is already done');
  const one=whoL(c).length===1?whoL(c)[0]:'',before=stepsOf(t);
  const add=stepsOf(c).length?stepsOf(c):[{id:uid(),title:c.title,who:one,done:c.stage==='done',by:c.stage==='done'?S.me:''}];
  setSteps(t,[...before,...add]);
  const {id:_,priv,...rest}=c,path=pathOf('tasks',c);S.tasks.delete(id);render();chain(id,()=>S.db.doc(path).delete());
  toast('Added to '+t.title,()=>{S.tasks.set(id,c);chain(id,()=>S.db.doc(path).set(rest));setSteps(S.tasks.get(targetId),before)})}
function boardHTML(){const ts=current();
  return `<div class="board">${STAGES.map(([k,n])=>{const items=ts.filter(t=>(t.stage||'todo')===k).sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
    return `<section class="col" data-drop="stage:${k}"><h3>${n} <span>${items.length}</span></h3><div class="cards">${items.map(t=>{const l=lvl(t);return `<div class="card" data-card data-id="${esc(t.id)}" data-open="${esc(t.id)}"><span class="grip" data-drag="${esc(t.id)}" aria-label="Drag to move">${GRIP}</span><div class="rt"><div class="tt">${esc(t.title)}</div><div class="meta">${metaHTML(t,true)}</div>${nestHTML(t)}${l>2?`<span class="pri p${l}">${PR[l]}</span>`:''}</div></div>`}).join('')}</div></section>`}).join('')}</div>`}
function setupHTML(){return `<section class="sh" style="margin:20px auto;border:1px solid var(--line);border-radius:18px;animation:none"><h2>Set up your household</h2><p class="meta" style="font-size:15px">Add the people who share chores. You can change names and colors later in Settings.</p>
  <div class="f"><span>Person 1</span><input id="su1" placeholder="Name"></div><div class="f"><span>Person 2</span><input id="su2" placeholder="Name"></div>
  <div class="f"><span>Categories to start with</span><input id="su3" value="General, House, Groceries, Yard, Errands"></div>
  <button class="pill" style="background:var(--ink);color:var(--bg);border-color:var(--ink)" id="suGo">Start</button></section>`}

/* ---------- sheets ---------- */
const ov=$('#ov'),sh=$('#sh');let sheetId=null,flushSheet=null;
function closeSheet(){if(flushSheet){const f=flushSheet;flushSheet=null;f()}ov.hidden=true;sheetId=null;sh.innerHTML=''}
// Reminder links look like #task=<id>&slot=<time>&do=done|snooze (the last part only from Android/desktop buttons).
let pending=null;
function readLink(){if(!location.hash.startsWith('#task='))return;const q=new URLSearchParams(location.hash.slice(1));pending={id:q.get('task'),slot:q.get('slot')||'',act:q.get('do')||''};history.replaceState(null,'','#today')}
function openLink(){const p=pending;if(!p||!S.tasks.has(p.id)||!S.me)return;pending=null;
  if(p.act==='done')return doneFrom(p);if(p.act==='snooze')return snoozeFrom(p);
  const t=S.tasks.get(p.id);sheetId=p.id;
  const big='class="pill" style="min-height:56px;width:100%;margin-bottom:8px;font-size:17px';
  sh.innerHTML=`<h2><span>${esc(t.title)}</span><button class="x" data-close aria-label="Close">×</button></h2>${p.slot?`<p class="meta" style="font-size:15px">${esc(slName(p.slot))}</p>`:''}
  <button type="button" ${big};background:var(--ink);color:var(--bg);border-color:var(--ink)" id="aDone">✓ Done</button>
  ${t.time?`<button type="button" ${big}" id="aSnz">Snooze 1 hour</button>`:''}<button type="button" ${big}" id="aOpen">Open chore</button>`;ov.hidden=false;
  sh.querySelector('#aDone').addEventListener('click',()=>{closeSheet();doneFrom(p)});
  sh.querySelector('#aSnz')?.addEventListener('click',()=>{closeSheet();snoozeFrom(p)});
  sh.querySelector('#aOpen').addEventListener('click',()=>openTask(p.id))}
function doneFrom(p){const t=S.tasks.get(p.id);if(!t)return;const sl=slots(t);
  if(t.stage==='done')return toast('Already done · '+t.title);
  if(nextStep(t))return checkStep(t,nextStep(t).id);
  if(sl.length>1){const s=t.slotsDone||[],w=sl.includes(p.slot)?p.slot:sl.find(x=>!s.includes(x));if(!w||s.includes(w))return toast('Already done · '+t.title);
    const arr=[...s,w],by=slotsBy(t,arr);if(allDone(t,arr,t.doneBy||[]))complete(t,{slotsDone:arr,slotsBy:by});else{save(t.id,{slotsDone:arr,slotsBy:by});toast(slName(w)+' done · '+t.title,()=>save(t.id,{slotsDone:s,slotsBy:t.slotsBy||{}}))}}
  else if(each(t)&&whoL(t).includes(S.me)){const s=t.doneBy||[];if(s.includes(S.me))return toast('You already checked this off');const arr=[...s,S.me];
    if(allDone(t,t.slotsDone||[],arr))complete(t,{doneBy:arr});else{save(t.id,{doneBy:arr});toast('Done for you · waiting on the rest',()=>save(t.id,{doneBy:s}))}}
  else complete(t)}
function snoozeFrom(p){const t=S.tasks.get(p.id);if(!t||t.stage==='done')return;save(t.id,{snooze:{until:Date.now()+36e5,slot:p.slot}});toast('Snoozed 1 hour · '+t.title)}
ov.addEventListener('click',e=>{if(e.target===ov)closeSheet()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ov.hidden)closeSheet()});
function opts(list,sel,blank){return (blank?`<option value="">${blank}</option>`:'')+list.map(([v,n])=>`<option value="${esc(v)}" ${v===sel?'selected':''}>${esc(n)}</option>`).join('')}
function pickHTML(pid,items,sel){return `<div class="seg pk" id="${pid}">${items.map(([v,n,c])=>`<button type="button" data-pv="${esc(v)}" style="--c:${esc(c)}" class="${v===sel?'on':''}" aria-pressed="${v===sel}"><i></i>${esc(n)}</button>`).join('')}</div>`}
function unnestStep(t,sid){const st=stepsOf(t),x=st.find(s=>s.id===sid);if(!x||!S.db)return;
  const nid=uid(),nt={id:nid,title:x.title,notes:'',projectId:t.projectId||'',...(t.priv?{priv:true}:{}),...asg(t.priv?[]:(x.who?[x.who]:[])),createdBy:S.me||t.createdBy||'',stage:x.done?'done':'todo',due:t.due||'',time:'',repeat:'',votes:S.me?{[S.me]:2}:{},sortOrder:Date.now(),createdAt:Date.now(),completedAt:x.done?Date.now():null,...(x.done&&x.by?{completedBy:[x.by]}:{})};
  create(nt);setSteps(t,st.filter(s=>s.id!==sid));
  toast('Moved “'+x.title+'” out as its own chore',()=>{const cur=S.tasks.get(t.id),path=pathOf('tasks',nt);S.tasks.delete(nid);chain(nid,()=>S.db.doc(path).delete());if(cur)setSteps(cur,st)})}
function openTask(id){const t=S.tasks.get(id);if(!t)return;sheetId=id;
  const ppl=peopleL(true).filter(p=>!p.archived||whoL(t).includes(p.id));const r=t.repeat||'';const preset=REP.some(x=>x[0]===r&&x[0]!=='custom');
  let cn=1,cu='w',cd=[];if(r.startsWith('every:')){const s=r.split(':');cn=+s[1]||1;cu=s[2]||'w'}else if(r.startsWith('days:'))cd=r.slice(5).split(',').filter(Boolean).map(Number);
  const tm=t.time||'';const exact=isClock(tm);const [t1,t2]=exact?tm.split(','):[];
  const projs=[...S.projects.values()].filter(p=>!!p.priv===!!t.priv&&(!p.archived||p.id===t.projectId)).sort(byName);
  const stCount=stepsOf(t).length;
  const sumWhen=c=>{const bits=[];if(c.due)bits.push(dueLabel(c));else if(c.time)bits.push(fmtTime(c.time));if(c.repeat)bits.push('↻ '+repLabel(c.repeat));return bits.length?bits.join(' · '):'No date'};
  const sumWho=c=>{if(c.priv)return'🔒 Personal';const k=whoKey(c);if(k==='either')return'Either';if(k==='both')return'Both';return person(k)?.name||'Either'};
  const sumCat=c=>{const p=proj(c.projectId);return p?catName(p):'None'};
  const sumStat=c=>{const st=STAGES.find(x=>x[0]===(c.stage||'todo'))?.[1]||'To do';const p=PR[lvl(c)]||'Normal';const w=c.stage==='blocked'&&c.waiting?' ('+c.waiting+')':'';return st+w+(p!=='Normal'?' · '+p:'')};
  const sumSteps=c=>{const s=stepsOf(c);return s.length?`${s.filter(x=>x.done).length}/${s.length} done`:'None'};
  sh.innerHTML=`<div class="thdr ${t.stage==='done'?'done':''}" id="fHdr"><button type="button" class="chk" id="fChk" aria-label="${t.stage==='done'?'Mark not done':'Mark done'}"></button><input id="fTitle" value="${esc(t.title)}" aria-label="Chore title"><button class="x" data-close aria-label="Close">×</button></div>
  <textarea class="tnote" id="fNotes" rows="1" placeholder="Add a note…" aria-label="Notes">${esc(t.notes||'')}</textarea>
  <div class="tcard">
    <details class="trow"><summary><b>When</b><span id="sWhen" class="${!t.due&&!t.repeat?'dim':overdue(t)?'od':''}">${esc(sumWhen(t))}</span></summary><div class="trow-b">
      <div class="f"><span>Due date</span><div class="seg" id="fDueQ">${datePresets().map(([v,n])=>`<button type="button" data-due="${v}" class="${(t.due||'')===v?'on':''}">${n}</button>`).join('')}</div><input type="date" id="fDue" value="${esc(t.due||'')}" aria-label="Or pick a specific date"></div>
      <div class="f"><span>Time</span><div class="seg" id="fTm">${[['','Any time'],['morning','Morning'],['afternoon','Afternoon'],['evening','Evening'],['night','Night'],['exact','Exact time']].map(([k,n])=>`<button type="button" data-tm="${k}" class="${(k==='exact'?exact:k===''?!tm:!exact&&tm.split(',').includes(k))?'on':''}">${n}</button>`).join('')}</div>
        <div id="fTimes" ${exact?'':'hidden'} style="margin-top:6px;display:grid;gap:4px"><input type="time" id="fTime" value="${esc(t1||'')}" aria-label="Exact time"><div class="meta">Second time (optional)</div><input type="time" id="fTime2" value="${esc(t2||'')}" aria-label="Second time"></div>
        <div id="fRemF" style="margin-top:8px" ${tm?'':'hidden'}><div class="meta" style="margin-bottom:4px">Reminder</div><div class="seg" id="fRem">${REM.map(([m,n])=>`<button type="button" data-rm="${m}" class="${remOf(t)===m?'on':''}">${n}</button>`).join('')}</div>
          <div class="meta" style="margin:8px 0 4px">Alert if not checked off after</div><div class="seg" id="fNag">${[[0,'Off'],[30,'30 min'],[60,'1 hr'],[120,'2 hr']].map(([m,n])=>`<button type="button" data-ng="${m}" class="${(t.nag||0)===m?'on':''}">${n}</button>`).join('')}</div></div></div>
      <div class="f"><span>Repeats</span><select id="fRep">${opts(REP,preset?r:'custom')}</select>
        <div class="cus" id="fCus" ${!r||preset?'hidden':''}>
          <div class="cl">Every <input type="number" id="fN" min="1" max="99" value="${cn}" aria-label="Interval"> <select id="fU" aria-label="Unit">${opts([['d','days'],['w','weeks'],['m','months']],cu)}</select></div>
          <div class="cl">or on these days</div><div class="seg" id="fDays">${DN.map((d,i)=>`<button type="button" data-dw="${i}" class="${cd.includes(i)?'on':''}">${d}</button>`).join('')}</div>
          <div class="meta">Picking days overrides the interval.</div></div></div>
    </div></details>
    <details class="trow"><summary><b>Who</b><span id="sWho">${esc(sumWho(t))}</span></summary><div class="trow-b">
      ${myEmail()?`<div class="f"><span>Space</span><div class="seg" id="fWhere"><button type="button" data-wh="home" class="${t.priv?'':'on'}">Home</button><button type="button" data-wh="mine" class="${t.priv?'on':''}">🔒 Personal</button></div></div>`:''}
      <div class="f" ${t.priv?'hidden':''}><span>Assigned to</span><div class="seg pk" id="fWho">${[...ppl.map(p=>[p.id,p.name,p.color]),['either','Either','#9a958a'],...(peopleL().length>1?[['both','Both','#64748b']]:[])].map(([v,n,c])=>{const on=v===whoKey(t);return `<button type="button" data-pv="${esc(v)}" style="--c:${esc(c)}" class="${on?'on':''}" aria-pressed="${on}"><i></i>${esc(n)}</button>`}).join('')}</div><div class="meta" style="margin-top:4px" id="fWhoH">${whoHint(t)}</div></div>
    </div></details>
    <details class="trow"><summary><b>Category</b><span id="sCat" class="${proj(t.projectId)?'':'dim'}">${esc(sumCat(t))}</span></summary><div class="trow-b">
      <div class="f">${pickHTML('fProj',[...projs.map(p=>[p.id,catName(p),p.color]),['','No category','#9a958a']],proj(t.projectId)?t.projectId:'')}<button type="button" class="nb" data-newcat="task:${esc(id)}" style="justify-self:start;border-style:dashed">+ New category</button></div>
    </div></details>
    <details class="trow" ${t.stage==='blocked'?'open':''}><summary><b>Status</b><span id="sStat">${esc(sumStat(t))}</span></summary><div class="trow-b">
      <div class="f"><span>Stage</span><div class="seg" id="fStage">${STAGES.map(([k,n])=>`<button type="button" data-st="${k}" style="--c:${STC[k]}" class="${(t.stage||'todo')===k?'on':''}">${n}</button>`).join('')}</div></div>
      <label class="f" id="fWaitF" ${t.stage==='blocked'?'':'hidden'}><span>Waiting on</span><input id="fWait" value="${esc(t.waiting||'')}" placeholder="e.g. landlord, a part, payday"></label>
      <div class="f"><span>${t.priv?'Priority':'Priority votes'}</span>${(t.priv?ppl.filter(p=>p.id===S.me):ppl).map(p=>`<div class="vote"><b>${esc(p.name)}</b><div class="seg">${[1,2,3,4].map(n=>`<button type="button" data-vote="${esc(p.id)}:${n}" style="--c:${PRC[n]}" class="${(t.votes||{})[p.id]===n?'on':''}">${PR[n]}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="avg" id="fAvg"></div>
    </div></details>
    <details class="trow" ${stCount?'open':''}><summary><b>Steps</b><span id="sSteps" class="${stCount?'':'dim'}">${esc(sumSteps(t))}</span></summary><div class="trow-b">
      <div class="f"><div id="fSteps"></div></div>
    </div></details>
  </div>
  <div class="tfoot"><span class="meta">Added by ${esc(person(t.createdBy)?.name||'someone')}</span><div style="display:flex;gap:6px;align-items:center">${t.due?`<button type="button" class="pill" id="fCal">Calendar</button>`:''}<button class="del" id="fDel">Delete</button></div></div>`;
  avgLine(t);ov.hidden=false;
  const bind=(sel,ev,fn)=>sh.querySelector(sel).addEventListener(ev,fn);
  const setSum=(sel,v,cls)=>{const el=sh.querySelector(sel);if(!el)return;el.textContent=v;if(cls!==undefined)el.className=cls};
  const syncWhen=()=>{const c=S.tasks.get(id);if(c)setSum('#sWhen',sumWhen(c),!c.due&&!c.repeat?'dim':overdue(c)?'od':'')};
  const syncStat=()=>{const c=S.tasks.get(id);if(!c)return;setSum('#sStat',sumStat(c));sh.querySelector('#fHdr').classList.toggle('done',c.stage==='done');sh.querySelector('#fChk').setAttribute('aria-label',c.stage==='done'?'Mark not done':'Mark done');sh.querySelectorAll('#fStage button').forEach(x=>x.classList.toggle('on',x.dataset.st===(c.stage||'todo')))};
  const notesEl=sh.querySelector('#fNotes');
  const fitNotes=()=>{notesEl.style.height='auto';notesEl.style.height=Math.max(38,notesEl.scrollHeight)+'px'};
  fitNotes();
  bind('#fChk','click',()=>{const cur=S.tasks.get(id);if(!cur)return;if(cur.stage!=='done'){if(needMe())return;complete(cur)}else setStage(cur,'todo');drawSteps();syncStat();syncWhen()});
  const box=sh.querySelector('#fSteps');
  const drawSteps=()=>{const c=S.tasks.get(id);if(!c)return;const st=stepsOf(c),nx=nextStep(c);setSum('#sSteps',sumSteps(c),st.length?'':'dim');
    box.innerHTML=(st.length>1?`<div class="seg" style="margin-bottom:6px"><button type="button" data-ord="" class="${c.inOrder?'':'on'}">Any order</button><button type="button" data-ord="1" class="${c.inOrder?'on':''}">In order</button></div>`:'')+
     st.map((x,i)=>{const wait=c.inOrder&&!x.done&&x.id!==nx?.id;return `<div class="stp ${x.done?'sdone':''} ${wait?'wait':''}" data-sid="${esc(x.id)}"><button type="button" class="stk" data-sk aria-label="${x.done?'Mark not done':'Check off'} ${esc(x.title)}" aria-pressed="${!!x.done}" ${wait?'disabled':''}>${x.done?'✓':''}</button><input type="text" data-stt value="${esc(x.title)}" aria-label="Step">${c.priv?'':`<select data-stw aria-label="Who">${opts(peopleL().map(p=>[p.id,p.name]),x.who||'','Either')}</select>`}<button type="button" data-up aria-label="Move up" ${i?'':'disabled'}>↑</button><button type="button" data-unnest title="Make standalone chore" aria-label="Make standalone chore">↗</button><button type="button" data-rm-step aria-label="Remove step">×</button></div>`}).join('')+
     `<div class="stp add-step"><input type="text" id="stNew" placeholder="Add a step…" aria-label="New step"><button type="button" id="stAdd">Add</button></div>`};
  const addStep=()=>{const i=box.querySelector('#stNew'),v=i.value.trim();if(!v)return;const c=S.tasks.get(id);setSteps(c,[...stepsOf(c),{id:uid(),title:v,who:'',done:false}]);drawSteps();syncStat();box.querySelector('#stNew').focus()};
  box.addEventListener('click',e=>{const c=S.tasks.get(id),o=e.target.closest('[data-ord]');if(o){save(id,{inOrder:!!o.dataset.ord});return drawSteps()}
    if(e.target.closest('#stAdd'))return addStep();const sid=e.target.closest('[data-sid]')?.dataset.sid;if(!sid)return;const st=stepsOf(c),i=st.findIndex(x=>x.id===sid);
    if(e.target.closest('[data-sk]')){if(needMe())return;checkStep(c,sid)}
    else if(e.target.closest('[data-up]')&&i>0){const a=[...st];[a[i-1],a[i]]=[a[i],a[i-1]];save(id,{steps:a})}
    else if(e.target.closest('[data-unnest]'))unnestStep(c,sid);
    else if(e.target.closest('[data-rm-step]'))setSteps(c,st.filter(x=>x.id!==sid));
    else return;drawSteps();syncStat()});
  box.addEventListener('change',e=>{const sid=e.target.closest('[data-sid]')?.dataset.sid;if(!sid)return;const c=S.tasks.get(id);
    const patch=e.target.matches('[data-stw]')?{who:e.target.value}:e.target.value.trim()?{title:e.target.value.trim()}:null;if(patch)save(id,{steps:stepsOf(c).map(x=>x.id===sid?{...x,...patch}:x)})});
  box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='stNew'){e.preventDefault();addStep()}});
  drawSteps();
  sh.querySelector('#fWhere')?.addEventListener('click',e=>{const b=e.target.closest('[data-wh]');if(b&&(b.dataset.wh==='mine')!==!!S.tasks.get(id).priv)moveTask(id)});
  const onPick=(sel,fn)=>bind(sel,'click',e=>{const b=e.target.closest('button');if(!b)return;b.parentElement.querySelectorAll('button').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b)});fn(b)});
  const tmrs=new Map();
  const flushTxt=k=>{const it=tmrs.get(k);if(!it)return;clearTimeout(it.t);tmrs.delete(k);it.fn()};
  const txt=(k,el,req)=>{const old=tmrs.get(k);if(old)clearTimeout(old.t);
    const fn=()=>{const v=el.value.trim();if(req&&!v)return;if((S.tasks.get(id)?.[k]||'')!==v)save(id,{[k]:v});if(k==='waiting')syncStat()};
    tmrs.set(k,{t:setTimeout(()=>{tmrs.delete(k);fn()},500),fn})};
  flushSheet=()=>{for(const k of [...tmrs.keys()])flushTxt(k)};
  bind('#fTitle','input',e=>txt('title',e.target,true));bind('#fTitle','blur',()=>flushTxt('title'));
  bind('#fNotes','input',e=>{fitNotes();txt('notes',e.target)});bind('#fNotes','blur',()=>flushTxt('notes'));
  bind('#fWait','input',e=>txt('waiting',e.target));bind('#fWait','blur',()=>flushTxt('waiting'));
  onPick('#fWho',b=>{const v=b.dataset.pv;save(id,{...asg(v==='both'?allIds():v==='either'?[]:[v]),mode:v==='both'?'each':'',doneBy:[]});sh.querySelector('#fWhoH').textContent=whoHint(S.tasks.get(id));setSum('#sWho',sumWho(S.tasks.get(id)))});
  onPick('#fRem',b=>save(id,{remind:+b.dataset.rm,remSent:[]}));
  onPick('#fNag',b=>save(id,{nag:+b.dataset.ng}));
  onPick('#fProj',b=>{save(id,{projectId:b.dataset.pv});const c=S.tasks.get(id);setSum('#sCat',sumCat(c),proj(c.projectId)?'':'dim')});
  const showDue=v=>{sh.querySelector('#fDue').value=v;sh.querySelectorAll('#fDueQ button').forEach(x=>x.classList.toggle('on',x.dataset.due===v))};
  const setDue=v=>{save(id,{due:v,remSent:[]});showDue(v);syncWhen()};
  bind('#fDue','change',e=>setDue(e.target.value));
  bind('#fDueQ','click',e=>{const b=e.target.closest('[data-due]');if(b)setDue(b.dataset.due)});
  // A time needs a date, or its reminder can never fire.
  const needDue=()=>{if(!S.tasks.get(id).due){showDue(today());return{due:today()}}return{}};
  const ti=sh.querySelector('#fTime'),ti2=sh.querySelector('#fTime2'),tbox=sh.querySelector('#fTimes');
  bind('#fTm','click',e=>{const b=e.target.closest('[data-tm]');if(!b)return;const k=b.dataset.tm;const cur=S.tasks.get(id).time||'';let v;
    if(k==='exact'){tbox.hidden=false;ti.focus();v=clocks(ti.value,ti2.value)||cur}else if(!k){v=''}else{v=toggleSlot(/^\d/.test(cur)?'':cur,k)}
    if(k!=='exact')tbox.hidden=true;save(id,{time:v,slotsDone:[],remSent:[],...(v?needDue():{}),...(v&&typeof S.tasks.get(id).remind!=='number'?{remind:remDef()}:{})});sh.querySelector('#fRemF').hidden=!v&&k!=='exact';syncWhen();
    sh.querySelectorAll('#fTm button').forEach(x=>{const m=x.dataset.tm;x.classList.toggle('on',m==='exact'?k==='exact':m===''?!v:k!=='exact'&&v.split(',').includes(m))})});
  const saveTimes=()=>{const v=clocks(ti.value,ti2.value);if(v){save(id,{time:v,remSent:[],...needDue(),...(typeof S.tasks.get(id).remind!=='number'?{remind:remDef()}:{})});syncWhen()}};
  bind('#fTime','change',saveTimes);bind('#fTime2','change',saveTimes);
  const ser=()=>S.tasks.get(id).seriesId||id;
  const cus=sh.querySelector('#fCus');
  const writeCus=()=>{const ds=[...sh.querySelectorAll('#fDays button.on')].map(b=>b.dataset.dw);
    const n=Math.min(99,Math.max(1,parseInt(sh.querySelector('#fN').value,10)||1));
    save(id,{repeat:ds.length?'days:'+ds.join(','):`every:${n}:${sh.querySelector('#fU').value}`,seriesId:ser()});syncWhen()};
  bind('#fRep','change',e=>{const v=e.target.value;cus.hidden=v!=='custom';if(v==='custom')writeCus();else{save(id,{repeat:v,seriesId:ser()});syncWhen()}});
  bind('#fN','change',writeCus);bind('#fU','change',writeCus);
  bind('#fDays','click',e=>{const b=e.target.closest('button');if(!b)return;b.classList.toggle('on');writeCus()});
  bind('#fStage','click',e=>{const b=e.target.closest('[data-st]');if(!b)return;const cur=S.tasks.get(id);if(b.dataset.st==='done'&&cur.stage!=='done'){if(needMe())return;complete(cur)}else setStage(cur,b.dataset.st);sh.querySelector('#fWaitF').hidden=b.dataset.st!=='blocked';drawSteps();syncStat();syncWhen()});
  sh.querySelectorAll('[data-vote]').forEach(b=>b.addEventListener('click',()=>{const [pid,n]=b.dataset.vote.split(':');const cur=S.tasks.get(id);const votes={...(cur.votes||{}),[pid]:+n};save(id,{votes});
    b.parentElement.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));avgLine(S.tasks.get(id));syncStat()}));
  const fCal=sh.querySelector('#fCal');if(fCal)fCal.addEventListener('click',()=>exportICS(S.tasks.get(id)));
  bind('#fDel','click',e=>{const b=e.target;if(!b.classList.contains('arm')){b.classList.add('arm');b.textContent='Tap again to delete';setTimeout(()=>{b.classList.remove('arm');b.textContent='Delete'},3000);return}
    const old=S.tasks.get(id),path=pathOf('tasks',old);flushSheet=null;S.tasks.delete(id);closeSheet();render();chain(id,()=>S.db.doc(path).delete());
    toast('Chore deleted',()=>{const {id:_,priv,...rest}=old;S.tasks.set(id,old);render();chain(id,()=>S.db.doc(path).set(rest))})});
}
function exportICS(t){if(!t||!t.due)return;const d=t.due.replace(/-/g,'');const exact=/^\d\d?:\d\d$/.test(t.time||'');
  const [hh,mm]=exact?t.time.split(':').map(n=>n.padStart(2,'0')):['09','00'];
  const dt=exact?`DTSTART:${d}T${hh}${mm}00\nDURATION:PT30M`:`DTSTART;VALUE=DATE:${d}`;
  const escI=s=>String(s||'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/[,;]/g,m=>'\\'+m);
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Home Chores//EN','BEGIN:VEVENT',`UID:${t.id}@home-chores`,dt,`SUMMARY:${escI(t.title)}`,t.notes?`DESCRIPTION:${escI(t.notes)}`:'','BEGIN:VALARM','TRIGGER:-PT30M','ACTION:DISPLAY',`DESCRIPTION:${escI(t.title)}`,'END:VALARM','END:VEVENT','END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([ics],{type:'text/calendar'}));a.download=(slug(t.title)||'chore')+'.ics';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function avgLine(t){const v=Object.values(t.votes||{});const a=avg(t);$('#fAvg').textContent=v.length?`Average ${Math.round(a*10)/10} of ${v.length} vote${v.length>1?'s':''} → shows as ${PR[lvl(t)]}`:'No votes yet → Normal'}
// Chores that have drifted: no date, no category (when categories exist), or a week or more overdue.
const STALE=7;
function tidyItems(){const cats=projL().length>0,td=today(),old=addDays(td,-STALE),out=[];
  for(const t of S.tasks.values()){if(!inScope(t)||t.stage==='done'||t.missed)continue;const why=[];
    if(!t.due&&!t.repeat)why.push('nodate');else if(t.due&&t.due<=old&&!t.repeat)why.push('stale');
    if(cats&&!t.projectId)why.push('nocat');
    if(why.length)out.push({t,why})}
  return out.sort((a,b)=>(a.t.createdAt||0)-(b.t.createdAt||0))}
const WHY={nodate:'No date',stale:'Overdue a week or more',nocat:'No category'};
function openTidy(){const keep=sh.scrollTop,items=tidyItems(),pre=datePresets().slice(1),cats=projL();sheetId=null;
  sh.innerHTML=`<h2><span>Tidy up</span><button class="x" data-close aria-label="Close">×</button></h2>`+
  (items.length?`<p class="meta" style="font-size:15px">${items.length} chore${items.length>1?'s':''} to sort out. Each one drops off this list as soon as it’s fixed.</p>`+items.map(({t,why})=>{const id=esc(t.id);
    return `<div class="tidy"><div class="tt">${esc(t.title)}</div><div class="meta">${why.map(w=>`<span class="${w==='stale'?'od':''}">${WHY[w]}${w==='stale'?' · '+esc(dueLabel({due:t.due})):''}</span>`).join('')}</div>`+
    (why.includes('nodate')||why.includes('stale')?`<div class="seg">${pre.map(([v,n])=>`<button type="button" data-td="due:${id}:${v}">${n}</button>`).join('')}</div>`:'')+
    (why.includes('nocat')?`<div class="seg">${cats.map(p=>`<button type="button" class="cq cat" style="--c:${esc(p.color)}" data-td="cat:${id}:${esc(p.id)}">${esc(catName(p))}</button>`).join('')}</div>`:'')+
    `<div class="seg"><button type="button" data-td="done:${id}">✓ Done</button><button type="button" class="del" data-td="del:${id}">Delete</button></div></div>`}).join('')
  :'<div class="msg">All tidy. Everything has a date and a category.</div>');
  ov.hidden=false;sh.scrollTop=keep}
function tidyAct(a){const [k,id,...r]=a.split(':'),v=r.join(':'),t=S.tasks.get(id);if(!t)return;
  if(k==='due')save(id,{due:v,...(t.time&&typeof t.remind!=='number'?{remind:remDef()}:{})});
  else if(k==='cat')save(id,{projectId:v});
  else if(k==='done'){if(needMe())return;complete(t)}
  else if(k==='del'){const path=pathOf('tasks',t);S.tasks.delete(id);render();chain(id,()=>S.db.doc(path).delete());
    toast('Chore deleted',()=>{const {id:_,priv,...rest}=t;S.tasks.set(id,t);render();chain(id,()=>S.db.doc(path).set(rest));if(!ov.hidden&&!sheetId)openTidy()})}
  if(!ov.hidden&&!sheetId)openTidy()}
// "Put the bathroom and kitchen under Saturday clean": confirm, then nest them (same as dragging on the board).
let groupPlan=null;
function openGroup(c){const target=S.tasks.get(c.groupTarget)||null,ok=[],skip=[];
  const ref=target||S.tasks.get(c.groupMembers[0]);
  for(const id of c.groupMembers){const t=S.tasks.get(id);if(!t||t.id===target?.id)continue;
    if(t.repeat)skip.push([t,'repeats']);else if(!!t.priv!==!!ref?.priv)skip.push([t,'Home and Personal can’t mix']);else ok.push(t)}
  const name=target?target.title:(c.title||'').trim();
  groupPlan={target:target?.id||'',name,members:ok.map(t=>t.id),priv:!!ref?.priv};sheetId=null;
  sh.innerHTML=`<h2><span>Group chores</span><button class="x" data-close aria-label="Close">×</button></h2>`+
  (ok.length&&name?`<p style="font-size:15px;color:var(--mut);margin:6px 0 12px">Put these under ${target?'':'a new chore called '}<b>${esc(name)}</b>. They become its steps, and you can still check each one off.</p>
  ${ok.map(t=>`<div class="tidy"><div class="tt">${esc(t.title)}</div></div>`).join('')}
  ${skip.map(([t,w])=>`<div class="meta">Skipped ${esc(t.title)} (${w})</div>`).join('')}
  <div class="seg"><button type="button" class="on" data-grpgo>Do it</button><button type="button" data-close>Cancel</button></div>`
  :`<div class="msg">I couldn’t match that to chores that can be grouped. ${skip.length?'Repeating chores keep their own schedule, so they can’t be nested.':'Try saying the chores’ names as they appear in the app.'}</div>`);
  ov.hidden=false}
// "I did the dishes", "push the vet to Friday", "give the recycling to Sofia", "make the roof urgent".
let changePlan=null;
function changeFor(t,c){const ch={},say=[];
  if(c.markDone&&t.stage!=='done'){ch.done=true;say.push('Mark done')}
  if(/^\d{4}-\d\d-\d\d$/.test(c.due||'')&&c.due!==t.due){ch.due=c.due;say.push('Due '+dueLabel({due:c.due}))}
  if(c.setWho&&!t.priv){const ppl=peopleL(),p=ppl.find(x=>x.name===c.setWho);
    if(c.setWho==='Either'){ch.who={...asg([]),mode:''};say.push('Either')}
    else if(c.setWho==='Both'&&ppl.length>1){ch.who={...asg(allIds()),mode:'each'};say.push('Both')}
    else if(p){ch.who={...asg([p.id]),mode:''};say.push(p.name)}}
  if(c.priority>=1&&c.priority<=4&&S.me&&lvl(t)!==c.priority){ch.votes={...(t.votes||{}),[S.me]:c.priority};say.push(PR[c.priority])}
  const pj=c.category&&projL().find(p=>p.name===c.category&&!!p.priv===!!t.priv&&p.id!==t.projectId);
  if(pj){ch.projectId=pj.id;say.push(catName(pj))}
  return{ch,say}}
let lastChange=null;
function openChange(c){lastChange=c;const plan=[];
  for(const id of c.changeIds){const t=S.tasks.get(id);if(!t)continue;const {ch,say}=changeFor(t,c);if(say.length)plan.push({id,t,say})}
  changePlan=plan;sheetId=null;
  sh.innerHTML=`<h2><span>Update chores</span><button class="x" data-close aria-label="Close">×</button></h2>`+
  (plan.length?plan.map(({t,say})=>`<div class="tidy"><div class="tt">${esc(t.title)}</div><div class="meta"><span>→ ${say.map(esc).join(' · ')}</span></div></div>`).join('')+
  `<div class="seg"><button type="button" class="on" data-chgo>Do it</button><button type="button" data-close>Cancel</button></div>`
  :`<div class="msg">I couldn’t match that to a chore, or there was nothing to change. Try the chore’s name as it appears in the app.</div>`);
  ov.hidden=false}
function changeGo(){const plan=changePlan;if(!plan)return;changePlan=null;closeSheet();
  for(const {id,t} of plan){const cur=S.tasks.get(id);if(!cur)continue;const {ch}=changeFor(cur,lastChange);const {done,who,...rest}=ch;
    const patch={...rest,...(who||{}),...(who?{doneBy:[]}:{}),...(rest.due&&cur.time&&typeof cur.remind!=='number'?{remind:remDef()}:{})};
    if(Object.keys(patch).length)save(id,patch);if(done)complete(S.tasks.get(id))}
  toast('Updated '+plan.length+' chore'+(plan.length>1?'s':''))}
function groupGo(){const p=groupPlan;if(!p)return;let id=p.target;
  if(!id){id=uid();const first=S.tasks.get(p.members[0]),dues=p.members.map(m=>S.tasks.get(m)?.due).filter(Boolean).sort();
    create({id,title:p.name,notes:'',projectId:first?.projectId||'',...asg([]),...(p.priv?{priv:true}:{}),createdBy:S.me,stage:'todo',due:dues[0]||'',time:'',repeat:'',votes:{[S.me]:2},sortOrder:Date.now(),createdAt:Date.now(),completedAt:null})}
  p.members.forEach(m=>nestInto(m,id));groupPlan=null;closeSheet();toast('Grouped under “'+p.name+'”')}
function openMe(){sheetId=null;sh.innerHTML=`<h2><span>Who’s using this device?</span><button class="x" data-close aria-label="Close">×</button></h2><p class="meta" style="font-size:15px">This decides what “Mine” shows and whose vote a new chore gets. It’s remembered on this device only.</p><div class="seg">${peopleL().map(p=>`<button data-me="${esc(p.id)}" class="${S.me===p.id?'on':''}">${esc(p.name)}</button>`).join('')||'<span class="meta">Add people in Settings first.</span>'}</div>`;ov.hidden=false}
const swBank=(k,id,cur)=>`<div class="swb" data-swb="${k}:${esc(id)}" hidden>${PAL.map(c=>`<button type="button" data-swp="${k}:${esc(id)}:${c}" style="--c:${c}" class="${c.toLowerCase()===String(cur||'').toLowerCase()?'on':''}" aria-label="Color ${c}"></button>`).join('')}<label class="swc" title="Custom color">+<input type="color" value="${esc(cur)}" data-${k}="${esc(id)}" aria-label="Custom color"></label></div>`;
function ghIssueUrl(kind,text,who,ctx){
  const tag=kind==='bug'?'Bug':kind==='confusing'?'UX':'Idea';
  const title=`[${tag}] `+text.split('\n')[0].slice(0,72);
  const body=`${text}\n\n---\n- From: ${who||'Household'}\n- Context: ${ctx}`;
  return 'https://github.com/lilchoochievert1/Chores-App/issues/new?'+new URLSearchParams({title,body}).toString()}
async function captureShot(){
  try{
    const w=Math.max(320,innerWidth),h=Math.max(320,innerHeight),sy=scrollY||0;
    let css='';
    for(const sheet of document.styleSheets){try{for(const r of sheet.cssRules)css+=r.cssText+'\n'}catch(e){}}
    const clone=document.body.cloneNode(true);
    clone.querySelectorAll('script,#ov,#toast,#gate,#addScrim').forEach(el=>el.remove());
    // Inline or strip non-data-URI images so SVG foreignObject never taints the canvas
    clone.querySelectorAll('img').forEach(img=>{
      const s=img.getAttribute('src')||'';
      if(s&&!s.startsWith('data:')){
        const orig=[...document.images].find(x=>x.getAttribute('src')===s&&x.complete&&x.naturalWidth);
        if(orig){try{const ic=document.createElement('canvas');ic.width=orig.naturalWidth;ic.height=orig.naturalHeight;ic.getContext('2d').drawImage(orig,0,0);img.setAttribute('src',ic.toDataURL('image/png'));return}catch(e){}}
        img.remove();
      }
    });
    const bg=getComputedStyle(document.body).backgroundColor||'#fff';
    const xhtml=new XMLSerializer().serializeToString(clone);
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;overflow:hidden;background:${bg}"><style>${css.replace(/<\/style>/gi,'')}</style><div style="transform:translateY(${-sy}px)">${xhtml}</div></div></foreignObject></svg>`;
    const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});
    const maxW=480,sc=Math.min(1,maxW/w),cw=Math.round(w*sc),ch=Math.round(h*sc);
    const cv=document.createElement('canvas');cv.width=cw;cv.height=ch;
    const ctx2=cv.getContext('2d');ctx2.fillStyle=bg;ctx2.fillRect(0,0,cw,ch);ctx2.drawImage(img,0,0,cw,ch);
    const out=cv.toDataURL('image/jpeg',0.65);
    return out.length<=190000?out:cv.toDataURL('image/jpeg',0.45);
  }catch(e){return ''}
}
function openFeedback(){sheetId=null;
  const shotP=captureShot();
  const plat=/iPhone|iPad/.test(navigator.userAgent)?'iOS':/Android/.test(navigator.userAgent)?'Android':/Macintosh/.test(navigator.userAgent)?'Mac':'Web';
  const ctx=`${view()} · ${S.pmode==='mixed'?'mixed':S.scope} · ${innerWidth}×${innerHeight} · ${plat}`;
  const who=person(S.me)?.name||'';
  let kind='idea',shot='';
  sh.innerHTML=`<h2><span>Feedback</span><button class="x" data-close aria-label="Close">×</button></h2>
  <div class="f"><span>What kind?</span><div class="seg" id="fbKind"><button type="button" data-fk="idea" class="on" aria-pressed="true">Idea</button><button type="button" data-fk="bug" aria-pressed="false">Bug</button><button type="button" data-fk="confusing" aria-pressed="false">Confusing</button></div></div>
  <label class="f"><span>Note</span><textarea id="fbTxt" placeholder="What felt clunky, broken, or missing?"></textarea></label>
  <div class="meta" style="margin:-6px 0 10px">Includes: ${esc(ctx)}${who?' · '+esc(who):''}</div>
  <div class="fb-shot-row" id="fbShotRow" hidden><label class="fb-shot-chk"><input type="checkbox" id="fbIncShot" checked><span>Include screenshot</span></label><img id="fbShotImg" class="fb-thumb" alt="Captured screen preview"></div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px"><button type="button" class="pill" id="fbSend" style="background:var(--ink);color:var(--bg);border-color:var(--ink)">Send feedback</button><a class="meta" id="fbGh" target="_blank" rel="noopener" style="text-decoration:underline;cursor:pointer">or open GitHub issue ↗</a></div>
  ${window.__fb?.app?`<details class="fold" id="fbBox"><summary>Submitted feedback <span id="fbCnt">Loading…</span></summary><div class="fold-b" id="fbList"><div class="meta" style="padding-bottom:8px">Loading…</div></div></details>`:''}`;
  ov.hidden=false;
  const txt=sh.querySelector('#fbTxt'),send=sh.querySelector('#fbSend'),gh=sh.querySelector('#fbGh');
  const shotRow=sh.querySelector('#fbShotRow'),incShot=sh.querySelector('#fbIncShot'),shotImg=sh.querySelector('#fbShotImg');
  shotP.then(data=>{if(!data||!sh.contains(shotRow))return;shot=data;shotImg.src=data;shotRow.hidden=false});
  incShot?.addEventListener('change',()=>{shotImg.classList.toggle('off',!incShot.checked)});
  const showZoom=src=>{if(!src)return;const z=document.createElement('div');z.className='fb-zoom';z.innerHTML=`<img src="${src}" alt="Feedback screenshot"><button type="button" class="x" aria-label="Close">×</button>`;z.addEventListener('click',()=>z.remove());document.body.appendChild(z)};
  shotImg?.addEventListener('click',()=>showZoom(shot));
  const syncGh=()=>{gh.href=ghIssueUrl(kind,txt.value.trim()||'Feedback from Home chores',who,ctx)};
  syncGh();txt.addEventListener('input',syncGh);
  sh.querySelector('#fbKind').addEventListener('click',e=>{const b=e.target.closest('[data-fk]');if(!b)return;kind=b.dataset.fk;
    sh.querySelectorAll('#fbKind button').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b)});syncGh()});
  const loadList=()=>{const list=sh.querySelector('#fbList'),cnt=sh.querySelector('#fbCnt');if(!list||!window.__fb?.app)return;
    window.__fb.app({op:'listFeedback'}).then(({items=[]})=>{
      const open=items.filter(x=>x.status!=='done').length;
      cnt.textContent=items.length?`${open} open · ${items.length} total`:'None yet';
      list.innerHTML=items.length?items.map(x=>{const dn=x.status==='done',dt=x.createdAt?new Date(x.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
        return `<div class="fb-item ${dn?'done':''}" data-fid="${esc(x.id)}"><div class="fb-top"><span class="fb-tag ${esc(x.kind)}">${esc(x.kind||'idea')}</span><span>${esc(x.who||'Someone')}${dt?' · '+esc(dt):''}</span>${x.context?`<span>· ${esc(x.context)}</span>`:''}</div><div class="fb-msg">${esc(x.text)}</div>${x.screenshot?`<img class="fb-thumb fb-item-shot" src="${esc(x.screenshot)}" alt="Attached screenshot">`:''}<div class="fb-act"><button type="button" data-fres="${dn?0:1}">${dn?'Reopen':'Mark done'}</button><a href="${esc(ghIssueUrl(x.kind,x.text,x.who,x.context||''))}" target="_blank" rel="noopener">GitHub issue ↗</a></div></div>`}).join('')
      :'<div class="meta" style="padding-bottom:8px">No feedback submitted yet.</div>';
    }).catch(()=>{cnt.textContent='Unavailable';list.innerHTML='<div class="meta" style="padding-bottom:8px">Deploy functions to store feedback in-app, or use the GitHub issue link above.</div>'})};
  sh.querySelector('#fbList')?.addEventListener('click',async e=>{
    const im=e.target.closest('.fb-item-shot');if(im){showZoom(im.src);return}
    const b=e.target.closest('[data-fres]');if(!b)return;
    const id=b.closest('[data-fid]')?.dataset.fid;if(!id)return;b.disabled=true;
    try{await window.__fb.app({op:'resolveFeedback',id,done:b.dataset.fres==='1'});loadList()}
    catch(err){b.disabled=false;toast(err?.message||'Couldn’t update')}});
  send.addEventListener('click',async()=>{const v=txt.value.trim();if(!v){txt.focus();return toast('Write a quick note first')}
    if(!window.__fb?.app){window.open(ghIssueUrl(kind,v,who,ctx),'_blank','noopener');closeSheet();return}
    send.disabled=true;send.textContent='Sending…';
    const screenshot=incShot?.checked?shot:'';
    try{await window.__fb.app({op:'sendFeedback',kind,text:v,who,context:ctx,...(screenshot?{screenshot}:{})});txt.value='';syncGh();toast('Feedback saved — thanks!');loadList();const box=sh.querySelector('#fbBox');if(box)box.open=true}
    catch(err){toast('Couldn’t save in-app — tap “open GitHub issue” instead')}
    send.disabled=false;send.textContent='Send feedback'});
  loadList();setTimeout(()=>txt.focus(),50)}
const setOpen=new Set(['dev']);
function openSettings(){sheetId=null;
  const ps=window.__fb?.pushState?.();
  const pTxt=ps?(!ps.supported?'Not supported in this browser':ps.perm==='denied'?'Blocked in browser settings':ps.enabled?'Enabled on this device':ps.perm==='granted'&&!ps.hasVapid?'Allowed locally (add vapidKey for background push)':'Off'):'';
  const showMac=!!(window.__fb?.voice&&/Macintosh/i.test(navigator.userAgent)&&!navigator.maxTouchPoints);
  const showAnd=!!(window.__fb?.voice&&/Android/i.test(navigator.userAgent));
  sh.innerHTML=`<h2><span>Settings</span><button class="x" data-close aria-label="Close">×</button></h2>
  <details class="fold" data-sec="dev" ${setOpen.has('dev')?'open':''}><summary>This device <span>${esc(person(S.me)?.name||'Setup')}</span></summary><div class="fold-b">
    <div class="f"><span>Default reminder for timed chores</span><div class="seg" id="remS">${REM.map(([m,n])=>`<button type="button" data-rd="${m}" class="${remDef()===m?'on':''}">${n}</button>`).join('')}</div><div class="meta" style="margin-top:4px">Used when you give a chore a time. Change it per chore in the chore itself.</div></div>
    ${myEmail()?`<div class="f"><span>Personal to-dos</span><div class="seg">${[['separate','Separate space'],['mixed','Mixed in']].map(([k,n])=>`<button type="button" data-pm="${k}" class="${S.pmode===k?'on':''}" aria-pressed="${S.pmode===k}">${n}</button>`).join('')}</div><div class="meta" style="margin-top:4px">Only your Google account can see personal items. Separate space adds a Household | Personal switch; Mixed in shows both in one list, marked 🔒.</div></div>`:''}
    ${person(S.me)?`<div class="f"><span>My daily summary (${esc(person(S.me).name)})</span><div class="srow"><input type="time" id="dgT" value="${person(S.me).digest==='off'?'':esc(person(S.me).digest||'08:30')}" aria-label="Daily summary time"><button type="button" id="dgOff">${person(S.me).digest==='off'?'Off':'Turn off'}</button></div><div class="meta" style="margin-top:4px">What’s due today and overdue, sent at this time (Pacific).</div></div>`:''}
    ${window.__fb?`<div class="f"><span>Notifications</span><div class="srow"><span class="meta" style="flex:1;font-size:15px">${pTxt}</span>${ps.supported&&ps.perm==='granted'?`<button type="button" id="fbTest">Send test</button>`:''}${ps.supported&&ps.perm!=='denied'?`<button type="button" id="fbPush">${ps.enabled?'Disable':'Enable'}</button>`:''}</div><div class="meta" id="pushWho" style="margin-top:4px">Checking who gets notifications…</div></div>`:''}
  </div></details>
  <details class="fold" data-sec="hh" ${setOpen.has('hh')?'open':''}><summary>Household <span>${peopleL().length} people · ${projL().length} categories</span></summary><div class="fold-b">
    ${window.__fb?.voice?`<label class="f"><span>About our household (for voice)</span><textarea id="hhNote" placeholder="Pets, who takes meds, nicknames for rooms…" disabled></textarea><div class="meta">Sent to Claude with each voice chore so it can pick the right category. Shared by both of you.</div></label>`:''}
    <div class="f"><span>People</span>${peopleL(true).map(p=>`<div class="srow"><button type="button" class="sw" style="--c:${esc(p.color)}" data-swo="pc:${esc(p.id)}" aria-label="Color"></button><input type="text" value="${esc(p.name)}" data-pn="${esc(p.id)}" aria-label="Name"><button type="button" data-arch="people:${esc(p.id)}">${p.archived?'Restore':'Archive'}</button><button type="button" class="del" data-del="people:${esc(p.id)}">Delete</button></div>${swBank('pc',p.id,p.color)}`).join('')}
    <div class="srow"><input type="text" id="newP" placeholder="Add a person"><button id="addP">Add</button></div></div>
    <div class="f"><span>Categories</span>${projL(true).map(p=>`<div class="srow"><button type="button" class="sw" style="--c:${esc(p.color)}" data-swo="jc:${esc(p.id)}" aria-label="Color"></button><input type="text" value="${esc(p.name)}" data-jn="${esc(p.id)}" aria-label="Name"><button type="button" data-editcat="${esc(p.id)}" aria-label="Edit icon and color">${esc(emo(p)||'Icon')}</button><button type="button" data-arch="projects:${esc(p.id)}">${p.archived?'Restore':'Archive'}</button><button type="button" class="del" data-del="projects:${esc(p.id)}">Delete</button></div>${swBank('jc',p.id,p.color)}`).join('')}
    <div class="srow"><input type="text" id="newJ" placeholder="Add a category, e.g. Joni meds"><button id="addJ">Add</button></div></div>
    <p class="meta">Archived people and categories are hidden from filters and new chores but keep their history. Delete removes an item permanently.</p>
  </div></details>
  ${window.__fb?`<details class="fold" data-sec="acct" ${setOpen.has('acct')?'open':''}><summary>Devices & backup <span>${esc(window.__fb.email()||'')}</span></summary><div class="fold-b">
    ${showMac?`<div class="f"><span>Mac menu bar (this Mac)</span><div class="srow"><button type="button" id="macBtn">Connect</button></div><div class="meta" style="margin-top:4px">Needs the Home Chores menu bar app on this Mac (see mac-menubar/ in the project).</div></div>`:''}
    ${showAnd?`<div class="f"><span>Home screen widget (this phone)</span><div class="srow"><a class="pill" href="widget/chores-widget.apk?v=7" download>1. Install</a><button type="button" id="wgBtn">2. Connect</button></div><div class="meta" style="margin-top:4px">Your Today page, with check-offs, including your personal chores. Already connected? Just tap Install to update.</div></div>`:''}
    <div class="f"><span>Account & Backup</span><div class="srow"><span class="meta" style="flex:1;font-size:15px">Signed in as ${esc(window.__fb.email()||'')}</span><button type="button" id="fbOut">Sign out</button></div>
    <div class="srow"><span class="meta" style="flex:1;font-size:15px">Export a backup (.json)</span><button type="button" id="fbExp">Export</button></div>
    <label class="srow" style="cursor:pointer"><span class="meta" style="flex:1;font-size:15px">Import a Home chores export (.json)</span><span class="pill" style="min-height:44px;display:inline-flex;align-items:center">Choose file<input type="file" id="fbImp" accept=".json,application/json" hidden></span></label></div>
  </div></details>`:''}
  <div class="srow" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)"><span class="meta" style="flex:1;font-size:15px">Spot a bug or have an idea?</span><button type="button" class="pill" id="openFb">Send feedback</button></div>`;ov.hidden=false;
  sh.querySelector('#openFb')?.addEventListener('click',openFeedback);
  sh.querySelectorAll('details[data-sec]').forEach(d=>d.addEventListener('toggle',()=>{d.open?setOpen.add(d.dataset.sec):setOpen.delete(d.dataset.sec)}));
  const fo=sh.querySelector('#fbOut');if(fo)fo.addEventListener('click',()=>window.__fb.signOut());
  const fe=sh.querySelector('#fbExp');if(fe)fe.addEventListener('click',exportJSON);
  const fp=sh.querySelector('#fbPush');if(fp)fp.addEventListener('click',async()=>{try{if(window.__fb.pushState().enabled){await window.__fb.disablePush();toast('Notifications disabled')}else{const r=await window.__fb.enablePush(S.me);toast(r.hasVapid?'Notifications enabled':'Allowed! Add vapidKey in firebase-config.js for background push')}openSettings()}catch(e){toast(e&&e.message||e)}});
  sh.querySelector('#remS').addEventListener('click',e=>{const b=e.target.closest('[data-rd]');if(!b)return;LS.set('remDef',+b.dataset.rd);sh.querySelectorAll('#remS button').forEach(x=>x.classList.toggle('on',x===b))});
  const hn=sh.querySelector('#hhNote');if(hn){window.__fb.voice({op:'getNote'}).then(r=>{hn.value=r.note;hn.disabled=false}).catch(()=>{hn.placeholder='Couldn’t load the note.'});
    hn.addEventListener('change',()=>window.__fb.voice({op:'setNote',note:hn.value}).then(()=>toast('Saved')).catch(()=>toast('Couldn’t save the note')))}
  const setDg=v=>{upd('people/'+S.me,{digest:v},S.people,S.me);toast(v==='off'?'Daily summary off':'Summary set for '+fmtTime(v))};
  sh.querySelector('#dgT')?.addEventListener('change',e=>{if(e.target.value){setDg(e.target.value);sh.querySelector('#dgOff').textContent='Turn off'}});
  sh.querySelector('#dgOff')?.addEventListener('click',e=>{setDg('off');e.target.textContent='Off';sh.querySelector('#dgT').value=''});
  // Two taps: Android only opens another app straight from a tap, so fetch the key first and then offer the link.
  sh.querySelector('#macBtn')?.addEventListener('click',async e=>{const b=e.target;b.disabled=true;b.textContent='Preparing…';
    try{const {key}=await window.__fb.voice({op:'widgetKey',personId:S.me,device:'mac'});const a=document.createElement('a');a.className='pill';a.textContent='Tap to finish';a.href='chorestoday://setup?key='+encodeURIComponent(key);b.replaceWith(a)}
    catch(err){b.disabled=false;b.textContent='Connect';toast(err&&err.message||'Couldn’t connect')}});
  sh.querySelector('#wgBtn')?.addEventListener('click',async e=>{const b=e.target;b.disabled=true;b.textContent='Preparing…';
    try{const {key}=await window.__fb.voice({op:'widgetKey',personId:S.me});const a=document.createElement('a');a.className='pill';a.textContent='3. Tap to finish';
      a.href=`intent://setup?key=${encodeURIComponent(key)}#Intent;scheme=chorewidget;package=com.homechores.widget;end`;b.replaceWith(a)}
    catch(err){b.disabled=false;b.textContent='2. Connect';toast(err&&err.message||'Couldn’t connect the widget')}});
  const ft=sh.querySelector('#fbTest');if(ft)ft.addEventListener('click',()=>window.__fb.testPush().then(r=>toast(r.ok?'Sent. It should arrive in a few seconds.':r.reason==='not-registered'?'This phone isn’t registered for reminders. Tap Disable, then Enable.':'The server couldn’t reach this phone ('+r.reason+'). Tap Disable, then Enable.')).catch(e=>toast(e&&e.message||e)));
  const pw=sh.querySelector('#pushWho');if(pw)window.__fb.pushCheck().then(r=>{const by={};r.devices.forEach(x=>{(by[x.who||'nobody']=by[x.who||'nobody']||[]).push(x)});
    const names=Object.keys(by).map(k=>k==='nobody'?by[k].length+' phone'+(by[k].length>1?'s':'')+' with no name picked (only get chores nobody is assigned to)':k+(by[k].length>1?' ×'+by[k].length:'')).join(', ');
    pw.textContent=(r.mine?(r.mineWho?'This phone is registered as '+r.mineWho+'. ':'This phone is registered but with NO name, so it only gets chores nobody is assigned to. '):'This phone is NOT registered, so it gets no reminders. ')+'Registered: '+(names||'no phones')+'.'}).catch(()=>{pw.textContent=''});
  const fi=sh.querySelector('#fbImp');if(fi)fi.addEventListener('change',async()=>{const f=fi.files&&fi.files[0];if(!f)return;try{const n=await window.__fb.importData(JSON.parse(await f.text()));toast('Imported '+n+' items');closeSheet()}catch(e){toast('Import failed: '+(e&&e.message||e))}})}
async function exportJSON(){const pack=(m,priv)=>Object.fromEntries([...m.entries()].filter(([,v])=>priv===undefined||!!v.priv===priv).map(([id,v])=>{const d={...v};delete d.id;delete d.priv;return[id,d]}));
  const snapObj=s=>Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));
  let tasks=pack(S.tasks,false),myTasks=pack(S.tasks,true);
  if(!allDoneLoaded&&S.db&&typeof S.db.collection('tasks').get==='function'){
    try{const [pub,prv]=await Promise.all([S.db.collection('tasks').get(),myEmail()?S.db.collection(`private/${myEmail()}/tasks`).get().catch(()=>null):null]);
      tasks=snapObj(pub);if(prv)myTasks=snapObj(prv)}catch(_){}}
  const data={app:'home-chores',exportedAt:new Date().toISOString(),people:pack(S.people),projects:pack(S.projects,false),tasks,myProjects:pack(S.projects,true),myTasks};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=`chores-backup-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Backup exported')}
function openNewCat(from,editId){if(!S.db)return;const ed=editId&&S.projects.get(editId);let col=ed?ed.color:PAL[S.projects.size%PAL.length],em=ed?emo(ed):'';
  sheetId=null;sh.innerHTML=`<h2><span>${ed?'Edit category':'New category'}</span><button class="x" data-close aria-label="Close">×</button></h2>
  <label class="f"><span>Name</span><input id="ncName" placeholder="e.g. Joni meds, Bills, Car" value="${ed?esc(ed.name):''}"></label>
  <div class="f"><span>Icon</span><div class="emo" id="ncEmo">${EMOJIS.map(x=>`<button type="button" data-e="${x}" class="${x===em?'on':''}">${x}</button>`).join('')}</div>
    <input id="ncOwn" placeholder="…or type any emoji" maxlength="8" value="${em&&!EMOJIS.includes(em)?esc(em):''}" style="margin-top:6px"></div>
  <div class="f"><span>Color</span><div class="seg pk" id="ncCol">${PAL.map(c=>`<button type="button" data-c="${c}" style="--c:${c}" class="${c===col?'on':''}" aria-label="Color ${c}"><i></i></button>`).join('')}</div></div>
  <button type="button" class="pill" id="ncGo" style="background:var(--ink);color:var(--bg);border-color:var(--ink)">${ed?'Save':'Add category'}</button>`;ov.hidden=false;
  const nm=sh.querySelector('#ncName'),own=sh.querySelector('#ncOwn');if(!ed)setTimeout(()=>nm.focus(),50);
  sh.querySelector('#ncEmo').addEventListener('click',e=>{const b=e.target.closest('[data-e]');if(!b)return;em=b.classList.contains('on')?'':b.dataset.e;own.value='';sh.querySelectorAll('#ncEmo button').forEach(x=>x.classList.toggle('on',x===b&&!!em))});
  own.addEventListener('input',()=>{em=own.value.trim();sh.querySelectorAll('#ncEmo button').forEach(x=>x.classList.remove('on'))});
  sh.querySelector('#ncCol').addEventListener('click',e=>{const b=e.target.closest('[data-c]');if(!b)return;col=b.dataset.c;sh.querySelectorAll('#ncCol button').forEach(x=>x.classList.toggle('on',x===b))});
  const go=()=>{const n=nm.value.trim();if(!n)return toast('Give it a name');
    if(projL(true).some(p=>p.id!==editId&&p.name.toLowerCase()===n.toLowerCase()))return toast('That category already exists');
    if(ed){upd(pathOf('projects',ed),{name:n,color:col,emoji:em},S.projects,editId);openSettings();return}
    const priv=from&&from.startsWith('task:')?!!S.tasks.get(from.slice(5))?.priv:from==='draft'?draftPriv():from==='settings'||!from||from==='filter'?S.scope==='mine'&&S.pmode!=='mixed':false;
    const pid=addProject(n,S.projects.size,col,em,priv);toast('Added '+n);
    if(from==='draft'){S.draft.projectId=pid;closeSheet()}else if(from&&from.startsWith('task:')){const tid=from.slice(5);save(tid,{projectId:pid});openTask(tid)}else closeSheet();render()};
  sh.querySelector('#ncGo').addEventListener('click',go);nm.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();go()}})}
function upd(path,patch,col,id){const m=col.get(id);if(m)col.set(id,{...m,...patch});render();chain(path,()=>S.db.doc(path).update(patch))}
sh.addEventListener('change',e=>{const d=e.target.dataset;if(!S.db)return;
  if(d.pc){upd('people/'+d.pc,{color:e.target.value},S.people,d.pc);openSettings()}
  if(d.pn&&e.target.value.trim())upd('people/'+d.pn,{name:e.target.value.trim()},S.people,d.pn);
  if(d.jc){upd(pathOf('projects',proj(d.jc)),{color:e.target.value},S.projects,d.jc);openSettings()}
  if(d.jn&&e.target.value.trim())upd(pathOf('projects',proj(d.jn)),{name:e.target.value.trim()},S.projects,d.jn);});
function addPerson(name,i){const id=uid();const p={name,color:PAL[i%PAL.length],order:i,archived:false};S.people.set(id,{id,...p});chain('people/'+id,()=>S.db.doc('people/'+id).set(p));return id}
function addProject(name,i,color,emoji,priv){const id=uid();const p={name,color:color||PAL[(i+3)%PAL.length],emoji:emoji??emo({name}),archived:false};const x={id,...p,...(priv?{priv:true}:{})};S.projects.set(id,x);const path=pathOf('projects',x);chain(path,()=>S.db.doc(path).set(p));return id}

/* ---------- clicks ---------- */
let suppress=false;
document.addEventListener('click',e=>{
  if(suppress){e.preventDefault();e.stopPropagation();return}
  const g=s=>e.target.closest(s);let el;
  if(g('[data-close]'))return closeSheet();
  if(g('[data-nosteps]')){S.draft.steps=null;renderQuick();return}
  if(g('[data-grpgo]'))return groupGo();
  if(g('[data-chgo]'))return changeGo();
  if((el=g('[data-td]')))return tidyAct(el.dataset.td);
  if(g('[data-tidy]'))return openTidy();
  if((el=g('[data-qpop]'))){const p=el.dataset.qpop;S.qPop=S.qPop===p?'':p;renderQuick();return}
  if((el=g('[data-qa]'))){const k=el.dataset.qa;let v=el.dataset.qv;if(k==='pr')v=+v;const d=S.draft;
    if(k==='priv'){d.priv=!d.priv;d.projectId=''}else if(k==='assignee'){d.assignee=v==='both'?allIds():v?[v]:[];d.mode=v==='both'?'each':'';S.qPop=''}else if(k==='remind'||k==='nag')d[k]=+v;else if(k==='projectId')d.projectId=v;else if(k==='pr')d.pr=v;else if(k==='time')d.time=!v||v===d.time&&/^\d/.test(v)?'':toggleSlot(/^\d/.test(d.time)?'':d.time,v);else{d[k]=(d[k]===v&&v!=='')?'':v;if(k==='due')S.qPop=''}renderQuick();return}
  if((el=g('[data-jump]'))){const id=el.dataset.jump;if(id==='t-done'){S.doneOpen=true;render()}const tg=document.getElementById(id);if(tg){tg.scrollIntoView({behavior:'smooth',block:'start'});if(id==='t-done'&&!S.tasks.size)toast('Nothing done yet today')}return}
  if((el=g('[data-lay]'))){S.layout=el.dataset.lay;LS.set('layout',S.layout);applyLayout();document.querySelectorAll('[data-lay]').forEach(x=>{x.classList.toggle('on',x===el);x.setAttribute('aria-pressed',x===el)});return}
  if(g('[data-fpo]')){S.fopen=S.fopen?'':'all';renderFilters();return}
  if((el=g('[data-clr]'))){const [t,...r]=el.dataset.clr.split(':');const v=r.join(':');
    if(t==='q'){S.q='';$('#q').value=''}else if(t==='who'){S.who.delete(v);LS.set('who2',[...S.who])}else if(t==='proj'){S.proj.delete(v);LS.set('proj',[...S.proj])}else{S[t]=false;if(t==='upcoming')LS.set('upcoming',false)}render();return}
  if(g('[data-qdrawer]')){S.drawer=!S.drawer;LS.set('drawer',S.drawer);renderQuick();return}
  if(g('label.cq')){try{$('#qDate').showPicker()}catch(_){}return}
  if((el=g('[data-slot]'))||(el=g('[data-by]'))){const isBy=!!el.dataset.by;if(!isBy&&needMe())return;const raw=el.dataset.by||el.dataset.slot,cut=raw.indexOf(':'),tid=raw.slice(0,cut),w=raw.slice(cut+1);const t=S.tasks.get(tid);if(!t)return;
    const key=isBy?'doneBy':'slotsDone';const s=new Set(t[key]||[]);s.has(w)?s.delete(w):s.add(w);const arr=[...s];
    const sd=isBy?(t.slotsDone||[]):arr,db=isBy?arr:(t.doneBy||[]);
    const sb=key==='slotsDone'?{slotsBy:slotsBy(t,arr)}:{};if(allDone(t,sd,db))complete(t,{[key]:arr,...sb});else save(tid,{[key]:arr,...sb});
    if(isBy&&s.has(w)&&!allDone(t,sd,db))toast((person(w)?.name||'Someone')+' is done · waiting on the rest');return}
  if((el=g('[data-snooze]'))){const t=S.tasks.get(el.dataset.snooze);if(!t)return;const prev=t.due||'';save(t.id,{due:addDays(today(),1)});toast('Moved to tomorrow',()=>save(t.id,{due:prev}));return}
  if((el=g('[data-toggle]'))){e.stopPropagation();if(needMe())return;const t=S.tasks.get(el.dataset.toggle);if(t){if(t.missed){save(t.id,{missed:false,completedBy:[S.me].filter(Boolean)});toast('Marked done · '+t.title);return}
    if(t.stage==='done'){setStage(t,'todo');return}
    if(nextStep(t)){checkStep(t,nextStep(t).id);return}
    const sl=slots(t),pp=whoL(t);
    if(sl.length>1){const s=(t.slotsDone||[]).filter(Boolean),nx=sl.find(x=>!s.includes(x));if(!nx){complete(t,{slotsDone:s,slotsBy:slotsBy(t,s)});return}const arr=[...s,nx],by=slotsBy(t,arr);
      if(allDone(t,arr,t.doneBy||[]))complete(t,{slotsDone:arr,slotsBy:by});else{save(t.id,{slotsDone:arr,slotsBy:by});toast(slName(nx)+' done · '+t.title,()=>save(t.id,{slotsDone:s,slotsBy:t.slotsBy||{}}))}}
    else if(each(t)&&S.me&&pp.includes(S.me)&&!(t.doneBy||[]).includes(S.me)){const s=t.doneBy||[],arr=[...s,S.me];
      if(allDone(t,t.slotsDone||[],arr))complete(t,{doneBy:arr});else{save(t.id,{doneBy:arr});toast('Done for you · waiting on the rest',()=>save(t.id,{doneBy:s}))}}
    else complete(t)}return}
  if((el=g('[data-me]'))){S.me=el.dataset.me;LS.set('me',S.me);window.__fb?.syncPushPerson?.(S.me);closeSheet();render();return}
  if((el=g('[data-who]'))){const k=el.dataset.who;if(!k)S.who.clear();else if(S.who.has(k))S.who.delete(k);else{S.who.add(k);if(k==='me'&&!S.me)openMe()}LS.set('who2',[...S.who]);render();return}
  if((el=g('[data-proj]'))){const k=el.dataset.proj;if(!k)S.proj.clear();else S.proj.has(k)?S.proj.delete(k):S.proj.add(k);LS.set('proj',[...S.proj]);render();return}
  if((el=g('[data-tog]'))){S[el.dataset.tog]=!S[el.dataset.tog];if(el.dataset.tog==='upcoming')LS.set('upcoming',S.upcoming);if(el.dataset.tog==='showDone'&&S.showDone)loadAllDone();render();return}
  if(g('[data-dir]')){S.rev=!S.rev;LS.set('rev',S.rev);render();return}
  if((el=g('[data-scope]'))){S.scope=el.dataset.scope;LS.set('scope',S.scope);S.draft=freshDraft();render();return}
  if((el=g('[data-pm]'))){S.pmode=el.dataset.pm;LS.set('pmode',S.pmode);S.draft=freshDraft();render();openSettings();return}
  if((el=g('[data-sort]'))){S.sort=el.dataset.sort;S.rev=false;LS.set('sort2',S.sort);LS.set('rev',false);render();return}
  if(g('[data-grp]')){S.grp=S.grp==='cat'?'sort':'cat';LS.set('grp2',S.grp);render();return}
  if((el=g('[data-newcat]'))){openNewCat(el.dataset.newcat);return}
  if((el=g('[data-editcat]'))){openNewCat('settings',el.dataset.editcat);return}
  if((el=g('[data-mon]'))){const n=+el.dataset.mon;if(!n){S.month=today().slice(0,8)+'01';S.sel=today()}else if(S.cal==='week'){S.sel=addDays(S.sel,7*n);S.month=S.sel.slice(0,8)+'01'}else{const d=pd(S.month);d.setMonth(d.getMonth()+n);S.month=ymd(d)}render();return}
  if((el=g('[data-swo]'))){const b=sh.querySelector('[data-swb="'+el.dataset.swo+'"]');if(b)b.hidden=!b.hidden;return}
  if((el=g('[data-swp]'))){const [k,id,c]=el.dataset.swp.split(':');if(k==='pc')upd('people/'+id,{color:c},S.people,id);else upd(pathOf('projects',proj(id)),{color:c},S.projects,id);openSettings();return}
  if((el=g('[data-arch]'))){const [col,id]=el.dataset.arch.split(':');const map=col==='people'?S.people:S.projects;const item=map.get(id);if(item){upd(pathOf(col,item),{archived:!item.archived},map,id);openSettings()}return}
  if((el=g('[data-del]'))){if(!el.classList.contains('arm')){el.classList.add('arm');el.textContent='Tap again';setTimeout(()=>{if(el.isConnected){el.classList.remove('arm');el.textContent='Delete'}},3000);return}
    const [col,id]=el.dataset.del.split(':');const path=pathOf(col,(col==='people'?S.people:S.projects).get(id)||{id});
    if(col==='people'){S.people.delete(id);if(S.me===id){S.me='';LS.set('me','')}if(S.who.delete(id))LS.set('who2',[...S.who]);toast('Person deleted')}
    else{S.projects.delete(id);if(S.proj.delete(id))LS.set('proj',[...S.proj]);toast('Category deleted')}
    chain(path,()=>S.db.doc(path).delete());render();openSettings();return}
  if(g('#addP')){const v=$('#newP').value.trim();if(v){addPerson(v,S.people.size);render();openSettings()}return}
  if(g('#addJ')){const v=$('#newJ').value.trim();if(v){addProject(v,S.projects.size);render();openSettings()}return}
  if(g('#suGo')){const names=[$('#su1').value,$('#su2').value].map(s=>s.trim()).filter(Boolean);if(!names.length)return toast('Add at least one name');
    const ids=names.map((n,i)=>addPerson(n,i));$('#su3').value.split(',').map(s=>s.trim()).filter(Boolean).forEach((n,i)=>addProject(n,i));
    render();openMe();return}
  if((el=g('[data-cs]'))){if(needMe())return;const t=S.tasks.get(el.dataset.cs);if(t)checkStep(t,el.dataset.sid);return}
  if((el=g('[data-open]'))){openTask(el.dataset.open);return}
  if((el=g('[data-cal]'))){S.cal=el.dataset.cal;LS.set('cal2',S.cal);if(S.cal==='month')S.month=S.sel.slice(0,8)+'01';render();return}
  if((el=g('[data-day]'))){S.sel=el.dataset.day;S.draft.due=el.dataset.day;S.qOpen=true;render();return}
});
$('#meBtn').addEventListener('click',openMe);
document.addEventListener('toggle',e=>{if(e.target.matches&&e.target.matches('[data-donebox]'))S.doneOpen=e.target.open},true);
$('#addIn').addEventListener('focus',()=>{if(!S.qOpen){S.qOpen=true;renderQuick()}});
$('#addIn').addEventListener('input',()=>$('#addSave')?.classList.toggle('empty',!$('#addIn').value.trim()));
function closeAdd(){if(S.qOpen){S.qOpen=false;renderQuick()}if(document.body.classList.contains('add-open')){document.body.classList.remove('add-open');$('#addIn').blur()}}
$('#addClose').addEventListener('click',closeAdd);
$('#addScrim').addEventListener('click',closeAdd);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&ov.hidden&&document.body.classList.contains('add-open'))closeAdd()});
document.addEventListener('pointerdown',e=>{if(e.target.closest('.top')||e.target.closest('#ov')||e.target.closest('.fab')||$('#addIn').value)return;closeAdd()});
$('#fab').addEventListener('click',()=>{document.body.classList.add('add-open');S.qOpen=true;renderQuick();setTimeout(()=>$('#addIn').focus(),30)});
$('#meBtn2').addEventListener('click',()=>openMe());$('#setBtn2').addEventListener('click',()=>{if(S.db)openSettings()});
$('#q').addEventListener('input',e=>{S.q=e.target.value.trim().toLowerCase();render()});
$('#setBtn').addEventListener('click',()=>{if(S.db)openSettings()});
window.addEventListener('hashchange',render);
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='open')location.hash=new URL(e.data.url).hash});

/* ---------- drag (mouse + touch) ---------- */
let drag=null;
document.addEventListener('pointerdown',e=>{const h=e.target.closest('[data-drag]');if(!h||e.button>0)return;
  drag={id:h.dataset.drag,src:h.closest('[data-card]')||h,x:e.clientX,y:e.clientY,on:false,gh:null,tgt:null}});
document.addEventListener('pointermove',e=>{if(!drag)return;
  if(!drag.on){if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;drag.on=true;
    const r=drag.src.getBoundingClientRect();const gh=drag.src.cloneNode(true);gh.classList.add('ghost');gh.style.width=Math.min(r.width,260)+'px';document.body.appendChild(gh);drag.gh=gh;drag.dx=e.clientX-r.left;drag.dy=e.clientY-r.top;drag.src.style.opacity='.35'}
  e.preventDefault();drag.gh.style.left=(e.clientX-Math.min(drag.dx,200))+'px';drag.gh.style.top=(e.clientY-drag.dy)+'px';
  const t=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-drop]')||null;
  if(t!==drag.tgt){drag.tgt?.classList.remove('drop-on');t?.classList.add('drop-on');drag.tgt=t}
  const c=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-card]');let cand=null;
  if(c&&c.dataset.id!==drag.id){const r=c.getBoundingClientRect(),y=(e.clientY-r.top)/r.height;if(y>.35&&y<.65)cand=c}
  if(cand!==drag.nestCand){clearTimeout(drag.nestTmr);drag.nestCand=cand;
    if(drag.nest&&drag.nest!==cand){drag.nest.classList.remove('nest-on');drag.nest=null}
    if(cand){const d=drag;d.nestTmr=setTimeout(()=>{if(drag===d&&d.nestCand===cand){d.nest=cand;cand.classList.add('nest-on')}},250)}}},{passive:false});
function endDrag(e,ok){if(!drag)return;const d=drag;drag=null;clearTimeout(d.nestTmr);if(!d.on)return;
  d.gh.remove();d.src.style.opacity='';d.tgt?.classList.remove('drop-on');d.nest?.classList.remove('nest-on');suppress=true;setTimeout(()=>suppress=false,0);
  if(!ok||!d.tgt)return;if(d.nest)return nestInto(d.id,d.nest.dataset.id);const t=S.tasks.get(d.id);if(!t)return;const [kind,val]=d.tgt.dataset.drop.split(':');
  if(kind==='date'){if((t.due||'')!==val){save(t.id,{due:val});if(val)toast('Moved to '+dueLabel({due:val}))}}
  else if(kind==='stage'){const cards=[...d.tgt.querySelectorAll('[data-card]')].filter(c=>c.dataset.id!==t.id);
    let before=cards.find(c=>{const r=c.getBoundingClientRect();return e.clientY<r.top+r.height/2});
    const ord=c=>S.tasks.get(c.dataset.id)?.sortOrder||0;const i=before?cards.indexOf(before):cards.length;
    const lo=i>0?ord(cards.at(i-1)):(before?ord(before)-1000:Date.now()),hi=before?ord(before):lo+2000;
    const so=i>0||before?(lo+hi)/2:Date.now();
    if((t.stage||'todo')!==val)setStage(t,val,{sortOrder:so});else save(t.id,{sortOrder:so})}}
document.addEventListener('pointerup',e=>endDrag(e,true));
document.addEventListener('pointercancel',e=>endDrag(e,false));

/* ---------- data ---------- */
window.addEventListener('chores:push',e=>{const d=e.detail||{};const t=d.notification?.title||d.data?.title||'Home chores';const b=d.notification?.body||d.data?.body||'';if(b)toast(t+': '+b)});
let lastDay=today();
function checkDay(){const td=today();if(td===lastDay)return;if(S.sel===lastDay){S.sel=td;S.month=td.slice(0,8)+'01'}lastDay=td;render()}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkDay()});
setInterval(checkDay,60000);
render();
let timer,allDoneLoaded=false;
const taskBags=new Map();
function rebuildTasks(priv){for(const [k,v] of S.tasks)if(!!v.priv===priv)S.tasks.delete(k);
  for(const {p,docs} of taskBags.values())if(p===priv)for(const d of docs)S.tasks.set(d.id,d)}
let loadAllDone=()=>{};
(async()=>{let db=null;try{db=await window.__dbP}catch(e){}
  if(!db){S.ok=null;render();return}
  S.db=db;timer=setTimeout(()=>{if(S.got<3){S.ok=null;render()}},15000);const seen=new Set();
  const sub=(name,map)=>db.collection(name).onSnapshot(snap=>{map.clear();for(const d of snap.docs)map.set(d.id,{id:d.id,...d.data()});
    if(!seen.has(name)){seen.add(name);S.got++}if(S.got>=3)clearTimeout(timer);render();if(sheetId&&!S.tasks.has(sheetId))closeSheet()},
    err=>{toast('Sync error: '+(err&&err.message||'reload the page'))});
  sub('people',S.people);
  // Household and personal items share one map; each listener replaces only its own half.
  const half=(path,map,priv,first)=>db.collection(path).onSnapshot(snap=>{for(const [k,v] of map)if(!!v.priv===priv)map.delete(k);
    for(const d of snap.docs)map.set(d.id,{id:d.id,...d.data(),...(priv?{priv:true}:{})});
    first?.();render();if(sheetId&&!S.tasks.has(sheetId))closeSheet()},
    err=>{toast(priv?'Personal to-dos aren’t set up yet (database rules)':'Sync error: '+(err&&err.message||'reload the page'))});
  const once=name=>()=>{if(!seen.has(name)){seen.add(name);S.got++}if(S.got>=3)clearTimeout(timer)};
  const watchBag=(bagKey,colRef,priv,first)=>colRef.onSnapshot(snap=>{
    taskBags.set(bagKey,{p:priv,docs:snap.docs.map(d=>({id:d.id,...d.data(),...(priv?{priv:true}:{})}))});
    rebuildTasks(priv);first?.();render();if(sheetId&&!S.tasks.has(sheetId))setTimeout(()=>{if(sheetId&&!S.tasks.has(sheetId))closeSheet()},150)},
    err=>{toast(priv?'Personal to-dos aren’t set up yet (database rules)':'Sync error: '+(err&&err.message||'reload the page'))});
  const subTasks=(path,priv,first)=>{const col=db.collection(path);
    if(typeof col.where!=='function'){allDoneLoaded=true;return half(path,S.tasks,priv,first)}
    const recent=Date.now()-14*864e5;
    watchBag(path+':open',col.where('stage','!=','done'),priv,first);
    watchBag(path+':done',col.where('completedAt','>=',recent),priv)};
  loadAllDone=()=>{if(allDoneLoaded)return;allDoneLoaded=true;
    const add=p=>watchBag(p+':all',db.collection(p).where('stage','==','done'),p.startsWith('private/'));
    add('tasks');if(myEmail())add(`private/${myEmail()}/tasks`)};
  half('projects',S.projects,false,once('projects'));subTasks('tasks',false,once('tasks'));
  if(myEmail()){half(`private/${myEmail()}/projects`,S.projects,true);subTasks(`private/${myEmail()}/tasks`,true)}})();
