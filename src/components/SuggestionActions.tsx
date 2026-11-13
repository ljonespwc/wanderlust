'use client';
import {useEffect,useRef,useState} from 'react';
import {CalendarDays,Check,Heart,MoreHorizontal,Plus,Star} from 'lucide-react';
import type {AppState,Candidate} from '@/lib/types';
import {isPassed} from '@/lib/companion-types';
import type {Act} from './shared';
import {MomentBurst,useChangePulse} from './Delight';
import {ScheduleSuggestion} from './ScheduleIdea';

export function SuggestionActions({candidate:c,state,act,onOpen,onDay,onEdit,onRefine,onMore,dayId}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onEdit?:()=>void;onRefine:()=>void;onMore?:()=>void;dayId?:string}){
 const idea=state.ideas.find(i=>i.id===(c.idea_id||c.existing_idea_id));
 const mine=idea?.reactions.find(r=>r.user_id===state.user.id),loved=mine?.response==='love',must=Boolean(mine?.must_do);
 const stop=state.dayItems.find(s=>s.idea_id===idea?.id),day=state.days.find(d=>d.id===stop?.day_id);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[scheduling,setScheduling]=useState(false);
 const menu=useRef<HTMLDetailsElement>(null);
 const savedPulse=useChangePulse(Boolean(idea)),lovePulse=useChangePulse(loved),starPulse=useChangePulse(must);
 useEffect(()=>{function close(event:PointerEvent){if(menu.current&&!menu.current.contains(event.target as Node))menu.current.open=false;}document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[]);
 function preview(result:Record<string,unknown>){if(!idea&&result.ideaId)void act('preview',{idea_id:result.ideaId}).catch(()=>{});}
 async function save(extra:Record<string,unknown>={}){setBusy(true);setError('');try{preview(await act('acceptCandidate',{id:c.id,...extra}));}catch(e){setError(e instanceof Error?e.message:'That didn’t save. Try again.');}finally{setBusy(false);}}
 async function dismiss(){setBusy(true);setError('');try{if(idea)await act('reaction',{idea_id:idea.id,response:'pass',must_do:Boolean(mine?.must_do)});else await act('candidateStatus',{id:c.id,status:'dismissed'});}catch(e){setError(e instanceof Error?e.message:'That didn’t save. Try again.');}finally{setBusy(false);}}
 function choose(action:()=>void){if(menu.current){menu.current.open=false;menu.current.querySelector('summary')?.focus();}action();}
 if(idea&&isPassed(idea))return <div className="suggestion-controls"><span className="muted">Passed</span><button className="text-button" onClick={()=>onOpen(idea.id)}>View passed idea</button></div>;
 return <div className="suggestion-controls">
  <div className="suggestion-primary-actions">
   {idea?<button className={`text-button suggestion-saved${savedPulse?' just-saved':''}`} onClick={()=>onOpen(idea.id)} title="Open saved idea"><Check size={19}/>{savedPulse?<MomentBurst/>:null}Open idea</button>:<button className="primary" disabled={busy} onClick={()=>void save()}><Plus size={19}/>{busy?'Saving…':'Save idea'}</button>}
   {day?<button className="text-button suggestion-planned" onClick={()=>onDay(day.id)}><Check size={18}/>Day {state.days.findIndex(d=>d.id===day.id)+1}</button>:<button className="text-button" disabled={busy} onClick={()=>{setError('');setScheduling(true);}}><CalendarDays size={19}/>Add to the plan</button>}
  </div>
  <div className="suggestion-secondary-actions">
   <button className={`text-button suggestion-love${lovePulse?' reaction-moment':''}`} disabled={busy} aria-pressed={loved} aria-label={loved?'Remove my Love':'Love this idea'} onClick={()=>void save({reaction:{response:loved?null:'love'}})}><Heart size={20} fill={loved?'currentColor':'none'}/>{lovePulse?<MomentBurst kind="love"/>:null}{loved?'Loved':'Love'}</button>
   <button className={`text-button suggestion-must${starPulse?' star-moment':''}`} disabled={busy} aria-pressed={must} aria-label={must?'Remove my must-do':'Mark my must-do'} onClick={()=>void save({reaction:{must_do:!must}})}><Star size={20} fill={must?'currentColor':'none'}/>{starPulse?<MomentBurst kind="star"/>:null}Must-do</button>
   <button className="text-button suggestion-pass" disabled={busy} onClick={()=>void dismiss()}>Pass</button>
   <details ref={menu} className="suggestion-menu" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();choose(()=>{});}}}><summary aria-label={`More options for ${c.title}`} title="More options"><MoreHorizontal size={23}/></summary><div className="suggestion-menu-items">
    {onEdit&&!idea?<button disabled={busy} onClick={()=>choose(onEdit)}>Edit first</button>:null}
    <button disabled={busy} onClick={()=>choose(onRefine)}>Ask Scout to refine</button>
    {onMore?<button disabled={busy} onClick={()=>choose(onMore)}>More like this</button>:null}
   </div></details>
  </div>
  {error?<p className="form-error" role="alert">{error}</p>:null}
  {scheduling?<ScheduleSuggestion state={state} act={act} candidate={c} dayId={dayId} onClose={()=>setScheduling(false)} onSaved={result=>{preview(result);setScheduling(false);}}/>:null}
 </div>;
}
