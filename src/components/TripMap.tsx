'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,ChevronUp,ChevronDown,MapPin,Utensils} from 'lucide-react';
import {motionAllowed,MotionList} from './Delight';
import {request,ActionForm,Dialog,type Act} from './shared';
import {savedPlaceId,mapSearchQuery,isMapIdea,type Place,type TripRoute} from '@/lib/place-types';
import type {AppState,Idea} from '@/lib/types';
import type {DiningIntent} from './Dining';

// Google owns the runtime API; it is loaded only after the user opens a map.
type GoogleMaps = Record<string,any>;
let mapsPromise:Promise<GoogleMaps>|undefined;
async function loadMaps(tripId:string){
 const {key}=await request('/api/places',{action:'config',trip_id:tripId});
 if(mapsPromise)return mapsPromise;
 mapsPromise=new Promise<GoogleMaps>((resolve,reject)=>{
  const win=window as typeof window&{google?:{maps:GoogleMaps};wanderlustMapReady?:()=>void};
  if(win.google?.maps){resolve(win.google.maps);return;}
  const script=document.createElement('script');let finished=false;
  const fail=()=>{if(finished)return;finished=true;delete win.wanderlustMapReady;script.remove();reject(new Error('The map couldn’t load. Try again.'));};
  const timer=window.setTimeout(fail,20000);
  win.wanderlustMapReady=()=>{if(finished)return;finished=true;clearTimeout(timer);delete win.wanderlustMapReady;if(win.google?.maps)resolve(win.google.maps);else reject(new Error('The map couldn’t load.'));};
  script.src=`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&libraries=marker&v=quarterly&callback=wanderlustMapReady`;
  script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';script.onerror=()=>{clearTimeout(timer);fail();};document.head.appendChild(script);
 }).catch(e=>{mapsPromise=undefined;throw e;});return mapsPromise;
}
export function TripMap({state,ideas,act,onOpen,onDining,planning=false}:{state:AppState;ideas:Idea[];act:Act;onOpen:(id:string)=>void;onDining:(intent?:DiningIntent)=>void;planning?:boolean}){
 const confirmedPin=useRef('');
 const mapIdeas=ideas.filter(isMapIdea),mapIdeaIds=new Set(mapIdeas.map(i=>i.id));
 const mapStops=state.dayItems.filter(item=>mapIdeaIds.has(item.idea_id));
 const mapDayIds=new Set(mapStops.map(item=>item.day_id)),mapDays=state.days.filter(day=>mapDayIds.has(day.id));
 const [chosenDayId,setDayId]=useState(planning?mapDays[0]?.id||'':''),[selected,setSelected]=useState(''),[places,setPlaces]=useState<Record<string,Place>>({});
 const dayId=chosenDayId&&mapDayIds.has(chosenDayId)?chosenDayId:'';
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[ready,setReady]=useState(false);
 const [locating,setLocating]=useState<Idea|null>(null),[query,setQuery]=useState(''),[matches,setMatches]=useState<Place[]|null>(null),[linking,setLinking]=useState(false),[chosen,setChosen]=useState<Place|null>(null),[pinError,setPinError]=useState('');
 const [mode,setMode]=useState<'WALK'|'DRIVE'>('WALK'),[showRoute,setShowRoute]=useState(false),[route,setRoute]=useState<TripRoute|null>(null),[routeError,setRouteError]=useState('');
 const canvas=useRef<HTMLDivElement>(null),api=useRef<GoogleMaps|null>(null),map=useRef<any>(null),markers=useRef<any[]>([]),line=useRef<any>(null);
 const tripId=state.trip!.id;
 const stops=dayId?mapStops.filter(i=>i.day_id===dayId):[];
 const visible=dayId?stops.map(s=>mapIdeas.find(i=>i.id===s.idea_id)).filter((i):i is Idea=>Boolean(i)):mapIdeas;
 const hasPins=visible.some(i=>savedPlaceId(i.details));
 const entities=visible.map(i=>`${i.id}:${savedPlaceId(i.details)||''}`).join('|');
 const order=stops.map(s=>`${s.idea_id}:${s.position}`).join('|');
 useEffect(()=>{let active=true;setError('');setReady(false);if(!hasPins)return;loadMaps(tripId).then(g=>{
  if(!active||!canvas.current)return;api.current=g;map.current=new g.Map(canvas.current,{center:{lat:0,lng:0},zoom:2,mapId:'DEMO_MAP_ID',mapTypeControl:false,streetViewControl:false,fullscreenControl:false,clickableIcons:false,gestureHandling:'cooperative'});setReady(true);
 }).catch(e=>{if(active)setError(e.message);});return()=>{active=false;markers.current.forEach(m=>{m.map=null;});markers.current=[];line.current?.setMap(null);map.current=null;};},[tripId,retry,hasPins]);
 useEffect(()=>{let active=true;setLoading(true);setPlaces({});setSelected('');setError('');
  async function load(){const linked=visible.filter(i=>savedPlaceId(i.details));const next:Record<string,Place>={};let failed=0;
   for(let n=0;n<linked.length;n+=5){if(!active)return;await Promise.all(linked.slice(n,n+5).map(async i=>{try{const r=await request('/api/places',{action:'details',trip_id:tripId,entity_id:i.id});if(r.place.location)next[i.id]=r.place;else failed++;}catch{failed++;}}));}
   if(active){setPlaces(next);if(confirmedPin.current&&next[confirmedPin.current]){setSelected(confirmedPin.current);confirmedPin.current='';}setLoading(false);if(failed)setError('Some places couldn’t load. Try again to refresh the map.');}
  }void load();return()=>{active=false;};
 // The signature changes only when the visible place IDs change, not on the app's polling refresh.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[entities,tripId,retry]);
 useEffect(()=>{if(!ready||!api.current||!map.current)return;const g=api.current;markers.current.forEach(m=>{m.map=null;});markers.current=[];
  const bounds=new g.LatLngBounds();visible.forEach((idea,index)=>{const place=places[idea.id];if(!place?.location)return;
   const button=document.createElement('button');button.type='button';button.className=`trip-map-pin ${idea.id===selected?'selected':''}`;button.textContent=dayId?String(index+1):idea.category==='food'?'●':idea.category==='stay'?'◆':'●';button.title=idea.title;button.setAttribute('aria-label',idea.title);button.addEventListener('click',()=>setSelected(idea.id));
   const marker=new g.marker.AdvancedMarkerElement({map:map.current,position:place.location,content:button,title:idea.title});markers.current.push(marker);bounds.extend(place.location);
  });if(!selected&&!bounds.isEmpty()){map.current.fitBounds(bounds,60);if(markers.current.length===1)map.current.setZoom(14);}
 },[places,ready,selected,entities,dayId]);
 useEffect(()=>{const p=places[selected];if(p?.location&&map.current&&!map.current.getBounds()?.contains(p.location)){if(motionAllowed())map.current.panTo(p.location);else map.current.setCenter(p.location);}},[selected,places]);
 useEffect(()=>{let active=true;setRoute(null);setRouteError('');if(!showRoute||!dayId)return;
  request('/api/places',{action:'route',trip_id:tripId,day_id:dayId,mode}).then(r=>{if(active)setRoute(r);}).catch(e=>{if(active)setRouteError(e.message);});return()=>{active=false;};
 },[showRoute,dayId,mode,order,entities,tripId]);
 useEffect(()=>{line.current?.setMap(null);if(!api.current||!map.current||!route)return;line.current=new api.current.Polyline({map:map.current,path:route.path,strokeColor:'#7545df',strokeOpacity:.85,strokeWeight:5});if(route.path.length){const bounds=new api.current.LatLngBounds();route.path.forEach(p=>bounds.extend(p));map.current.fitBounds(bounds,55);}return()=>line.current?.setMap(null);},[route,ready]);
 useEffect(()=>{if(locating)document.getElementById('map-place-query')?.focus();},[locating]);
 function chooseLocation(idea:Idea){setLocating(idea);setQuery(mapSearchQuery(idea));setMatches(null);setChosen(null);setPinError('');}
 const active=visible.find(i=>i.id===selected),place=places[selected];
 return <section className="trip-map">
  {planning&&mapDays.length?<div className="map-tools"><label><span className="sr-only">Map day</span><select value={dayId} onChange={e=>{setDayId(e.target.value);setLocating(null);setShowRoute(false);}}><option value="">All these ideas</option>{mapDays.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
   {dayId&&visible.length>1?<><select aria-label="Travel mode" value={mode} onChange={e=>setMode(e.target.value as 'WALK'|'DRIVE')}><option value="WALK">Walking</option><option value="DRIVE">Driving</option></select><button className="secondary" onClick={()=>setShowRoute(!showRoute)}>{showRoute?'Hide route':'Show route'}</button></>:null}
  </div>:null}
  <div className="map-layout"><div className="map-canvas-wrap"><div ref={canvas} className="map-canvas" aria-label="Map of trip ideas" style={{visibility:hasPins&&ready&&Object.keys(places).length?'visible':'hidden'}}/>{!hasPins?<div className="map-empty"><MapPin size={38}/><h3>{visible.length?'Where should we put these?':'A little room for plans.'}</h3><p>{visible.length?'Choose a map pin beside an idea to get started.':dayId?'Add an idea to this day, or choose another view.':'Save an idea, then choose its place on the map.'}</p></div>:!Object.keys(places).length||!ready?<div className="map-loading" role="status">{error||'Finding your places…'}</div>:null}
   {active&&place?<div className="map-place-card"><h3>{active.title}</h3><p>{place.address}</p><div><button className="text-button" onClick={()=>onOpen(active.id)}>Open idea<ArrowRight size={17}/></button><button className="text-button" onClick={()=>onDining({idea_id:active.id,area:[active.title,active.location].filter(Boolean).join(', ').slice(0,200),day_id:dayId||undefined})}><Utensils size={17}/>Food nearby</button></div><a href={place.mapsUrl} target="_blank" rel="noreferrer">Google Maps ↗</a></div>:null}
  </div>
  <MotionList className="map-ideas">
   <h3 className="map-list-heading">{visible.length&&visible.every(i=>!savedPlaceId(i.details))?'Needs a map pin':'Your saved ideas'}</h3>
   {error?<p className="form-error" role="alert">{error}<button className="text-button" onClick={()=>setRetry(n=>n+1)}>Try again</button></p>:null}
   {routeError?<p role="status">{routeError}</p>:null}
   {loading?<p role="status">Finding your places…</p>:null}
   {!visible.length?<p>No ideas in this view yet.</p>:null}
   {visible.map((idea,index)=>{const p=places[idea.id],item=stops.find(s=>s.idea_id===idea.id),leg=route?.legs.find(l=>l.from===idea.id);return <div data-motion-key={idea.id} key={idea.id} className={`map-idea ${selected===idea.id?'selected':''}`}>
    <div className="map-idea-main"><button className="map-idea-title" onClick={()=>p?setSelected(idea.id):chooseLocation(idea)}>{dayId?<span className="map-stop-number">{index+1}</span>:<MapPin size={20}/>}<span><strong>{idea.title}</strong><span>{p?p.address:idea.location||'Choose its place on the map'}</span></span></button>
     {item?<div className="reorder"><button className="icon-button" disabled={index===0} aria-label={`Move ${idea.title} earlier`} onClick={()=>void act('schedule',{idea_id:idea.id,day_id:dayId,direction:'up',map_only:true,expected:{day_id:dayId,timing:item.timing}}).catch(()=>{})}><ChevronUp size={19}/></button><button className="icon-button" disabled={index===visible.length-1} aria-label={`Move ${idea.title} later`} onClick={()=>void act('schedule',{idea_id:idea.id,day_id:dayId,direction:'down',map_only:true,expected:{day_id:dayId,timing:item.timing}}).catch(()=>{})}><ChevronDown size={19}/></button></div>:null}
    </div>
    <button className="text-button map-locate-link" onClick={()=>chooseLocation(idea)}>{p?(idea.details._pinKind==='area'?'Choose an exact spot':'Change map pin'):'Choose a map pin'}</button>
    {leg?<p className="map-leg">{leg.minutes} min {mode==='WALK'?'walk':'drive'} · {(leg.metres/1000).toFixed(1)} km to the next stop</p>:null}
   </div>;})}
   {showRoute&&route?.legs.length?<p className="map-route-note">Estimated travel times.{mode==='WALK'?' Walking routes may miss pavements or pedestrian paths.':''}</p>:null}
  </MotionList></div>
  {locating?<Dialog title={chosen?"Check this map pin":"Choose a map pin"} onBack={chosen&&!linking?()=>setChosen(null):undefined} backLabel="Back to matches" onClose={()=>{if(!linking)setLocating(null);}} wide>
   <p className="pin-idea-name">{locating.title}</p>
   {!chosen?<><ActionForm label="Find place" busyLabel="Searching…" onSubmit={async()=>{setChosen(null);setPinError('');setMatches(null);const r=await request('/api/places',{action:'search',trip_id:tripId,query});setMatches(r.places);}}><label htmlFor="map-place-query">Town, neighbourhood, or starting point<input id="map-place-query" data-autofocus value={query} onChange={e=>setQuery(e.target.value)} required maxLength={400}/></label></ActionForm>
   {matches?.length?<section className="pin-matches"><h3>Matching places</h3>{matches.map(p=><button className="pin-match" key={p.id} onClick={()=>{setChosen(p);setPinError('');}}><MapPin size={22}/><span><strong>{p.name}</strong><span>{p.address}</span></span><ArrowRight size={19}/></button>)}</section>:null}
   {matches?.length===0?<p className="pin-no-match">Nothing matched. Try the town or a nearby landmark.</p>:null}</>:null}
   {chosen?<section className="pin-preview"><PinPreview tripId={tripId} place={chosen}/><div className="pin-preview-copy"><h3>{chosen.name}</h3>{chosen.isArea?<p>A general area for this idea. Choose a starting point later for directions.</p>:<p>{chosen.address}</p>}<div className="pin-confirm"><button className="primary" disabled={linking||!chosen.location} onClick={async()=>{setLinking(true);setPinError('');try{await act('linkPlace',{id:locating.id,revision:locating.revision,place_id:chosen.id,pin_kind:chosen.isArea?'area':'place'});confirmedPin.current=locating.id;setSelected(locating.id);setLocating(null);}catch(e){setPinError(e instanceof Error?e.message:'Could not save this pin.');}finally{setLinking(false);}}}><MapPin size={18}/>{linking?'Saving…':'Pin here'}</button><a href={chosen.mapsUrl} target="_blank" rel="noreferrer">Check in Google Maps ↗</a></div></div></section>:null}
   {pinError?<p className="form-error" role="alert">{pinError}</p>:null}
  </Dialog>:null}
  <p className="maps-legal"><a href="/maps-info" target="_blank" rel="noreferrer">Maps & privacy</a></p>
 </section>;
}

function PinPreview({tripId,place}:{tripId:string;place:Place}){
 const canvas=useRef<HTMLDivElement>(null),map=useRef<any>(null),marker=useRef<any>(null);
 const [ready,setReady]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;if(!place.location){setError('This place has no map location. Choose another match.');return;}loadMaps(tripId).then(g=>{if(!active||!canvas.current)return;map.current=new g.Map(canvas.current,{center:place.location,zoom:place.isArea?12:16,mapId:'DEMO_MAP_ID',mapTypeControl:false,streetViewControl:false,fullscreenControl:false,clickableIcons:false,gestureHandling:'cooperative'});marker.current=new g.marker.AdvancedMarkerElement({map:map.current,position:place.location,title:place.name});setReady(true);}).catch(()=>{if(active)setError('The preview couldn’t load. You can check this spot in Google Maps.');});return()=>{active=false;if(marker.current)marker.current.map=null;map.current=null;};},[tripId]);
 useEffect(()=>{if(!ready||!map.current||!place.location)return;map.current.setCenter(place.location);map.current.setZoom(place.isArea?12:16);marker.current.position=place.location;marker.current.title=place.name;},[place,ready]);
 return <><div ref={canvas} className="pin-preview-map" aria-label={`Map preview of ${place.name}`}/>{error?<p role="status">{error}</p>:null}</>;
}
