'use client';
import {useEffect,useRef,useState} from 'react';
export function TripPagePhoto({src,fallback,alt,eager=false,className}:{src:string;fallback?:string;alt:string;eager?:boolean;className?:string}){
 const [failed,setFailed]=useState('');
 const imageRef=useRef<HTMLImageElement>(null);
 // A cached failure can finish before React attaches the error listener.
 useEffect(()=>{const image=imageRef.current;if(image?.complete&&!image.naturalWidth)setFailed(src);},[src]);
 const useSource=Boolean(src)&&failed!==src;
 if(!useSource&&!fallback)return null;
 return <img draggable={false} ref={imageRef} className={className} src={useSource?src:fallback} alt={useSource?alt:`Travel illustration — ${alt}`} loading={eager?'eager':'lazy'} onError={()=>setFailed(src)}/>;
}
