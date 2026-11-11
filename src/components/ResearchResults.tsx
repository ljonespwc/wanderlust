'use client';
import {useEffect,useRef,useState} from 'react';
import {Check,Plus,RotateCcw,Sparkles,X} from 'lucide-react';
import {ActionForm,field,SourceLinks,type Act} from './shared';
import {ScoutWait,useChangePulse} from './Delight';
import {useFormDraft} from './Workspace';
import {RestaurantCard} from './Dining';
import {SuggestionActions} from './SuggestionActions';
import type {AppState,Candidate,Job,Details,Idea} from '@/lib/types';
export function JobResults({job,state,act,onOpen,onDay,onInspect,onRefine}:{job:Job;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onInspect:(id:string)=>void;onRefine:(brief?:string,kind?:string)=>void}){
 const candidates=state.candidates.filter(c=>c.job_id===job.id),pending=['queued','researching'].includes(job.status);
 return <section className="job-results" aria-label={job.kind==='extract'?'Scout’s details':'Scout’s results'}>
  {pending?<div className="job-progress" role="status"><ScoutWait kind={job.planning?'day':'research'}/><div><h3>{job.status==='queued'?'Scout is up next…':job.kind==='extract'?'Looking up the practical details…':job.planning?'Putting a day together…':job.kind==='compare'?'Comparing your ideas…':'Finding a few possibilities…'}</h3><p>You can carry on. We’ll keep this here.</p></div><button className="text-button" onClick={()=>void act('cancelJob',{id:job.id}).catch(()=>{})}>Cancel<X size={17}/></button></div>:null}
  {job.error?<p className="form-error" role="alert">{job.error}</p>:null}
  {['failed','cancelled'].includes(job.status)?<div className="job-retry"><p>{job.status==='cancelled'?'This search was stopped.':'Scout needs another try.'}</p><button className="secondary" onClick={()=>void act('retryJob',{id:job.id}).catch(()=>{})}><RotateCcw size={18}/>Try again</button></div>:null}
  {job.status==='ready'?<>
   {job.kind==='extract'?<h3 className="inline-scout-title"><Sparkles size={22}/>Here’s what Scout found</h3>:null}
   {job.summary?<p className="job-summary">{job.summary}</p>:null}
   {!candidates.length&&job.kind!=='compare'?<p>Scout didn’t find enough to suggest. Your saved ideas haven’t changed.</p>:null}
   <div className={job.dining?'restaurant-results':'suggestions'}>{candidates.filter(c=>c.status!=='dismissed').map(c=>job.dining?<RestaurantCard key={c.id} candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onRefine={()=>onRefine()} onInspect={onInspect}/>:<Suggestion key={c.id} candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onRefine={()=>onRefine(`Refine ${c.title}: `)} onMore={()=>onRefine(`Find more places like ${c.title}, ${c.location}. ${c.reason}`,'research')}/>)}</div>
   {job.kind==='day'&&!job.planning?<ApplyDay job={job} state={state} act={act}/>:null}
   {job.sources.length?<details className="job-sources"><summary>Research sources</summary><SourceLinks sources={job.sources}/></details>:null}
   {candidates.some(c=>c.status==='dismissed')?<details className="dismissed"><summary>Set aside</summary>{candidates.filter(c=>c.status==='dismissed').map(c=><div key={c.id}><span>{c.title}</span><button className="text-button" onClick={()=>void act('candidateStatus',{id:c.id,status:'pending'}).catch(()=>{})}><RotateCcw size={16}/>Bring back</button></div>)}</details>:null}
   <button className="text-button job-refine" onClick={()=>onRefine()}><Sparkles size={18}/>{job.kind==='extract'?'Check the sources again':'Ask Scout to adjust this'}</button>
  </>:null}
 </section>;
}
function label(key:string){return key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());}
function DetailReview({candidate:c,target,act,onDone,draftKey}:{candidate:Candidate;target:Idea;act:Act;onDone:()=>void;draftKey:string}){
 const fields=Object.entries(c.details).filter(([key])=>!key.startsWith('_'));
 const [review,setReview,clear]=useFormDraft(draftKey+':selection',{selected:fields.map(([key])=>key),rename:false});const {selected,rename}=review;const setSelected=(selected:string[])=>setReview(d=>({...d,selected})),setRename=(rename:boolean)=>setReview(d=>({...d,rename}));
 return <ActionForm draftKey={draftKey} label="Keep selected details" disabled={!selected.length&&!rename} secondary={<button type="button" className="text-button" onClick={onDone}>Cancel</button>} onSubmit={async f=>{
  const details:Details={};for(const key of selected)details[key]=typeof c.details[key]==='number'?Number(field(f,`detail.${key}`)):field(f,`detail.${key}`);
  await act('acceptCandidate',{id:c.id,target_revision:target.revision,title:rename?field(f,'title'):target.title,details});clear();onDone();
 }}>
  {c.title!==target.title?<div className="detail-proposal"><label className="check-label"><input type="checkbox" checked={rename} onChange={e=>setRename(e.target.checked)}/>Change the title</label><p>Now: {target.title}</p><label><span className="sr-only">Suggested title</span><input name="title" defaultValue={c.title} maxLength={160} required disabled={!rename}/></label></div>:null}
  {fields.map(([key,value])=><div className="detail-proposal" key={key}><label className="check-label"><input type="checkbox" checked={selected.includes(key)} onChange={e=>setSelected(e.target.checked?[...selected,key]:selected.filter(k=>k!==key))}/>{label(key)}</label>{target.details[key]!==undefined?<p>Now: {String(target.details[key])}</p>:null}<label><span className="sr-only">Suggested {label(key)}</span><input name={`detail.${key}`} defaultValue={String(value??'')} disabled={!selected.includes(key)}/></label></div>)}
 </ActionForm>;
}
function Suggestion({candidate:c,state,act,onOpen,onDay,onRefine,onMore}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onRefine:()=>void;onMore:()=>void}){
 const target=state.ideas.find(i=>i.id===c.target_idea_id),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const article=useRef<HTMLElement>(null),wasReview=useRef(false);
 useEffect(()=>{if(review)article.current?.querySelector<HTMLElement>('form input:not([disabled])')?.focus();else if(wasReview.current)article.current?.querySelector<HTMLElement>('.suggestion-menu>summary,.suggestion-actions>button')?.focus();wasReview.current=review;},[review]);
 const facts=Object.entries(c.details).filter(([k,v])=>!k.startsWith('_')&&v!==''&&v!==null);
 const justSaved=useChangePulse(c.status==='accepted');
 async function save(data:Record<string,unknown>={}){setBusy(true);setError('');try{const r=await act('acceptCandidate',{id:c.id,...data});void act('preview',{idea_id:r.ideaId}).catch(()=>{});setReview(false);}catch(e){setError((e as Error).message);throw e;}finally{setBusy(false);}}
 return <article ref={article} className="suggestion"><h3>{target?'Details to consider':c.title}</h3>{!target&&c.location?<p className="location">{c.location}</p>:null}<p>{c.reason}</p>{c.gaps?<p className="evidence-gap">{c.gaps}</p>:null}
  <details><summary>Details & sources</summary><>{facts.length?facts.map(([k,v])=><div className="fact" key={k}><span>{label(k)}</span><strong>{String(v)}</strong></div>):<p className="muted">No practical details confirmed yet.</p>}<SourceLinks sources={c.sources}/></></details>
  {review&&c.status!=='accepted'?(target?<DetailReview draftKey={`${state.user.id}:detail-review:${c.id}`} candidate={c} target={target} act={act} onDone={()=>setReview(false)}/>:<ActionForm draftKey={`${state.user.id}:candidate-edit:${c.id}`} label="Save idea" onSubmit={async f=>{const details={...c.details};for(const [key,value] of f.entries())if(key.startsWith('detail.'))details[key.slice(7)]=typeof c.details[key.slice(7)]==='number'?Number(value):String(value);await save({title:field(f,'title'),location:field(f,'location'),note:field(f,'note'),details});}}><label>Title<input name="title" defaultValue={c.title} required maxLength={160}/></label><label>Location<input name="location" defaultValue={c.location} maxLength={200}/></label><label>Why it appeals<textarea name="note" defaultValue={c.reason} maxLength={8000} rows={3}/></label>{Object.entries(c.details).filter(([k])=>!k.startsWith('_')).map(([k,v])=><label key={k}>{label(k)}<input name={`detail.${k}`} defaultValue={String(v??'')}/></label>)}</ActionForm>):null}
  {error?<p className="form-error" role="alert">{error}</p>:null}
  {target?<div className="suggestion-actions">{c.status==='accepted'?<span className={`accepted${justSaved?' just-saved':''}`}><Check size={18}/>Details saved</span>:<>{!review?<button className="secondary" disabled={busy} onClick={()=>setReview(true)}><Plus size={18}/>Review details</button>:<button className="text-button" onClick={()=>setReview(false)}>Close review</button>}<button className="text-button" onClick={()=>void act('candidateStatus',{id:c.id,status:'dismissed'}).catch(()=>{})}>Not this one</button></>}</div>:review&&c.status!=='accepted'?<button className="text-button" disabled={busy} onClick={()=>setReview(false)}>Cancel edit</button>:<SuggestionActions candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} onEdit={()=>setReview(true)} onRefine={onRefine} onMore={onMore}/>}
 </article>;
}

