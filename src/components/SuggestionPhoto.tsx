'use client';
import {useEffect,useState} from 'react';
import type {AppState,Candidate,Media} from '@/lib/types';
import {categoryStyle} from './IdeaPhoto';
import {request} from './shared';

export function SuggestionPhoto({candidate,state}:{candidate:Candidate;state:AppState}) {
 const saved=state.ideas.find(i=>i.id===(candidate.idea_id||candidate.existing_idea_id));
 const [loaded,setLoaded]=useState<Media|null>(null),[failed,setFailed]=useState('');
 const photo=saved?.media[0]||candidate.photo||loaded;
 useEffect(()=>{
  if(saved?.media.length||candidate.photo_checked||candidate.photo||candidate.status==='dismissed')return;
  let active=true;
  request('/api/data',{action:'candidatePhoto',data:{candidate_id:candidate.id}}).then(result=>{if(active)setLoaded(result.photo||null);}).catch(()=>{});
  return()=>{active=false;};
 },[candidate.id,candidate.photo_checked,candidate.photo,candidate.status,saved?.media.length]);
 const showPhoto=photo&&failed!==photo.id;
 return <div className="suggestion-photo">
  {showPhoto?<img src={`/api/media/${photo.id}`} alt={photo.alt||candidate.title} loading="lazy" onError={()=>setFailed(photo.id)}/>:<img className="category-art" src={`/art/categories/${candidate.category}.webp`} alt={`${categoryStyle[candidate.category].label} illustration — not a photo of ${candidate.title}`} loading="lazy"/>}
 </div>;
}
