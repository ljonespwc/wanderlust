'use client';
import {useEffect,useState} from 'react';
import {Users,UserPlus} from 'lucide-react';

export function PlanningInvite({tripId,dialogOpen,onInvite}:{tripId:string;dialogOpen:boolean;onInvite:()=>void}){
 const [eligibleTrip,setEligibleTrip]=useState<string|null>(null);
 useEffect(()=>{
  if(dialogOpen)return;
  const controller=new AbortController();
  setEligibleTrip(null);
  fetch(`/api/sharing?trip=${encodeURIComponent(tripId)}`,{signal:controller.signal,cache:'no-store'})
   .then(async response=>{
    if(!response.ok)return;
    const data=await response.json();
    if(!controller.signal.aborted&&data.owner&&data.members?.length===1&&data.invitations?.length===0)setEligibleTrip(tripId);
   }).catch(()=>{});
  return()=>controller.abort();
 },[tripId,dialogOpen]);
 if(eligibleTrip!==tripId)return null;
 return <aside className="planning-invite" aria-label="Plan together">
  <Users size={38} strokeWidth={1.6} className="planning-invite-icon" aria-hidden="true"/>
  <div><h3>The planning is part of the fun.</h3><p>Invite your partner, family or friends to add ideas and choose together.</p></div>
  <button className="secondary" onClick={onInvite}><UserPlus size={21} aria-hidden="true"/>Invite someone to plan</button>
 </aside>;
}
