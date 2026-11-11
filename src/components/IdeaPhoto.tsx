'use client';
import {useEffect,useRef,useState} from 'react';
import {BedDouble,Plane,Compass,Footprints,Mountain,Utensils,Sun} from 'lucide-react';
import {request} from './shared';
import {savedPlaceId,type Place} from '@/lib/place-types';
import type {Category,Idea} from '@/lib/types';

export const categoryStyle={
 stay:{label:'Stay',heading:'Places to stay',Icon:BedDouble},
 flight:{label:'Flight',heading:'Flights',Icon:Plane},
 activity:{label:'Activity',heading:'Things to do',Icon:Compass},
 tour:{label:'Tour',heading:'Tours',Icon:Footprints},
 hike:{label:'Hike',heading:'Hikes & walks',Icon:Mountain},
 food:{label:'Food',heading:'Places to eat',Icon:Utensils},
 other:{label:'Other',heading:'A little of everything',Icon:Sun}
};
export const boardCategories:Category[]=['stay','flight','activity','hike','tour','food','other'];
export function CategoryLabel({category}:{category:Category}){const {Icon,label}=categoryStyle[category];return <span className={`idea-category category-${category}`}><Icon size={19} aria-hidden="true"/>{label}</span>;}

export function IdeaPhoto({idea,placesReady,onOpen}:{idea:Idea;placesReady:boolean;onOpen:()=>void}){
 // Remount when the chosen local image or confirmed map match changes. Provider
 // content stays in this mounted view only; it is never persisted or prefetched.
 return <Photo key={`${idea.id}:${idea.media[0]?.id||''}:${savedPlaceId(idea.details)||''}`} idea={idea} placesReady={placesReady} onOpen={onOpen}/>;
}
function Photo({idea,placesReady,onOpen}:{idea:Idea;placesReady:boolean;onOpen:()=>void}){
 const holder=useRef<HTMLElement>(null),local=idea.media[0],placeId=savedPlaceId(idea.details);
 const [localFailed,setLocalFailed]=useState(false),[visible,setVisible]=useState(false),[place,setPlace]=useState<Place|null>(null),[photoFailed,setPhotoFailed]=useState(false),[photoLoaded,setPhotoLoaded]=useState(false);
 const localPhoto=local&&!localFailed;
 useEffect(()=>{
  if(localPhoto||!placesReady||!placeId||!holder.current)return;
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}});
  observer.observe(holder.current);return()=>observer.disconnect();
 },[localPhoto,placesReady,placeId]);
 useEffect(()=>{
  if(!visible||localPhoto||!placeId||!placesReady)return;let active=true;
  request('/api/places',{action:'photo',trip_id:idea.trip_id,entity_id:idea.id}).then(r=>{if(active)setPlace(r.place);}).catch(()=>{});
  return()=>{active=false;};
 },[visible,localPhoto,placeId,placesReady,idea.trip_id,idea.id]);
 const googlePhoto=!localPhoto&&place?.photo&&!photoFailed?place:null;
 const fallback=<img className="category-art" src={`/art/categories/${idea.category}.webp`} alt={`${categoryStyle[idea.category].label} illustration — not a photo of ${idea.title}`} loading="lazy"/>;
 return <figure className={`idea-image ${googlePhoto?'has-place-photo':''}`} ref={holder}>
  <button className="idea-photo-button" onClick={onOpen} aria-label={`Open ${idea.title}`}>
   {localPhoto?<img src={`/api/media/${local.id}`} alt={local.alt||idea.title} loading="lazy" onError={()=>setLocalFailed(true)}/>:<>{!photoLoaded||!googlePhoto?fallback:null}{googlePhoto?<img className={`live-place-photo ${photoLoaded?'loaded':''}`} src={`/api/places/photo?${new URLSearchParams({trip:idea.trip_id,entity:idea.id,photo:googlePhoto.photo!.name})}`} alt={`Photo of ${googlePhoto.name||idea.title}`} onLoad={()=>setPhotoLoaded(true)} onError={()=>{setPhotoFailed(true);setPhotoLoaded(false);}}/>:null}</>}
  </button>
  {googlePhoto&&photoLoaded?<figcaption className="idea-image-credit"><span>{googlePhoto.photo!.authors.map((a,i)=><span key={i}>{i?', ':''}{a.url?<a href={a.url} target="_blank" rel="noreferrer">{a.name}</a>:a.name}</span>)}</span><a className="google-photo-credit" translate="no" href={googlePhoto.photo!.url||googlePhoto.mapsUrl} target="_blank" rel="noreferrer">Google Maps</a></figcaption>:null}
 </figure>;
}
