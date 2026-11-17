'use client';
import {isTransportCategory} from '@/lib/types';
import {RemoveFromPlanForm} from './ScheduleIdea';
import {useEffect,useEffectEvent,useRef,useState,type DragEvent,type PointerEvent as ReactPointerEvent} from 'react';
import {ArrowDown,ArrowDownUp,ArrowRightLeft,ArrowUp,CalendarCheck,CalendarDays,CalendarMinus,Check,ChevronDown,GripVertical,Info,LoaderCircle,LockKeyhole,MapPin,Pencil,Plus,Search,Sparkles,Star,TriangleAlert,Undo2,Utensils} from 'lucide-react';
import {Dialog,type Act} from './shared';
import {IdeaPhoto,categoryStyle} from './IdeaPhoto';
import {DayCategorySummary} from './DayCategorySummary';
import {daySummary,featuredDayStop} from '@/lib/day-summary';
import {TripPagePhoto} from './TripPagePhoto';
import {TrainVisual} from './Trains';
import {FlightVisual} from './Flights';
import {MomentBurst,MotionList,scrollToDay} from './Delight';
import {isPassed,hasPriority,prioritiesFirst} from '@/lib/companion-types';
import {stayingOn} from '@/lib/bookings';
import {readPlanView} from '@/lib/journeys';
import {dayDisplayName,dayDateLabel,dayLabel,duplicateDayDates,missingDaysLabel,conflictingDayDates,moveDayBefore,sortDatedDays,tripDayDates,fixedBookingDays,cascadeDayDates,type DaySnapshot} from '@/lib/day-order';
import type {AppState,Day,DayItem,Idea} from '@/lib/types';
import type {DiningIntent} from './Dining';
import styles from './ArrangePlan.module.css';

type Destination={dayId:string|null;beforeId:string|null};
type Picked={idea:Idea;item?:DayItem;nextId:string|null;revision:number};
type DayOrder={ids:string[];days:DaySnapshot[];revision:number};
type Notice={dayId:string;text:string;undo?:{picked:Picked;destination:Destination;revision:number};dayUndo?:DayOrder};
type Props={state:AppState;act:Act;onOpen:(id:string)=>void;onEdit:(day:Day)=>void;onSchedule:(idea:Idea,item?:DayItem)=>void;onDining:(intent:DiningIntent)=>void;onPlanDay:(day?:Day)=>void;onAddIdea?:()=>void;onScout?:()=>void;onAddSaved?:(dayId:string)=>void;focusDay?:string;revealDay?:{id:string;stamp:number}};
const movable=(idea:Idea)=>!isTransportCategory(idea.category)&&!(idea.category==='stay'&&idea.booked);

