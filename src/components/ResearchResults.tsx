'use client';
import {HttpError} from '@/lib/errors';
import {dayLabel} from '@/lib/day-order';
import {suggestionSubjectEdited} from '@/lib/suggestion-subject';
import {SuggestionSubject} from './SuggestionSubject';
import {useEffect,useRef,useState} from 'react';
import {RotateCcw,Sparkles,X} from 'lucide-react';
import {ActionForm,field,type Act} from './shared';
import {ScoutWait} from './Delight';
import {RestaurantCard} from './Dining';
import {passedCandidateIdea} from '@/lib/journeys';
import {SuggestionActions} from './SuggestionActions';
import {SuggestionPhoto} from './SuggestionPhoto';
import {CategoryLabel} from './IdeaPhoto';
import {hasRestaurantTips,restaurantTipsBrief} from '@/lib/restaurant-tips';
import {detailUpdateFields,detailUpdatePreview} from '@/lib/detail-review';
import {PracticalFacts,practicalLabel} from './PracticalFacts';
import {savedPlaceId} from '@/lib/place-types';
import type {AppState,Candidate,Job,Idea} from '@/lib/types';
export function JobResults({job,state,act,onOpen,onDay,onInspect,onRefine,showRefine=true}:{job:Job;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onInspect:(id:string)=>void;onRefine:(brief?:string,kind?:string)=>void;showRefine?:boolean}){
 const candidates=state.candidates.filter(c=>c.job_id===job.id),pending=['queued','researching'].includes(job.status);
 const empty=job.status==='ready'&&job.kind!=='compare'&&!candidates.length;
 const passed=candidates.filter(c=>c.status==='dismissed'||passedCandidateIdea(c,state.ideas));
 const active=candidates.filter(c=>!passed.includes(c));
 const tipsJob=job.kind==='extract'&&(candidates.some(c=>hasRestaurantTips(c.details))||job.brief===restaurantTipsBrief);
 const detailsSaved=job.kind==='extract'&&candidates.length>0&&candidates.every(c=>c.target_idea_id&&c.status==='accepted');
 if(detailsSaved)return null;
 return <section className="job-results" aria-label={tipsJob?'Scout’s tips':job.kind==='extract'?'Scout’s details':'Scout’s results'}>
  {pending?<div className="job-progress" role="status"><ScoutWait kind={job.planning?'day':'research'}/><div><h3>{job.status==='queued'?'Scout is up next…':tipsJob?'Finding a few useful tips…':job.kind==='extract'?'Looking up the practical details…':job.planning?'Putting a day together…':job.kind==='compare'?'Comparing your ideas…':'Finding a few possibilities…'}</h3><p>You can carry on. Scout’s results will be here.</p></div><button className="text-button" onClick={()=>void act('cancelJob',{id:job.id}).catch(()=>{})}>Stop search<X size={17}/></button></div>:null}
  {job.error?<p className="form-error" role="alert">{job.error}</p>:null}
  {['failed','cancelled'].includes(job.status)?<div className="job-retry"><p>{job.status==='cancelled'?'This search was stopped.':'Scout needs another try.'}</p><button className="secondary" onClick={()=>void act('retryJob',{id:job.id}).catch(()=>{})}><RotateCcw size={18}/>Try again</button></div>:null}
  {job.status==='ready'?<>
   {job.kind==='extract'?<h3 className="inline-scout-title"><Sparkles size={22}/>{tipsJob?'A few things worth knowing':'Here’s what Scout found'}</h3>:null}
   {empty?<p className="job-summary">{job.scout?.category==='stay'?'Scout couldn’t verify any hotel suggestions from the available sources. Try this search again.':tipsJob?'Scout couldn’t confirm any extra tips this time.':job.summary&&!job.summary.includes('Try a different area or a broader request.')?job.summary:'Scout couldn’t verify any new suggestions from the available sources.'}</p>:job.summary&&job.kind!=='extract'?<p className="job-summary">{job.summary}</p>:null}
   {empty&&!job.planning?<button className="secondary scout-button" disabled={!state.aiReady} onClick={()=>void act('retryJob',{id:job.id}).catch(()=>{})}><RotateCcw size={18}/>Try again</button>:null}
   <div className={job.dining?'restaurant-results':'suggestions'}>{active.map(c=>job.dining?<RestaurantCard key={c.id} candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onInspect={onInspect}/>:<Suggestion key={c.id} candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onMore={()=>onRefine(`Find more places like ${c.title}, ${c.location}. ${c.reason}`,'research')}/>)}</div>
   {job.kind==='day'&&!job.planning?<ApplyDay job={job} state={state} act={act}/>:null}
   {passed.length?<details className="dismissed"><summary>Passed · {passed.length}</summary>{passed.map(c=>{const idea=passedCandidateIdea(c,state.ideas);return <div key={c.id}><span>{c.title}</span>{idea?<button className="text-button" onClick={()=>onOpen(idea.id)}>View passed idea</button>:<button className="text-button" onClick={()=>void act('candidateStatus',{id:c.id,status:'pending'}).catch(()=>{})}><RotateCcw size={16}/>Bring back</button>}</div>;})}</details>:null}
   {showRefine?<button className="text-button job-refine" onClick={()=>onRefine()}><Sparkles size={18}/>{empty?'Adjust search':job.kind==='extract'?'Check the sources again':'Ask Scout to adjust this'}</button>:null}
  </>:null}
 </section>;
}
function label(key:string){return key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());}
export function DetailUpdate({candidate:c,target,act,embedded=false,googleRestaurant=false}:{candidate:Candidate;target:Idea;act:Act;embedded?:boolean;googleRestaurant?:boolean}){
 const [reviewRevision,setReviewRevision]=useState<number|null>(null);
 const review=reviewRevision===target.revision;
 const tips=hasRestaurantTips(c.details),fields=detailUpdateFields(c),preview=detailUpdatePreview(target.details,c);
 const changes=[...new Set([...Object.keys(target.details),...Object.keys(preview)])].filter(key=>!key.startsWith('_')&&!['evidenceDate','evidenceNotes','checkedAt','photoCredit'].includes(key)&&String(target.details[key]??'')!==String(preview[key]??''));
 if(c.status==='accepted')return null;
 return <article className={embedded?'scout-detail-update':'suggestion scout-detail-update'}>
  <div className="detail-review-heading"><h3><Sparkles size={20}/>Scout’s suggested updates</h3><span>Not saved yet</span></div>
  <PracticalFacts idea={target} details={preview} googleRestaurant={googleRestaurant}/>
  {changes.length?<details className="detail-changes" open={review||undefined}><summary>See changes</summary><dl className="scout-detail-facts">{changes.map(key=><div key={key}><dt>{practicalLabel(key)}</dt><dd><span className="scout-previous-detail">Currently: {String(target.details[key]??'')||'Not added'}</span><span>Suggested: {String(preview[key]??'')||'Removed'}</span></dd></div>)}</dl></details>:null}
  <ActionForm label={review?'Save reviewed details':tips?'Save tips':'Save details'} onSubmit={async()=>{try{await act('acceptCandidate',{id:c.id,target_revision:target.revision,title:target.title,details:fields,confirm_changes:review});}catch(e){if(e instanceof HttpError&&e.code==='DETAILS_CHANGED')setReviewRevision(target.revision);throw e;}}}>{null}</ActionForm>
 </article>;
}
function Suggestion({candidate:c,state,act,onOpen,onDay,onMore}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onMore:()=>void}){
 const target=state.ideas.find(i=>i.id===c.target_idea_id);
 return target?<DetailUpdate candidate={c} target={target} act={act} googleRestaurant={target.category==='food'&&Boolean(savedPlaceId(target.details))&&state.mapsReady}/>:<NewSuggestion candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onMore={onMore}/>;
}
function NewSuggestion({candidate:c,state,act,onOpen,onDay,onMore}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onMore:()=>void}){
 const [subject,setSubject]=useState({title:c.title,location:c.location,category:c.category,url:c.url}),[subjectChoice,setSubjectChoice]=useState('');
 const subjectEdited=suggestionSubjectEdited(c,subject);
 const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const article=useRef<HTMLElement>(null),wasReview=useRef(false);
 useEffect(()=>{if(review)article.current?.querySelector<HTMLElement>('form input:not([disabled])')?.focus();else if(wasReview.current)article.current?.querySelector<HTMLElement>('.suggestion-menu>summary,.suggestion-actions>button')?.focus();wasReview.current=review;},[review]);
 const facts=Object.entries(c.details).filter(([k,v])=>!k.startsWith('_')&&v!==''&&v!==null);
 async function save(data:Record<string,unknown>={}){setBusy(true);setError('');try{const r=await act('acceptCandidate',{id:c.id,...data});void act('preview',{idea_id:r.ideaId}).catch(()=>{});setReview(false);}catch(e){setError((e as Error).message);throw e;}finally{setBusy(false);}}
 return <article ref={article} className="suggestion discover-suggestion"><SuggestionPhoto candidate={c} state={state}/><CategoryLabel category={c.category}/><div className="inline-editor-heading"><h3>{c.title}</h3>{review&&c.status!=='accepted'?<button className="icon-button" disabled={busy} aria-label="Close idea editor" onClick={()=>setReview(false)}><X size={20}/></button>:null}</div>{c.location?<p className="location">{c.location}</p>:null}<p>{c.reason}</p>{c.gaps?<p className="evidence-gap">{c.gaps}</p>:null}
  <details><summary>Practical details</summary><>{facts.length?facts.map(([k,v])=><div className="fact" key={k}><span>{label(k)}</span><strong>{String(v)}</strong></div>):<p className="muted">No practical details confirmed yet.</p>}</></details>
  {review&&c.status!=='accepted'?<ActionForm draftKey={`${state.user.id}:candidate-edit:${c.id}`} label="Save idea" onSubmit={async f=>{const edited={...subject,title:field(f,'title'),location:field(f,'location')},changed=suggestionSubjectEdited(c,edited);if(changed&&!subjectChoice){setSubject(edited);throw new Error('Choose whether this is still the same place.');}const details={...c.details};for(const [key,value] of f.entries())if(key.startsWith('detail.'))details[key.slice(7)]=typeof c.details[key.slice(7)]==='number'?Number(value):String(value);await save({title:field(f,'title'),location:field(f,'location'),note:field(f,'note'),details,...(changed?{same_subject:subjectChoice==='same'}:{})});}}><label>Title<input name="title" defaultValue={c.title} onChange={e=>setSubject(s=>({...s,title:e.target.value}))} required maxLength={160}/></label><label>Location<input name="location" defaultValue={c.location} onChange={e=>setSubject(s=>({...s,location:e.target.value}))} maxLength={200}/></label>{subjectEdited?<SuggestionSubject value={subjectChoice} onChange={setSubjectChoice}/>:null}<label>Why it appeals<textarea name="note" defaultValue={c.reason} maxLength={8000} rows={3}/></label>{Object.entries(c.details).filter(([k])=>!k.startsWith('_')).map(([k,v])=><label key={k}>{label(k)}<input name={`detail.${k}`} defaultValue={String(v??'')}/></label>)}</ActionForm>:null}
  {error?<p className="form-error" role="alert">{error}</p>:null}
  {review&&c.status!=='accepted'?null:<SuggestionActions candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onEdit={()=>setReview(true)} onMore={onMore}/>}
 </article>;
}

