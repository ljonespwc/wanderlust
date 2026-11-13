'use client';
import {useState} from 'react';
import {Sparkles,ArrowRight,Utensils} from 'lucide-react';
import {ActionForm,field,type Act} from './shared';
import {Workspace,useFormDraft} from './Workspace';
import {DayRequest,DayDraftEditor} from './DayPlanner';
import {Plan} from './Plan';
import {JobResults} from './ResearchResults';
import {ContextGuide} from './Companion';
import {passedCandidateIdea} from '@/lib/journeys';
import {DiningRequest,RestaurantCard,type DiningIntent} from './Dining';
import type {AppState,Job} from '@/lib/types';

type PageProps={state:AppState;act:Act;onBack:()=>void;onOpen:(id:string)=>void;onDay:(id:string)=>void;onJob:(id:string,replace?:boolean)=>void;onDining:(i?:DiningIntent)=>void};
export function DayPage({state,act,dayId,job,assist,onBack,onOpen,onDay,onSaved,onDayDeleted,backLabel='Back',onJob,onDining,initialBrief,initialIds}:PageProps&{dayId:string;job?:Job;assist:boolean;initialBrief?:string;initialIds?:string[];onSaved:(id:string)=>void;onDayDeleted:()=>void;backLabel?:string}){
 const day=state.days.find(d=>d.id===dayId);
 const [showScout,setShowScout]=useState(assist);
 const draft=job?.planning&&!job.planning.applied_day_id?job:undefined;
 if(!day&&dayId!=='new'&&!draft)return <Workspace title="This day isn’t here." onBack={onBack} backLabel="Back"/>;
 return <Workspace title={draft?'Make a day of it.':day?.title||(showScout?'What kind of day are we having?':'A day to look forward to.')} onBack={!draft&&showScout?()=>setShowScout(false):onBack} backLabel={!draft&&showScout?'Back':backLabel}>
 {draft?<>
 {draft.status==='ready'?<DayDraftEditor key={draft.id} job={draft} state={state} act={act} onSaved={onSaved} onStarted={id=>onJob(id,true)}/>:<JobResults job={draft} state={state} act={act} onOpen={onOpen} onDay={onDay} onInspect={()=>{}} onRefine={()=>setShowScout(true)}/>}
 </>:<>
 {!day?<div className="new-day-options">{!showScout?<><ActionForm draftKey={`${state.user.id}:new-day:${state.trip!.id}`} label="Add day" onSubmit={async f=>{const r=await act('addDay',{trip_id:state.trip!.id,title:field(f,'title'),date:field(f,'date')||null});onSaved(String(r.dayId));}}><div className="form-row"><label>Day name<input name="title" defaultValue={`Day ${state.days.length+1}`} required maxLength={120}/></label><label>Date <span>optional</span><input type="date" name="date"/></label></div></ActionForm><button className="scout-invitation" disabled={!state.aiReady} onClick={()=>setShowScout(true)}><Sparkles size={25}/><span>Or let Scout suggest a day</span><ArrowRight size={22}/></button></>:null}</div>:null}
 {showScout?<><DayRequest heading={Boolean(day)} key={day?.id||'new'} state={state} act={act} day={day} initialBrief={initialBrief} initialIds={initialIds} onStarted={id=>onJob(id,!day)}/></>:null}
 {day?<><div className="day-workspace-actions"><button className="secondary dining-button" onClick={()=>onDining({day_id:day.id})}><Utensils size={19}/>Find somewhere to eat</button><button className="secondary scout-button" disabled={!state.aiReady} onClick={()=>{setShowScout(true);requestAnimationFrame(()=>document.getElementById('day-brief')?.focus());}}><Sparkles size={19}/>Ask Scout about this day</button></div><Plan key={day.id} state={state} act={act} onOpen={onOpen} onDay={onDay} onJob={onJob} onDining={onDining} focusDay={day.id} onDayDeleted={onDayDeleted} onPlanDay={()=>{setShowScout(true);requestAnimationFrame(()=>document.getElementById('day-brief')?.focus());}}/>{state.jobs.some(j=>j.planning?.day_id===day.id&&!j.planning.applied_day_id&&!j.planning.dismissed)?<section className="context-history"><h3>Drafts for this day</h3>{state.jobs.filter(j=>j.planning?.day_id===day.id&&!j.planning.applied_day_id&&!j.planning.dismissed).map(j=><button className="text-button" key={j.id} onClick={()=>onJob(j.id)}>{j.planning!.draft?.title||j.planning!.title} · {j.status}<ArrowRight size={18}/></button>)}</section>:null}{state.jobs.some(j=>j.dining?.day_id===day.id)?<section className="context-history"><h3>Places to eat for this day</h3>{state.jobs.filter(j=>j.dining?.day_id===day.id).map(j=><button className="text-button" key={j.id} onClick={()=>onJob(j.id)}>{j.dining!.area} · {j.status}<ArrowRight size={18}/></button>)}</section>:null}</>:null}
 </>}
 </Workspace>;
}