export function ApplyDay({job,state,act}:{job:Job;state:AppState;act:Act}){
 const candidates=state.candidates.filter(c=>c.job_id===job.id&&c.status!=='dismissed'),[selected,setSelected]=useState<string[]>([]);
 const selectedIds=selected.filter(id=>candidates.some(c=>c.id===id));
 return <details className="apply-day"><summary>Keep parts of this day</summary><ActionForm disabled={!selectedIds.length} label={`Add ${selectedIds.length} selected to ideas`} onSubmit={async()=>{if(!selectedIds.length)throw new Error('Select the stops you want to keep.');for(const id of selectedIds)await act('acceptCandidate',{id});setSelected([]);}}>{candidates.map(c=><label key={c.id} className="check-label"><input type="checkbox" checked={selectedIds.includes(c.id)} onChange={e=>setSelected(e.target.checked?[...selectedIds,c.id]:selectedIds.filter(x=>x!==c.id))}/>{c.title}{c.status==='accepted'?' · Added':''}</label>)}</ActionForm>
 {state.days.length?<details><summary>Add selected stops to your plan</summary><p>These stops go at the end of the day. Your existing plan stays put.</p><ActionForm disabled={!selectedIds.length} label="Add to the plan" onSubmit={async f=>{if(!selectedIds.length)throw new Error('Select the stops you want to add.');await act('applyDay',{job_id:job.id,day_id:field(f,'day_id'),revision:state.trip!.revision,candidate_ids:selectedIds});setSelected([]);}}><label>Destination day<select name="day_id">{state.days.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label></ActionForm></details>:null}</details>;
}
