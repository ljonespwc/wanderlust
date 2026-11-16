'use client';
import {dayName,dayLabel} from '@/lib/day-order';
import {isTransportCategory} from '@/lib/types';
import {useState} from 'react';
import {ArrangePlan} from './ArrangePlan';
import {stayDates} from '@/lib/bookings';
import {isPassed} from '@/lib/companion-types';
import {Printer,ArrowUpRight,ArrowRight,X,RotateCcw,Sparkles,MapPin,Plane,TrainFront} from 'lucide-react';
import {ActionForm,Dialog,field,type Act} from './shared';
import {ScoutWait} from './Delight';
import {ScheduleIdea} from './ScheduleIdea';
import type {DiningIntent} from './Dining';
import type {AppState,Day,DayItem} from '@/lib/types';

type Props={state:AppState;act:Act;onOpen:(id:string)=>void;onDining:(intent?:DiningIntent)=>void;onPlanDay:(day?:Day)=>void;onDay:(id:string)=>void;onJob:(id:string)=>void;focusDay?:string;revealDay?:{id:string;stamp:number};onDayDeleted?:()=>void;onAddIdea?:()=>void;onScout?:()=>void};
export function Plan({state,act,onOpen,onDining,onPlanDay,onDay,onJob,focusDay,revealDay,onDayDeleted,onAddIdea,onScout}:Props){
 const [edit,setEdit]=useState<{day:Day;revision:number;deleting?:boolean}|null>(null),[stop,setStop]=useState<{id:string;item?:DayItem;day_id?:string}|null>(null);
 const [reveal,setReveal]=useState<{id:string;stamp:number}>();
 const activeIdeas=state.ideas.filter(i=>!isPassed(i));
 const stays=activeIdeas.filter(i=>i.category==='stay'&&i.booked);
 const unplannedFlights=activeIdeas.filter(i=>i.category==='flight'&&!state.dayItems.some(item=>item.idea_id===i.id));
 const unplannedTrains=activeIdeas.filter(i=>i.category==='train'&&!state.dayItems.some(item=>item.idea_id===i.id));
 const unscheduled=activeIdeas.filter(idea=>!isTransportCategory(idea.category)&&!stays.includes(idea)&&!state.dayItems.some(item=>item.idea_id===idea.id));
 const drafts=state.jobs.filter(j=>j.planning&&!j.planning.applied_day_id),pending=drafts.filter(j=>!j.planning!.dismissed);
 const activeIdea=stop&&activeIdeas.find(i=>i.id===stop.id);
 return <section className="plan">
  {!focusDay?<div className="section-heading"><h2>The plan. So far.</h2>{state.days.length||activeIdeas.length?<button className="secondary no-print" onClick={()=>window.print()}><Printer size={19}/>Print trip</button>:null}</div>:null}
  {!focusDay&&stays.length?<section className="plan-stays" aria-label="Where you’re staying"><h3>Where you’re staying</h3><div>{stays.map(idea=><button className="plan-stay" key={idea.id} onClick={()=>onOpen(idea.id)}>{idea.media[0]?<img src={`/api/media/${idea.media[0].id}`} alt=""/>:<span className="stay-picture"><MapPin size={27}/></span>}<span className="stay-copy"><strong>{idea.title}</strong><span>{stayDates(idea)}</span>{idea.location?<span>{idea.location}</span>:null}</span><ArrowUpRight size={20}/></button>)}</div></section>:null}
  {!focusDay&&unplannedFlights.length?<section className="plan-stays" aria-label="Flights to schedule"><h3>Flights to schedule</h3><div>{unplannedFlights.map(idea=><button className="plan-stay" key={idea.id} onClick={()=>onOpen(idea.id)}><span className="stay-picture"><Plane size={25}/></span><span className="stay-copy"><strong>{idea.title}</strong><span>Open flight details to place it in the plan.</span></span><ArrowUpRight size={20}/></button>)}</div></section>:null}
  {!focusDay&&unplannedTrains.length?<section className="plan-stays" aria-label="Trains to schedule"><h3>Trains to schedule</h3><div>{unplannedTrains.map(idea=><button className="plan-stay" key={idea.id} onClick={()=>onOpen(idea.id)}><span className="stay-picture"><TrainFront size={25}/></span><span className="stay-copy"><strong>{idea.title}</strong><span>Edit the train to choose its departure date.</span></span><ArrowUpRight size={20}/></button>)}</div></section>:null}
    {!focusDay&&pending.length?<div className="plan-drafts no-print" aria-label="Day drafts">{pending.map(job=><article className="plan-draft-card" key={job.id}>
     {['queued','researching'].includes(job.status)?<ScoutWait kind="day"/>:null}<div><span className="draft-credit"><Sparkles size={17}/>{job.status==='ready'?'Draft from Scout':job.status==='queued'?'Scout is up next':job.status==='researching'?'Scout is planning…':'Needs another try'}</span><h3>{job.planning!.draft?.title||job.planning!.title||'Day draft'}</h3><p>{job.brief}</p>{job.error?<p className="form-error">{job.error}</p>:null}</div>
     <div className="plan-draft-actions">{job.status==='ready'?<button className="secondary" onClick={()=>onJob(job.id)}>Review draft<ArrowRight size={18}/></button>:['queued','researching'].includes(job.status)?<button className="text-button" onClick={()=>void act('cancelJob',{id:job.id}).catch(()=>{})}>Stop planning</button>:<button className="secondary" onClick={()=>void act('retryJob',{id:job.id}).catch(()=>{})}><RotateCcw size={17}/>Try again</button>}{!['queued','researching'].includes(job.status)?<button className="icon-button" aria-label={`Dismiss draft ${job.planning!.draft?.title||job.planning!.title||'Day draft'}`} onClick={()=>void act('dismissDayDraft',{job_id:job.id,dismissed:true}).catch(()=>{})}><X size={20}/></button>:null}</div>
    </article>)}</div>:null}
  <ArrangePlan key={`${state.trip!.id}:${focusDay||'all'}`} state={state} act={act} focusDay={focusDay} revealDay={revealDay&&(!reveal||revealDay.stamp>reveal.stamp)?revealDay:reveal} onOpen={onOpen} onEdit={day=>setEdit({day,revision:state.trip!.revision})} onSchedule={(idea,item)=>setStop({id:idea.id,item})} onAddSaved={unscheduled.length?dayId=>setStop({id:unscheduled[0].id,day_id:dayId}):undefined} onDining={onDining} onPlanDay={onPlanDay} onAddIdea={onAddIdea} onScout={onScout}/>
    {!focusDay&&drafts.some(j=>j.planning!.dismissed)?<details className="dismissed no-print"><summary>Set-aside drafts</summary>{drafts.filter(j=>j.planning!.dismissed).map(j=><div key={j.id}><span>{j.planning!.draft?.title||j.planning!.title||'Day draft'}</span><button className="text-button" onClick={()=>void act('dismissDayDraft',{job_id:j.id,dismissed:false}).catch(()=>{})}><RotateCcw size={16}/>Bring back</button></div>)}</details>:null}
  {edit?<Dialog title={edit.deleting?'Delete this day?':'A little change of plans.'} onClose={()=>setEdit(null)}>
   {edit.deleting?<div className="delete-day-confirm"><ActionForm key="delete" label="Delete day" busyLabel="Deleting…" onSubmit={async()=>{
    await act('deleteDay',{id:edit.day.id,revision:edit.revision});setEdit(null);onDayDeleted?.();
   }}><p><strong>{dayLabel(edit.day)}</strong></p><p>All ideas will stay saved. You can add them to the plan again anytime.</p></ActionForm></div>:null}<div hidden={edit.deleting}><ActionForm key="edit" label="Save day" secondary={<button type="button" className="text-button delete-day-button" onClick={()=>setEdit({...edit,deleting:true})}>Delete day</button>} onSubmit={async f=>{await act('editDay',{id:edit.day.id,revision:edit.revision,title:field(f,'title'),date:field(f,'date')||null});setEdit(null);}}><label>Day name <span>(optional)</span><input name="title" data-autofocus maxLength={120} defaultValue={dayName(edit.day)} placeholder={edit.day.auto_title||'Leave blank to name it from your ideas'}/></label><label>Date <span className="optional">(optional)</span><input type="date" name="date" defaultValue={edit.day.date||''}/></label></ActionForm></div>
  </Dialog>:null}
  {stop&&activeIdea?<ScheduleIdea state={state} act={act} timingLabel="Time or note" ideas={stop.item||!stop.day_id?[activeIdea]:unscheduled} ideaId={activeIdea.id} dayId={stop.day_id} onClose={()=>setStop(null)} onSaved={dayId=>{setStop(null);if(dayId){if(focusDay&&focusDay!==dayId){onDay(dayId);return;}setReveal({id:dayId,stamp:Date.now()});}}}/>:null}
 </section>;
}
