'use client';
import {useState} from 'react';
import {ArrowRight,Navigation,Search,Sparkles} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {useFormDraft} from './Workspace';
import {categoryStyle} from './IdeaPhoto';
import {scoutActions,scoutBrief,scoutChoices,scoutExamples,scoutInitial,scoutLabels,scoutSelection,type ScoutForm} from '@/lib/scout';
import {scoutHistory,scoutHistoryStatus} from '@/lib/journeys';
import type {AppState} from '@/lib/types';
export function Scout({state,act,onJob}:{state:AppState;act:Act;onJob:(id:string)=>void}){
 const [form,setForm,clear]=useFormDraft(`${state.user.id}:scout-category:${state.trip!.id}`,scoutInitial(state.trip!.destination));
 const [locating,setLocating]=useState(false),[locationError,setLocationError]=useState('');
 function locate(){setLocationError('');if(!navigator.geolocation){setLocationError('Enter a town or neighbourhood instead.');return;}setLocating(true);navigator.geolocation.getCurrentPosition(p=>{setForm(current=>current.category==='food'?{...current,area:'Near me',near:{lat:p.coords.latitude,lng:p.coords.longitude}}:current);setLocating(false);},()=>{setLocationError('Enter a town or neighbourhood instead.');setLocating(false);},{enableHighAccuracy:false,timeout:10000,maximumAge:60000});}
 const {category,area,origin,brief}=form,groups=scoutChoices(state.ideas,category),selected=scoutSelection(state.ideas,category,form.selected);
 const selectedIdeas=state.ideas.filter(i=>selected.includes(i.id)),compareProblem=selected.length>4?'Choose up to four ideas to compare.':new Set(selectedIdeas.map(i=>i.category)).size>1?'Choose ideas of one type to compare.':'';
 const history=scoutHistory(state.jobs);
 const noun=category==='all'||category==='other'?'ideas':category==='food'?'places to eat':scoutLabels[category].toLowerCase();
 return <section className="scout"><div className="section-heading"><h2>What are we looking for?</h2><Sparkles size={30}/></div>
 <div className="scout-compose"><ActionForm label={scoutActions[category]} busyLabel="Sending Scout out…" disabled={!state.aiReady||locating} secondary={selected.length>=2?<button type="submit" name="scoutAction" value="compare" formNoValidate className="text-button" disabled={!state.aiReady||Boolean(compareProblem)||locating}>Compare selected</button>:undefined} onSubmit={async f=>{
  const compare=f.get('scoutAction')==='compare',scope={category,area:area.trim(),...(category==='flight'?{origin:origin?.trim()||''}:{}),...(category==='food'&&form.near?{near:form.near}:{})};
  const r=await act('createJob',{trip_id:state.trip!.id,kind:compare?'compare':'research',brief:scoutBrief(scope,brief,compare),selected_ids:selected,scout:scope});clear();onJob(String(r.jobId));
 }}>
 <div className={`scout-fields${category==='flight'?' flight-fields':''}`}><label>Kind of idea<select value={category} onChange={e=>{const next=e.target.value as ScoutForm['category'];setLocationError('');setForm({...form,category:next,area:form.near?'':area,near:undefined,selected:scoutSelection(state.ideas,next,selected)});}}>{Object.entries(scoutLabels).map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
 {category==='flight'?<label>Flying from<input value={origin||''} onChange={e=>setForm({...form,origin:e.target.value})} placeholder="City or airport" required maxLength={200}/></label>:null}
 <label>{category==='flight'?'Flying to':'Whereabouts?'}<input value={area} onChange={e=>setForm({...form,area:e.target.value,near:undefined})} placeholder={category==='flight'?'City or airport':'A town, region, or neighbourhood'} required maxLength={200}/></label></div>
 {category==='food'?<button className="text-button dining-locate" type="button" onClick={locate} disabled={locating}><Navigation size={17}/>{locating?'Finding you…':'Use my location'}</button>:null}
 {locationError?<p className="form-error" role="alert">{locationError}</p>:null}
 <label>Anything in mind? <span>optional</span><textarea value={brief} onChange={e=>setForm({...form,brief:e.target.value})} placeholder={scoutExamples[category]} rows={3} maxLength={3000}/></label>
 {groups.favourites.length||groups.others.length?<section className="scout-saved" aria-labelledby="scout-saved-heading"><div className="scout-saved-heading"><h3 id="scout-saved-heading">Use saved {noun} for inspiration</h3>{selected.length?<span aria-live="polite">{selected.length} selected</span>:null}</div>
 {([{title:'Favourites',ideas:groups.favourites},{title:`${groups.favourites.length?'Other saved':'Saved'} ${noun}`,ideas:groups.others}]).filter(g=>g.ideas.length).map(g=><fieldset key={g.title}><legend>{g.title}</legend>{g.ideas.map(i=>{const Icon=categoryStyle[i.category].Icon;return <label className="scout-choice" key={i.id}><input type="checkbox" checked={selected.includes(i.id)} disabled={selected.length>=20&&!selected.includes(i.id)} onChange={e=>setForm({...form,selected:e.target.checked?[...selected,i.id]:selected.filter(id=>id!==i.id)})}/><span className={`scout-choice-art category-${i.category}`} aria-hidden="true"><Icon size={25}/></span><span className="scout-choice-copy"><strong>{i.title}</strong>{i.location?<span>{i.location}</span>:null}</span></label>;})}</fieldset>)}
 {compareProblem?<p className="scout-selection-note" role="status">{compareProblem}</p>:null}</section>:null}
 </ActionForm>{!state.aiReady?<p className="form-error">Scout isn’t connected right now.</p>:null}</div>
 {history.length?<section className="research-history"><h3>What we’ve explored</h3>{history.map(job=>{const title=(job.dining?`Places to eat in ${job.dining.area}`:job.brief).replace(/\s+/g,' ').trim(),preview=title.length>100?title.slice(0,99).replace(/\s+\S*$/,'').trimEnd()+'…':title;return <button className="research-history-item" key={job.id} onClick={()=>onJob(job.id)}><Search size={22}/><span><span className="research-history-title">{preview}</span><span className="research-history-status">{scoutHistoryStatus(job,state)}</span></span><ArrowRight size={21}/></button>;})}</section>:null}
 </section>;
}
