'use client';
import {useEffect,useState} from 'react';
import {ArrowRight,Navigation} from 'lucide-react';
import {ActionForm,field,request,type Act} from './shared';
import {savedPlaceId,type Dining,type Place} from '@/lib/place-types';
import {SuggestionActions} from './SuggestionActions';
import {SuggestionPhoto} from './SuggestionPhoto';
import {CategoryLabel} from './IdeaPhoto';
import {RestaurantDetails} from './RestaurantDetails';
import {useFormDraft} from './Workspace';
import type {AppState,Candidate,Day,Idea} from '@/lib/types';

export type DiningIntent=Partial<Dining>&{brief?:string;parent_id?:string};
export function DiningRequest({state,act,day,initial,onStarted}:{state:AppState;act:Act;day?:Day;initial?:DiningIntent;onStarted:(id:string)=>void}){
 const stop=day&&state.dayItems.find(i=>i.day_id===day.id),idea=state.ideas.find(i=>i.id===initial?.idea_id)||state.ideas.find(i=>i.id===stop?.idea_id);
 const [draft,setDraft,clear]=useFormDraft(`${state.user.id}:dining:${state.trip!.id}:${initial?.parent_id||day?.id||idea?.id||'town'}`,{area:(initial?.area||idea?.location||'').slice(0,200),near:initial?.near,brief:initial?.brief||''});
 const {area,near}=draft;const setArea=(area:string)=>setDraft(d=>({...d,area,near:undefined}));const [locating,setLocating]=useState(false),[error,setError]=useState('');
 function locate(){setLocating(true);setError('');if(!navigator.geolocation){setError('Enter a town or neighbourhood instead.');setLocating(false);return;}
  navigator.geolocation.getCurrentPosition(p=>{setDraft(d=>({...d,area:'Near me',near:{lat:p.coords.latitude,lng:p.coords.longitude}}));setLocating(false);},()=>{setError('Couldn’t get your location. Enter a town or neighbourhood.');setLocating(false);},{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
 }
 return <section className="dining-request page-form">
  <ActionForm label="Find a few good places" busyLabel="Starting your search…" disabled={!state.aiReady||locating} onSubmit={async f=>{
   const result=await act('createJob',{trip_id:state.trip!.id,kind:'research',brief:field(f,'brief')||'Find three good restaurants for this trip, with a clear reason to consider each.',parent_id:initial?.parent_id,selected_ids:day?state.dayItems.filter(i=>i.day_id===day.id).slice(0,20).map(i=>i.idea_id):idea?[idea.id]:[],dining:{area,day_id:day?.id||initial?.day_id,idea_id:initial?.idea_id,...(near?{near}:{})}});clear();onStarted(String(result.jobId));
  }}>
   <label>Whereabouts?<input value={area} onChange={e=>setArea(e.target.value)} placeholder="A town or neighbourhood, like Ribeira, Porto" required maxLength={200} data-autofocus/></label>
   <button className="text-button dining-locate" type="button" onClick={locate} disabled={locating}><Navigation size={17}/>{locating?'Finding you…':'Use my location'}</button>
   <label>What sounds good? <span>(optional)</span><textarea name="brief" value={draft.brief} onChange={e=>setDraft({...draft,brief:e.target.value})} rows={3} maxLength={3000} placeholder="For example: a relaxed Portuguese lunch, somewhere within walking distance. Nothing too fancy."/></label>
   {error?<p className="form-error" role="alert">{error}</p>:null}
  </ActionForm>
 </section>;
}
export function RestaurantCard({candidate:c,state,act,onOpen,onDay,onInspect,detail=false}:{candidate:Candidate;state:AppState;act:Act;onOpen:(id:string)=>void;onDay:(id:string)=>void;onInspect?:(id:string)=>void;detail?:boolean}){
 const id=savedPlaceId(c.details),connected=state.mapsReady;
 const dayId=state.jobs.find(j=>j.id===c.job_id)?.dining?.day_id;
 const controls=<SuggestionActions candidate={c} state={state} act={act} onOpen={onOpen} onDay={onDay} dayId={dayId}/>;
 return <>{!detail?<article className="restaurant-card"><SuggestionPhoto candidate={c} state={state}/><div className="restaurant-content"><CategoryLabel category={c.category}/>
  <h3>{c.title}</h3><p className="restaurant-reason">{c.reason}</p>{controls}
  {!state.ideas.some(i=>i.id===(c.idea_id||c.existing_idea_id))?<button className="text-button restaurant-more-button" onClick={()=>onInspect?.(c.id)}>A closer look<ArrowRight size={17}/></button>:null}
 </div></article>:null}
 {detail?<section className="restaurant-detail"><SuggestionPhoto candidate={c} state={state}/>
  <section className="restaurant-why"><h3>Why Scout picked it</h3><p>{c.reason}</p></section>
  {id&&connected?<RestaurantDetails key={id} tripId={c.trip_id} placeId={id} title={c.title} initiallyOpen/>:c.location?<p className="location">{c.location}</p>:null}
  {c.gaps?<p className="evidence-gap">{c.gaps}</p>:null}
  <div className="restaurant-detail-actions">{controls}</div>
 </section>:null}</>;
}
export function PlaceFacts({place,compact=false}:{place:Place;compact?:boolean}){return <div className={`place-facts ${compact?'compact':''}`}><a href={place.mapsUrl} target="_blank" rel="noreferrer" aria-label={`${place.rating!==undefined?`${place.rating} out of 5. `:''}${place.reviewCount!==undefined?`${place.reviewCount} reviews. `:''}Google Maps`}>
 {place.rating!==undefined?<><strong>★ {place.rating.toFixed(1)}</strong>{place.reviewCount!==undefined?` (${place.reviewCount.toLocaleString()})`:''} · </>:null}Google Maps ↗</a>{!compact&&place.price?<span>{place.price}</span>:null}</div>;}
export function PlaceMore({place,tripId,entityId}:{place:Place;tripId:string;entityId:string}){
 const [reviews,setReviews]=useState<NonNullable<Place['reviews']>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div className="place-more">
  {place.hours?.length?<details><summary>Usual opening hours</summary><ul>{place.hours.map(h=><li key={h}>{h}</li>)}</ul></details>:null}
  {reviews===null?<button className="text-button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const r=await request('/api/places',{action:'details',trip_id:tripId,entity_id:entityId,reviews:true});setReviews(r.place.reviews||[]);}catch(e){setError(e instanceof Error?e.message:'Could not load reviews.');}finally{setBusy(false);}}}>{busy?'Loading reviews…':'Read a few reviews'}<ArrowRight size={16}/></button>:<div className="place-reviews">{reviews.length?reviews.map((r,i)=><blockquote key={i}><p>{r.text}</p><a href={r.url||place.mapsUrl} target="_blank" rel="noreferrer">{r.author}{r.rating!==undefined?` · ${r.rating}/5`:''}{r.date?` · ${new Date(r.date).toLocaleDateString()}`:''} ↗</a></blockquote>):<p>No review excerpts available.</p>}<a href={place.mapsUrl} target="_blank" rel="noreferrer">See all reviews on Google Maps ↗</a><a href="https://support.google.com/contributionpolicy/answer/7400114" target="_blank" rel="noreferrer">Google’s review policy ↗</a></div>}
  {error?<p className="form-error" role="alert">{error}</p>:null}
 </div>;
}
export function SavedRestaurant({idea}:{idea:Idea}){
 const id=savedPlaceId(idea.details);
 return idea.category==='food'&&id?<RestaurantDetails key={id} tripId={idea.trip_id} placeId={id} title={idea.title}/>:<SavedPlaceDetails key={`${idea.id}:${id}`} idea={idea}/>;
}
function SavedPlaceDetails({idea}:{idea:Idea}){
 const [place,setPlace]=useState<Place|null>(null),[started,setStarted]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);const id=savedPlaceId(idea.details);
 // A disclosure hides its contents without discarding a paid lookup or reviews.
 useEffect(()=>{if(!id||!started||place)return;let active=true;setError('');request('/api/places',{action:'details',trip_id:idea.trip_id,entity_id:idea.id}).then(r=>{if(active)setPlace(r.place);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load the latest details.');});return()=>{active=false;};},[id,idea.id,idea.trip_id,started,place,retry]);
 return <section className="saved-restaurant"><details onToggle={e=>{if(e.currentTarget.open)setStarted(true);}}><summary>Reviews & hours</summary>{started?place?<><PlaceFacts place={place} compact/>{place.price?<div className="restaurant-place"><dl><div><dt>Price</dt><dd>{place.price}</dd></div></dl></div>:null}<PlaceMore place={place} tripId={idea.trip_id} entityId={idea.id}/></>:error?<p role="status">{error} <button className="text-button" onClick={()=>setRetry(n=>n+1)}>Try again</button></p>:<p role="status">Getting the latest details…</p>:null}</details></section>;
}
