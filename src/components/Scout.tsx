'use client';
import {ArrowRight,Search,Sparkles} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {useFormDraft} from './Workspace';
import {DiningRequest} from './Dining';
import {isFavourite} from '@/lib/companion-types';
import type {AppState} from '@/lib/types';
const kinds=[['research','Find something lovely'],['similar','More like our favourites'],['compare','Compare a few ideas'],['dining','Find restaurants in a town']];
export type ResearchIntent={kind:string;ids:string[];brief?:string;parent?:string};
export function Scout({state,act,intent,onJob}:{state:AppState;act:Act;intent:ResearchIntent|null;onJob:(id:string)=>void}){
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:scout:${state.trip!.id}:${intent?.kind||'research'}:${intent?.ids.join(',')||''}`,{kind:intent?.kind||'research',selected:intent?.ids||[],brief:intent?.brief||'',parent:intent?.parent});
 const choices=state.ideas.filter(i=>form.kind!=='similar'||isFavourite(i));
 const selected=form.selected.filter(id=>choices.some(i=>i.id===id));
 return <section className="scout"><div className="section-heading"><h2>What should we look into?</h2><Sparkles size={30}/></div>
 <div className="scout-compose">
 <label className="sr-only" htmlFor="scout-kind">Research task</label><select id="scout-kind" value={form.kind} onChange={e=>{const kind=e.target.value;setForm({...form,kind,selected:selected.filter(id=>kind!=='similar'||state.ideas.some(i=>i.id===id&&isFavourite(i)))});}}>{kinds.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
 {form.kind==='dining'?<DiningRequest state={state} act={act} onStarted={onJob}/>:<ActionForm key={form.kind} label="Explore" disabled={!state.aiReady||(form.kind==='similar'&&!selected.length)} onSubmit={async()=>{const r=await act('createJob',{trip_id:state.trip!.id,kind:form.kind,brief:form.brief,selected_ids:selected,parent_id:form.parent});clear();onJob(String(r.jobId));}}>
 <label className="sr-only" htmlFor="scout-request">What would you like to explore?</label><textarea id="scout-request" value={form.brief} onChange={e=>setForm({...form,brief:e.target.value})} placeholder="Find somewhere quiet to stay near good hikes." rows={3} required maxLength={4000}/>
 {choices.length?<details open={['similar','compare'].includes(form.kind)} className="choose-ideas"><summary>{form.kind==='similar'?'Use favourites':'Use saved ideas'}{selected.length?` (${selected.length})`:''}</summary><div className="idea-choices">{choices.map(i=><label className="check-label" key={i.id}><input type="checkbox" checked={selected.includes(i.id)} onChange={e=>setForm({...form,selected:e.target.checked?[...selected,i.id].slice(0,20):selected.filter(id=>id!==i.id)})}/>{i.title}</label>)}</div></details>:form.kind==='similar'?<p className="scout-empty-favourites">Love an idea or star a must-do to use it here.</p>:null}
 </ActionForm>}{!state.aiReady?<p className="form-error">Scout isn’t connected right now.</p>:null}</div>
 {state.jobs.length?<section className="research-history"><h3>What we’ve explored</h3>{state.jobs.map(job=><button className="research-history-item" key={job.id} onClick={()=>onJob(job.id)}><Search size={22}/><span><strong>{job.planning?.draft?.title||job.planning?.title|| (job.dining?`Places to eat in ${job.dining.area}`:job.kind==='extract'?`Details for ${state.ideas.find(i=>i.id===job.selected_ids[0])?.title||'an idea'}`:job.brief)}</strong><span>{job.status==='ready'?'Ready to explore':job.status==='researching'?'Scout is exploring…':job.status==='queued'?'Up next':job.status==='cancelled'?'Stopped':'Needs another try'}</span></span><ArrowRight size={21}/></button>)}</section>:null}
 </section>;
}
