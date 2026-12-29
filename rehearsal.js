// Shared rehearsal controls. All changes to the live turn go through checked RPCs.
let rhUser=null,rhManager=false,rhPeople=[],rhPlans=[],rhDraft={id:'',title:'',steps:[]};
let rhJoinedId=null,rhLatest=null,rhLastAlert='',rhChannel=null,rhTimer=null,rhRefreshing=false,rhBusy=false,rhSoundOn=false,rhAudio=null,rhDirty=false;
const rhById=id=>document.getElementById(id);
function rhVisible(id,visible){rhById(id).classList.toggle('rh-hidden',!visible);}
function rhMsg(text){rhById('rhMessage').textContent=text||'';rhById('rhFocusMessage').textContent=text||'';}
function rhNode(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function rhButton(text,fn){const b=rhNode('button',text,'secondary');b.type='button';b.addEventListener('click',fn);return b;}
function rhRenderSteps(){
 const root=rhById('rhSteps');root.replaceChildren();
 rhDraft.steps.forEach((step,index)=>{
  const card=rhNode('div',undefined,'rh-step'),head=rhNode('div',undefined,'rh-step-head');
  head.append(rhNode('strong','תור '+(index+1)));
  const actions=rhNode('div',undefined,'rh-actions');
  const up=rhButton('למעלה',()=>rhMove(index,-1)),down=rhButton('למטה',()=>rhMove(index,1));
  up.disabled=index===0;down.disabled=index===rhDraft.steps.length-1;
  actions.append(up,down,rhButton('הסרה',()=>{rhDraft.steps.splice(index,1);rhDirty=true;rhRenderSteps();}));
  head.append(actions);card.append(head);
  const modeLabel=rhNode('label','סוג התור'),mode=rhNode('select');
  for(const [v,t] of [['single','שחקן אחד'],['group','כמה שחקנים יחד']]){const o=rhNode('option',t);o.value=v;mode.append(o);}
  mode.value=step.actor_ids?'group':'single';
  mode.onchange=()=>{
   if(mode.value==='group'){step.actor_ids=step.actor_ids||[step.actor_id].filter(Boolean);for(const p of rhPeople){if(step.actor_ids.length>=2)break;if(!step.actor_ids.includes(p.id))step.actor_ids.push(p.id);}delete step.actor_id;}
   else{step.actor_id=step.actor_ids?.[0]||rhPeople[0]?.id;delete step.actor_ids;}
   rhDirty=true;rhRenderSteps();
  };
  card.append(modeLabel,mode);
  if(step.actor_ids){
   const group=rhNode('div',undefined,'rh-actions');
   rhPeople.forEach(p=>{const label=rhNode('label',undefined,'rh-check'),box=rhNode('input');box.type='checkbox';box.checked=step.actor_ids.includes(p.id);box.onchange=()=>{step.actor_ids=box.checked?[...step.actor_ids,p.id]:step.actor_ids.filter(id=>id!==p.id);rhDirty=true;};label.append(box,document.createTextNode(p.display_name));group.append(label);});
   card.append(group);
  }else{
   const label=rhNode('label','מי מדבר'),select=rhNode('select');
   rhPeople.forEach(p=>{const o=rhNode('option',p.display_name+(p.character_name?' · '+p.character_name:''));o.value=p.id;select.append(o);});
   select.value=step.actor_id;select.onchange=()=>{step.actor_id=select.value;rhDirty=true;};card.append(label,select);
  }
  const tl=rhNode('label','הטקסט בתור הזה'),area=rhNode('textarea');tl.htmlFor=area.id='rhText'+index;area.maxLength=20000;area.value=step.text||'';area.oninput=()=>{step.text=area.value;rhDirty=true;};
  card.append(tl,area);
  if(!step.actor_ids){
   const copy=rhButton('העתקת הטקסט הקיים של השחקן',()=>{
    const p=rhPeople.find(x=>x.id===step.actor_id);if(!p?.script_text){rhMsg('לשחקן הזה עדיין אין טקסט שמור.');return;}
    if(step.text&&!confirm('להחליף את הטקסט בתור הזה?'))return;step.text=p.script_text.slice(0,20000);area.value=step.text;rhDirty=true;
   });const ca=rhNode('div',undefined,'rh-actions');ca.append(copy);card.append(ca);
  }
  root.append(card);
 });
}
function rhMove(index,delta){const other=index+delta;if(other<0||other>=rhDraft.steps.length)return;[rhDraft.steps[index],rhDraft.steps[other]]=[rhDraft.steps[other],rhDraft.steps[index]];rhDirty=true;rhRenderSteps();}
function rhChoosePlan(id){
 const plan=rhPlans.find(p=>p.id===id);
 rhDraft=plan?{id:plan.id,title:plan.title,steps:plan.steps.map(s=>s.actor_ids?{actor_ids:[...s.actor_ids],text:s.text}:{actor_id:s.actor_id,text:s.text})}:{id:'',title:'',steps:[]};
 rhById('rhTitle').value=rhDraft.title;rhById('rhPlan').value=rhDraft.id;rhDirty=false;rhRenderSteps();
}
function rhRenderPlans(){
 const select=rhById('rhPlan');select.replaceChildren();
 const fresh=rhNode('option','חזרה חדשה');fresh.value='';select.append(fresh);
 rhPlans.forEach(p=>{const o=rhNode('option',p.title);o.value=p.id;select.append(o);});
 select.value=rhDraft.id;
}
async function rhLoadPlans(){
 const {data,error}=await supabaseClient.from('rehearsal_plans').select('id,title,steps,updated_at').order('updated_at',{ascending:false});
 if(error)throw new Error('לא ניתן לטעון חזרות שמורות.');
 rhPlans=data||[];rhRenderPlans();
}
async function rhSavePlan(){
 const title=rhById('rhTitle').value.trim();
 if(!title||!rhDraft.steps.length||rhDraft.steps.length>500||rhDraft.steps.some(s=>{const ids=s.actor_ids||[s.actor_id];return !ids.length||new Set(ids).size!==ids.length||ids.some(id=>!rhPeople.some(p=>p.id===id))||!s.text?.trim();}))throw new Error('יש להזין שם לחזרה וטקסט ושחקן בכל תור.');
 const payload={title,steps:rhDraft.steps.map(s=>s.actor_ids?{actor_ids:s.actor_ids,text:s.text.trim()}:{actor_id:s.actor_id,text:s.text.trim()}),updated_at:new Date().toISOString()};
 const query=rhDraft.id?supabaseClient.from('rehearsal_plans').update(payload).eq('id',rhDraft.id):supabaseClient.from('rehearsal_plans').insert(payload);
 const {data,error}=await query.select('id,title,steps,updated_at').single();
 if(error||!data)throw new Error('שמירת החזרה נכשלה. נסו שוב.');
 rhDraft.id=data.id;rhDraft.title=data.title;rhDirty=false;
 rhPlans=[data,...rhPlans.filter(p=>p.id!==data.id)];rhRenderPlans();return data.id;
}
async function rhAction(fn){
 if(rhBusy)return;rhBusy=true;
 ['rhSave','rhStart','rhDone','rhSkip','rhEnd'].forEach(id=>rhById(id).disabled=true);
 try{await fn();}catch(error){rhMsg(error.message||'הפעולה נכשלה. נסו שוב.');}
 finally{rhBusy=false;['rhSave','rhStart','rhDone','rhSkip','rhEnd'].forEach(id=>rhById(id).disabled=false);}
}
function rhVibrate(){
 if(typeof navigator.vibrate==='function'){try{navigator.vibrate([180,80,180]);}catch{}}
}
function rhBeep(){
 if(!rhSoundOn||!rhAudio)return;
 try{
  if(rhAudio.state==='suspended')rhAudio.resume().catch(()=>{});
  const osc=rhAudio.createOscillator(),gain=rhAudio.createGain(),t=rhAudio.currentTime;
  osc.type='sine';osc.frequency.value=660;gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.12,t+.025);gain.gain.exponentialRampToValueAtTime(.001,t+.24);
  osc.connect(gain);gain.connect(rhAudio.destination);osc.start(t);osc.stop(t+.25);
 }catch{}
}
function rhNotifyTurn(s){
 if(!s||s.status!=='active'||s.id!==rhJoinedId||!(s.current_actor_user_ids||[s.current_actor_user_id]).includes(rhUser?.id)||(s.completed_actor_user_ids||[]).includes(rhUser?.id)||document.visibilityState!=='visible')return;
 const key=s.id+':'+s.current_index;
 if(key===rhLastAlert)return;
 rhLastAlert=key;rhVibrate();rhBeep();
}
let rhCardViewKey='',rhFocusOpen=false,rhRefreshAgain=false;
function rhAnimateCard(target,key){
 if(key===rhCardViewKey)return;
 rhCardViewKey=key;
 for(const id of ['rhTurnCard','rhWaitDeck'])rhById(id).classList.remove('rh-arrive','rh-depart');
 if(!target)return;
 const el=rhById(target);void el.offsetWidth;el.classList.add('rh-arrive');
}
function rhRenderLive(){
 const s=rhLatest,active=s?.status==='active',joined=!!s&&s.id===rhJoinedId;
 const ids=s?.current_actor_user_ids||[s?.current_actor_user_id],done=s?.completed_actor_user_ids||[];
 const mine=joined&&active&&ids.includes(rhUser?.id)&&!done.includes(rhUser?.id);
 const myDone=joined&&active&&done.includes(rhUser?.id);
 rhById('rhBadge').textContent=active?'חזרה פעילה · '+s.title:joined?'החזרה הסתיימה':'אין חזרה פעילה';
 rhVisible('rhAvailable',!!active&&!joined);rhVisible('rhLive',joined);
 document.body.classList.toggle('rh-focus-open',joined);
 if(!joined){
  if(rhFocusOpen){rhFocusOpen=false;rhAnimateCard(null,'');if(active)rhById('rhJoin').focus();}
  return;
 }
 if(!rhFocusOpen){rhFocusOpen=true;requestAnimationFrame(()=>rhById('rhLive').focus());}
 rhById('rhFocusTitle').textContent=s.title||'שוט אחרון';
 const progress=ids.length>1?' · סיימו '+done.length+' מתוך '+ids.length:'';
 const status=active?(mine?'התור שלך'+progress:myDone?'סיימת את התור שלך'+progress:'התור של '+s.current_actor_name+progress):(s.status==='completed'?'החזרה הושלמה':'החזרה הסתיימה');
 rhById('rhTurnLabel').textContent=status;
 const showCard=!active||mine||rhManager;
 rhVisible('rhTurnCard',showCard);rhVisible('rhWaitDeck',!showCard);
 rhById('rhCardIndex').textContent=active?'קלף '+(s.current_index+1)+' מתוך '+s.total_steps:'סוף החזרה';
 const raw=active?(s.current_text||''):'תודה על החזרה.';
 const lines=raw.split('\n'),act=lines[0]&&/^מערכה \d/.test(lines[0])?lines.shift():'';
 rhById('rhCardAct').textContent=act;
 rhById('rhLiveText').textContent=lines.join('\n');
 rhById('rhWaitText').textContent=myDone?'הקלף עובר אחרי שכולם מסיימים.':'הקלף בדרך אליך כשהתור יגיע.';
 rhVisible('rhDone',!!mine);rhVisible('rhSkip',!!(active&&rhManager&&!mine));rhVisible('rhEnd',!!(active&&rhManager));rhVisible('rhSound',!!active);
 rhById('rhVibrationHint').textContent=typeof navigator.vibrate==='function'?'הטלפון ירטוט כשהתור שלך מגיע, כשהדף פתוח.':'הדפדפן הזה אינו תומך ברטט. אפשר להפעיל צליל לתור שלך.';
 rhAnimateCard(showCard?'rhTurnCard':'rhWaitDeck',s.id+':'+s.current_index+':'+s.status+':'+(showCard?'card':'deck'));
 rhNotifyTurn(s);
}
async function rhRefresh(){
 if(!rhUser)return;if(rhRefreshing){rhRefreshAgain=true;return;}rhRefreshing=true;
 try{
  let query=supabaseClient.from('rehearsal_sessions').select('id,title,status,current_index,total_steps,current_actor_user_id,current_actor_user_ids,completed_actor_user_ids,current_actor_name,current_text').eq('status','active').maybeSingle();
  let {data,error}=await query;
  if(error)throw error;
  if(rhJoinedId&&(!data||data.id!==rhJoinedId)){
   const old=await supabaseClient.from('rehearsal_sessions').select('id,title,status,current_index,total_steps,current_actor_user_id,current_actor_user_ids,completed_actor_user_ids,current_actor_name,current_text').eq('id',rhJoinedId).maybeSingle();
   if(old.error)throw old.error;data=old.data;
   if(!data)rhJoinedId=null;
  }
  rhLatest=data;rhRenderLive();
 }catch{rhMsg('לא ניתן לעדכן את מצב החזרה כרגע. ננסה שוב כשיהיה חיבור.');}
 finally{rhRefreshing=false;if(rhRefreshAgain){rhRefreshAgain=false;void rhRefresh();}}
}
async function rhAdvance(skip){
 const s=rhLatest;if(!s||s.status!=='active'||s.id!==rhJoinedId)return;
 await rhAction(async()=>{
  const card=rhById('rhTurnCard');
  const animate=!card.classList.contains('rh-hidden')&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  try{
   if(animate){card.classList.remove('rh-arrive');card.classList.add('rh-depart');await new Promise(resolve=>setTimeout(resolve,230));}
   const {error}=await supabaseClient.rpc('advance_masah_rehearsal',{p_session_id:s.id,p_expected_index:s.current_index,p_skip:skip});
   if(error)throw new Error('התור לא עודכן. נסו שוב.');
   rhMsg('');await rhRefresh();
  }finally{card.classList.remove('rh-depart');}
 });
}
function rhBind(){
 document.addEventListener('keydown',event=>{
  if(!rhFocusOpen)return;
  if(event.key==='Escape'){event.preventDefault();rhById('rhLeave').click();return;}
  if(event.key!=='Tab')return;
  const items=[...rhById('rhLive').querySelectorAll('button:not(:disabled),[href],input,select,textarea,[tabindex="0"]')].filter(el=>el.getClientRects().length);
  if(!items.length){event.preventDefault();return;}
  const first=items[0],last=items[items.length-1];
  if(event.shiftKey&&(document.activeElement===first||document.activeElement===rhById('rhLive'))){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
 });
 rhById('rhJoin').onclick=()=>{if(!rhLatest||rhLatest.status!=='active')return;rhJoinedId=rhLatest.id;rhLastAlert='';rhRenderLive();};
 rhById('rhLeave').onclick=()=>{rhJoinedId=null;rhLastAlert='';rhRenderLive();rhRefresh();};
 rhById('rhDone').onclick=()=>rhAdvance(false);rhById('rhSkip').onclick=()=>rhAdvance(true);
 rhById('rhEnd').onclick=()=>{if(!rhJoinedId||!confirm('לסיים את החזרה לכולם?'))return;rhAction(async()=>{
  const {error}=await supabaseClient.rpc('end_masah_rehearsal',{p_session_id:rhJoinedId});if(error)throw new Error('סיום החזרה נכשל.');await rhRefresh();
 });};
 rhById('rhSound').onclick=async()=>{
  if(rhSoundOn){rhSoundOn=false;rhById('rhSound').textContent='הפעלת צליל לתור שלי';return;}
  try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error();rhAudio=rhAudio||new Audio();await rhAudio.resume();rhSoundOn=true;rhById('rhSound').textContent='כיבוי צליל לתור שלי';rhBeep();}
  catch{rhMsg('לא ניתן להפעיל צליל בדפדפן הזה.');}
 };
 rhById('rhTitle').oninput=()=>{rhDraft.title=rhById('rhTitle').value;rhDirty=true;};
 rhById('rhPlan').onchange=()=>{const id=rhById('rhPlan').value;if(rhDirty&&!confirm('לפתוח חזרה אחרת בלי לשמור את השינויים?')){rhById('rhPlan').value=rhDraft.id;return;}rhChoosePlan(id);rhMsg('');};
 rhById('rhAdd').onclick=()=>{if(!rhPeople.length||rhDraft.steps.length>=500)return;rhDraft.steps.push({actor_id:rhPeople[0].id,text:''});rhDirty=true;rhRenderSteps();};
 rhById('rhSave').onclick=()=>rhAction(async()=>{await rhSavePlan();rhMsg('סדר החזרה נשמר.');});
 rhById('rhStart').onclick=()=>rhAction(async()=>{
  if(rhLatest?.status==='active')throw new Error('כבר קיימת חזרה פעילה. אפשר להיכנס אליה או לסיים אותה תחילה.');
  const id=await rhSavePlan();
  const {data,error}=await supabaseClient.rpc('start_masah_rehearsal',{p_plan_id:id});
  if(error||!data)throw new Error('פתיחת החזרה נכשלה. בדקו שאין חזרה פעילה ושהתורים מלאים.');
  rhJoinedId=data;rhLastAlert='';rhMsg('החזרה נפתחה. השחקנים יכולים להיכנס כעת.');await rhRefresh();
 });
}
async function rhInit(user,manager){
 if(rhUser?.id===user.id)return;
 rhUser=user;rhManager=manager;rhVisible('rehearsalPanel',true);rhVisible('rhEditor',manager);rhBind();
 if(manager){
  try{
   const {data,error}=await supabaseClient.from('cast_members').select('id,display_name,character_name,script_text').eq('invite_status','active').order('display_name');
   if(error)throw Error();rhPeople=data||[];await rhLoadPlans();rhChoosePlan(rhPlans[0]?.id||'');
  }catch{rhMsg('לא ניתן לטעון את כלי הכנת החזרה כרגע.');}
 }
 await rhRefresh();
 rhChannel=supabaseClient.channel('masah-rehearsals-'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'rehearsal_sessions'},()=>{rhRefresh();}).subscribe();
 rhTimer=setInterval(()=>{if(document.visibilityState==='visible')rhRefresh();},5000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){rhNotifyTurn(rhLatest);rhRefresh();}});
}