// Desktop dragging and smaller-screen actions share the same saved plan.
// All drag state is temporary; nothing is saved until a valid drop is accepted.
export function ArrangePlan({state,act,onOpen,onEdit,onSchedule,onDining,onPlanDay,onAddIdea,onScout,onAddSaved,focusDay,revealDay}:Props){
 const scope=JSON.stringify([state.user.id,state.trip!.id,focusDay||null]);
 const entryUrl=useRef(typeof window==='undefined'?'':location.pathname+location.search);
 const [view,setView]=useState(()=>readPlanView(scope,typeof window==='undefined'?undefined:history.state?.plan));
 const {search,category,expandedId}=view,openDays=new Set(view.openDays);
 const setSearch=(search:string)=>setView(current=>({...current,search}));
 const setCategory=(category:string)=>setView(current=>({...current,category}));
 const setExpandedId=(expandedId:string|null)=>setView(current=>({...current,expandedId}));
 const setOpenDays=(update:(days:Set<string>)=>Set<string>)=>setView(current=>({...current,openDays:[...update(new Set(current.openDays))]}));
 const [peekDay,setPeekDay]=useState<string|null>(null),[arrivedId,setArrivedId]=useState<string|null>(null);
 const [dragging,setDragging]=useState(''),[target,setTarget]=useState<Destination|null>(null),[busy,setBusy]=useState(false);
 const [savingDay,setSavingDay]=useState<string|null>(null);
 const [removal,setRemoval]=useState<Picked|null>(null),[notice,setNotice]=useState<Notice|null>(null);
 const picked=useRef<Picked|null>(null),saving=useRef(false),didDrag=useRef(false);
 const dayPicked=useRef<(DayOrder&{id:string})|null>(null),daysElement=useRef<HTMLDivElement>(null);
 const dayPointer=useRef<{pointerId:number|null;touchId:number|null;hold:ReturnType<typeof setTimeout>|null;element:HTMLElement;header:HTMLElement;preview:HTMLElement|null;offsetX:number;offsetY:number;from:DayOrder&{id:string};x:number;y:number;startX:number;startY:number;started:boolean;frame:number|null}|null>(null);
 const [draggingDay,setDraggingDay]=useState(''),[dayTarget,setDayTarget]=useState<string|null|undefined>(undefined),[dayMenu,setDayMenu]=useState<string|null>(null);
 const dragNames=useRef(new Map<string,string>());
 function keepDragNames(){dragNames.current=new Map(state.days.map(day=>[day.id,dayDisplayName(day)]));}
 const dateConflicts=conflictingDayDates(state.days),duplicateDates=duplicateDayDates(state.days);
 const dates=tripDayDates(state.trip!.start_date,state.trip!.end_date),plannedDates=new Set(state.days.map(day=>day.date));
 const missingDates=dates.filter(date=>!plannedDates.has(date));
 const dateFormatter=new Intl.DateTimeFormat('en-CA',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
 const setupRange=dates.length?dateFormatter.formatRange(new Date(dates[0]),new Date(dates.at(-1)!)):'';
 const hover=useRef<{dayId:string;timer:ReturnType<typeof setTimeout>|null}|null>(null),arrivalTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const ideas=state.ideas.filter(i=>!isPassed(i)),byId=new Map(ideas.map(i=>[i.id,i]));
 const stops=new Map(state.dayItems.map(item=>[item.idea_id,item]));
 const fixedDays=fixedBookingDays(state.days,state.dayItems,ideas),flexibleDays=state.days.filter(day=>!fixedDays.has(day.id));
 const available=ideas.filter(movable),filtered=available.filter(i=>(category==='all'||i.category===category)&&`${i.title} ${i.location}`.toLowerCase().includes(search.trim().toLowerCase()));
 const unused=prioritiesFirst(filtered.filter(i=>!stops.has(i.id))),used=filtered.filter(i=>stops.has(i.id));
 useEffect(()=>{
  // A navigation changes the URL before this component unmounts. Never write
  // the departing Plan's state into the destination's history entry.
  if(location.pathname+location.search===entryUrl.current)history.replaceState({...history.state,plan:{scope,...view}},'');
 },[scope,view]);
 useEffect(()=>{
  const restore=()=>{if(location.pathname+location.search===entryUrl.current)setView(readPlanView(scope,history.state?.plan));};
  window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);
 },[scope]);
 useEffect(()=>{if(!revealDay)return;setOpenDays(current=>new Set(current).add(revealDay.id));const frame=requestAnimationFrame(()=>scrollToDay(revealDay.id));return()=>cancelAnimationFrame(frame);},[revealDay]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(current=>current===notice?null:current),notice.undo||notice.dayUndo?10_000:3000);return()=>clearTimeout(timer);},[notice]);
 useEffect(()=>{setNotice(current=>current?.dayUndo&&current.dayUndo.revision!==state.trip!.revision?null:current);},[state.trip!.revision]);
 function clearHover(){if(hover.current?.timer)clearTimeout(hover.current.timer);hover.current=null;setPeekDay(null);}
 function clearDrag(){stopDayPointer();clearHover();picked.current=null;dayPicked.current=null;setDragging('');setTarget(null);setDraggingDay('');setDayTarget(undefined);}
 useEffect(()=>{const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape'){clearDrag();setDayMenu(null);}};window.addEventListener('keydown',cancel);return()=>{stopDayPointer();window.removeEventListener('keydown',cancel);if(hover.current?.timer)clearTimeout(hover.current.timer);if(arrivalTimer.current)clearTimeout(arrivalTimer.current);};},[]);
 useEffect(()=>{if(!dayMenu)return;const close=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('[data-day-menu]'))setDayMenu(null);};window.addEventListener('pointerdown',close);return()=>window.removeEventListener('pointerdown',close);},[dayMenu]);
 async function createTripDays(){
  if(saving.current)return;
  saving.current=true;setBusy(true);setDayMenu(null);
  try{
   const result=await act('createTripDays',{trip_id:state.trip!.id,start_date:state.trip!.start_date,end_date:state.trip!.end_date});
   const ids=result.dayIds as string[];
   if(ids.length){
    setNotice({dayId:ids[0],text:`${ids.length} ${ids.length===1?'day':'days'} added.`});
    if(!state.days.length)requestAnimationFrame(()=>document.getElementById(`day-${ids[0]}`)?.querySelector<HTMLButtonElement>('button[aria-controls]')?.focus({preventScroll:true}));
   }
  }catch{/* The shared action shows the conflict or connection error. */}finally{saving.current=false;setBusy(false);setSavingDay(null);}
 }
 function daySnapshot():DayOrder{return {ids:state.days.map(day=>day.id),days:state.days.map(({id,title,date})=>({id,title,date})),revision:state.trip!.revision};}
 async function reorderDays(from:DayOrder,ids:string[],dayId:string,text='Day moved',cascade=true){
  if(saving.current||ids.every((id,index)=>id===from.ids[index]))return;
  saving.current=true;setBusy(true);setSavingDay(dayId);setNotice(null);setDayMenu(null);
  try{
   const result=await act('reorderDays',{trip_id:state.trip!.id,revision:from.revision,day_ids:ids,cascade,moved_id:dayId});
   if(!result.changed)return;
   setNotice({dayId,text:result.datesUpdated?'Day moved. Dates updated.':text,dayUndo:{...from,revision:Number(result.revision)}});
   requestAnimationFrame(()=>scrollToDay(dayId));
  }finally{saving.current=false;setBusy(false);setSavingDay(null);}
 }
 function stopDayPointer(){
  const pointer=dayPointer.current;dayPointer.current=null;
  if(!pointer)return;
  if(pointer.hold!==null)clearTimeout(pointer.hold);
  if(pointer.frame!==null)cancelAnimationFrame(pointer.frame);
  pointer.preview?.remove();
  if(pointer.pointerId!==null&&pointer.element.hasPointerCapture(pointer.pointerId))pointer.element.releasePointerCapture(pointer.pointerId);
 }
 function prepareDay(header:HTMLElement,element:HTMLElement,day:Day,x:number,y:number,pointerId:number|null,touchId:number|null=null):typeof dayPointer.current{
  if(focusDay||saving.current||fixedDays.has(day.id)||flexibleDays.length<2)return null;
  clearDrag();
  keepDragNames();
  if(pointerId!==null)element.setPointerCapture(pointerId);
  const bounds=header.getBoundingClientRect();
  return dayPointer.current={pointerId,touchId,hold:null,element,header,preview:null,offsetX:x-bounds.left,offsetY:y-bounds.top,from:{...daySnapshot(),id:day.id},x,y,startX:x,startY:y,started:false,frame:null};
 }
 function startDay(e:ReactPointerEvent<HTMLElement>,day:Day){
  if(e.pointerType!=='mouse'||e.button!==0||e.target instanceof Element&&e.target.closest('[data-no-day-drag]'))return;
  // Capture on the clicked button so a normal click still opens its contents.
  const element=e.target instanceof Element?e.target.closest<HTMLElement>('button')||e.currentTarget:e.currentTarget;
  prepareDay(e.currentTarget,element,day,e.clientX,e.clientY,e.pointerId);
 }
 function liftDay(){
  const pointer=dayPointer.current;if(!pointer||pointer.started)return;
  pointer.hold=null;pointer.started=true;didDrag.current=true;dayPicked.current=pointer.from;
  // Both input methods use the same full-card preview and date-cascade path.
  const preview=pointer.header.cloneNode(true) as HTMLElement;
  preview.classList.add(styles.dayDragPreview);preview.style.width=`${pointer.header.getBoundingClientRect().width}px`;
  preview.inert=true;preview.setAttribute('aria-hidden','true');preview.removeAttribute('data-day-header');
  for(const node of preview.querySelectorAll('[id],[aria-controls]')){node.removeAttribute('id');node.removeAttribute('aria-controls');}
  document.body.append(preview);pointer.preview=preview;
  setDayMenu(null);setDraggingDay(pointer.from.id);trackDayPointer();
 }
 function dayInsertionAt(x:number,y:number):string|null|undefined{
  const container=daysElement.current;if(!container)return undefined;
  const bounds=container.getBoundingClientRect();
  if(x<bounds.left||x>bounds.right||y<Math.max(0,bounds.top)||y>Math.min(innerHeight,bounds.bottom))return undefined;
  const rows=Array.from(container.querySelectorAll<HTMLElement>('[data-drop-day]')).filter(row=>row.dataset.dropDay!==dayPicked.current?.id);
  return rows.find(row=>{const rect=row.getBoundingClientRect();return y<rect.top+rect.height/2;})?.dataset.dropDay||null;
 }
 function trackDayPointer(){
  const pointer=dayPointer.current;if(!pointer?.started)return;
  if(pointer.preview)pointer.preview.style.transform=`translate3d(${pointer.x-pointer.offsetX}px,${pointer.y-pointer.offsetY}px,0)`;
  const before=dayInsertionAt(pointer.x,pointer.y);
  if(before===undefined)setDayTarget(undefined);
  else{
   const ids=cascadeDayDates(state.days,moveDayBefore(pointer.from.ids,pointer.from.id,before),fixedDays).map(day=>day.id);
   setDayTarget(ids[ids.indexOf(pointer.from.id)+1]||null);
   const edge=80,step=pointer.y<edge?-Math.ceil((edge-pointer.y)/5):pointer.y>innerHeight-edge?Math.ceil((pointer.y-innerHeight+edge)/5):0;
   if(step)window.scrollBy(0,step);
  }
  pointer.frame=requestAnimationFrame(trackDayPointer);
 }
 function moveDayPointer(e:ReactPointerEvent<HTMLElement>){
  const pointer=dayPointer.current;if(!pointer||pointer.pointerId!==e.pointerId)return;
  pointer.x=e.clientX;pointer.y=e.clientY;
  if(!pointer.started&&Math.hypot(pointer.x-pointer.startX,pointer.y-pointer.startY)>=7)liftDay();
  if(pointer.started)e.preventDefault();
 }
 function finishDayPointer(e:ReactPointerEvent<HTMLElement>){
  const pointer=dayPointer.current;if(!pointer||pointer.pointerId!==e.pointerId)return;
  finishDay(e.clientX,e.clientY);
 }
 function finishDay(x:number,y:number){
  const pointer=dayPointer.current;if(!pointer)return;
  const before=pointer.started?dayInsertionAt(x,y):undefined,from=pointer.from;
  clearDrag();
  if(before!==undefined)void reorderDays(from,moveDayBefore(from.ids,from.id,before),from.id).catch(()=>{});
 }
 const dayTouch=useEffectEvent((event:TouchEvent)=>{
  if(event.type==='touchstart'){
   if(event.touches.length!==1){if(dayPointer.current?.touchId!=null)clearDrag();return;}
   const target=event.target instanceof Element?event.target:null,header=target?.closest<HTMLElement>('[data-day-header][data-day-movable=true]');
   if(!header||!daysElement.current?.contains(header)||target?.closest('[data-no-day-drag]'))return;
   const day=state.days.find(day=>day.id===header.parentElement?.dataset.dropDay),touch=event.touches[0];if(!day)return;
   const pointer=prepareDay(header,header,day,touch.clientX,touch.clientY,null,touch.identifier);
   if(pointer)pointer.hold=setTimeout(()=>{if(dayPointer.current===pointer)liftDay();},350);
   return;
  }
  const pointer=dayPointer.current;if(!pointer||pointer.touchId===null)return;
  if(event.type==='touchcancel'||event.touches.length>1){clearDrag();return;}
  const touch=Array.from(event.changedTouches).find(touch=>touch.identifier===pointer.touchId);if(!touch)return;
  if(event.type==='touchend'){
   if(pointer.started&&event.cancelable)event.preventDefault();
   finishDay(touch.clientX,touch.clientY);return;
  }
  pointer.x=touch.clientX;pointer.y=touch.clientY;
  if(!pointer.started){
   // Moving before the hold completes belongs to native page scrolling.
   if(Math.hypot(pointer.x-pointer.startX,pointer.y-pointer.startY)>8)clearDrag();
  }else if(event.cancelable)event.preventDefault();else clearDrag();
 });
 const cancelDayTouch=useEffectEvent((event:Event)=>{
  const pointer=dayPointer.current;
  if(pointer&&pointer.touchId!==null&&(event.type!=='scroll'||!pointer.started))clearDrag();
 });
 useEffect(()=>{
  const touch=(event:TouchEvent)=>dayTouch(event),cancel=(event:Event)=>cancelDayTouch(event);
  // Install before the gesture begins. A non-passive move listener lets a held
  // card claim the gesture in Safari without disabling normal page scrolling.
  window.addEventListener('touchstart',touch,{passive:true});
  window.addEventListener('touchmove',touch,{passive:false});
  window.addEventListener('touchend',touch,{passive:false});window.addEventListener('touchcancel',touch);
  window.addEventListener('scroll',cancel);window.addEventListener('blur',cancel);
  return()=>{window.removeEventListener('touchstart',touch);window.removeEventListener('touchmove',touch);window.removeEventListener('touchend',touch);window.removeEventListener('touchcancel',touch);window.removeEventListener('scroll',cancel);window.removeEventListener('blur',cancel);};
 },[]);
 function stepDay(day:Day,direction:-1|1){
  const from=daySnapshot(),ids=flexibleDays.map(day=>day.id),index=ids.indexOf(day.id);
  if(index<0||index+direction<0||index+direction>=ids.length)return;
  void reorderDays(from,moveDayBefore(from.ids,day.id,direction<0?ids[index-1]:ids[index+2]||null),day.id).catch(()=>{});
 }
 async function undoDayOrder(){
  if(!notice?.dayUndo||saving.current)return;
  saving.current=true;setBusy(true);setSavingDay(notice.dayId);
  try{await act('reorderDays',{trip_id:state.trip!.id,revision:notice.dayUndo.revision,day_ids:notice.dayUndo.ids,restore:notice.dayUndo.days});setNotice({dayId:notice.dayId,text:'Move undone.'});requestAnimationFrame(()=>scrollToDay(notice.dayId));}
  catch{/* The shared action shows the conflict or connection error. */}finally{saving.current=false;setBusy(false);setSavingDay(null);}
 }
 function openDay(dayId:string){setOpenDays(current=>new Set(current).add(dayId));}
 function toggleDay(dayId:string){
  clearHover();setOpenDays(current=>{const next=new Set(current);if(next.has(dayId))next.delete(dayId);else next.add(dayId);return next;});
 }
 function hoverDay(dayId:string){
  if(hover.current?.dayId===dayId)return;
  clearHover();hover.current={dayId,timer:null};
  if(!openDays.has(dayId))hover.current.timer=setTimeout(()=>{if(picked.current&&hover.current?.dayId===dayId){hover.current.timer=null;setPeekDay(dayId);}},500);
 }
 function leaveDay(e:DragEvent<HTMLElement>,dayId:string){
  const next=e.relatedTarget instanceof Node?e.relatedTarget:document.elementFromPoint(e.clientX,e.clientY);
  if(next&&e.currentTarget.contains(next))return;
  if(hover.current?.dayId===dayId)clearHover();
  setTarget(current=>current?.dayId===dayId?null:current);
 }
 function snapshot(idea:Idea):Picked{
  const item=stops.get(idea.id),siblings=state.dayItems.filter(i=>i.day_id===item?.day_id&&byId.has(i.idea_id));
  return {idea,item:item?{...item}:undefined,nextId:item?siblings[siblings.findIndex(i=>i.id===item.id)+1]?.id||null:null,revision:state.trip!.revision};
 }
 function start(e:DragEvent<HTMLElement>,idea:Idea){
  e.stopPropagation();
  if(saving.current||!movable(idea)){e.preventDefault();return;}
  didDrag.current=true;
  keepDragNames();
  clearHover();picked.current=snapshot(idea);setDragging(idea.id);setExpandedId(null);setArrivedId(null);
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-wanderlust-idea',idea.id);
  const card=e.currentTarget.closest<HTMLElement>('[data-arrange-handle-row]')||e.currentTarget.closest<HTMLElement>('[data-arrange-card]');if(card)e.dataTransfer.setDragImage(card,25,25);
 }
 function highlight(destination:Destination){setTarget(current=>current?.dayId===destination.dayId&&current?.beforeId===destination.beforeId?current:destination);}
 function dayDestination(e:DragEvent<HTMLElement>,dayId:string,open:boolean):Destination{
  // The summary is always a quick append target, even after hover opens the day.
  const header=e.currentTarget.querySelector<HTMLElement>('[data-day-header]');
  if(!open||header&&e.clientY<=header.getBoundingClientRect().bottom)return {dayId,beforeId:null};
  const rows=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-drop-stop]')).filter(el=>el.dataset.idea!==picked.current?.idea.id);
  const before=rows.find(el=>{const r=el.getBoundingClientRect();return e.clientY<r.top+r.height/2;});
  return {dayId,beforeId:before?.dataset.dropStop||null};
 }
 function overDay(e:DragEvent<HTMLElement>,dayId:string,open:boolean){
  if(!picked.current||saving.current)return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';
  hoverDay(dayId);highlight(dayDestination(e,dayId,open));
 }
 async function place(from:Picked,to:Destination){
  if(saving.current)return;
  if(from.item?.day_id===to.dayId&&(to.beforeId===from.item.id||to.beforeId===from.nextId))return;
  if(!from.item&&!to.dayId)return;
  saving.current=true;setBusy(true);setSavingDay(to.dayId||from.item!.day_id);setNotice(null);
  setArrivedId(null);if(arrivalTimer.current)clearTimeout(arrivalTimer.current);
  try{
   const result=await act('schedule',{idea_id:from.idea.id,day_id:to.dayId,expected:from.item?{day_id:from.item.day_id,timing:from.item.timing}:null,placement:{before_id:to.beforeId,revision:from.revision}});
   if(to.dayId)openDay(to.dayId);
   if(to.dayId&&!from.item){setArrivedId(from.idea.id);arrivalTimer.current=setTimeout(()=>setArrivedId(null),1800);}
   setNotice({dayId:to.dayId||from.item!.day_id,text:to.dayId?from.item?.day_id===to.dayId?'Order changed':`${from.item?'Moved':'Added'} to this day`:'Back in Ideas',undo:{picked:from,destination:to,revision:Number(result.revision)}});
  }finally{saving.current=false;setBusy(false);setSavingDay(null);}
 }
 function drop(e:DragEvent<HTMLElement>,to:Destination){
  const from=picked.current;if(!from||saving.current)return;e.preventDefault();e.stopPropagation();if(to.dayId)openDay(to.dayId);clearDrag();
  if(!to.dayId&&from.item){setRemoval(from);return;}
  void place(from,to).catch(()=>{});
 }
 async function undo(){
  if(!notice?.undo||saving.current)return;const {picked:from,destination,revision}=notice.undo;
  saving.current=true;setBusy(true);setSavingDay(from.item?.day_id||notice.dayId);
  try{
   await act('schedule',{idea_id:from.idea.id,day_id:from.item?.day_id||null,timing:from.item?.timing??'',expected:destination.dayId?{day_id:destination.dayId,timing:from.item?.timing??from.idea.unscheduled_timing??''}:null,placement:{before_id:from.nextId,revision}});
   if(from.item)openDay(from.item.day_id);
   setNotice({dayId:from.item?.day_id||notice.dayId,text:'Move undone.'});
  }catch{/* The shared action shows the conflict or connection error. */}finally{saving.current=false;setBusy(false);setSavingDay(null);}
 }
 function handle(idea:Idea,where:string){return <button className={styles.grip} draggable={!busy} disabled={busy} aria-label={`Move ${idea.title} ${where}`} title="Drag to move, or click for options" onDragStart={e=>start(e,idea)} onDragEnd={clearDrag} onClick={()=>onSchedule(idea,stops.get(idea.id))}><GripVertical className={styles.dragIcon} size={21}/><ArrowRightLeft className={styles.touchIcon} size={19}/></button>;}
 function ideaRow(idea:Idea){
  const stop=stops.get(idea.id),day=state.days.find(d=>d.id===stop?.day_id),dayNumber=state.days.findIndex(d=>d.id===day?.id)+1;
  return <article key={idea.id} data-motion-key={idea.id} data-arrange-card draggable={!busy} onDragStart={e=>start(e,idea)} onDragEnd={clearDrag} className={`${styles.idea} ${stop?styles.used:''} ${dragging===idea.id?styles.dragging:''}`}>
   {handle(idea,'from ideas')}<Photo key={idea.media[0]?.id||idea.id} idea={idea}/><button className={styles.ideaCopy} onClick={()=>onOpen(idea.id)}><span className={styles.name}>{hasPriority(idea)?<Star className={styles.priority} size={16} fill="currentColor" aria-label="Trip priority"/>:null}{idea.title}</span>{day?<span className={styles.assigned}><CalendarCheck size={15}/><span>{dayDateLabel(day,dayNumber)} · {categoryStyle[idea.category].label}</span></span>:<span className={styles.kind}>{categoryStyle[idea.category].label}</span>}</button>
  </article>;
 }
 return <div className={styles.frame} aria-busy={busy} onPointerDownCapture={()=>{didDrag.current=false;}} onClickCapture={e=>{if(didDrag.current&&e.detail>0){e.preventDefault();e.stopPropagation();}}} onDragOver={()=>{if(picked.current){clearHover();setTarget(null);}if(dayPicked.current)setDayTarget(undefined);}}>
  <aside className={`${styles.sidebar} ${target?.dayId===null&&dragging?styles.returnTarget:''}`} aria-label="Ideas to arrange" data-drop-target="ideas" onDragOver={e=>{e.stopPropagation();if(picked.current){clearHover();if(picked.current.item&&!saving.current){e.preventDefault();e.dataTransfer.dropEffect='move';highlight({dayId:null,beforeId:null});}else setTarget(null);}}} onDrop={e=>drop(e,{dayId:null,beforeId:null})}>
   <div className={styles.sideTop}>
   <div className={styles.sideHeading}><h3>Your ideas</h3>{onAddIdea?<button className="text-button" onClick={onAddIdea}><Plus size={18}/>Add your own idea</button>:null}</div>
   {available.length&&state.days.length?<p className={styles.hint}>{dragging&&picked.current?.item?'Drop here to take it out of the day.':'Drag an idea into the plan.'}</p>:null}
   {available.length||search||category!=='all'?<div className={styles.filters}><label><Search size={18}/><input aria-label="Find an idea to arrange" placeholder="Find an idea" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Type of idea to arrange" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All types</option>{Object.entries(categoryStyle).filter(([key])=>!isTransportCategory(key)).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>:null}
   </div>
   <div className={styles.ideaGroups}>
   {!filtered.length?<div className={styles.empty}><p>{search||category!=='all'?'No matching ideas.':'Save a few ideas, then bring them into the plan.'}</p>{!available.length&&!search&&category==='all'&&onScout?<button className="text-button scout-button" onClick={onScout}><Sparkles size={19}/>Explore with Scout</button>:null}</div>:<>
    <section aria-label="Ready to add"><h4 className={styles.groupTitle}>Ready to add <span>{unused.length}</span></h4>{unused.length?<MotionList className={styles.ideaList}>{unused.map(ideaRow)}</MotionList>:<p className={styles.empty}>Everything here has a day.</p>}</section>
    {used.length?<section aria-label="Already in the plan"><h4 className={styles.groupTitle}>In the plan <span>{used.length}</span></h4><MotionList className={styles.ideaList}>{used.map(ideaRow)}</MotionList></section>:null}
   </>}
   </div>
  </aside>
  <div ref={daysElement} className={styles.days} aria-label="Trip plan">
   {!focusDay&&dateConflicts.size?<div className={styles.orderTools}><button className="text-button" disabled={busy||Boolean(dragging||draggingDay)} onClick={()=>{const ids=sortDatedDays(state.days).map(day=>day.id);const changed=ids.find((id,index)=>state.days[index].id!==id);if(changed)void reorderDays(daySnapshot(),ids,changed,'Days sorted by date',false).catch(()=>{});}}><ArrowDownUp size={17}/>Sort by date</button></div>:null}
   {!focusDay&&missingDates.length?<section className={state.days.length?styles.setupMissing:styles.firstDay} aria-label="Set up trip days">
    <div>{!state.days.length?<h3>Your trip, day by day.</h3>:null}<p id="day-setup-dates" className={styles.setupDates}>{state.days.length?missingDaysLabel(missingDates):`${setupRange} · ${missingDates.length} ${missingDates.length===1?'day':'days'}`}</p></div>
    <div className={styles.setupActions}><button className={state.days.length?'secondary':'primary'} disabled={busy||Boolean(dragging||draggingDay)} aria-describedby="day-setup-dates" onClick={()=>void createTripDays()}><CalendarDays size={19}/>{busy?'Adding days…':state.days.length?'Add missing days':'Create days for this trip'}</button></div>
   </section>:!state.days.length?<div className={styles.firstDay}><h3>A day to look forward to.</h3><button className="primary" onClick={()=>onPlanDay()}><Plus size={19}/>Add a day</button></div>:null}
   {state.days.map((day,index)=>{
    if(focusDay&&focusDay!==day.id)return null;
    const items=state.dayItems.filter(item=>item.day_id===day.id&&byId.has(item.idea_id));
    const dayIdeas=items.map(item=>byId.get(item.idea_id)!);
    const summary=daySummary(dayIdeas),{featured,moreStops}=featuredDayStop(dayIdeas,idea=>Boolean(idea.media[0]));
    const stays=ideas.filter(idea=>stayingOn(idea,day.date));
    const active=Boolean(dragging&&target?.dayId===day.id);
    const open=!draggingDay&&(Boolean(focusDay)||openDays.has(day.id)||peekDay===day.id),bodyId=`arrange-day-${day.id}`;
    const date=dayDateLabel(day,index+1),weekday=day.date?new Intl.DateTimeFormat('en-US',{weekday:'long',timeZone:'UTC'}).format(new Date(day.date)):'';
    const longDate=day.date?new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(day.date)):date;
    const name=(dragging||draggingDay?dragNames.current.get(day.id):undefined)??dayDisplayName(day),label=dayLabel(day,index+1),fixed=fixedDays.has(day.id),canMoveDay=!focusDay&&!fixed&&flexibleDays.length>1,flexIndex=flexibleDays.findIndex(value=>value.id===day.id);
    const previewTitle=name||featured?.title||(summary.travel?'Travel day':'');
    const dateWarning=[duplicateDates.has(day.id)?'Date already used':'',dateConflicts.has(day.id)?'Date out of order':''].filter(Boolean).join(' · ');
    return <section key={day.id} id={`day-${day.id}`} className={`${styles.day} ${active?styles.dropDay:''} ${draggingDay===day.id?styles.dragging:''} ${draggingDay&&dayTarget===day.id?styles.dayBefore:''}`} aria-label={label} data-drop-day={day.id} onDragOver={e=>overDay(e,day.id,open)} onDragLeave={e=>leaveDay(e,day.id)} onDrop={e=>drop(e,dayDestination(e,day.id,open))}>
     <header className={styles.dayHeading} data-day-header data-day-movable={canMoveDay&&!busy} onPointerDown={e=>startDay(e,day)} onPointerMove={moveDayPointer} onPointerUp={finishDayPointer} onPointerCancel={e=>{if(e.pointerType!=='touch')clearDrag();}} onLostPointerCapture={()=>{if(dayPointer.current?.pointerId!=null)clearDrag();}} onContextMenu={e=>{if(dayPointer.current?.touchId!=null)e.preventDefault();}} onDragStart={e=>e.preventDefault()}>
      {fixed&&!focusDay?<span className={styles.fixedDay} role="img" aria-label="Date fixed by a booking" title="Date fixed by a booking"><LockKeyhole size={15}/></span>:canMoveDay?<div className={styles.dayMove} data-day-menu onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDayMenu(null);}}><button className={styles.dayGrip} disabled={busy} aria-label={`Move day: ${label}`} aria-expanded={dayMenu===day.id} title="Drag to reorder, or click for options" onClick={()=>setDayMenu(current=>current===day.id?null:day.id)} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();stepDay(day,e.key==='ArrowUp'?-1:1);}}}><GripVertical size={19}/></button>{dayMenu===day.id?<div className={styles.dayMenu} data-no-day-drag><button disabled={busy||flexIndex===0} onClick={()=>stepDay(day,-1)}><ArrowUp size={17}/>Move earlier</button><button disabled={busy||flexIndex===flexibleDays.length-1} onClick={()=>stepDay(day,1)}><ArrowDown size={17}/>Move later</button></div>:null}</div>:!focusDay?<span className={styles.fixedDay} aria-hidden="true"/>:null}
      {focusDay?<h3 className={styles.focusHeading}>{label}</h3>:<h3><button className={styles.dayToggle} aria-expanded={open} aria-controls={bodyId} onClick={()=>toggleDay(day.id)}>
       <span className={styles.dayDate}>{weekday?<span>{weekday}</span>:null}<strong className={dateWarning?styles.dateConflict:undefined} title={dateWarning||undefined}>{dateWarning?<TriangleAlert size={15} aria-hidden="true"/>:null}{longDate}</strong>{dateWarning?<span className={styles.dateWarning}>{dateWarning}</span>:null}</span>
       {featured?.media[0]?<TripPagePhoto className={styles.featuredPhoto} src={`/api/media/${featured.media[0].id}`} alt=""/>:null}
       <span className={styles.dayTitle}>
        {previewTitle?<span className={styles.headerName} title={previewTitle}>{previewTitle}</span>:null}
        {name&&featured&&name!==featured.title?<span className={styles.featuredName} title={featured.title}>{featured.title}</span>:null}
        <span className={styles.dayInfo}>{moreStops?<span className={styles.moreStops}>+{moreStops} more {moreStops===1?'stop':'stops'}</span>:null}<DayCategorySummary summary={summary}/></span>
        {savingDay===day.id?<span className={styles.saving} role="status"><LoaderCircle size={14} aria-hidden="true"/>Saving…</span>:null}
       </span><ChevronDown className={styles.chevron} size={18}/>
      </button></h3>}<button className={styles.editDay} disabled={busy} data-no-day-drag aria-label={`Edit ${label}`} title="Edit day" onClick={()=>onEdit(day)}><Pencil size={17}/></button></header>
     {!savingDay&&notice?.dayId===day.id?<div className={styles.notice} role="status"><span><Check size={17}/>{notice.text}</span>{notice.undo||notice.dayUndo?<button disabled={busy||Boolean(dragging||draggingDay)} onClick={()=>void (notice.dayUndo?undoDayOrder():undo())}><Undo2 size={18}/>Undo</button>:null}</div>:null}
     <div className={styles.dayReveal} id={bodyId} data-open={open} data-instant={Boolean(draggingDay)} aria-hidden={!open} inert={!open}>
     <div className={styles.dayClip}><div className={styles.dayBody}>
     <MotionList className={styles.stops}>{items.map((item,itemIndex)=>{
      const idea=byId.get(item.idea_id)!,canDrag=movable(idea),Icon=categoryStyle[idea.category].Icon,expanded=expandedId===idea.id,previewId=`arrange-preview-${idea.id}`;
      return <article key={item.id} data-motion-key={item.id} data-arrange-card data-drop-stop={item.id} data-idea={idea.id} className={`${styles.stop} ${dragging===idea.id?styles.dragging:''} ${active&&target?.beforeId===item.id?styles.before:''} ${arrivedId===idea.id?styles.arrived:''}`}>
       {arrivedId===idea.id?<span className={styles.arrivalBurst}><MomentBurst/></span>:null}
       <div className={styles.stopSummary} data-arrange-handle-row draggable={canDrag&&!busy} onDragStart={e=>start(e,idea)} onDragEnd={clearDrag}>
       {canDrag?handle(idea,`from ${label}`):<span className={styles.locked} title="Use the booking details to change dates"><LockKeyhole size={17}/></span>}
       <button className={styles.stopToggle} aria-expanded={expanded} aria-controls={previewId} onClick={()=>setExpandedId(expanded?null:idea.id)}><span className={`${styles.stopIcon} category-${idea.category}`}><Icon size={21}/></span><span className={styles.stopName}>{idea.title}</span><ChevronDown className={styles.chevron} size={17}/></button>
       <button disabled={busy&&canDrag} className={`${styles.timing} ${canDrag&&!item.timing?styles.timingEmpty:''}`} aria-label={canDrag?`Change day or time for ${idea.title}`:`Open booking for ${idea.title}`} title={canDrag?'Change day or time':'Open booking'} onClick={()=>canDrag?onSchedule(idea,item):onOpen(idea.id)}>{item.timing||(!canDrag?<span className={styles.timingPrompt}>Booking details</span>:null)}<Pencil size={17} aria-hidden="true"/></button>
       </div>
       <div className={styles.preview} id={previewId} hidden={!expanded}>
        {expanded?<><div className={`${styles.previewContent} ${isTransportCategory(idea.category)?styles.flightPreview:''}`}>
         {idea.category==='train'?<TrainVisual details={idea.details} booked={Boolean(idea.booked)}/>:idea.category==='flight'?idea.details._flight==='1'?<FlightVisual details={idea.details} booked={Boolean(idea.booked)}/>:null:<IdeaPhoto idea={idea}/>}
         {(idea.category!=='train'&&idea.location)||idea.note?<div className={styles.previewText}>{idea.category!=='train'&&idea.location?<p className={styles.location}><MapPin size={17}/><span>{idea.location}</span></p>:null}{idea.note?<p className={styles.description}>{idea.note}</p>:null}</div>:null}
        </div><div className={styles.previewActions} aria-label={`Actions for ${idea.title}`}>
         <button onClick={()=>onOpen(idea.id)}><Info size={17}/>All details</button>
         {canDrag?<button className={styles.removeAction} disabled={busy} onClick={()=>setRemoval(snapshot(idea))}><CalendarMinus size={17}/>Remove from plan</button>:null}
         {canDrag?<span className={styles.touchReorder}><button disabled={busy||itemIndex===0} aria-label={`Move ${idea.title} earlier`} onClick={()=>void place(snapshot(idea),{dayId:day.id,beforeId:items[itemIndex-1].id}).catch(()=>{})}><ArrowUp size={17}/>Earlier</button><button disabled={busy||itemIndex===items.length-1} aria-label={`Move ${idea.title} later`} onClick={()=>void place(snapshot(idea),{dayId:day.id,beforeId:items[itemIndex+2]?.id||null}).catch(()=>{})}><ArrowDown size={17}/>Later</button></span>:null}
        </div></>:null}
       </div>
       <div className={styles.printDetails}>{idea.category==='train'?<TrainVisual details={idea.details} booked={Boolean(idea.booked)}/>:null}{idea.category==='flight'&&idea.details._flight==='1'?<FlightVisual details={idea.details} booked={Boolean(idea.booked)}/>:null}{idea.category!=='train'&&idea.location?<p>{idea.location}</p>:null}{idea.url?<a href={idea.url}>View source</a>:null}</div>
      </article>;
     })}</MotionList>
     <div className={`${styles.landing} ${active&&!target?.beforeId?styles.landingActive:''}`} aria-hidden={items.length>0&&!dragging}>{active&&!target?.beforeId?'Drop here':!items.length?'No stops yet.':''}</div>
     <div className={styles.dayActions}>
      {stays.length?<div className={styles.dayStays}>{stays.map(idea=><button key={idea.id} className="text-button" onClick={()=>onOpen(idea.id)}><MapPin size={16}/><span>Staying at {idea.title}</span></button>)}</div>:null}
      <div className={styles.dayActionLinks}>{onAddSaved?<button className={`text-button ${focusDay?'':styles.touchAdd}`} onClick={()=>onAddSaved(day.id)}><Plus size={17}/>Add saved idea</button>:null}{!focusDay?<><button className="text-button" onClick={()=>onDining({day_id:day.id})}><Utensils size={17}/>Find food</button><button className="text-button" onClick={()=>onPlanDay(day)}><Sparkles size={17}/>Help plan this day</button></>:null}</div>
     </div>
     </div></div></div>
    </section>;
   })}
   {draggingDay?<div className={`${styles.dayEnd} ${dayTarget===null?styles.dayEndActive:''}`} aria-hidden="true"/>:null}
  </div>
  {removal?<Dialog title="Remove from this day?" onClose={()=>{if(!busy)setRemoval(null);}}><RemoveFromPlanForm title={removal.idea.title} busy={busy} onRemove={async()=>{await place(removal,{dayId:null,beforeId:null});setRemoval(null);}}/></Dialog>:null}
 </div>;
}

function Photo({idea}:{idea:Idea}){
 const [failed,setFailed]=useState(false),Icon=categoryStyle[idea.category].Icon;
 return <span className={styles.photo}>{idea.media[0]&&!failed?<img key={idea.media[0].id} src={`/api/media/${idea.media[0].id}`} alt="" draggable={false} loading="lazy" onError={()=>setFailed(true)}/>:<Icon size={25}/>}</span>;
}
