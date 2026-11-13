'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {Check,ImagePlus,Sparkles,X} from 'lucide-react';
import type {PhotoContext,FoundPhoto} from '@/lib/photo-types';
import {ScoutWait} from './Delight';
export type PhotoSelection={file:File;found?:never}|{found:FoundPhoto;file?:never};
export async function uploadPhoto(photo:PhotoSelection,tripId:string,ideaId?:string){
 const body=new FormData();body.set('trip_id',tripId);if(ideaId)body.set('idea_id',ideaId);body.set('make_cover','1');
 if(photo.file)body.set('file',photo.file);else body.set('photo_token',photo.found.token);
 const response=await fetch('/api/media',{method:'POST',body});const result=await response.json();if(!response.ok)throw new Error(result.error||'That photo didn’t save. Try again.');return result;
}
export function PhotoPicker({context,value,onChange,fromForm=false,disabled=false,compact=false,searchDisabled=false,onBusy}:{context:PhotoContext;value:PhotoSelection|null;onChange:(value:PhotoSelection|null)=>void;fromForm?:boolean;disabled?:boolean;compact?:boolean;searchDisabled?:boolean;onBusy?:(busy:boolean)=>void}){
 const hintId=useId();
 const holder=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),dragDepth=useRef(0),controller=useRef<AbortController|null>(null);
 const [dragging,setDragging]=useState(false),[searching,setSearching]=useState(false),[error,setError]=useState(''),[photos,setPhotos]=useState<FoundPhoto[]|null>(null),[preview,setPreview]=useState('');
 useEffect(()=>{if(!value?.file){setPreview('');return;}const url=URL.createObjectURL(value.file);setPreview(url);return()=>URL.revokeObjectURL(url);},[value]);
 useEffect(()=>()=>controller.current?.abort(),[]);
 function currentContext():PhotoContext{
  const form=fromForm?holder.current?.closest('form'):null;if(!form)return context;
  const data=new FormData(form),text=(key:string)=>String(data.get(key)||'').trim(),title=text('title');
  return {...context,title,location:text(context.kind==='trip'?'destination':'location'),url:text('url')||(/^https?:\/\//i.test(title)?title:''),note:text(context.kind==='trip'?'description':'note'),category:text('category')||context.category};
 }
 function chooseFile(file?:File){
  if(!file)return;setError('');if(file.size>12_000_000){setError('Choose a photo smaller than 12 MB.');return;}
  if(!/^image\/(jpeg|png|webp|avif|heic|heif|gif)$/.test(file.type)&&!(/\.(jpe?g|png|webp|avif|heic|heif|gif)$/i.test(file.name)&&!file.type)){setError('Choose a JPEG, PNG, WebP, AVIF, HEIC, or GIF image.');return;}
  onChange({file});if(input.current)input.current.value='';
 }
 async function search(){
  const subject=currentContext();if(!subject.title&&!subject.location&&!subject.url){setError(context.kind==='trip'?'Add a destination first, then Scout can find photos.':'Add an idea or link first, then Scout can find photos.');return;}
  const fingerprint=JSON.stringify(subject),abort=new AbortController();controller.current=abort;setSearching(true);onBusy?.(true);setError('');setPhotos(null);
  try{
   const response=await fetch('/api/photos',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(subject),signal:abort.signal});const result=await response.json();if(!response.ok)throw new Error(result.error||'Scout couldn’t find photos. Try again.');
   if(JSON.stringify(currentContext())!==fingerprint){setError('The details changed. Ask Scout again for matching photos.');return;}
   setPhotos(result.photos);
  }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Scout couldn’t find photos. Try again.');}
  finally{if(controller.current===abort){controller.current=null;setSearching(false);onBusy?.(false);}}
 }
 const selected=value?.found?.preview||preview;
 return <div ref={holder} className={`photo-picker${compact?' compact':''}`}>
  <div className="photo-picker-options">
   <button type="button" className="photo-scout" disabled={disabled||searching||searchDisabled} aria-describedby={searchDisabled?hintId:undefined} onClick={()=>void search()}>{searching?<ScoutWait kind="photos"/>:<Sparkles size={compact?20:24}/>}<span>{searching?'Scout is finding photos…':'Find photos with Scout'}</span></button>
   <div className={`photo-drop ${dragging?'dragging':''}`} onDragEnter={e=>{e.preventDefault();dragDepth.current++;if(!disabled)setDragging(true);}} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';}} onDragLeave={e=>{e.preventDefault();if(--dragDepth.current<=0){dragDepth.current=0;setDragging(false);}}} onDrop={e=>{e.preventDefault();dragDepth.current=0;setDragging(false);if(disabled)return;const file=e.dataTransfer.files[0];if(file)chooseFile(file);else setError('Drop an image file, or choose one from your device.');}}>
    <ImagePlus size={23}/><span>{dragging?'Drop it here':'Drop a photo here'}</span><button className="text-button" type="button" disabled={disabled} onClick={()=>input.current?.click()}>Choose a file</button>
    <input ref={input} type="file" className="sr-only" aria-label="Choose a photo file" tabIndex={-1} disabled={disabled} accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif" onChange={e=>chooseFile(e.target.files?.[0])}/>
   </div>
  </div>
  {searchDisabled?<p id={hintId} className="photo-context-hint">Add a specific place or link for Scout’s photo search.</p>:null}
  {searching?<div className="photo-search-status" role="status"><span>Finding a few worth a look.</span><button type="button" className="text-button" onClick={()=>{controller.current?.abort();}}>Stop search</button></div>:null}
  {error?<p className="form-error" role="alert">{error}</p>:null}
  {photos?.length?<><div className="photo-choices" role="group" aria-label="Scout’s photo choices">{photos.map((photo,index)=><button type="button" key={photo.token} disabled={disabled||searching} className={`photo-choice ${value?.found?.token===photo.token?'selected':''}`} aria-label={`Choose photo ${index+1}: ${photo.title}`} aria-pressed={value?.found?.token===photo.token} onClick={()=>{setError('');onChange({found:photo});}}><img src={photo.preview} alt={photo.title}/>{value?.found?.token===photo.token?<span className="photo-choice-check save-check"><Check size={21}/></span>:null}<span className="photo-choice-title">{photo.title}</span></button>)}</div><details className="photo-picker-sources"><summary>Photo sources</summary>{photos.map((photo,index)=><a key={photo.token} href={photo.source} target="_blank" rel="noreferrer">{index+1}. {photo.title} ↗</a>)}</details></>:photos&&!searching?<p className="photo-search-empty">No good matches this time. Try adding a location or original link, or use your own photo.</p>:null}
  {selected&&(!value?.found||!photos?.some(p=>p.token===value.found?.token))?<div key={selected} className="photo-selection"><img src={selected} alt={value?.found?.title||'Your selected photo'}/><span>{value?.file?.name||value?.found?.title}</span><button type="button" className="icon-button" disabled={disabled} aria-label="Remove selected photo" onClick={()=>onChange(null)}><X size={21}/></button></div>:value?.found?<button type="button" className="text-button" disabled={disabled} onClick={()=>onChange(null)}>Clear photo choice</button>:null}
 </div>;
}
