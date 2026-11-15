'use client';
import {isTransportCategory} from '@/lib/types';
import {useState} from 'react';
import {ArrowRight,Star,Navigation,Search,Sparkles} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {useFormDraft} from './Workspace';
import {categoryStyle} from './IdeaPhoto';
import {scoutActions,scoutBrief,scoutChoices,scoutExamples,scoutInitial,scoutLabels,scoutSelection,type ScoutForm} from '@/lib/scout';
import {hasPriority} from '@/lib/companion-types';
import {scoutHistory,scoutHistoryStatus} from '@/lib/journeys';
import type {AppState} from '@/lib/types';
export function Scout({state,act,onJob}:{state:AppState;act:Act;onJob:(id:string)=>void}){
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:scout-category:${state.trip!.id}`,scoutInitial(state.trip!.destination));
 const [locating,setLocating]=useState(false),[locationError,setLocationError]=useState('');
 function locate(){setLocationError('');if(!navigator.geolocation){setLocationError('Enter a town or neighbourhood instead.');return;}setLocating(true);navigator.geolocation.getCurrentPosition(p=>{setForm(current=>current.category==='food'?{...current,area:'Near me',near:{lat:p.coords.latitude,lng:p.coords.longitude}}:current);setLocating(false);},()=>{setLocationError('Enter a town or neighbourhood instead.');setLocating(false);},{enableHighAccuracy:false,timeout:10000,maximumAge:60000});}
 const {area,brief}=form,category=isTransportCategory(form.category)?'all':form.category,groups=scoutChoices(state.ideas,category),selected=scoutSelection(state.ideas,category,form.selected);
 const selectedIdeas=state.ideas.filter(i=>selected.includes(i.id)),compareProblem=selected.length>4?'Choose up to four ideas to compare.':new Set(selectedIdeas.map(i=>i.category)).size>1?'Choose ideas of one type to compare.':'';
 const history=scoutHistory(state.jobs);
 const noun=category==='all'||category==='other'?'ideas':category==='food'?'places to eat':scoutLabels[category].toLowerCase();
 function chooseCategory(next:ScoutForm['category']){
  setLocationError('');
  setForm({...form,category:next,area:form.near?'':area,near:undefined,selected:scoutSelection(state.ideas,next,selected)});
 }
 return <section className="scout"><div className="section-heading"><h2>Let’s find some ideas for your trip.</h2><Sparkles size={30}/></div>
 <div className="scout-compose"><ActionForm label={scoutActions[category]} busyLabel="Sending Scout out…" disabled={!state.aiReady||locating} secondary={selected.length>=2?<button type="submit" name="scoutAction" value="compare" className="text-button" disabled={!state.aiReady||Boolean(compareProblem)||locating}>Compare selected</button>:undefined} onSubmit={async f=>{
  const compare=f.get('scoutAction')==='compare',scope={category,area:area.trim(),...(category==='food'&&form.near?{near:form.near}:{})};
  if(!scope.area)throw new Error('Add a town, region, or neighbourhood.');
  const r=await act('createJob',{trip_id:state.trip!.id,kind:compare?'compare':'research',brief:scoutBrief(scope,brief,compare),selected_ids:selected,scout:scope});clear();onJob(String(r.jobId));
 }}>
 <fieldset className="scout-categories"><legend className="sr-only">Kind of idea</legend>
 {(Object.entries(scoutLabels) as [ScoutForm['category'],string][]).filter(([value])=>!isTransportCategory(value)).map(([value,label])=>{
  const Icon=value==='all'?Sparkles:categoryStyle[value].Icon;
  return <label className={`scout-category category-${value}`} key={value}><input className="sr-only" type="radio" name="scout-category" value={value} checked={category===value} onChange={()=>chooseCategory(value)}/><span className="scout-category-button"><Icon size={25} aria-hidden="true"/>{label}</span></label>;
 })}
 </fieldset>
 <label>Where should Scout look?<input value={area} onChange={e=>setForm({...form,area:e.target.value,near:undefined})} placeholder="A town, region, or neighbourhood" required maxLength={200}/></label>
 {category==='food'?<button className="text-button dining-locate" type="button" onClick={locate} disabled={locating}><Navigation size={17}/>{locating?'Finding you…':'Use my location'}</button>:null}
 {locationError?<p className="form-error" role="alert">{locationError}</p>:null}
 <label>What do you have in mind? <span>(optional)</span><textarea value={brief} onChange={e=>setForm({...form,brief:e.target.value})} placeholder={scoutExamples[category]} rows={3} maxLength={3000}/></label>
 {groups.loved.length||groups.others.length?<details className="scout-saved"><summary>Saved ideas for inspiration{selected.length?<span aria-live="polite">{selected.length} selected</span>:null}</summary>
 {([{title:'Loved',ideas:groups.loved},{title:`${groups.loved.length?'Other saved':'Saved'} ${noun}`,ideas:groups.others}]).filter(g=>g.ideas.length).map(g=><fieldset key={g.title}><legend>{g.title}</legend>{g.ideas.map(i=>{const Icon=categoryStyle[i.category].Icon;return <label className="scout-choice" key={i.id}><input type="checkbox" checked={selected.includes(i.id)} disabled={selected.length>=20&&!selected.includes(i.id)} onChange={e=>setForm({...form,selected:e.target.checked?[...selected,i.id]:selected.filter(id=>id!==i.id)})}/><span className={`scout-choice-art category-${i.category}`} aria-hidden="true"><Icon size={25}/></span><span className="scout-choice-copy"><strong>{hasPriority(i)?<Star className="priority-mark" size={16} fill="currentColor" aria-label="Trip priority"/>:null}{i.title}</strong>{i.location?<span>{i.location}</span>:null}</span></label>;})}</fieldset>)}
 </details>:null}
 {compareProblem?<p className="scout-selection-note" role="status">{compareProblem}</p>:null}
 </ActionForm>{!state.aiReady?<p className="form-error">Scout isn’t connected right now.</p>:null}</div>
 {history.length?<details className="research-history"><summary>Previous searches</summary>{history.map(job=>{const title=(job.dining?`Places to eat in ${job.dining.area}`:job.brief).replace(/\s+/g,' ').trim(),preview=title.length>100?title.slice(0,99).replace(/\s+\S*$/,'').trimEnd()+'…':title;return <button className="research-history-item" key={job.id} onClick={()=>onJob(job.id)}><Search size={22}/><span><span className="research-history-title">{preview}</span><span className="research-history-status">{scoutHistoryStatus(job,state)}</span></span><ArrowRight size={21}/></button>;})}</details>:null}
 </section>;
}
