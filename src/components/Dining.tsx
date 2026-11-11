'use client';
import {useEffect,useState} from 'react';
import {ArrowRight,Check,Navigation,Plus,Utensils} from 'lucide-react';
import {ActionForm,field,request,SourceLinks,type Act} from './shared';
import {savedPlaceId,type Dining,type Place} from '@/lib/place-types';
import {useChangePulse} from './Delight';
import {useFormDraft} from './Workspace';
import type {AppState,Candidate,Day,Idea} from '@/lib/types';

export type DiningIntent=Partial<Dining>&{brief?:string;parent_id?:string};
export function DiningRequest({state,act,day,initial,onStarted}:{state:AppState;act:Act;day?:Day;initial?:DiningIntent;onStarted:(id:string)=>void}){
 const stop=day&&state.dayItems.find(i=>i.day_id===day.id),idea=state.ideas.find(i=>i.id===initial?.idea_id)||state.ideas.find(i=>i.id===stop?.idea_id);
 const [draft,setDraft,clear]=useFormDraft(`${state.user.id}:dining:${state.trip!.id}:${initial?.parent_id||day?.id||idea?.id||'town'}`,{area:(initial?.area||idea?.location||'').slice(0,200),near:initial?.near,brief:initial?.brief||''});
 const {area,near}=draft;const setArea=(area:string)=>setDraft(d=>({...d,area,near:undefined}));const [locating,setLocating]=useState(false),[error,setError]=useState('');
 function locate(){setLocating(true);setError('');if(!navigator.geolocation){setError('Enter a town or neighbourhood instead.');setLocating(false);return;}
  navigator.geolocation.getCurrentPosition(p=>{setDraft(d=>({...d,area:'Near me',near:{lat:p.coords.latitude,lng:p.coords.longitude}}));setLocating(false);},()=>{setError('We couldn’t get your location. Enter a town or neighbourhood.');setLocating(false);},{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
 }
 return <section className="dining-request page-form">
  <ActionForm label="Find a few good places" busyLabel="Starting your search…" disabled={!state.aiReady||locating} onSubmit={async f=>{
   const result=await act('createJob',{trip_id:state.trip!.id,kind:'research',brief:field(f,'brief')||'Find three good restaurants for us, with a clear reason to consider each.',parent_id:initial?.parent_id,selected_ids:day?state.dayItems.filter(i=>i.day_id===day.id).slice(0,20).map(i=>i.idea_id):idea?[idea.id]:[],dining:{area,day_id:day?.id||initial?.day_id,idea_id:initial?.idea_id,...(near?{near}:{})}});clear();onStarted(String(result.jobId));
  }}>
   <label>Whereabouts?<input value={area} onChange={e=>setArea(e.target.value)} placeholder="A town or neighbourhood, like Ribeira, Porto" required maxLength={200} data-autofocus/></label>
   <button className="text-button dining-locate" type="button" onClick={locate} disabled={locating}><Navigation size={17}/>{locating?'Finding you…':'Use my location'}</button>
   <label>What sounds good? <span>optional</span><textarea name="brief" value={draft.brief} onChange={e=>setDraft({...draft,brief:e.target.value})} rows={3} maxLength={3000} placeholder="For example: a relaxed Portuguese lunch, somewhere we can walk to. Nothing too fancy."/></label>
   {error?<p className="form-error" role="alert">{error}</p>:null}
  </ActionForm>
 </section>;
}
export function RestaurantCard({candidate:c,state,act,onOpen,onRefine,onDay,onInspect,detail=false}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onRefine:()=>void;onDay:(id:string)=>void;onInspect?:(id:string)=>void;detail?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[place,setPlace]=useState<Place|null>(null),[placePending,setPlacePending]=useState(Boolean(savedPlaceId(c.details)&&state.placesReady));
 const justSaved=useChangePulse(c.status==='accepted');
 const id=savedPlaceId(c.details),connected=state.placesReady;
 const dayId=state.jobs.find(j=>j.id===c.job_id)?.dining?.day_id,day=state.days.find(d=>d.id===dayId),scheduled=state.dayItems.find(s=>s.idea_id===c.idea_id);
 useEffect(()=>{if(!id||!connected)return;let active=true;request('/api/places',{action:'details',trip_id:c.trip_id,entity_id:c.id}).then(r=>{if(active)setPlace(r.place);}).catch(()=>{}).finally(()=>{if(active)setPlacePending(false);});return()=>{active=false;};},[id,connected,c.id,c.trip_id]);
 async function save(toDay=false){setBusy(true);setError('');try{const r=await act('acceptCandidate',{id:c.id,...(toDay&&day?{day_id:day.id}:{})});void act('preview',{idea_id:r.ideaId}).catch(()=>{});if(toDay&&day){onDay(day.id);}}catch(e){setError(e instanceof Error?e.message:'Could not save.');}finally{setBusy(false);}}
 async function dismiss(){setBusy(true);setError('');try{await act('candidateStatus',{id:c.id,status:'dismissed'});}catch(e){setError(e instanceof Error?e.message:'Could not dismiss.');}finally{setBusy(false);}}
 const controls=<div className="restaurant-actions">{day&&!scheduled?<button className="primary" disabled={busy} onClick={()=>void save(true)}><Plus size={18}/>{busy?'Saving…':`Add to ${day.title}`}</button>:null}{day&&scheduled?.day_id===day.id?<button className="primary" onClick={()=>{onDay(day.id);}}>View {day.title}<ArrowRight size={17}/></button>:null}{c.status==='accepted'?<button className="secondary" onClick={()=>{if(c.idea_id)onOpen(c.idea_id);}}><Check className={justSaved?'save-check':undefined} size={18}/>Saved idea<ArrowRight size={17}/></button>:<><button className={day?'text-button':'primary'} disabled={busy} onClick={()=>void save()}>{day?null:<Plus size={18}/>} {busy?'Saving…':day?'Save for later':'Save idea'}</button><button className="text-button" disabled={busy} onClick={()=>void dismiss()}>Not this one</button></>}</div>;
 return <>{!detail?<article className="restaurant-card"><div className="restaurant-content">
  <h3>{c.title}</h3><div className="restaurant-rating">{place?<PlaceFacts place={place} compact/>:null}</div><p className="restaurant-reason">{c.reason}</p>{controls}
  {error?<p role="alert" className="form-error">{error}</p>:null}
  <button className="text-button restaurant-more-button" onClick={()=>onInspect?.(c.id)}>A closer look<ArrowRight size={17}/></button>
 </div></article>:null}
 {detail?<section className="restaurant-detail">
  <RestaurantPhoto place={place} pending={placePending} tripId={c.trip_id} entityId={c.id} title={c.title}/>
  <section className="restaurant-why"><h3>Why Scout picked it</h3><p>{c.reason}</p></section>
  <section className="restaurant-place"><h3>Good to know</h3>{place?<PlaceFacts place={place} compact/>:null}<dl><div><dt>Where</dt><dd>{place?.address||c.location}</dd></div>{place?.price?<div><dt>Price</dt><dd>{place.price}</dd></div>:null}</dl></section>
  {place?<PlaceMore place={place} tripId={c.trip_id} entityId={c.id}/>:null}
  <details className="restaurant-sources"><summary>Sources & notes</summary><SourceLinks sources={c.sources}/>{c.gaps?<p>{c.gaps}</p>:null}</details>
  <div className="restaurant-detail-actions">{controls}<button className="text-button" onClick={()=>{onRefine();}}>Find something different<ArrowRight size={16}/></button></div>
  {error?<p role="alert" className="form-error">{error}</p>:null}
 </section>:null}</>;
}
function RestaurantPhoto({place,tripId,entityId,title,pending=false}:{place:Place|null;tripId:string;entityId:string;title:string;pending?:boolean}){
 const [failed,setFailed]=useState(false);if(pending)return <div className="restaurant-photo-loading" role="status"><Utensils size={40}/><span className="sr-only">Loading restaurant photo</span></div>;if(!place?.photo||failed)return null;
 return <figure className="restaurant-detail-photo"><img src={`/api/places/photo?${new URLSearchParams({trip:tripId,entity:entityId,photo:place.photo.name})}`} alt={title} onError={()=>setFailed(true)}/><PhotoCredit place={place}/></figure>;
}
export function PlaceFacts({place,compact=false}:{place:Place;compact?:boolean}){return <div className={`place-facts ${compact?'compact':''}`}><a href={place.mapsUrl} target="_blank" rel="noreferrer" aria-label={`${place.rating!==undefined?`${place.rating} out of 5. `:''}${place.reviewCount!==undefined?`${place.reviewCount} reviews. `:''}Google Maps`}>
 {place.rating!==undefined?<><strong>★ {place.rating.toFixed(1)}</strong>{place.reviewCount!==undefined?` (${place.reviewCount.toLocaleString()})`:''} · </>:null}Google Maps ↗</a>{!compact&&place.price?<span>{place.price}</span>:null}</div>;}
export function PhotoCredit({place}:{place:Place}){return place.photo?<div className="place-photo-credit">Photo · {place.photo.authors.map((a,i)=><span key={i}>{i?', ':''}{a.url?<a href={a.url} target="_blank" rel="noreferrer">{a.name}</a>:a.name}</span>)} · <a href={place.photo.url||place.mapsUrl} target="_blank" rel="noreferrer">Google Maps</a></div>:null;}
export function PlaceMore({place,tripId,entityId}:{place:Place;tripId:string;entityId:string}){
 const [reviews,setReviews]=useState<NonNullable<Place['reviews']>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div className="place-more">
  {place.hours?.length?<details><summary>Usual opening hours</summary><ul>{place.hours.map(h=><li key={h}>{h}</li>)}</ul></details>:null}
  {reviews===null?<button className="text-button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const r=await request('/api/places',{action:'details',trip_id:tripId,entity_id:entityId,reviews:true});setReviews(r.place.reviews||[]);}catch(e){setError(e instanceof Error?e.message:'Could not load reviews.');}finally{setBusy(false);}}}>{busy?'Loading reviews…':'Read a few reviews'}<ArrowRight size={16}/></button>:<div className="place-reviews">{reviews.length?reviews.map((r,i)=><blockquote key={i}><p>{r.text}</p><a href={r.url||place.mapsUrl} target="_blank" rel="noreferrer">{r.author}{r.rating!==undefined?` · ${r.rating}/5`:''}{r.date?` · ${new Date(r.date).toLocaleDateString()}`:''} ↗</a></blockquote>):<p>No review excerpts available.</p>}<a href={place.mapsUrl} target="_blank" rel="noreferrer">See all reviews on Google Maps ↗</a><a href="https://support.google.com/contributionpolicy/answer/7400114" target="_blank" rel="noreferrer">Google’s review policy ↗</a></div>}
  {error?<p className="form-error" role="alert">{error}</p>:null}
 </div>;
}
export function SavedRestaurant({idea}:{idea:Idea}){
 const [place,setPlace]=useState<Place|null>(null),[open,setOpen]=useState(false);const id=savedPlaceId(idea.details);
 useEffect(()=>{if(!id)return;let active=true;request('/api/places',{action:'details',trip_id:idea.trip_id,entity_id:idea.id}).then(r=>{if(active)setPlace(r.place);}).catch(()=>{});return()=>{active=false;};},[id,idea.id,idea.trip_id]);
 if(!place)return null;
 return <section className="saved-restaurant"><PlaceFacts place={place} compact/><details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Photos, reviews & hours</summary>{open?<><RestaurantPhoto place={place} tripId={idea.trip_id} entityId={idea.id} title={idea.title}/>{place.price?<div className="restaurant-place"><dl><div><dt>Price</dt><dd>{place.price}</dd></div></dl></div>:null}<PlaceMore place={place} tripId={idea.trip_id} entityId={idea.id}/></>:null}</details></section>;
}
