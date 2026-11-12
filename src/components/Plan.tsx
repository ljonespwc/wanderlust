'use client';
import { useEffect, useRef, useState } from 'react';
import {FlightVisual} from './Flights';
import {ArrangePlan} from './ArrangePlan';
import {stayDates,stayingOn} from '@/lib/bookings';
import {isPassed} from '@/lib/companion-types';
import { Plus, ChevronDown, Printer, CalendarDays, CalendarMinus, ArrowUpDown, ArrowUpRight, Info, Check, Pencil, Sparkles, ArrowRight, X, RotateCcw, Utensils, Map, List, MapPin } from 'lucide-react';
import { ActionForm, Dialog, field, type Act } from './shared';

import {MotionList,ScoutWait,scrollToDay} from './Delight';
import {ScheduleIdea} from './ScheduleIdea';
import type {DiningIntent} from './Dining';
import {TripMap} from './TripMap';
import {IdeaPhoto,categoryStyle} from './IdeaPhoto';
import {useFormDraft} from './Workspace';
import type { AppState, Day, DayItem, Idea } from '@/lib/types';

export function Plan({state,act,onOpen,onDining,onPlanDay,onDay,onJob,focusDay,onDayDeleted,arrange=false,onArrange,onAddIdea}:{state:AppState;act:Act;onOpen:(id:string)=>void;onDining:(intent?:DiningIntent)=>void;onPlanDay:(day?:Day)=>void;onDay:(id:string)=>void;onJob:(id:string)=>void;focusDay?:string;onDayDeleted?:()=>void;arrange?:boolean;onArrange?:(enabled:boolean)=>void;onAddIdea?:()=>void}) {
 const [mapView,setMapView]=useState(false),[highlight,setHighlight]=useState(''),[desktop,setDesktop]=useState(false);
 useEffect(()=>{const media=window.matchMedia('(min-width: 1050px) and (pointer: fine)');const update=()=>setDesktop(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 const arranging=Boolean(arrange&&desktop&&!focusDay&&onAddIdea);
 const viewKey=`${state.user.id}:plan:${state.trip!.id}`;
 const [openDays,setOpenDays]=useFormDraft<string[]>(`${viewKey}:days`,[]),[showUnscheduled,setShowUnscheduled]=useFormDraft(`${viewKey}:unscheduled`,false);
 function revealDay(id:string){setOpenDays(days=>days.includes(id)?days:[...days,id]);}

 const [edit,setEdit]=useState<{day:Day;revision:number;deleting?:boolean}|null>(null),[stop,setStop]=useState<{id:string;item?:DayItem;day_id?:string}|null>(null);
 const [removal,setRemoval]=useState<{idea:Idea;item:DayItem}|null>(null);
 const activeIdeas=state.ideas.filter(i=>!isPassed(i));
 const stays=activeIdeas.filter(i=>i.category==='stay'&&i.booked);
 const unscheduled=activeIdeas.filter(idea=>!stays.includes(idea)&&!state.dayItems.some(item=>item.idea_id===idea.id));
 const drafts=state.jobs.filter(j=>j.planning&&!j.planning.applied_day_id);
 const pending=drafts.filter(j=>!j.planning!.dismissed);
 const activeIdea=stop&&activeIdeas.find(i=>i.id===stop.id);

 return <section className="plan">
  {!focusDay?<div className="section-heading"><h2>The plan. So far.</h2>{!arranging&&state.mapsReady?<div className="map-view-switch no-print" aria-label="Plan view"><button aria-pressed={!mapView} onClick={()=>setMapView(false)}><List size={19}/>List</button><button aria-pressed={mapView} onClick={()=>setMapView(true)}><Map size={19}/>Map</button></div>:null}{desktop&&onArrange?<button className="secondary no-print" onClick={()=>{setMapView(false);onArrange(!arranging);}}>{arranging?<List size={19}/>:<ArrowUpDown size={19}/>}<span>{arranging?"Use current view":"Try drag & drop"}</span></button>:null}{!arranging?<button className="secondary no-print" onClick={()=>window.print()}><Printer size={19}/>Print trip</button>:null}</div>:null}
  {!focusDay&&stays.length?<section className="plan-stays" aria-label="Where we’re staying"><h3>Where we’re staying</h3><div>{stays.map(idea=><button className="plan-stay" key={idea.id} onClick={()=>onOpen(idea.id)}>{idea.media[0]?<img src={`/api/media/${idea.media[0].id}`} alt=""/>:<span className="stay-picture"><MapPin size={27}/></span>}<span className="stay-copy"><strong>{idea.title}</strong><span>{stayDates(idea)}</span>{idea.location?<span>{idea.location}</span>:null}</span><ArrowUpRight size={20}/></button>)}</div></section>:null}
  {arranging?<ArrangePlan key={state.trip!.id} state={state} act={act} onOpen={onOpen} onEdit={day=>setEdit({day,revision:state.trip!.revision})} onSchedule={(idea,item)=>setStop({id:idea.id,item})} onDay={onDay} onDining={onDining} onPlanDay={onPlanDay} onJob={onJob} onAddIdea={onAddIdea!}/>:null}
  {mapView&&!arranging&&state.mapsReady?<TripMap state={state} ideas={activeIdeas} act={act} onOpen={onOpen} onDining={onDining} planning/>:null}<div className={`${mapView||arranging?'print-plan ':''}plan-layout compact-plan${focusDay&&!unscheduled.length?' single-day':''}`}>
   <MotionList className="days">
    {!focusDay&&!state.days.length&&!pending.length?<div className="first-day"><CalendarDays size={40}/><h3>Where should our first day take us?</h3><button className="primary" onClick={()=>onPlanDay()}>Plan our first day<ArrowRight size={19}/></button></div>:null}
    {!focusDay&&pending.length?<div className="plan-drafts no-print" aria-label="Day drafts">{pending.map(job=><article className="plan-draft-card" key={job.id}>
     {['queued','researching'].includes(job.status)?<ScoutWait kind="day"/>:null}<div><span className="draft-credit"><Sparkles size={17}/>{job.status==='ready'?'Draft from Scout':job.status==='queued'?'Scout is up next':job.status==='researching'?'Scout is planning…':'Needs another try'}</span><h3>{job.planning!.draft?.title||job.planning!.title}</h3><p>{job.brief}</p>{job.error?<p className="form-error">{job.error}</p>:null}</div>
     <div className="plan-draft-actions">{job.status==='ready'?<button className="secondary" onClick={()=>onJob(job.id)}>Review draft<ArrowRight size={18}/></button>:['queued','researching'].includes(job.status)?<button className="text-button" onClick={()=>void act('cancelJob',{id:job.id}).catch(()=>{})}>Cancel</button>:<button className="secondary" onClick={()=>void act('retryJob',{id:job.id}).catch(()=>{})}><RotateCcw size={17}/>Try again</button>}{!['queued','researching'].includes(job.status)?<button className="icon-button" aria-label={`Dismiss draft ${job.planning!.draft?.title||job.planning!.title}`} onClick={()=>void act('dismissDayDraft',{job_id:job.id,dismissed:true}).catch(()=>{})}><X size={20}/></button>:null}</div>
    </article>)}</div>:null}
    {state.days.filter(day=>!focusDay||day.id===focusDay).map((day,dayIndex)=>{
     const items=state.dayItems.filter(item=>item.day_id===day.id),expanded=Boolean(focusDay)||openDays.includes(day.id);
     const date=day.date?new Date(day.date+'T12:00:00').toLocaleDateString('en-CA',{month:'short',day:'numeric'}):'Date flexible';
     return <section className={`day compact-day${highlight===day.id?' destination-glow':''}`} onAnimationEnd={event=>{if(event.target===event.currentTarget)setHighlight('');}} data-motion-key={day.id} key={day.id} id={`day-${day.id}`}>
      <header>{!focusDay?<h3><button className="day-toggle" aria-expanded={expanded} aria-controls={`day-content-${day.id}`} onClick={()=>setOpenDays(days=>expanded?days.filter(id=>id!==day.id):[...days,day.id])}>
       <span className="day-number" aria-hidden="true">{String(dayIndex+1).padStart(2,'0')}</span><span className="day-heading-copy"><span className="compact-day-title">{day.title}</span><span className="day-date">{date}</span></span><span className="day-idea-count">{items.length?`${items.length} ${items.length===1?'idea':'ideas'}`:''}</span><ChevronDown className="plan-chevron" size={21} aria-hidden="true"/>
      </button></h3>:<><span className="day-date"><CalendarDays size={17}/>{date}</span><button className="text-button no-print" onClick={()=>setEdit({day,revision:state.trip!.revision})}><Pencil size={16}/>Edit day</button></>}</header>
      <div className="day-content" id={`day-content-${day.id}`} hidden={!expanded}>
       {!focusDay?<div className="compact-day-tools no-print"><button className="text-button" onClick={()=>setEdit({day,revision:state.trip!.revision})}><Pencil size={16}/>Edit day</button><button className="text-button" onClick={()=>onDay(day.id)}>Open day</button></div>:null}
       {activeIdeas.filter(i=>stayingOn(i,day.date)).map(i=><button key={i.id} className="day-stay-note text-button" onClick={()=>onOpen(i.id)}><MapPin size={16}/>Staying at {i.title}</button>)}
       <MotionList className="day-stops">{items.map((item,index)=>{
        const idea=state.ideas.find(idea=>idea.id===item.idea_id);if(!idea)return null;
        return <PlanIdea key={item.id} draftKey={`${viewKey}:idea:${idea.id}`} idea={idea} active={expanded} item={item} onOpen={()=>onOpen(idea.id)} onSchedule={()=>setStop({id:idea.id,item})} onRemove={()=>setRemoval({idea,item})} canUp={index>0} canDown={index<items.length-1} onMove={direction=>act('schedule',{idea_id:idea.id,day_id:day.id,direction,expected:{day_id:item.day_id,timing:item.timing}})}/>;
       })}</MotionList>
       {!items.length?<p className="day-empty">Nothing planned yet.</p>:null}
       {unscheduled.length||!focusDay?<div className="day-actions no-print" role="group" aria-label="Day actions">{unscheduled.length?<button className="text-button" onClick={()=>setStop({id:unscheduled[0].id,day_id:day.id})}><Plus size={18}/>Add saved idea</button>:null}{!focusDay?<><button className="text-button" onClick={()=>onDining({day_id:day.id})}><Utensils size={18}/>Find food</button><button className="text-button" onClick={()=>onPlanDay(day)}><Sparkles size={18}/>Ask Scout</button></>:null}</div>:null}
      </div>
     </section>;
    })}
    {!focusDay&&drafts.some(j=>j.planning!.dismissed)?<details className="dismissed no-print"><summary>Set-aside drafts</summary>{drafts.filter(j=>j.planning!.dismissed).map(j=><div key={j.id}><span>{j.planning!.draft?.title||j.planning!.title}</span><button className="text-button" onClick={()=>void act('dismissDayDraft',{job_id:j.id,dismissed:false}).catch(()=>{})}><RotateCcw size={16}/>Bring back</button></div>)}</details>:null}
   </MotionList>
   {!focusDay||unscheduled.length?<aside className="unscheduled compact-unscheduled"><h3><button className="unscheduled-toggle" aria-expanded={showUnscheduled} aria-controls="unscheduled-content" onClick={()=>setShowUnscheduled(v=>!v)}><span>Not in the plan yet</span><span className="day-idea-count">{unscheduled.length}</span><ChevronDown className="plan-chevron" size={21} aria-hidden="true"/></button></h3><div id="unscheduled-content" hidden={!showUnscheduled}>{unscheduled.length?<MotionList className="unscheduled-list">{unscheduled.map(idea=><PlanIdea key={idea.id} draftKey={`${viewKey}:idea:${idea.id}`} idea={idea} active={showUnscheduled} onOpen={()=>onOpen(idea.id)} onSchedule={()=>setStop({id:idea.id,day_id:focusDay})}/>)}</MotionList>:<p className="day-empty">No ideas to add right now.</p>}</div></aside>:null}
  </div>
  {edit?<Dialog title={edit.deleting?'Delete this day?':'A little change of plans.'} onClose={()=>setEdit(null)}>
   {edit.deleting?<div className="delete-day-confirm"><ActionForm key="delete" label="Delete day" busyLabel="Deleting…" secondary={<button type="button" className="text-button" data-autofocus onClick={()=>setEdit({...edit,deleting:false})}>Keep day</button>} onSubmit={async()=>{
    await act('deleteDay',{id:edit.day.id,revision:edit.revision});setEdit(null);setOpenDays(days=>days.filter(id=>id!==edit.day.id));setShowUnscheduled(true);onDayDeleted?.();
   }}><p><strong>{edit.day.title}</strong></p><p>All ideas will stay saved. You can add them to the plan again anytime.</p></ActionForm></div>:null}<div hidden={edit.deleting}><ActionForm key="edit" label="Save day" secondary={<button type="button" className="text-button delete-day-button" onClick={()=>setEdit({...edit,deleting:true})}>Delete day</button>} onSubmit={async f=>{await act('editDay',{id:edit.day.id,revision:edit.revision,title:field(f,'title'),date:field(f,'date')||null,position:Number(field(f,'position'))});setEdit(null);}}><label>Day name<input name="title" data-autofocus required maxLength={120} defaultValue={edit.day.title}/></label><div className="form-row"><label>Date<input type="date" name="date" defaultValue={edit.day.date||''}/></label><label>Place in the plan<select name="position" defaultValue={state.days.findIndex(d=>d.id===edit.day.id)+1}>{state.days.map((d,index)=><option key={d.id} value={index+1}>Day {index+1}</option>)}</select></label></div></ActionForm></div>
  </Dialog>:null}
  {removal?<Dialog title="Remove from this day?" onClose={()=>setRemoval(null)}><div className="plan-removal-confirm"><ActionForm label="Remove from plan" busyLabel="Removing…" secondary={<button type="button" className="text-button" data-autofocus onClick={()=>setRemoval(null)}>Keep in day</button>} onSubmit={async()=>{
   await act('schedule',{idea_id:removal.idea.id,day_id:null,expected:{day_id:removal.item.day_id,timing:removal.item.timing}});setRemoval(null);setShowUnscheduled(true);requestAnimationFrame(()=>document.querySelector<HTMLElement>('.unscheduled-toggle')?.focus({preventScroll:true}));
  }}><p><strong>{removal.idea.title}</strong></p><p>It’ll stay saved in Ideas.</p></ActionForm></div></Dialog>:null}
  {stop&&activeIdea?<ScheduleIdea state={state} act={act} timingLabel={arranging?'Time or note':undefined} ideas={stop.item||!stop.day_id?[activeIdea]:unscheduled} ideaId={activeIdea.id} dayId={stop.day_id} onClose={()=>setStop(null)} onSaved={dayId=>{setStop(null);if(dayId){if(focusDay&&focusDay!==dayId){onDay(dayId);return;}revealDay(dayId);setHighlight(dayId);requestAnimationFrame(()=>scrollToDay(dayId));}else setShowUnscheduled(true);}}/>:null}
 </section>;
}

function PlanIdea({idea,draftKey,active,item,onOpen,onSchedule,onMove,onRemove,canUp=false,canDown=false}:{idea:Idea;draftKey:string;active:boolean;item?:DayItem;onOpen:()=>void;onSchedule:()=>void;onMove?:(direction:'up'|'down')=>Promise<unknown>;onRemove?:()=>void;canUp?:boolean;canDown?:boolean}){
 const [expanded,setExpanded]=useFormDraft(draftKey,false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const {Icon,label}=categoryStyle[idea.category];
 const moveMenu=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  if(!expanded||!active){if(moveMenu.current)moveMenu.current.open=false;return;}
  function close(event:PointerEvent){if(moveMenu.current&&!moveMenu.current.contains(event.target as Node))moveMenu.current.open=false;}
  document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);
 },[expanded,active]);
 function closeMove(){if(moveMenu.current){moveMenu.current.open=false;moveMenu.current.querySelector('summary')?.focus({preventScroll:true});}}
 async function move(direction:'up'|'down'){if(!onMove||busy)return;closeMove();setBusy(true);setError('');try{await onMove(direction);}catch(e){setError(e instanceof Error?e.message:'Could not move this idea.');}finally{setBusy(false);}}

 return <article data-motion-key={idea.id} className={`plan-stop compact-stop category-${idea.category}${expanded?' is-expanded':''}${idea.booked?' booked':''}`}>
  <button className="plan-stop-toggle" aria-expanded={expanded} aria-controls={`stop-details-${idea.id}`} onClick={()=>setExpanded(v=>!v)}><Icon className="plan-category-icon" size={21} aria-label={label}/><span className="compact-stop-heading"><span className="compact-stop-title">{idea.title}{idea.booked?<span className="plan-booked"><Check size={15} aria-hidden="true"/>Booked</span>:null}</span><span className="plan-time">{item?.timing}</span></span><ChevronDown className="plan-chevron" size={19} aria-hidden="true"/></button>
  {idea.category==='flight'&&idea.details._flight==='1'?<FlightVisual details={idea.details}/>:null}
  <div className="plan-stop-details no-print" id={`stop-details-${idea.id}`} hidden={!expanded}>
   {expanded&&active?<><div className="plan-stop-description">{idea.category!=='flight'?<IdeaPhoto idea={idea} onOpen={onOpen}/>:null}<div className="stop-text">{idea.location?<p className="plan-stop-location"><MapPin size={17}/>{idea.location}</p>:null}{idea.note?<p className="plan-stop-note">{idea.note}</p>:null}</div></div>
   <div className="plan-stop-actions"><button className="text-button" onClick={onOpen}><Info size={16} aria-hidden="true"/>All details</button><button className="text-button" disabled={busy} onClick={onSchedule}>{item?<Pencil size={16} aria-hidden="true"/>:<Plus size={16} aria-hidden="true"/>}{item?'Time & day':'Add to the plan'}</button>{onRemove?<button className="text-button" disabled={busy} onClick={onRemove}><CalendarMinus size={16} aria-hidden="true"/>Remove from plan</button>:null}{onMove?<details ref={moveMenu} className="suggestion-menu plan-move" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closeMove();}}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false;}}><summary className="text-button" aria-label={`Move ${idea.title}`}><ArrowUpDown size={16} aria-hidden="true"/>{busy?'Moving…':'Move'}</summary><div className="suggestion-menu-items"><button type="button" disabled={!canUp||busy} onClick={()=>void move('up')}>Earlier</button><button type="button" disabled={!canDown||busy} onClick={()=>void move('down')}>Later</button></div></details>:null}</div>{error?<p role="alert" className="form-error">{error}</p>:null}</>:null}
  </div>
  <div className="plan-stop-print print-only">{idea.location?<p>{idea.location}</p>:null}{idea.url?<a className="print-source" href={idea.url}>View source</a>:null}</div>
 </article>;
}
