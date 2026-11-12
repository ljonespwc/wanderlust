'use client';
import {useEffect,useRef,useState,type DragEvent} from 'react';
import {CalendarCheck,CalendarMinus,Check,ChevronDown,GripVertical,Info,LockKeyhole,MapPin,Pencil,Plus,Search,Sparkles,Undo2,Utensils} from 'lucide-react';
import {ActionForm,Dialog,type Act} from './shared';
import {IdeaPhoto,categoryStyle} from './IdeaPhoto';
import {FlightVisual} from './Flights';
import {MotionList} from './Delight';
import {isPassed} from '@/lib/companion-types';
import type {AppState,Day,DayItem,Idea} from '@/lib/types';
import type {DiningIntent} from './Dining';
import styles from './ArrangePlan.module.css';

type Destination={dayId:string|null;beforeId:string|null};
type Picked={idea:Idea;item?:DayItem;nextId:string|null;revision:number};
type Notice={text:string;undo?:{picked:Picked;destination:Destination;revision:number}};
type Props={state:AppState;act:Act;onOpen:(id:string)=>void;onEdit:(day:Day)=>void;onSchedule:(idea:Idea,item?:DayItem)=>void;onDay:(id:string)=>void;onDining:(intent:DiningIntent)=>void;onPlanDay:(day?:Day)=>void;onJob:(id:string)=>void;onAddIdea:()=>void};
const movable=(idea:Idea)=>idea.category!=='flight'&&!(idea.category==='stay'&&idea.booked);

