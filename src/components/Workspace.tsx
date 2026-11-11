'use client';
import {useEffect,useState,type Dispatch,type SetStateAction,type ReactNode} from 'react';
import {ArrowLeft} from 'lucide-react';
export function Workspace({title,onBack,backLabel='Back',children,aside}:{title:string;onBack:()=>void;backLabel?:string;children?:ReactNode;aside?:ReactNode}){
 return <article className="workspace"><button className="text-button workspace-back" onClick={onBack}><ArrowLeft size={19}/>{backLabel}</button><header className="workspace-heading"><h1 tabIndex={-1} data-page-title>{title}</h1>{aside}</header>{children}</article>;
}
// Per-account, per-tab recovery for an unfinished form. No trip data is changed.
export function readDraft<T>(key:string,initial:T):T{try{const value=sessionStorage.getItem(`wanderlust:draft:${key}`);return value?JSON.parse(value):initial;}catch{return initial;}}
export function writeDraft(key:string,value:unknown){try{sessionStorage.setItem(`wanderlust:draft:${key}`,JSON.stringify(value));}catch{/* Storage can be unavailable; the open form remains usable. */}}
export function clearDraft(key:string){try{sessionStorage.removeItem(`wanderlust:draft:${key}`);}catch{}}
export function useFormDraft<T>(key:string,initial:T):[T,Dispatch<SetStateAction<T>>,()=>void]{
 const [value,setValue]=useState<T>(()=>readDraft(key,initial));
 useEffect(()=>{writeDraft(key,value);},[key,value]);
 return [value,setValue,()=>clearDraft(key)];
}
