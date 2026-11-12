'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,Plane,Plus,Sparkles,X} from 'lucide-react';
import {ActionForm,type Act} from './shared';
import {ScoutWait} from './Delight';
import {useFormDraft,clearDraft} from './Workspace';
import {emptyFlight,flightDetails,localClock,localDate,validLocalTime,replaceFlightLeg,type FlightLeg} from '@/lib/bookings';
import type {FlightResult} from '@/lib/flight-search';
import type {Details} from '@/lib/types';

export function FlightVisual({details,booked=false}:{details:Details;booked?:boolean}){
 const f=flightDetails(details);
 if(!f.origin&&!f.destination)return null;
 const days=f.departure&&f.arrival?Math.round((Date.parse(f.arrival.slice(0,10))-Date.parse(f.departure.slice(0,10)))/86400000):0;
 return <div className="flight-visual">
  <div className="flight-meta"><span>{[f.airline,f.flightNumber].filter(Boolean).join(' · ')||'Our flight'}</span>{booked?<span className="booking-confirmed"><Check size={16}/>Booked</span>:null}</div>
  <div className="flight-route"><div><strong>{f.origin||'—'}</strong><span>{localClock(f.departure)||'Time to come'}</span><small>{localDate(f.departure)}</small></div><div className="flight-route-mark" aria-hidden="true"><Plane size={25}/><ArrowRight size={23}/></div><div><strong>{f.destination||'—'}</strong><span>{localClock(f.arrival)||'Time to come'}{Number.isFinite(days)&&days!==0?<em>{days>0?'+':''}{days} {Math.abs(days)===1?'day':'days'}</em>:null}</span><small>{localDate(f.arrival)}</small></div></div>
 </div>;
}
export function FlightFields({value,onChange,prefix='flight'}:{value:FlightLeg;onChange:(value:FlightLeg)=>void;prefix?:string}){
 const set=(key:keyof FlightLeg,next:string)=>onChange({...value,[key]:next});
 return <div className="flight-fields">
  <div className="form-row"><label>Flight number<input name={`${prefix}.flightNumber`} value={value.flightNumber} onChange={e=>set('flightNumber',e.target.value.toUpperCase())} placeholder="AC 123" maxLength={20}/></label><label>Airline <span>optional</span><input name={`${prefix}.airline`} value={value.airline} onChange={e=>set('airline',e.target.value)} placeholder="Air Canada" maxLength={120}/></label></div>
  <div className="form-row"><label>From airport<input name={`${prefix}.origin`} value={value.origin} onChange={e=>set('origin',e.target.value.toUpperCase())} placeholder="YVR" pattern="[A-Za-z]{3}" maxLength={3} required/></label><label>To airport<input name={`${prefix}.destination`} value={value.destination} onChange={e=>set('destination',e.target.value.toUpperCase())} placeholder="PSP" pattern="[A-Za-z]{3}" maxLength={3} required/></label></div>
  <div className="form-row"><label>Departs<input name={`${prefix}.departure`} type="datetime-local" value={value.departure} onInput={e=>set('departure',e.currentTarget.value)}/></label><label>Arrives<input name={`${prefix}.arrival`} type="datetime-local" value={value.arrival} onInput={e=>set('arrival',e.currentTarget.value)}/></label></div>
  <p className="flight-local-note">Times are local to each airport.</p>
  <details className="flight-extras"><summary>Booking, baggage & time zones</summary><label>Confirmation reference <span>optional</span><input name={`${prefix}.confirmation`} value={value.confirmation} onChange={e=>set('confirmation',e.target.value)} maxLength={120}/></label><label>Baggage / fare notes<input name={`${prefix}.baggage`} value={value.baggage} onChange={e=>set('baggage',e.target.value)} maxLength={500}/></label><div className="form-row"><label>Departure time zone<input name={`${prefix}.departureZone`} value={value.departureZone} onChange={e=>set('departureZone',e.target.value)} placeholder="America/Vancouver" maxLength={120}/></label><label>Arrival time zone<input name={`${prefix}.arrivalZone`} value={value.arrivalZone} onChange={e=>set('arrivalZone',e.target.value)} placeholder="America/Los_Angeles" maxLength={120}/></label></div></details>
 </div>;
}
type Draft={entryId:string;flights:FlightLeg[];booked:boolean;plan:boolean;sources:FlightResult['sources']};
export function FlightForm({tripId,userId,aiReady,act,onSaved}:{tripId:string;userId:string;aiReady:boolean;act:Act;onSaved:(ids:string[],plan:boolean)=>void}){
 const key=`${userId}:flights:${tripId}`;
 const [draft,setDraft]=useFormDraft<Draft>(key,{entryId:'',flights:[emptyFlight()],booked:false,plan:true,sources:[]});
 const [mode,setMode]=useState<'lookup'|'confirmation'>('lookup'),[number,setNumber]=useState(''),[date,setDate]=useState(''),[text,setText]=useState('');
 const [scoutIndex,setScoutIndex]=useState<number|null>(()=>aiReady&&draft.flights.length===1&&!Object.values(draft.flights[0]).some(Boolean)?0:null);
 const [busy,setBusy]=useState(false),[result,setResult]=useState<FlightResult|null>(null),[error,setError]=useState('');
 const abort=useRef<AbortController|null>(null),lookupInput=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 useEffect(()=>{if(scoutIndex!==null)lookupInput.current?.focus();},[scoutIndex]);
 function resetResult(){abort.current?.abort();abort.current=null;setBusy(false);setResult(null);setError('');}
 function closeScout(){resetResult();setScoutIndex(null);setText('');}
 function openScout(index:number,flight:FlightLeg){resetResult();setMode('lookup');setNumber(flight.flightNumber);setDate(flight.departure.slice(0,10));setText('');setScoutIndex(index);}
 const canSearch=aiReady&&!busy&&(mode==='lookup'?Boolean(number.trim()&&date):text.trim().length>=20);
 async function search(){
  if(scoutIndex===null||!canSearch)return;
  const controller=new AbortController();abort.current=controller;setBusy(true);setResult(null);setError('');
  try{
   const r=await fetch('/api/flights',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(mode==='lookup'?{mode,flightNumber:number,date}:{mode,text}),signal:controller.signal});
   const data=await r.json();if(!r.ok)throw new Error(data.error||'Scout couldn’t read those flight details.');if(!controller.signal.aborted)setResult(data);
  }catch(e){if(!controller.signal.aborted)setError((e as Error).message);}finally{if(abort.current===controller){abort.current=null;setBusy(false);}}
 }
 function useResult(){
  if(scoutIndex===null||!result)return;
  try{
   const flights=replaceFlightLeg(draft.flights,scoutIndex,result.flights);
   const sources=[...new Map([...result.sources,...draft.sources].map(s=>[s.url,s])).values()].slice(0,20);
   setDraft(d=>({...d,flights,sources,plan:d.plan&&flights.every(f=>validLocalTime(f.departure))}));closeScout();
  }catch(e){setError((e as Error).message);}
 }
 return <div className="flight-entry"><ActionForm label={draft.plan?'Add to the plan':'Save flights'} disabled={busy} onSubmit={async()=>{
  const entryId=draft.entryId||crypto.randomUUID();setDraft(d=>({...d,entryId}));
  const r=await act('saveFlights',{trip_id:tripId,entry_id:entryId,flights:draft.flights,booked:draft.booked,add_to_plan:draft.plan,sources:draft.sources});clearDraft(key);onSaved(r.ideaIds as string[],draft.plan);
 }}>
  {draft.flights.map((flight,index)=><section key={index} className="flight-leg" aria-label={`Flight ${index+1}`}>
   <div className="flight-leg-heading"><h3>Flight {index+1}</h3><div className="flight-leg-actions"><button type="button" className="text-button scout-button" disabled={!aiReady} aria-expanded={scoutIndex===index} onClick={()=>scoutIndex===index?closeScout():openScout(index,flight)}>{scoutIndex===index?null:<Sparkles size={17}/>} {scoutIndex===index?'Close Scout':'Find with Scout'}</button>{draft.flights.length>1?<button type="button" className="icon-button" aria-label={`Remove flight ${index+1}`} onClick={()=>{closeScout();setDraft(d=>({...d,flights:d.flights.filter((_,n)=>n!==index)}));}}><X size={19}/></button>:null}</div></div>
   {scoutIndex===index?<section className="flight-import" aria-label={`Scout for flight ${index+1}`} onKeyDown={e=>{if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();void search();}}}>
  <div className="flight-import-tabs" role="group" aria-label="Find flight details"><button type="button" aria-pressed={mode==='lookup'} onClick={()=>{resetResult();setMode('lookup');}}>Flight number</button><button type="button" aria-pressed={mode==='confirmation'} onClick={()=>{resetResult();setMode('confirmation');}}>Paste confirmation</button></div>
  {mode==='lookup'?<div className="form-row"><label>Flight to look up<input ref={lookupInput} data-autofocus value={number} onChange={e=>{resetResult();setNumber(e.target.value.toUpperCase());}} placeholder="AC 123" maxLength={20}/></label><label>Departure date<input type="date" value={date} onInput={e=>{resetResult();setDate(e.currentTarget.value);}}/></label></div>:<label>Flight confirmation<textarea value={text} onChange={e=>{resetResult();setText(e.target.value);}} rows={4} placeholder="Paste the flight details from your booking email." maxLength={14000}/></label>}
  <button type="button" className="secondary scout-button" disabled={!canSearch} onClick={()=>void search()}>{busy?<ScoutWait kind="research"/>:<Sparkles size={18}/>} {busy?'Scout is checking…':mode==='lookup'?'Find flight with Scout':'Read flight details'}</button>
  {busy?<button type="button" className="text-button" onClick={()=>abort.current?.abort()}>Cancel</button>:null}
  {error?<p role="alert" className="form-error">{error}</p>:null}
  {result?<div className="flight-import-result" role="status">{result.message?<p>{result.message}</p>:null}{result.flights.map((f,n)=><FlightVisual key={n} details={f}/>)}{result.flights.length?<button type="button" className="secondary" onClick={useResult}>Use these details<ArrowRight size={17}/></button>:null}</div>:null}
   </section>:null}
   <FlightFields value={flight} prefix={`flight${index}`} onChange={flight=>{if(scoutIndex===index)resetResult();setDraft(d=>({...d,flights:d.flights.map((f,n)=>n===index?flight:f)}));}}/>
  </section>)}
  {draft.flights.length<8?<button type="button" className="text-button add-flight-leg" onClick={()=>{const flight=emptyFlight();if(aiReady)openScout(draft.flights.length,flight);else closeScout();setDraft(d=>({...d,flights:[...d.flights,flight]}));}}><Plus size={18}/>Add another flight</button>:null}
  <div className="booking-choices"><label className="check-label"><input type="checkbox" checked={draft.booked} onChange={e=>setDraft(d=>({...d,booked:e.target.checked}))}/>Already booked</label><label className="check-label"><input type="checkbox" checked={draft.plan} onChange={e=>setDraft(d=>({...d,plan:e.target.checked}))}/>Add to the plan on the departure date</label></div>
 </ActionForm></div>;
}
