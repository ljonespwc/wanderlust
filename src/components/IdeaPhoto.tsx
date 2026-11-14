'use client';
import {useState} from 'react';
import {BedDouble,Plane,TrainFront,Compass,Footprints,Mountain,Utensils,Sun} from 'lucide-react';
import type {Category,Idea} from '@/lib/types';

export const categoryStyle={
 stay:{label:'Stay',heading:'Places to stay',Icon:BedDouble},
 flight:{label:'Flight',heading:'Flights',Icon:Plane},
 train:{label:'Train',heading:'Trains',Icon:TrainFront},
 activity:{label:'Activity',heading:'Things to do',Icon:Compass},
 tour:{label:'Tour',heading:'Tours',Icon:Footprints},
 hike:{label:'Hike',heading:'Hikes & walks',Icon:Mountain},
 food:{label:'Food',heading:'Places to eat',Icon:Utensils},
 other:{label:'Other',heading:'A little of everything',Icon:Sun}
};
export const boardCategories:Category[]=['stay','flight','activity','hike','tour','food','other'];
export function CategoryLabel({category}:{category:Category}){const {Icon,label}=categoryStyle[category];return <span className={`idea-category category-${category}`}><Icon size={19} aria-hidden="true"/>{label}</span>;}

type PhotoProps={idea:Idea;onOpen?:()=>void;full?:boolean};
export function IdeaPhoto({idea,onOpen,full=false}:PhotoProps){
 // Saved covers are private local files. Browsing an idea must never depend on
 // a paid photo lookup or on the availability of a third-party photo service.
 return <Photo key={`${idea.id}:${idea.media[0]?.id||''}`} idea={idea} onOpen={onOpen} full={full}/>;
}
function Photo({idea,onOpen,full=false}:PhotoProps){
 const local=idea.media[0];const [failed,setFailed]=useState(false);
 const localPhoto=local&&!failed;
 const license=local?.id===idea.details._photoLicenseMediaId?String(idea.details._photoLicenseUrl||''):'';
 const content=localPhoto?<img src={`/api/media/${local.id}${full?'?full=1':''}`} alt={local.alt||idea.title} loading="lazy" onError={()=>setFailed(true)}/>:<img className="category-art" src={`/art/categories/${idea.category}.webp`} alt={`${categoryStyle[idea.category].label} illustration — not a photo of ${idea.title}`} loading="lazy"/>;
 return <figure className={`idea-image${full?' full-idea-photo':''}`}>
  {onOpen?<button className="idea-photo-button" onClick={onOpen} aria-label={`Open ${idea.title}`}>{content}</button>:<div className="idea-photo-frame">{content}</div>}
  {full&&localPhoto&&(local.source_url||idea.details.photoCredit)?<figcaption className="detail-photo-credit">{idea.details.photoCredit?<span>{String(idea.details.photoCredit)}</span>:null}{local.source_url?<a href={local.source_url} target="_blank" rel="noreferrer">Photo source ↗</a>:null}{/^https:\/\/creativecommons\.org\/licenses\//.test(license)?<a href={license} target="_blank" rel="noreferrer">License ↗</a>:null}</figcaption>:null}
 </figure>;
}
