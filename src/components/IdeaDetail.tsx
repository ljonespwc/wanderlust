'use client';
import {dayLabel} from '@/lib/day-order';
import { useEffect,useRef,useState } from 'react';
import { ExternalLink,MapPin,Pencil,Sparkles,Star,CalendarDays,Utensils } from 'lucide-react';
import { ActionForm,Avatar,field,type Act } from './shared';
import {IdeaPhoto} from './IdeaPhoto';
import {TrainVisual,TrainForm} from './Trains';
import {FlightVisual,FlightForm} from './Flights';
import { IdeaForm } from './IdeaForm';
import {MotionList} from './Delight';
import {SavedRestaurant} from './Dining';
import {Workspace} from './Workspace';
import {JobResults,DetailUpdate} from './ResearchResults';
import {PracticalFacts} from './PracticalFacts';
import {ScheduleIdea} from './ScheduleIdea';
import {isPassed,hasPriority} from '@/lib/companion-types';
import {savedPlaceId,isMapIdea} from '@/lib/place-types';
import {ideaDetailResearch} from '@/lib/journeys';
import {restaurantTipsBrief,hasRestaurantTips} from '@/lib/restaurant-tips';
import {activityDetailsBrief} from '@/lib/activity-tips';
import type { AppState,Idea } from '@/lib/types';
export function IdeaDetail({idea,state,act,refresh,onClose,onJob,onDining,onDay,onPlan,onOpen,jobId,editing,setEditing}:{idea:Idea;state:AppState;act:Act;refresh:()=>Promise<void>;onClose:()=>void;onJob:(id:string)=>void;onDining:()=>void;onDay:(id:string)=>void;onPlan:()=>void;onOpen:(id:string)=>void;jobId?:string;editing:boolean;setEditing:(v:boolean)=>void}){
 const [scheduling,setScheduling]=useState(false),[snapshot,setSnapshot]=useState(idea),[error,setError]=useState(''),[busy,setBusy]=useState(false),[starHint,setStarHint]=useState(false);
 const [fillBusy,setFillBusy]=useState(false);
 const restaurant=idea.category==='food',flight=idea.category==='flight',train=idea.category==='train',transport=flight||train,bookedStay=idea.category==='stay'&&Boolean(idea.booked),booking=transport||bookedStay;
 const editButton=useRef<HTMLButtonElement>(null);
 const scheduleButton=useRef<HTMLButtonElement>(null);
 const practical=useRef<HTMLElement>(null);
 function backToIdea(){const wasScheduling=scheduling;setEditing(false);setScheduling(false);requestAnimationFrame(()=>{(wasScheduling?scheduleButton:editButton).current?.focus({preventScroll:true});});}
 useEffect(()=>{if(new URLSearchParams(location.search).get('comments'))requestAnimationFrame(()=>document.querySelector('.idea-workspace .comments')?.scrollIntoView({block:'start'}));},[idea.id]);
 const googleRestaurant=restaurant&&Boolean(savedPlaceId(idea.details))&&state.mapsReady;
 const author=state.people.find(p=>p.id===idea.contributor_id)?.name;
 const passed=isPassed(idea),mine=idea.reactions.find(r=>r.user_id===state.user.id);
 const passedBy=state.people.filter(p=>idea.reactions.some(r=>r.user_id===p.id&&r.response==='pass')).map(p=>p.name).join(' and ');
 const scheduled=state.dayItems.find(d=>d.idea_id===idea.id);
 const scheduledDay=state.days.find(d=>d.id===scheduled?.day_id);
 const priorityBy=state.people.filter(p=>idea.reactions.some(r=>r.user_id===p.id&&r.must_do)).map(p=>p.name).join(' & ');
 const research=ideaDetailResearch(idea,state),{jobs}=research,job=jobs.find(j=>j.id===jobId)||research.activeJob||jobs[0];
 const detailStatus=fillBusy?'finding':research.status;
 const reviewingTips=restaurant&&state.candidates.some(c=>c.job_id===research.reviewJob?.id&&hasRestaurantTips(c.details));
 const jobCandidates=state.candidates.filter(c=>c.job_id===job?.id);
 const showJob=!transport&&job&&(!restaurant||job.brief===restaurantTipsBrief||jobCandidates.some(c=>hasRestaurantTips(c.details))||job.id===jobId)&&!(job.status==='ready'&&jobCandidates.length&&jobCandidates.every(c=>c.target_idea_id&&c.status==='accepted'))&&(!research.saved||job.id===research.activeJob?.id||job.id===research.reviewJob?.id);
 const reviewCandidate=showJob&&!passed&&job.status==='ready'?jobCandidates.find(c=>c.target_idea_id===idea.id&&c.status==='pending'):undefined;
 async function saveDetails(action:string,data:unknown){const result=await act(action,data);if(action==='acceptCandidate')requestAnimationFrame(()=>{practical.current?.querySelector<HTMLElement>('h2')?.focus({preventScroll:true});});return result;}
 function reviewDetails(){if(!research.reviewJob)return;onJob(research.reviewJob.id);requestAnimationFrame(()=>{const section=document.getElementById('idea-scout');section?.scrollIntoView({block:'start',behavior:'smooth'});section?.focus({preventScroll:true});});}
 async function fill(){if(fillBusy||research.activeJob)return;setFillBusy(true);setError('');try{const r=await act('createJob',{trip_id:idea.trip_id,kind:'extract',brief:restaurant?restaurantTipsBrief:activityDetailsBrief,selected_ids:[idea.id]});onJob(String(r.jobId));}catch(e){setError((e as Error).message);}finally{setFillBusy(false);}}
 async function togglePriority(){
  setBusy(true);setError('');
  try{await act('priority',{idea_id:idea.id,enabled:!hasPriority(idea)});setStarHint(!hasPriority(idea)&&!state.companion.preferences.guide.starSeen);}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const headerActions=editing?null:<div className="detail-heading-actions">
  {!booking?<button className="icon-button detail-priority" disabled={passed||busy} aria-pressed={hasPriority(idea)} aria-label={hasPriority(idea)?'Remove trip priority':'Make a trip priority'} title={hasPriority(idea)?`Priority set by ${priorityBy||'a trip member'}`:'Make a trip priority'} onClick={()=>void togglePriority()}><Star size={23} fill={hasPriority(idea)?'currentColor':'none'}/></button>:null}
  <button ref={editButton} className="text-button" onClick={()=>{setSnapshot(idea);setEditing(true);}}><Pencil size={18}/>{train?'Edit train':flight?'Edit flight':bookedStay?'Edit booking':'Edit idea'}</button>
 </div>;
 return <Workspace title={editing?train?'Edit train':flight?'Edit flight':bookedStay?'Edit booking':'Edit this idea':idea.title} aside={headerActions} onBack={editing?backToIdea:onClose} backLabel={editing?booking?"Back to booking":"Back to idea":"Back"}><div className="idea-workspace">{editing&&train?<TrainForm key={snapshot.id} idea={snapshot} scheduled={scheduled} tripId={idea.trip_id} userId={state.user.id} act={act} onSaved={backToIdea}/>:editing&&flight?<FlightForm key={snapshot.id} idea={snapshot} scheduled={scheduled} tripId={idea.trip_id} userId={state.user.id} aiReady={state.aiReady} act={act} onSaved={backToIdea}/>:editing?<IdeaForm key={idea.id} draftKey={`${state.user.id}:idea-edit:${idea.id}`} idea={snapshot} tripId={idea.trip_id} state={state} act={act} refresh={refresh} onSaved={backToIdea}/>:<>
 {train?<TrainVisual details={idea.details} booked={Boolean(idea.booked)}/>:null}
 {idea.category==='flight'&&idea.details._flight==='1'?<FlightVisual details={idea.details} booked={Boolean(idea.booked)}/>:null}
 <div className="detail-gallery">{idea.media.length?idea.media.map((m,index)=><IdeaPhoto key={m.id} idea={{...idea,media:[m],details:index===0?idea.details:{...idea.details,photoCredit:'',_photoLicenseUrl:''}}} full/>):!transport?<IdeaPhoto idea={idea} full/>:null}</div>
 <section className="detail-overview" aria-label="About this idea">
  <p className="detail-origin credit">{train?`Added by ${author||'a trip member'}`:idea.origin==='ai'?`Scout’s find${author?` · added by ${author}`:''}`:`${author||'A trip member'}’s find`}</p>
  {idea.note?<blockquote>{idea.note}</blockquote>:null}
  <div className="detail-references">
   {!train&&idea.location?<p className="location"><MapPin size={16}/>{idea.location}</p>:null}
   {isMapIdea(idea)&&idea.location?<a className="detail-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(idea.title+' '+idea.location)}${savedPlaceId(idea.details)?'&query_place_id='+encodeURIComponent(savedPlaceId(idea.details)!):''}`} target="_blank" rel="noreferrer">Open in maps<ExternalLink size={15}/></a>:null}
   {idea.url?<a className="detail-link" href={idea.url} target="_blank" rel="noreferrer">{train?'Booking link':'Original source'}<ExternalLink size={15}/></a>:null}
  </div>
 </section>
 {passed?<div className="passed-idea-notice" role="status"><div><strong>Passed by {passedBy}</strong><span>Saved here, out of the active trip.</span></div>{mine?.response==='pass'?<button className="secondary" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await act('reaction',{idea_id:idea.id,response:null});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>Undo my Pass</button>:null}</div>:booking?<div className="detail-plan-action"><button className="secondary" onClick={onPlan}><CalendarDays size={20}/>View in Plan</button></div>:scheduled?<section className="detail-scheduled" aria-label="In the plan">
  <CalendarDays size={22}/><div className="detail-scheduled-copy"><button className="text-button" onClick={()=>onDay(scheduled.day_id)}>{scheduledDay?.date?<time dateTime={scheduledDay.date}>{formatPlanDate(scheduledDay.date)} · </time>:null}{scheduledDay?dayLabel(scheduledDay):'View in Plan'}</button>{scheduled.timing?<p>{scheduled.timing}</p>:null}</div>
  <button ref={scheduleButton} className="text-button detail-schedule-edit" onClick={()=>setScheduling(true)}><Pencil size={17}/>Change day or time</button>
 </section>:<div className="detail-plan-action"><button ref={scheduleButton} className="primary" onClick={()=>setScheduling(true)}><CalendarDays size={20}/>Add to the plan</button></div>}
 {starHint?<div className="detail-star-help"><Star size={19}/><span>A trip priority. One to make room for.</span><button className="text-button" onClick={()=>setStarHint(false)}>Got it</button></div>:null}
 {error?<p className="form-error" role="alert">{error}</p>:null}
 <section ref={practical} className={`practical-section${reviewCandidate?' is-reviewing':''}`} id="idea-scout" aria-labelledby="practical-title" tabIndex={-1}>
 <div className="practical-heading"><h2 id="practical-title" tabIndex={-1}>{train?'Booking details':'Practical details'}</h2>
 {!transport&&!reviewCandidate&&detailStatus!=='saved'?<button className="secondary scout-button" disabled={passed||busy||detailStatus==='finding'||(!state.aiReady&&detailStatus!=='review')} onClick={()=>detailStatus==='review'?reviewDetails():void fill()}><Sparkles size={18}/>{detailStatus==='finding'?(restaurant?'Finding useful tips…':'Finding details…'):detailStatus==='review'?(reviewingTips?'Review tips':'Review details'):restaurant?'Ask Scout for tips':research.hasDetails?'Check details with Scout':'Fill in details'}</button>:null}</div>
 <div className="idea-practical">
 {reviewCandidate?<DetailUpdate key={reviewCandidate.id} candidate={reviewCandidate} target={idea} act={saveDetails} embedded googleRestaurant={googleRestaurant}/>:<>
  <PracticalFacts idea={idea} googleRestaurant={googleRestaurant} emptyMessage={detailStatus==='finding'?'Scout is looking into it.':restaurant?'Ask Scout for tips before you go.':'No practical details yet.'}/>
  {showJob&&!passed?<JobResults key={job.id} job={job} state={state} act={saveDetails} onOpen={onOpen} onDay={onDay} onInspect={()=>{}} onRefine={()=>void fill()} showRefine={false}/>:null}
 </>}
 {isMapIdea(idea)&&savedPlaceId(idea.details)&&(restaurant?state.mapsReady:state.placesReady)?<SavedRestaurant key={`${idea.id}:${savedPlaceId(idea.details)}`} idea={idea}/>:null}
 {!transport&&research.saved&&!reviewCandidate&&research.checkedAt?<p className="idea-detail-refresh">{restaurant?'Tips checked':'Last checked'} {formatEvidenceDate(research.checkedAt)}</p>:null}
 </div></section>
 {!transport&&!restaurant?<button className="text-button detail-nearby" disabled={passed} onClick={onDining}><Utensils size={18}/>Find food nearby</button>:null}
 {state.jobs.some(j=>j.dining?.idea_id===idea.id)?<section className="context-history"><h3>Places to eat nearby</h3>{state.jobs.filter(j=>j.dining?.idea_id===idea.id).map(j=><button className="text-button" key={j.id} onClick={()=>onJob(j.id)}>{j.dining!.area} · {j.status}</button>)}</section>:null}
 <section className="comments"><h3>Anything to add?</h3><MotionList className="comment-list">{state.comments.filter(c=>c.idea_id===idea.id).map(c=>{
  const person=state.people.find(p=>p.id===c.user_id)||{id:c.user_id,name:'Trip member'},created=new Date(c.created_at);
  return <div className="comment" data-motion-key={c.id} key={c.id}><span className="comment-avatar"><Avatar person={person}/></span><div className="comment-content"><div className="comment-meta"><strong>{person.name}</strong><time dateTime={c.created_at} title={created.toLocaleString(undefined,{dateStyle:'full',timeStyle:'long'})}>{created.toLocaleDateString()} · {created.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</time></div><p>{c.body}</p></div></div>;
 })}</MotionList><ActionForm draftKey={`${state.user.id}:comment:${idea.id}`} resetOnSuccess label="Add comment" onSubmit={async f=>{await act('comment',{idea_id:idea.id,body:field(f,'body')});}}><label className="sr-only" htmlFor="comment-body">Your comment</label><textarea id="comment-body" name="body" placeholder="What do you think?" rows={2} required maxLength={4000}/></ActionForm></section>
 </>}</div>{scheduling&&!passed?<ScheduleIdea state={state} act={act} ideas={[idea]} ideaId={idea.id} onClose={backToIdea} onSaved={backToIdea}/>:null}</Workspace>;
}

function formatEvidenceDate(value:unknown){const d=new Date(String(value));return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});}

function formatPlanDate(value:string){return new Date(value+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'});}
