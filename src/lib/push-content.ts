import {activityCategory,activityLink,type Activity,type Preferences} from './companion-types';

export type PushActivity=Activity&{recipient_id:string;push_done:number;member:number;priority:number;loved:number;pref_json:string};
export function eligiblePush(a:PushActivity,p:Preferences){
  if(a.read_at||p.mutedTrips.includes(a.trip_id)||!p.categories.includes(activityCategory(a.kind))||!a.member)return false;
  if(a.kind==='must'&&Boolean(a.priority)===(a.detail==='removed priority from'))return false;
  if(a.kind==='both'&&a.loved!==2)return false;
  return true;
}
export function pushPayload(events:Activity[],tripId:string,tag:string,owner:string){
  const target=events.length===1?activityLink(events[0]):events.length?`/app?trip=${encodeURIComponent(tripId)}&updates=1`:'/app?updates=1';
  // Lock-screen content deliberately excludes names, places and private details.
  const messages:Record<string,string>={
    idea:'A new idea for the trip. See what you think.',comment:'There’s a new comment on an idea.',
    must:'The trip’s priorities changed. Come see.',both:'It’s a match! You both love an idea.',
    reaction:'Someone’s weighed in. See what they think.',edit:'An idea has a fresh update. Take another look.',
    photo:'A new photo’s been added. Have a look.',trip:'Your adventure is taking shape. See what’s new.',
    day:'Another day to look forward to. See the plan.',schedule:'A little change of plans. See what’s new.',
    booking:'Your plans have an update. Take a peek.',scout_ready:'Scout’s results are ready. See what you think.',
    scout_failed:'Scout couldn’t finish. Try again.'
  };
  const body=!events.length?'Some things to look forward to. Your trip updates are on.':events.length>1?'A few things have changed. Catch up on your trip.':messages[events[0].kind]||'A little nudge from Wanderlust. Come see what’s new.';
  return JSON.stringify({title:'Wanderlust ✨',body,url:target,tag,owner});
}