export function ApplyDay({job,state,act}:{job:Job;state:AppState;act:Act}){
 const candidates=state.candidates.filter(c=>c.job_id===job.id&&c.status!=='dismissed'&&!passedCandidateIdea(c,state.ideas)),[selected,setSelected]=useState<string[]>([]);
 const selectedIds=selected.filter(id=>candidates.some(c=>c.id===id));
 return <details className="apply-day"><summary>Keep parts of this day</summary><ActionForm disabled={!selectedIds.length} label={`Add ${selectedIds.length} selected to ideas`} onSubmit={async()=>{if(!selectedIds.length)throw new Error('Select the stops you want to keep.');for(const id of selectedIds)await act('acceptCandidate',{id});setSelected([]);}}>{candidates.map(c=><label key={c.id} className="check-label"><input type="checkbox" checked={selectedIds.includes(c.id)} onChange={e=>setSelected(e.target.checked?[...selectedIds,c.id]:selectedIds.filter(x=>x!==c.id))}/>{c.title}{c.status==='accepted'?' · Added':''}</label>)}</ActionForm>
 {state.days.length?<details><summary>Add selected stops to your plan</summary><p>These stops go at the end of the day. Your existing plan stays put.</p><ActionForm disabled={!selectedIds.length} label="Add to the plan" onSubmit={async f=>{if(!selectedIds.length)throw new Error('Select the stops you want to add.');await act('applyDay',{job_id:job.id,day_id:field(f,'day_id'),revision:state.trip!.revision,candidate_ids:selectedIds});setSelected([]);}}><label>Destination day<select name="day_id">{state.days.map(d=><option key={d.id} value={d.id}>{dayLabel(d)}</option>)}</select></label></ActionForm></details>:null}</details>;
}