export function DiningPage({state,act,initial,onBack,onJob}:{state:AppState;act:Act;initial:DiningIntent;onBack:()=>void;onJob:(id:string,replace?:boolean)=>void}){
 const idea=state.ideas.find(i=>i.id===initial.idea_id),day=state.days.find(d=>d.id===initial.day_id);
 return <Workspace title={idea?'Somewhere to eat nearby.':day?`Where shall we eat on this day?`:'Where should we eat?'} onBack={onBack} backLabel="Back">
 {(idea||day)?<p className="workspace-context">{idea?.title||day?.title}</p>:null}<DiningRequest state={state} act={act} initial={initial} day={day} onStarted={id=>onJob(id,true)}/>
 </Workspace>;
}

export function ResearchPage({job,state,act,onBack,onOpen,onDay,onJob,onInspect,onDining,candidateId}:PageProps&{job:Job;onInspect:(id:string)=>void;candidateId?:string}){
 const [refine,setRefine]=useState(false),[refineCapture,setRefineCapture]=useState(Boolean(job.capture));
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:refine:${job.id}`,{brief:'',kind:job.kind});
 const candidate=state.candidates.find(c=>c.id===candidateId&&c.job_id===job.id);
 const idea=state.ideas.find(i=>i.id===job.dining?.idea_id),day=state.days.find(d=>d.id===job.dining?.day_id);
 function adjust(brief='',kind?:string){if(job.dining&&!job.scout){onDining({...job.dining,parent_id:job.id,brief});return;}const task=kind||job.kind;setRefineCapture(Boolean(job.capture)&&kind===undefined);if(brief||task!==form.kind)setForm({brief,kind:task});setRefine(true);requestAnimationFrame(()=>document.getElementById('refine-request')?.focus());}
 const title=job.capture?'Details for your idea.':job.dining?`Places to eat ${job.dining.area==='Near me'?'near you':'in '+job.dining.area}`:job.kind==='compare'?'A closer look at your ideas.':job.kind==='similar'?'More of what you love.':'A few possibilities.';
 return <Workspace title={candidate?.title||title} onBack={refine?()=>setRefine(false):onBack} backLabel={refine||candidate?'Back to results':'Back'}>
 {idea||day?<p className="workspace-context">{idea?.title||day?.title}</p>:null}
 {refine?<div className="inline-refine page-form"><ActionForm label="Try that" disabled={!state.aiReady} onSubmit={async()=>{const r=await act('createJob',{trip_id:job.trip_id,kind:form.kind,brief:form.brief,selected_ids:form.kind==='research'&&!job.scout?[]:job.selected_ids,parent_id:job.id,...(job.scout?{scout:job.scout}:{}),...(refineCapture&&job.capture?{capture:job.capture}:{})});clear();onJob(String(r.jobId));}}><label htmlFor="refine-request">What would you change?</label><textarea id="refine-request" value={form.brief} onChange={e=>setForm({...form,brief:e.target.value})} rows={3} required maxLength={4000} placeholder="A quieter spot, a different neighbourhood, a little less walking…"/></ActionForm></div>:null}
 {candidate?<RestaurantCard candidate={candidate} state={state} act={async(action,data)=>{const r=await act(action,data);if(action==='candidateStatus'||action==='reaction'&&(data as {response?:string}).response==='pass')onBack();return r;}} onOpen={onOpen} onDay={onDay} onRefine={()=>adjust()} detail/>:<>
 {!refine&&job.status==='ready'&&!state.companion.preferences.guide.scoutSeen&&!job.capture&&!job.planning&&job.kind!=='extract'&&job.kind!=='compare'&&state.candidates.some(c=>c.job_id===job.id&&c.status==='pending'&&!c.target_idea_id&&!passedCandidateIdea(c,state.ideas))?<ContextGuide kind="scout" act={act}/>:null}
 <details className="research-request"><summary>Your request</summary><p>{job.brief}</p></details>
 <JobResults job={job} state={state} act={act} onOpen={onOpen} onDay={onDay} onInspect={onInspect} onRefine={adjust}/>
 </>}
 </Workspace>;
}
