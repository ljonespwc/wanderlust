'use client';
import {useState} from 'react';
export function TripPagePhoto({src,fallback,alt,eager=false}:{src:string;fallback:string;alt:string;eager?:boolean}){
 const [failed,setFailed]=useState('');
 return <img src={src&&failed!==src?src:fallback} alt={src&&failed!==src?alt:`Travel illustration — ${alt}`} loading={eager?'eager':'lazy'} onError={()=>setFailed(src)}/>;
}