// This optional desktop view shares the saved plan and existing edit dialogs.
// All drag state is temporary; nothing is saved until a valid drop is accepted.
export function ArrangePlan({state,act,onOpen,onEdit,onSchedule,onDay,onDining,onPlanDay,onJob,onAddIdea}:Props){
 const [search,setSearch]=useState(''),[category,setCategory]=useState('all');
 const [expandedId,setExpandedId]=useState<string|null>(null);
 const [dragging,setDragging]=useState(''),[target,setTarget]=useState<Destination|null>(null),[busy,setBusy]=useState(false);
 const [removal,setRemoval]=useState<Picked|null>(null),[notice,setNotice]=useState<Notice|null>(null);
 const picked=useRef<Picked|null>(null),saving=useRef(false);
 const ideas=state.ideas.filter(i=>!isPassed(i)),byId=new Map(ideas.map(i=>[i.id,i]));
 const stops=new Map(state.dayItems.map(item=>[item.idea_id,item]));
 const available=ideas.filter(movable),filtered=available.filter(i=>(category==='all'||i.category===category)&&`${i.title} ${i.location}`.toLowerCase().includes(search.trim().toLowerCase()));
 const unused=filtered.filter(i=>!stops.has(i.id)),used=filtered.filter(i=>stops.has(i.id));
 const pending=state.jobs.filter(j=>j.planning&&!j.planning.applied_day_id&&!j.planning.dismissed);
 function clearDrag(){picked.current=null;setDragging('');setTarget(null);}
 useEffect(()=>{const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape')clearDrag();};window.addEventListener('keydown',cancel);return()=>window.removeEventListener('keydown',cancel);},[]);
 function snapshot(idea:Idea):Picked{
  const item=stops.get(idea.id),siblings=state.dayItems.filter(i=>i.day_id===item?.day_id&&byId.has(i.idea_id));
  return {idea,item:item?{...item}:undefined,nextId:item?siblings[siblings.findIndex(i=>i.id===item.id)+1]?.id||null:null,revision:state.trip!.revision};
 }
 function start(e:DragEvent<HTMLButtonElement>,idea:Idea){
  if(saving.current||!movable(idea)){e.preventDefault();return;}
  picked.current=snapshot(idea);setDragging(idea.id);setExpandedId(null);
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-wanderlust-idea',idea.id);
  const card=e.currentTarget.closest<HTMLElement>('[data-arrange-handle-row]')||e.currentTarget.closest<HTMLElement>('[data-arrange-card]');if(card)e.dataTransfer.setDragImage(card,25,25);
 }
 function highlight(destination:Destination){setTarget(current=>current?.dayId===destination.dayId&&current?.beforeId===destination.beforeId?current:destination);}
 function overDay(e:DragEvent<HTMLElement>,dayId:string){
  if(!picked.current||saving.current)return;e.preventDefault();e.dataTransfer.dropEffect='move';
  const rows=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-drop-stop]')).filter(el=>el.dataset.idea!==picked.current?.idea.id);
  const before=rows.find(el=>{const r=el.getBoundingClientRect();return e.clientY<r.top+r.height/2;});
  highlight({dayId,beforeId:before?.dataset.dropStop||null});
 }
 async function place(from:Picked,to:Destination){
  if(saving.current)return;
  if(from.item?.day_id===to.dayId&&(to.beforeId===from.item.id||to.beforeId===from.nextId))return;
  if(!from.item&&!to.dayId)return;
  saving.current=true;setBusy(true);
  try{
   const result=await act('schedule',{idea_id:from.idea.id,day_id:to.dayId,expected:from.item?{day_id:from.item.day_id,timing:from.item.timing}:null,placement:{before_id:to.beforeId,revision:from.revision}});
   const dayNumber=state.days.findIndex(d=>d.id===to.dayId)+1;
   setNotice({text:dayNumber?`${from.item?'Moved':'Added'} to Day ${dayNumber}`:'Back in Ideas',undo:{picked:from,destination:to,revision:Number(result.revision)}});
  }finally{saving.current=false;setBusy(false);}
 }
 function drop(e:DragEvent<HTMLElement>,to:Destination){
  const from=picked.current;if(!from||saving.current)return;e.preventDefault();e.stopPropagation();clearDrag();
  if(!to.dayId&&from.item){setRemoval(from);return;}
  void place(from,to).catch(()=>{});
 }
 async function undo(){
  if(!notice?.undo||saving.current)return;const {picked:from,destination,revision}=notice.undo;
  saving.current=true;setBusy(true);
  try{
   await act('schedule',{idea_id:from.idea.id,day_id:from.item?.day_id||null,timing:from.item?.timing||'',expected:destination.dayId?{day_id:destination.dayId,timing:from.item?.timing||''}:null,placement:{before_id:from.nextId,revision}});
   setNotice({text:'Move undone.'});
  }catch{/* The shared action shows the conflict or connection error. */}finally{saving.current=false;setBusy(false);}
 }
 function handle(idea:Idea,where:string){return <button className={styles.grip} draggable={!busy} disabled={busy} aria-label={`Move ${idea.title} ${where}`} title="Drag to move, or click for options" onDragStart={e=>start(e,idea)} onDragEnd={clearDrag} onClick={()=>onSchedule(idea,stops.get(idea.id))}><GripVertical size={21}/></button>;}
 function ideaRow(idea:Idea){
  const stop=stops.get(idea.id),day=state.days.find(d=>d.id===stop?.day_id),dayNumber=state.days.findIndex(d=>d.id===day?.id)+1;
  return <article key={idea.id} data-motion-key={idea.id} data-arrange-card className={`${styles.idea} ${stop?styles.used:''} ${dragging===idea.id?styles.dragging:''}`}>
   {handle(idea,'from ideas')}<Photo key={idea.media[0]?.id||idea.id} idea={idea}/><button className={styles.ideaCopy} onClick={()=>onOpen(idea.id)}><span className={styles.name}>{idea.title}</span>{day?<span className={styles.assigned}><CalendarCheck size={15}/><span>Day {dayNumber} · {day.title}</span></span>:<span className={styles.kind}>{categoryStyle[idea.category].label}</span>}</button>
  </article>;
 }
 return <div className={styles.frame} aria-busy={busy}>
  <aside className={`${styles.sidebar} ${target?.dayId===null&&dragging?styles.returnTarget:''}`} aria-label="Ideas to arrange" data-drop-target="ideas" onDragOver={e=>{if(picked.current?.item&&!saving.current){e.preventDefault();e.dataTransfer.dropEffect='move';highlight({dayId:null,beforeId:null});}}} onDrop={e=>drop(e,{dayId:null,beforeId:null})}>
   <div className={styles.sideTop}>
   <div className={styles.sideHeading}><h3>Your ideas</h3><button className="text-button" onClick={onAddIdea}><Plus size={18}/>Add an idea</button></div>
   {notice?<div className={styles.notice} role="status"><span><Check size={17}/>{notice.text}</span>{notice.undo?<button disabled={busy||Boolean(dragging)} onClick={()=>void undo()}><Undo2 size={18}/>Undo last move</button>:null}</div>:null}
   <p className={styles.hint}>{dragging&&picked.current?.item?'Drop here to take it out of the day.':'Drag an idea into the plan.'}</p>
   <div className={styles.filters}><label><Search size={18}/><input aria-label="Find an idea to arrange" placeholder="Find an idea" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Type of idea to arrange" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All types</option>{Object.entries(categoryStyle).filter(([key])=>key!=='flight').map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>
   </div>
   <div className={styles.ideaGroups}>
   {!filtered.length?<p className={styles.empty}>{search||category!=='all'?'No matching ideas.':'Add an idea whenever something catches your eye.'}</p>:<>
    <section aria-label="Ready to add"><h4 className={styles.groupTitle}>Ready to add <span>{unused.length}</span></h4>{unused.length?<MotionList className={styles.ideaList}>{unused.map(ideaRow)}</MotionList>:<p className={styles.empty}>Everything here has a day.</p>}</section>
    {used.length?<section aria-label="Already in the plan"><h4 className={styles.groupTitle}>In the plan <span>{used.length}</span></h4><MotionList className={styles.ideaList}>{used.map(ideaRow)}</MotionList></section>:null}
   </>}
   </div>
  </aside>
  <div className={styles.days} aria-label="Drag-and-drop plan">
   {pending.length?<section className={styles.drafts} aria-label="Scout day drafts">{pending.map(job=><button key={job.id} className="text-button" onClick={()=>onJob(job.id)}><Sparkles size={19}/><span>{job.planning!.draft?.title||job.planning!.title}</span><span>{job.status==='ready'?'Review draft':job.status==='researching'?'Planning…':job.status==='queued'?'Up next':'Open draft'}</span></button>)}</section>:null}
   {!state.days.length?<div className={styles.firstDay}><h3>A day to look forward to.</h3><button className="primary" onClick={()=>onPlanDay()}><Plus size={19}/>Add a day</button></div>:null}
   {state.days.map((day,index)=>{
    const items=state.dayItems.filter(item=>item.day_id===day.id&&byId.has(item.idea_id));
    const active=Boolean(dragging&&target?.dayId===day.id);
    return <section key={day.id} className={`${styles.day} ${active?styles.dropDay:''}`} aria-label={`Day ${index+1}: ${day.title}`} data-drop-day={day.id} onDragOver={e=>overDay(e,day.id)} onDrop={e=>drop(e,target?.dayId===day.id?target:{dayId:day.id,beforeId:null})}>
     <header className={styles.dayHeading}><span className={styles.dayNumber}>{String(index+1).padStart(2,'0')}</span><h3><button onClick={()=>onDay(day.id)}>{day.title}</button></h3><span className={styles.date}>{day.date?new Date(day.date+'T12:00:00').toLocaleDateString('en-CA',{month:'short',day:'numeric'}):'Date flexible'}</span><button className={styles.editDay} aria-label={`Edit ${day.title}`} title="Edit day" onClick={()=>onEdit(day)}><Pencil size={17}/></button></header>
     <div className={styles.dayBody}><MotionList className={styles.stops}>{items.map(item=>{
      const idea=byId.get(item.idea_id)!,canDrag=movable(idea),Icon=categoryStyle[idea.category].Icon,expanded=expandedId===idea.id,previewId=`arrange-preview-${idea.id}`;
      return <article key={item.id} data-motion-key={item.id} data-arrange-card data-drop-stop={item.id} data-idea={idea.id} className={`${styles.stop} ${dragging===idea.id?styles.dragging:''} ${active&&target?.beforeId===item.id?styles.before:''}`}>
       <div className={styles.stopSummary} data-arrange-handle-row>
       {canDrag?handle(idea,`from ${day.title}`):<span className={styles.locked} title="Use the booking details to change dates"><LockKeyhole size={17}/></span>}
       <button className={styles.stopToggle} aria-expanded={expanded} aria-controls={previewId} onClick={()=>setExpandedId(expanded?null:idea.id)}><span className={`${styles.stopIcon} category-${idea.category}`}><Icon size={21}/></span><span className={styles.stopName}>{idea.title}</span><ChevronDown className={styles.chevron} size={17}/></button>
       <button className={styles.timing} aria-label={`Edit time and day for ${idea.title}`} onClick={()=>onSchedule(idea,item)}>{item.timing||'Set time'}<Pencil size={14}/></button>
       </div>
       <div className={styles.preview} id={previewId} hidden={!expanded}>
        {expanded?<><div className={`${styles.previewContent} ${idea.category==='flight'?styles.flightPreview:''}`}>
         {idea.category==='flight'?idea.details._flight==='1'?<FlightVisual details={idea.details} booked={Boolean(idea.booked)}/>:null:<IdeaPhoto idea={idea}/>}
         {idea.location||idea.note?<div className={styles.previewText}>{idea.location?<p className={styles.location}><MapPin size={17}/><span>{idea.location}</span></p>:null}{idea.note?<p className={styles.description}>{idea.note}</p>:null}</div>:null}
        </div><div className={styles.previewActions} aria-label={`Actions for ${idea.title}`}>
         <button disabled={busy} onClick={()=>onSchedule(idea,item)}><Pencil size={17}/>Time &amp; day</button>
         {canDrag?<button disabled={busy} onClick={()=>setRemoval(snapshot(idea))}><CalendarMinus size={17}/>Remove from plan</button>:null}
         <button onClick={()=>onOpen(idea.id)}><Info size={17}/>All details</button>
        </div></>:null}
       </div>
      </article>;
     })}</MotionList>
     <div className={`${styles.landing} ${active&&!target?.beforeId?styles.landingActive:''}`} aria-hidden={items.length>0&&!dragging}>{!items.length?'Drop an idea here':active&&!target?.beforeId?'Drop here':''}</div>
     <div className={styles.dayActions}><button className="text-button" onClick={()=>onDining({day_id:day.id})}><Utensils size={17}/>Find food</button><button className="text-button" onClick={()=>onPlanDay(day)}><Sparkles size={17}/>Ask Scout</button></div>
     </div>
    </section>;
   })}
  </div>
  {removal?<Dialog title="Remove from this day?" onClose={()=>{if(!busy)setRemoval(null);}}><ActionForm label="Remove from plan" busyLabel="Removing…" secondary={<button className="text-button" type="button" disabled={busy} data-autofocus onClick={()=>setRemoval(null)}>Keep in day</button>} onSubmit={async()=>{await place(removal,{dayId:null,beforeId:null});setRemoval(null);}}><p><strong>{removal.idea.title}</strong></p><p>It’ll stay saved in Ideas.</p></ActionForm></Dialog>:null}
 </div>;
}

function Photo({idea}:{idea:Idea}){
 const [failed,setFailed]=useState(false),Icon=categoryStyle[idea.category].Icon;
 return <span className={styles.photo}>{idea.media[0]&&!failed?<img key={idea.media[0].id} src={`/api/media/${idea.media[0].id}`} alt="" draggable={false} loading="lazy" onError={()=>setFailed(true)}/>:<Icon size={25}/>}</span>;
}
