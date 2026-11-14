'use client';
import {useEffect,useRef,useState} from 'react';
import {ChevronDown,ExternalLink,RotateCcw,Utensils} from 'lucide-react';
import {loadGoogleMaps} from '@/lib/google-maps-client';
import styles from './RestaurantDetails.module.css';

export function RestaurantDetails({tripId,placeId,title,initiallyOpen=false}:{tripId:string;placeId:string;title:string;initiallyOpen?:boolean}){
 const [opened,setOpened]=useState(initiallyOpen),[started,setStarted]=useState(initiallyOpen);
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0);
 const host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!started)return;
  let active=true,widget:HTMLElement|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  setStatus('loading');
  const ready=()=>{if(!active)return;clearTimeout(timer);setStatus('ready');};
  const failed=()=>{if(!active)return;active=false;clearTimeout(timer);widget?.remove();setStatus('error');};
  loadGoogleMaps(tripId,'places').then(()=>{
   if(!active||!host.current)return;
   widget=document.createElement('gmp-place-details');
   const request=document.createElement('gmp-place-details-place-request');
   request.setAttribute('place',placeId);widget.append(request);
   for(const name of ['media','rating','price','address','opening-hours','website','phone-number','reviews','attribution']){
    const element=document.createElement(`gmp-place-${name}`);
    if(name==='media')element.setAttribute('lightbox-preferred','');
    if(name==='attribution')element.setAttribute('light-scheme-color','gray');
    widget.append(element);
   }
   widget.addEventListener('gmp-load',ready);widget.addEventListener('gmp-error',failed);
   timer=setTimeout(failed,20000);host.current.append(widget);
  }).catch(failed);
  return()=>{active=false;clearTimeout(timer);widget?.removeEventListener('gmp-load',ready);widget?.removeEventListener('gmp-error',failed);widget?.remove();};
  // Keep the mounted component when the disclosure closes. Reopening or app
  // polling must not instantiate another billed Google component.
 },[tripId,placeId,started,retry]);
 const mapsUrl='https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:title,query_place_id:placeId});
 return <details className={styles.panel} open={opened} onToggle={event=>{const open=event.currentTarget.open;setOpened(open);if(open)setStarted(true);}}>
  <summary><Utensils size={19}/><span>Photos, reviews & hours</span><ChevronDown className={styles.chevron} size={18}/></summary>
  <div className={styles.content}>
   {started&&status==='loading'?<div className={styles.loading} role="status"><span/>Finding the good stuff…</div>:null}
   {status==='error'?<div className={styles.error} role="status"><p>Google’s details couldn’t load.</p><div><button className="text-button" onClick={()=>setRetry(n=>n+1)}><RotateCcw size={17}/>Try again</button><a className="text-button" href={mapsUrl} target="_blank" rel="noreferrer">Open in Google Maps<ExternalLink size={16}/></a></div></div>:null}
   <div ref={host} className={styles.widget} aria-label={`Google details for ${title}`} hidden={status==='error'}/>
  </div>
 </details>;
}
