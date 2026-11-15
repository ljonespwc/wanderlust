'use client';
import {calendarDayTitle,dayLabel,dayName} from '@/lib/day-order';
import {suggestionSubjectEdited} from '@/lib/suggestion-subject';
import {SuggestionSubject} from './SuggestionSubject';
import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import { ArrowDown, ArrowUp, Check, LockKeyhole, Plus, Sparkles, X } from 'lucide-react';
import { ActionForm, field,  type Act } from './shared';
import {MotionList,retainMoveFocus} from './Delight';
import {readDraft,writeDraft,clearDraft,useFormDraft} from './Workspace';
import {isPassed} from '@/lib/companion-types';
import {passedCandidateIdea} from '@/lib/journeys';
import type { AppState, Day, DayDraft, Job, PlanStop } from '@/lib/types';

export function DayRequest({state,act,day,initialBrief='',initialIds=[],onStarted,heading=true}:{state:AppState;act:Act;day?:Day;initialBrief?:string;initialIds?:string[];onStarted:(id:string)=>void;heading?:boolean}) {
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:day-request:${state.trip!.id}:${day?.id||'new'}`,{brief:initialBrief,title:day?dayName(day):'',date:day?.date||'',selected:initialIds.filter(id=>state.ideas.some(i=>i.id===id&&!isPassed(i)&&!i.booked)&&!state.dayItems.some(s=>s.idea_id===id&&s.day_id!==day?.id)).slice(0,20)});
 const hasStops=Boolean(day&&state.dayItems.some(item=>item.day_id===day.id));
 const {brief,selected}=form;const setBrief=(brief:string)=>setForm(d=>({...d,brief})),setSelected=(selected:string[])=>setForm(d=>({...d,selected}));
 const choices=state.ideas.filter(i=>!isPassed(i)&&!i.booked&&!state.dayItems.some(s=>s.idea_id===i.id&&s.day_id!==day?.id));
 return <section className="day-request page-form">{heading?<h2>{hasStops?'What would make this day better?':'What kind of day do you have in mind?'}</h2>:null}
  <ActionForm label="Let Scout plan it" disabled={!state.aiReady} onSubmit={async f=>{const r=await act('createJob',{trip_id:state.trip!.id,kind:'day',brief,selected_ids:selected.filter(id=>choices.some(i=>i.id===id)),planning:{day_id:day?.id||null,title:field(f,'title'),date:field(f,'date')||null}});clear();onStarted(String(r.jobId));}}>
   <label htmlFor="day-brief" className="sr-only">Describe your day</label><textarea id="day-brief" data-autofocus rows={3} maxLength={4000} required value={brief} onChange={e=>setBrief(e.target.value)} placeholder={hasStops?'For example: less walking, a long lunch, and more time to wander.':'For example: an easy morning in Porto, somewhere lovely for lunch, and the afternoon free.'}/>
   <div className="form-row"><label>Day name <span>(optional)</span><input name="title" maxLength={120} placeholder="A day exploring downtown" value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label><label>Date <span>(optional)</span><input name="date" type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})} readOnly={Boolean(day&&state.dayItems.some(s=>s.day_id===day.id&&state.ideas.some(i=>i.id===s.idea_id&&i.booked)))}/></label></div>
   {choices.length?<details className="choose-ideas"><summary>Anything you want to include?</summary><div className="idea-choices">{choices.map(i=><label className="check-label" key={i.id}><input type="checkbox" checked={selected.includes(i.id)} onChange={e=>setSelected(e.target.checked?[...selected,i.id].slice(0,20):selected.filter(id=>id!==i.id))}/>{i.title}</label>)}</div></details>:null}
   <p className="planner-note">Scout makes a draft. You make it yours.</p>
   {!state.aiReady?<p className="form-error">Scout isn’t connected right now. You can still add a day yourself.</p>:null}
  </ActionForm>
 </section>;
}
function stopKey(stop:PlanStop){return stop.idea_id||stop.candidate_id!;}
function ideaFor(stop:PlanStop,state:AppState){const c=state.candidates.find(c=>c.id===stop.candidate_id);return state.ideas.find(i=>i.id===(stop.idea_id||c?.existing_idea_id||c?.idea_id));}
function initialDraft(job:Job,state:AppState):DayDraft {
 const planning=job.planning!;
 if(planning.draft)return planning.draft;
 const fixed=state.dayItems.filter(s=>s.day_id===planning.day_id&&state.ideas.some(i=>i.id===s.idea_id&&i.booked));
 const seen=new Set<string>();
 const stops:PlanStop[]=state.candidates.filter(c=>c.job_id===job.id&&c.status!=='dismissed'&&!passedCandidateIdea(c,state.ideas)).flatMap(c=>{
  const key=c.existing_idea_id||c.idea_id||c.id;if(seen.has(key)||fixed.some(s=>s.idea_id===key))return [];seen.add(key);
  return [{candidate_id:c.id,title:c.title,timing:String(c.details.planTime||'').slice(0,120)}];
 });
 const ordered:PlanStop[]=[];
 for(const item of fixed){
  ordered.push(...stops.filter(s=>state.candidates.find(c=>c.id===s.candidate_id)?.details.beforeBookedIdeaId===item.idea_id));
  const idea=state.ideas.find(i=>i.id===item.idea_id)!;ordered.push({idea_id:idea.id,title:idea.title,timing:item.timing});
 }
 ordered.push(...stops.filter(s=>!ordered.includes(s)));
 return {title:planning.title,date:planning.date,stops:ordered};
}
export function DayDraftEditor({job,state,act,onSaved,onStarted}:{job:Job;state:AppState;act:Act;onSaved:(id:string)=>void;onStarted:(id:string)=>void}) {
 const draftKey=`${state.user.id}:day-draft:${job.id}`;
 const [recovery]=useState(()=>readDraft<{version:number;draft:DayDraft}|null>(draftKey,null));
 const [storedDraft,setDraft]=useState(()=>recovery?.draft||initialDraft(job,state));
 const draft=useMemo(()=>({...storedDraft,stops:storedDraft.stops.filter(stop=>{const idea=ideaFor(stop,state);return !idea||!isPassed(idea);})}),[storedDraft,state.ideas,state.candidates]);
 const version=useRef(recovery?.version??job.planning!.version);
 const [brief,setBrief,clearBrief]=useFormDraft(`${state.user.id}:day-refine:${job.id}`,'');
 const [refine,setRefine]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [saveState,setSaveState]=useState<'saved'|'saving'|'unsaved'>('saved');
 const latest=useRef(draft),saved=useRef(JSON.stringify(initialDraft(job,state))),pending=useRef<Promise<void>|null>(null),mounted=useRef(true);
 latest.current=draft;
 useEffect(()=>{if(JSON.stringify(draft)!==saved.current)writeDraft(draftKey,{version:version.current,draft});},[draft,draftKey]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const flush=useCallback(async():Promise<void>=>{
  if(pending.current){await pending.current;return flush();}
  if(JSON.stringify(latest.current)===saved.current)return;
  const saving=(async()=>{
   if(mounted.current){setSaveState('saving');setError('');}
   try{
    while(JSON.stringify(latest.current)!==saved.current){
     const next=latest.current,serialized=JSON.stringify(next);
     if(next.stops.some(s=>!s.title.trim()))throw new Error('Give each stop a name before saving.');
     const result=await act('saveDayDraft',{job_id:job.id,version:version.current,draft:next});
     version.current=Number(result.version);saved.current=serialized;if(JSON.stringify(latest.current)===serialized)clearDraft(draftKey);else writeDraft(draftKey,{version:version.current,draft:latest.current});
    }
    if(mounted.current)setSaveState('saved');
   }catch(e){if(mounted.current){setSaveState('unsaved');setError(e instanceof Error?e.message:'Your edits haven’t saved. Try again.');}throw e;}
  })();
  pending.current=saving;try{await saving;}finally{if(pending.current===saving)pending.current=null;}
 },[act,job.id,draftKey]);
 useEffect(()=>()=>{void flush().catch(()=>{});},[flush]);
 useEffect(()=>{if(JSON.stringify(draft)===saved.current)return;setSaveState('unsaved');const timer=setTimeout(()=>void flush().catch(()=>{}),750);return()=>clearTimeout(timer);},[draft,flush]);
 useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(pending.current||JSON.stringify(latest.current)!==saved.current){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
 const stale=Boolean(job.plan_conflict);
 const [reviewRevision,setReviewRevision]=useState<number|null>(null);
 const reviewed=reviewRevision===state.trip!.revision;
 const current=state.dayItems.filter(s=>s.day_id===job.planning!.day_id);
 const currentDay=state.days.find(d=>d.id===job.planning!.day_id);
 const fixed=current.filter(s=>state.ideas.some(i=>i.id===s.idea_id&&i.booked));
 const removed=current.filter(item=>!draft.stops.some(s=>ideaFor(s,state)?.id===item.idea_id));
 const added=draft.stops.filter(s=>!current.some(item=>item.idea_id===ideaFor(s,state)?.id));
 const choices:PlanStop[]=[...state.candidates.filter(c=>c.job_id===job.id&&c.status!=='dismissed'&&!passedCandidateIdea(c,state.ideas)).map(c=>({candidate_id:c.id,title:c.title,timing:String(c.details.planTime||'').slice(0,120)})),...state.ideas.filter(i=>!isPassed(i)&&!i.booked&&!state.dayItems.some(s=>s.idea_id===i.id&&s.day_id!==job.planning!.day_id)).map(i=>({idea_id:i.id,title:i.title,timing:current.find(s=>s.idea_id===i.id)?.timing||''}))].filter((s,index,all)=>!draft.stops.some(d=>stopKey(d)===stopKey(s)||(ideaFor(s,state)&&ideaFor(s,state)?.id===ideaFor(d,state)?.id))&&all.findIndex(d=>(ideaFor(d,state)?.id||stopKey(d))===(ideaFor(s,state)?.id||stopKey(s)))===index);
 function patch(index:number,fields:Partial<PlanStop>){setDraft({...draft,stops:draft.stops.map((s,i)=>i===index?{...s,...fields}:s)});}
 function move(index:number,direction:number,button:HTMLButtonElement){retainMoveFocus(button);const stops=[...draft.stops];[stops[index],stops[index+direction]]=[stops[index+direction],stops[index]];setDraft({...draft,stops});}
 async function run(action:()=>Promise<void>){setBusy(true);setError('');try{await action();}catch(e){setError(e instanceof Error?e.message:'That didn’t save. Please try again.');}finally{if(mounted.current)setBusy(false);}}
 return <section className="day-draft-workspace">
  <div className="draft-credit"><Sparkles size={19}/><span>A draft from Scout</span></div>
  {job.summary?<p className="draft-summary">{job.summary}</p>:null}
  <fieldset className="draft-fields" disabled={busy}>
   <div className="form-row"><label>Day name <span>(optional)</span><input placeholder="A day exploring downtown" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} maxLength={120}/></label><label>Date <span>(optional)</span><input type="date" value={draft.date||''} readOnly={fixed.length>0} onChange={e=>setDraft({...draft,date:e.target.value||null})}/></label></div>
   {job.planning!.day_id?<div className="draft-comparison"><p>{added.length} added · {removed.length} left in Ideas</p><details open={reviewed||undefined}><summary>Compare with the current day</summary>{currentDay?<p>{dayLabel(currentDay)} · {currentDay.date?calendarDayTitle(currentDay.date):'Date flexible'}</p>:null}{current.length?<ol>{current.map(s=><li key={s.id}>{s.timing?s.timing+' · ':''}{state.ideas.find(i=>i.id===s.idea_id)?.title}{fixed.includes(s)?' · Booked':''}</li>)}</ol>:<p>No stops yet.</p>}{removed.length?<p>Back in Ideas: {removed.map(s=>state.ideas.find(i=>i.id===s.idea_id)?.title).join(', ')}.</p>:null}</details></div>:null}
   <MotionList className="draft-stops">{draft.stops.map((stop,index)=>{
    const idea=ideaFor(stop,state),booked=Boolean(idea?.booked),candidate=state.candidates.find(c=>c.id===stop.candidate_id);
    return <article className={`draft-stop${booked?' fixed-stop':''}`} key={stopKey(stop)} data-motion-key={stopKey(stop)}>
     <div className="draft-stop-number">{booked?<LockKeyhole size={20}/>:String(index+1).padStart(2,'0')}</div>
     <div className="draft-stop-main"><label className="sr-only" htmlFor={`draft-title-${index}`}>Stop {index+1} name</label>{idea?<h3>{idea.title}</h3>:<input id={`draft-title-${index}`} value={stop.title} maxLength={160} onChange={e=>patch(index,{title:e.target.value})}/>}
      {!idea&&candidate&&suggestionSubjectEdited(candidate,{...candidate,title:stop.title})?<SuggestionSubject value={stop.same_subject===true?'same':stop.same_subject===false?'different':''} onChange={value=>patch(index,{same_subject:value==='same'?true:value==='different'?false:undefined})}/>:null}
      <label className="draft-timing">{booked?'Booked':'Time'}<input aria-label={`Time for ${idea?.title||stop.title}`} value={stop.timing} readOnly={booked} onChange={e=>patch(index,{timing:e.target.value})} placeholder="Whenever suits you" maxLength={120}/></label>
      {candidate?<details><summary>Why here?</summary><p>{candidate.reason}</p>{candidate.gaps?<p>{candidate.gaps}</p>:null}</details>:null}
     </div>
     {!booked?<div className="draft-stop-actions"><button className="icon-button" aria-label={`Move ${stop.title} up in draft`} title="Move up" disabled={index===0} onClick={e=>move(index,-1,e.currentTarget)}><ArrowUp size={18}/></button><button className="icon-button" aria-label={`Move ${stop.title} down in draft`} title="Move down" disabled={index===draft.stops.length-1} onClick={e=>move(index,1,e.currentTarget)}><ArrowDown size={18}/></button><button className="icon-button" aria-label={`Leave ${stop.title} out of this day`} onClick={()=>setDraft({...draft,stops:draft.stops.filter((_,i)=>i!==index)})}><X size={19}/></button></div>:null}
    </article>;
   })}</MotionList>
   {!draft.stops.length?<p className="day-empty">Room for whatever comes along. Add a stop below, or ask Scout for another take.</p>:null}
   {choices.length?<label className="draft-add"><span><Plus size={18}/>Add a stop</span><select aria-label="Add a stop to the draft" value="" onChange={e=>{const stop=choices.find(s=>stopKey(s)===e.target.value);if(stop)setDraft({...draft,stops:[...draft.stops,stop]});}}><option value="">Choose an idea or suggestion</option>{choices.map(s=><option key={stopKey(s)} value={stopKey(s)}>{s.title}</option>)}</select></label>:null}
   {fixed.length?<p className="planner-note"><LockKeyhole size={16}/>Booked stops keep their day and time.</p>:null}
  </fieldset>
  {stale?<p className="form-error">The plan changed. Compare the current day before saving these changes.</p>:null}
  {error?<p className="form-error" role="alert">{error}</p>:null}
  <div className="draft-footer"><button className="primary" disabled={busy||draft.stops.some(s=>!s.title.trim())} onClick={()=>void run(async()=>{if(stale&&!reviewed){setReviewRevision(state.trip!.revision);return;}await flush();const result=await act('applyDayDraft',{job_id:job.id,version:version.current,draft:latest.current,...(reviewed?{confirm_revision:reviewRevision}:{})});clearDraft(draftKey);onSaved(String(result.dayId));})}><Check size={19}/>{busy?'Saving…':stale&&!reviewed?'Review changes':reviewed?'Save reviewed changes':job.planning!.day_id?'Save these changes':'Add to the plan'}</button></div>
  <p className="draft-save-state" role="status">{saveState==='saving'?'Saving draft…':saveState==='saved'?'Draft saved':'Unsaved changes'}</p>
  {saveState==='unsaved'&&error?<div className="draft-save-recovery"><button className="text-button" disabled={busy} onClick={()=>void flush().catch(()=>{})}>Try saving again</button><button className="text-button" disabled={busy} onClick={()=>{latest.current=initialDraft(job,state);saved.current=JSON.stringify(latest.current);version.current=job.planning!.version;setDraft(latest.current);clearDraft(draftKey);setError('');setSaveState('saved');}}>Reset to saved draft</button></div>:null}
  <div className="draft-refine"><button className="text-button" disabled={busy} onClick={()=>setRefine(!refine)}><Sparkles size={18}/>Ask Scout to change something</button>{refine?<ActionForm label="Try that" disabled={busy||!state.aiReady} onSubmit={async()=>{setBusy(true);try{await flush();const r=await act('createJob',{trip_id:state.trip!.id,kind:'day',brief:brief||'Refresh this draft using the latest trip. Keep my edits where possible.',selected_ids:job.selected_ids.filter(id=>state.ideas.some(i=>i.id===id&&!isPassed(i))),parent_id:job.id,planning:{day_id:job.planning!.day_id,title:latest.current.title,date:latest.current.date,draft:latest.current}});clearBrief();onStarted(String(r.jobId));}finally{if(mounted.current)setBusy(false);}}}><label className="sr-only" htmlFor="refine-day">What would you change?</label><textarea id="refine-day" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000} placeholder="Less walking. A different lunch spot. More time by the water." rows={2}/></ActionForm>:null}</div>
 </section>;
}
