'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,Sparkles,TrainFront} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {ScoutWait} from './Delight';
import {useFormDraft,clearDraft} from './Workspace';
import {emptyTrain,trainDetails,trainTitle,localDate,localClock,type TrainLeg} from '@/lib/bookings';
import type {Details,Idea,DayItem} from '@/lib/types';
import type {TrainImportResult} from '@/lib/train-import';

export function TrainVisual({details,booked=false}:{details:Details;booked?:boolean}){
 const train=trainDetails(details);
 return <div className="flight-visual train-visual">
  <div className="flight-meta"><span><TrainFront size={18}/>{[train.operator,train.trainNumber].filter(Boolean).join(' · ')||'Your train'}</span>{booked?<span className="booking-confirmed"><Check size={16}/>Booked</span>:null}</div>
  <div className="flight-route"><div><strong>{train.origin}</strong><span>{localClock(train.departure)||'Time to come'}</span><small>{localDate(train.departure)}</small></div><div className="flight-route-mark" aria-hidden="true"><ArrowRight size={24}/></div><div><strong>{train.destination}</strong><span>{localClock(train.arrival)||'Time to come'}</span><small>{localDate(train.arrival)}</small></div></div>
 </div>;
}

type Draft={entryId:string;train:TrainLeg;booked:boolean;plan:boolean;url:string;note:string};
export function TrainForm({tripId,userId,aiReady,act,onSaved,idea,scheduled:currentSchedule}:{tripId:string;userId:string;aiReady:boolean;act:Act;onSaved:(id:string,plan:boolean,dayId?:string)=>void;idea?:Idea;scheduled?:DayItem}){
 const [scheduled]=useState(currentSchedule);
 const key=idea?`${userId}:train-edit:${idea.id}:${idea.revision}`:`${userId}:train:${tripId}`;
 const [draft,setDraft]=useFormDraft<Draft>(key,{entryId:'',train:idea?trainDetails(idea.details):emptyTrain(),booked:Boolean(idea?.booked),plan:idea?Boolean(scheduled):true,url:idea?.url||'',note:idea?.note||''});
 const train=draft.train,set=(key:keyof TrainLeg,value:string)=>setDraft(d=>({...d,train:{...d.train,[key]:value}}));
 const [extrasOpen,setExtrasOpen]=useState(()=>Boolean(train.confirmation||train.carriage||train.seat||draft.url||draft.note));
 const [importOpen,setImportOpen]=useState(false),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [result,setResult]=useState<TrainImportResult|null>(null),[selected,setSelected]=useState<number|null>(null);
 const abort=useRef<AbortController|null>(null),confirmationInput=useRef<HTMLTextAreaElement>(null),originInput=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 useEffect(()=>{if(importOpen)confirmationInput.current?.focus();},[importOpen]);
 function resetImport(){abort.current?.abort();abort.current=null;setBusy(false);setResult(null);setSelected(null);setError('');}
 function closeImport(){resetImport();setImportOpen(false);setText('');}
 async function readConfirmation(){
  if(!aiReady||busy||text.trim().length<20)return;
  const controller=new AbortController();abort.current=controller;setBusy(true);setResult(null);setSelected(null);setError('');
  try{
   const response=await fetch('/api/trains',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text}),signal:controller.signal});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Scout couldn’t read those train details.');
   if(!controller.signal.aborted){setResult(data);setSelected(data.trains.length===1?0:null);}
  }catch(error){if(!controller.signal.aborted)setError((error as Error).message);}finally{if(abort.current===controller){abort.current=null;setBusy(false);}}
 }
 function useResult(){
  const incoming=selected===null?null:result?.trains[selected];if(!incoming)return;
  setDraft(d=>({...d,train:{...incoming}}));
  if(incoming.confirmation||incoming.carriage||incoming.seat)setExtrasOpen(true);
  closeImport();
  requestAnimationFrame(()=>originInput.current?.focus());
 }
 const selectedTrain=selected===null?null:result?.trains[selected];
 return <ActionForm label={idea?'Save train':draft.plan?'Add to the plan':'Save train'} disabled={busy} onSubmit={async()=>{
  if(idea){
   const prior=trainDetails(idea.details);
   await act('editIdea',{id:idea.id,revision:idea.revision,category:'train',title:idea.title===trainTitle(prior)?trainTitle(train):idea.title,location:`${train.origin} → ${train.destination}`,url:draft.url,note:draft.note,booked:draft.booked,details:{...idea.details,...train,_train:'1'},...((scheduled||draft.plan)&&(!scheduled||train.departure!==prior.departure)?{train_schedule:scheduled?{day_id:scheduled.day_id,timing:scheduled.timing}:null}:{})});
   clearDraft(key);onSaved(idea.id,draft.plan);return;
  }
  const entryId=draft.entryId||crypto.randomUUID();setDraft(d=>({...d,entryId}));
  const result=await act('saveTrain',{trip_id:tripId,entry_id:entryId,train,booked:draft.booked,add_to_plan:draft.plan,url:draft.url,note:draft.note});
  clearDraft(key);onSaved(String(result.ideaId),draft.plan,result.dayId?String(result.dayId):undefined);
 }}>
  <div className="flight-leg-heading"><h3>Train details</h3><button type="button" className="text-button scout-button" disabled={!aiReady} aria-expanded={importOpen} onClick={()=>importOpen?closeImport():setImportOpen(true)}>{!importOpen?<Sparkles size={17}/>:null}{importOpen?'Close Scout':'Paste confirmation'}</button></div>
  {importOpen?<section className="flight-import" aria-label="Import train confirmation">
   <label>Train confirmation<textarea ref={confirmationInput} value={text} onChange={e=>{resetImport();setText(e.target.value);}} rows={4} placeholder="Paste the train details from your booking email." maxLength={14000}/></label>
   <button type="button" className="secondary scout-button" disabled={busy||text.trim().length<20} onClick={()=>void readConfirmation()}>{busy?<ScoutWait kind="research"/>:<Sparkles size={18}/>} {busy?'Scout is reading…':'Read train details'}</button>
   {busy?<button type="button" className="text-button" onClick={()=>abort.current?.abort()}>Stop import</button>:null}
   {error?<p role="alert" className="form-error">{error}</p>:null}
   {result?<div className="flight-import-result">
    {result.message?<p role="status">{result.message}</p>:null}
    {result.trains.length>1?<fieldset className="train-import-choices"><legend>Which train are you adding?</legend>{result.trains.map((train,index)=><label key={index}><input type="radio" name="imported-train" checked={selected===index} onChange={()=>setSelected(index)}/><span><strong>{train.origin||'Departure station'} → {train.destination||'Arrival station'}</strong><span>{[localDate(train.departure),localClock(train.departure),train.operator,train.trainNumber].filter(Boolean).join(' · ')||'Details to come'}</span></span></label>)}</fieldset>:null}
    {selectedTrain?<><TrainVisual details={selectedTrain}/>{selectedTrain.carriage||selectedTrain.seat||selectedTrain.confirmation?<p>{[selectedTrain.carriage?`Carriage ${selectedTrain.carriage}`:'',selectedTrain.seat?`Seat ${selectedTrain.seat}`:'',selectedTrain.confirmation?`Reference ${selectedTrain.confirmation}`:''].filter(Boolean).join(' · ')}</p>:null}</>:null}
    {result.trains.length?<button type="button" className="primary" disabled={!selectedTrain} onClick={useResult}>Use these details<ArrowRight size={17}/></button>:null}
   </div>:null}
  </section>:null}
  <div className="form-row"><label>From station<input ref={originInput} data-autofocus value={train.origin} onChange={e=>set('origin',e.target.value)} placeholder="Tokyo" required maxLength={120}/></label><label>To station<input value={train.destination} onChange={e=>set('destination',e.target.value)} placeholder="Kyoto" required maxLength={120}/></label></div>
  <div className="form-row"><label>Departs {!draft.plan?<span>(optional)</span>:null}<input type="datetime-local" value={train.departure} onInput={e=>set('departure',e.currentTarget.value)} required={draft.plan}/></label><label>Arrives <span>(optional)</span><input type="datetime-local" value={train.arrival} onInput={e=>set('arrival',e.currentTarget.value)}/></label></div>
  <p className="flight-local-note">Times are local to each station.</p>
  <div className="form-row"><label>Operator <span>(optional)</span><input value={train.operator} onChange={e=>set('operator',e.target.value)} placeholder="JR Central" maxLength={120}/></label><label>Train name or number <span>(optional)</span><input value={train.trainNumber} onChange={e=>set('trainNumber',e.target.value)} placeholder="Nozomi 225" maxLength={120}/></label></div>
  <details className="flight-extras" open={extrasOpen} onToggle={e=>setExtrasOpen(e.currentTarget.open)}><summary>Booking details <span className="optional">(optional)</span></summary>
   <div className="form-row"><label>Carriage <span>(optional)</span><input value={train.carriage} onChange={e=>set('carriage',e.target.value)} maxLength={120}/></label><label>Seat <span>(optional)</span><input value={train.seat} onChange={e=>set('seat',e.target.value)} maxLength={120}/></label></div>
   <label>Booking reference <span>(optional)</span><input value={train.confirmation} onChange={e=>set('confirmation',e.target.value)} maxLength={120}/></label>
   <label>Booking link <span>(optional)</span><input type="url" value={draft.url} onChange={e=>setDraft(d=>({...d,url:e.target.value}))} maxLength={3000}/></label>
   <label>Your note <span>(optional)</span><textarea value={draft.note} onChange={e=>setDraft(d=>({...d,note:e.target.value}))} rows={2} maxLength={8000}/></label>
  </details>
  <div className="booking-choices"><label className="check-label"><input type="checkbox" checked={draft.booked} onChange={e=>setDraft(d=>({...d,booked:e.target.checked}))}/>Already booked</label>{!scheduled?<label className="check-label"><input type="checkbox" checked={draft.plan} onChange={e=>setDraft(d=>({...d,plan:e.target.checked}))}/>Add to the plan on the departure date</label>:null}</div>
 </ActionForm>;
}
