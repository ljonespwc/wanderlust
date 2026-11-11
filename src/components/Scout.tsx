'use client';
import {ArrowRight,Search,Sparkles,Utensils} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {useFormDraft} from './Workspace';
import type {DiningIntent} from './Dining';
import type {AppState} from '@/lib/types';
const kinds=[['research','Find something lovely'],['similar','More like our favourites'],['compare','Compare a few ideas']];
export type ResearchIntent={kind:string;ids:string[];brief?:string;parent?:string};
export function Scout({state,act,intent,onDining,onPlanDay,onJob}:{state:AppState;act:Act;intent:ResearchIntent|null;onDining:(i?:DiningIntent)=>void;onPlanDay:(brief?:string,ids?:string[])=>void;onJob:(id:string)=>void}){
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:scout:${state.trip!.id}:${intent?.kind||'research'}:${intent?.ids.join(',')||''}`,{kind:intent?.kind||'research',selected:intent?.ids||[],brief:intent?.brief||'',parent:intent?.parent});
 const selected=form.selected.filter(id=>state.ideas.some(i=>i.id===id));
 return <section className="scout"><div className="section-heading"><h2>What should we look into?</h2><Sparkles size={30}/></div>
 <div className="scout-compose"><ActionForm label="Explore" disabled={!state.aiReady} onSubmit={async()=>{const r=await act('createJob',{trip_id:state.trip!.id,kind:form.kind,brief:form.brief,selected_ids:selected,parent_id:form.parent});clear();onJob(String(r.jobId));}}>
 <label className="sr-only" htmlFor="scout-kind">Research task</label><select id="scout-kind" value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>{kinds.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
 <label className="sr-only" htmlFor="scout-request">What would you like to explore?</label><textarea id="scout-request" value={form.brief} onChange={e=>setForm({...form,brief:e.target.value})} placeholder="Find somewhere quiet to stay near good hikes." rows={3} required maxLength={4000}/>
 {state.ideas.length?<details open={['similar','compare'].includes(form.kind)} className="choose-ideas"><summary>Use saved ideas{selected.length?` (${selected.length})`:''}</summary><div className="idea-choices">{state.ideas.map(i=><label className="check-label" key={i.id}><input type="checkbox" checked={selected.includes(i.id)} onChange={e=>setForm({...form,selected:e.target.checked?[...selected,i.id].slice(0,20):selected.filter(id=>id!==i.id)})}/>{i.title}</label>)}</div></details>:null}
 </ActionForm>{!state.aiReady?<p className="form-error">Scout isn’t connected right now.</p>:null}</div>
 <div className="scout-shortcuts"><button className="text-button" onClick={()=>onDining()}><Utensils size={19}/>Find restaurants in a town</button><button className="text-button" onClick={()=>onPlanDay(form.brief,selected)}><Sparkles size={19}/>Plan a day</button></div>
 {state.jobs.length?<section className="research-history"><h3>What we’ve explored</h3>{state.jobs.map(job=><button className="research-history-item" key={job.id} onClick={()=>onJob(job.id)}><Search size={22}/><span><strong>{job.planning?.draft?.title||job.planning?.title|| (job.dining?`Places to eat in ${job.dining.area}`:job.kind==='extract'?`Details for ${state.ideas.find(i=>i.id===job.selected_ids[0])?.title||'an idea'}`:job.brief)}</strong><span>{job.status==='ready'?'Ready to explore':job.status==='researching'?'Scout is exploring…':job.status==='queued'?'Up next':job.status==='cancelled'?'Stopped':'Needs another try'}</span></span><ArrowRight size={21}/></button>)}</section>:null}
 </section>;
}
