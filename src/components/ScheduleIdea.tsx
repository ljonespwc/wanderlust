'use client';
import {useState} from 'react';
import {ActionForm,Dialog,field,type Act} from './shared';
import type {AppState,Idea} from '@/lib/types';

type Props={state:AppState;act:Act;ideas:Idea[];ideaId:string;dayId?:string;onSaved:(dayId:string|null)=>void};
export function ScheduleForm({state,act,ideas,ideaId,dayId,onSaved}:Props){
 const [snapshots]=useState(()=>new Map(state.dayItems.map(item=>[item.idea_id,{day_id:item.day_id,timing:item.timing}])));
 const [selected,setSelected]=useState(ideaId);
 const initial=snapshots.get(ideaId);
 const [day,setDay]=useState(initial?.day_id||dayId||(state.days.length?'':'new'));
 const [timing,setTiming]=useState(initial?.timing||'');
 const idea=ideas.find(i=>i.id===selected)!;
 return <ActionForm label={day?(snapshots.has(selected)?'Save changes':'Add to the plan'):'Keep in Ideas'} onSubmit={async f=>{
  const result=await act('schedule',{idea_id:selected,day_id:day==='new'?null:day||null,timing,expected:snapshots.get(selected)||null,...(day==='new'?{new_day:{title:field(f,'title'),date:field(f,'date')||null}}:{})});
  onSaved(typeof result.dayId==='string'?result.dayId:null);
 }}>
  {ideas.length>1?<label>Idea<select value={selected} onChange={e=>{setSelected(e.target.value);setTiming(snapshots.get(e.target.value)?.timing||'');}}>{ideas.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>:<p className="schedule-idea-name">{idea.title}</p>}
  <label>Day<select data-autofocus value={day} onChange={e=>setDay(e.target.value)}><option value="">Keep in Ideas for now</option>{state.days.map(d=><option key={d.id} value={d.id}>{d.title}{d.date?` · ${new Date(d.date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})}`:''}</option>)}<option value="new">Create a day…</option></select></label>
  {day==='new'?<div className="schedule-new-day"><label>Day name<input name="title" required maxLength={120} defaultValue={`Day ${state.days.length+1}`}/></label><label>Date <span>optional</span><input name="date" type="date"/></label></div>:null}
  {day?<label>Time <span>optional</span><input value={timing} onChange={e=>setTiming(e.target.value)} maxLength={120} placeholder="Morning, 12:30, whenever suits us"/></label>:null}
 </ActionForm>;
}
export function ScheduleIdea(props:Props&{onClose:()=>void}){return <Dialog title="Where does this fit?" onClose={props.onClose}><ScheduleForm {...props}/></Dialog>;}
