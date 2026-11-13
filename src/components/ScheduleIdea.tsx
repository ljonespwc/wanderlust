'use client';
import {useState} from 'react';
import {ActionForm,Dialog,field,type Act} from './shared';
import {CalendarMinus} from 'lucide-react';
import type {AppState,Idea,Candidate,Day} from '@/lib/types';

type Props={state:AppState;act:Act;ideas:Idea[];ideaId:string;dayId?:string;timingLabel?:string;onSaved:(dayId:string|null)=>void};
export function ScheduleIdea({state,act,ideas,ideaId,dayId,timingLabel,onSaved,onClose}:Props&{onClose:()=>void}){
 const [snapshots]=useState(()=>new Map(state.dayItems.map(item=>[item.idea_id,{day_id:item.day_id,timing:item.timing}])));
 const [selected,setSelected]=useState(ideaId);
 const initial=snapshots.get(ideaId);
 const [day,setDay]=useState(initial?.day_id||dayId||(state.days.length?'':'new'));
 const [timing,setTiming]=useState(initial?.timing||'');
 const [removing,setRemoving]=useState(false);
 const idea=ideas.find(i=>i.id===selected)!;
 const prior=snapshots.get(selected),unchanged=Boolean(prior&&day===prior.day_id&&timing===prior.timing);
 return <Dialog title={removing?'Remove from this day?':prior?'Time or note':'Add to the plan'} onClose={onClose}>
 {removing?<RemoveFromPlanForm title={idea.title} onCancel={()=>setRemoving(false)} onRemove={async()=>{await act('schedule',{idea_id:selected,day_id:null,expected:prior});onSaved(null);}}/>:null}
 <div hidden={removing}><ActionForm disabled={!day||unchanged} label={prior?'Save changes':'Add to the plan'} secondary={prior?<button type="button" className="text-button" onClick={()=>setRemoving(true)}><CalendarMinus size={17}/>Remove from plan</button>:undefined} onSubmit={async f=>{
  if(!day||unchanged)return;
  const result=await act('schedule',{idea_id:selected,day_id:day==='new'?null:day||null,timing,expected:snapshots.get(selected)||null,...(day==='new'?{new_day:{title:field(f,'title'),date:field(f,'date')||null}}:{})});
  onSaved(typeof result.dayId==='string'?result.dayId:null);
 }}>
  {ideas.length>1?<label>Idea<select value={selected} onChange={e=>{const next=snapshots.get(e.target.value);setSelected(e.target.value);setDay(next?.day_id||dayId||(state.days.length?'':'new'));setTiming(next?.timing||'');}}>{ideas.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>:<p className="schedule-idea-name">{idea.title}</p>}
  <DayFields days={state.days} day={day} setDay={setDay} timing={timing} setTiming={setTiming} timingLabel={timingLabel}/>
 </ActionForm></div></Dialog>;
}
export function RemoveFromPlanForm({title,onRemove,onCancel,busy=false}:{title:string;onRemove:()=>Promise<void>;onCancel:()=>void;busy?:boolean}){
 const [submitting,setSubmitting]=useState(false);
 return <ActionForm label="Remove from plan" busyLabel="Removing…" disabled={busy||submitting} secondary={<button className="text-button" type="button" disabled={busy||submitting} data-autofocus onClick={onCancel}>Keep in day</button>} onSubmit={async()=>{setSubmitting(true);try{await onRemove();}finally{setSubmitting(false);}}}><p><strong>{title}</strong></p><p>It’ll stay saved in Ideas.</p></ActionForm>;
}

export function ScheduleSuggestion({state,act,candidate,dayId,onSaved,onClose}:{state:AppState;act:Act;candidate:Candidate;dayId?:string;onSaved:(result:Record<string,unknown>)=>void;onClose:()=>void}){
 const [day,setDay]=useState(state.days.some(d=>d.id===dayId)?dayId!:state.days.length?'':'new');
 const [timing,setTiming]=useState('');
 return <Dialog title="Add to the plan" onClose={onClose}><ActionForm label="Add to the plan" onSubmit={async f=>{
  const result=await act('acceptCandidate',{id:candidate.id,timing,...(day==='new'?{new_day:{title:field(f,'title'),date:field(f,'date')||null}}:{day_id:day})});onSaved(result);
 }}><p className="schedule-idea-name">{candidate.title}</p><DayFields days={state.days} day={day} setDay={setDay} timing={timing} setTiming={setTiming}/></ActionForm></Dialog>;
}

function DayFields({days,day,setDay,timing,setTiming,timingLabel='Time or note'}:{days:Day[];day:string;setDay:(day:string)=>void;timing:string;setTiming:(timing:string)=>void;timingLabel?:string}){
 return <><label>Day<select data-autofocus value={day} required onChange={e=>setDay(e.target.value)}><option value="" disabled>Choose a day…</option>{days.map(d=><option key={d.id} value={d.id}>{d.title}{d.date?` · ${new Date(d.date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}`:''}</option>)}<option value="new">Create a day…</option></select></label>
 {day==='new'?<div className="schedule-new-day"><label>Day name<input name="title" required maxLength={120} defaultValue={`Day ${days.length+1}`}/></label><label>Date <span>optional</span><input name="date" type="date"/></label></div>:null}
 {day?<label>{timingLabel} <span>optional</span><input value={timing} onChange={e=>setTiming(e.target.value)} maxLength={120} placeholder="Morning, 12:30, whenever suits us"/></label>:null}</>;
}
