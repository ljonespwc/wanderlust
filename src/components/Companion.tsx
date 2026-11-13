'use client';
import { useEffect,useState } from 'react';
import { ArrowRight,Bell,CalendarDays,Compass,Check,ChevronRight,Heart,LayoutGrid,Map,Settings as SettingsIcon,Settings2,Sparkles,X } from 'lucide-react';
import {MotionList,useChangePulse} from './Delight';
import { Dialog,Image,request,type Act } from './shared';
import { NotificationSettings } from './Notifications';
import { Settings } from './Settings';
import { TravelStylePanel } from './TravelStyle';
import { activityText,groupActivity,isPassed,type Activity } from '@/lib/companion-types';
import type { AppState } from '@/lib/types';
export type CompanionPanel='updates'|'help'|'notifications'|'settings'|'travel'|null;
export function CompanionButtons({unread,latest,onOpen}:{unread:number;latest:number;onOpen:(panel:CompanionPanel)=>void}){const fresh=useChangePulse(latest,650,true);return <><button className={`icon-button updates-button${fresh&&unread?' bell-moment':''}`} title="What’s new" aria-label={unread?`What’s new · ${unread} unread`:'What’s new'} onClick={()=>onOpen('updates')}><Bell size={21}/>{unread?<span className="unread-dot"/>:null}</button><button className="icon-button" title="Settings" aria-label="Settings" onClick={()=>onOpen('settings')}><SettingsIcon size={21}/></button></>}
function ActivityRows({items,onOpen,compact=false}:{items:Activity[];onOpen:(a:Activity)=>void;compact?:boolean}){
 const [expanded,setExpanded]=useState<number[]>([]);
 const groups=groupActivity(items,compact);
 return <MotionList className={`activity-list ${compact?'compact':''}`}>{(compact?groups.slice(0,3):groups).map(group=>{const a=group[0],many=group.length>1,isOpen=expanded.includes(a.id);return <div className="activity-group" data-motion-key={`${a.id}:${a.updated_at}`} key={a.id}><button className={`activity-row ${group.some(x=>!x.read_at)?'unread':''}`} onClick={()=>many&&a.kind!=='scout_ready'?setExpanded(ids=>isOpen?ids.filter(id=>id!==a.id):[...ids,a.id]):onOpen(a)}>
 {a.media_id?<Image id={a.media_id} alt=""/>:<span className="activity-art"><Sparkles size={23}/></span>}
 <span className="activity-copy"><span>{many?(a.kind==='scout_ready'?`Scout has ${group.length} ${a.detail==='plan'?'day drafts':'searches'} ready`:`${a.actor_name} added ${group.length} ideas`):activityText(a)}</span>{!compact?<span className="activity-time">{a.kind==='travel_style'?'Shared preferences':a.trip_title} · {new Date(a.updated_at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</span>:null}</span><ChevronRight size={18} className={isOpen?'expanded-arrow':''}/></button>
 {many&&isOpen?<div className="activity-children">{group.map(item=><button key={item.id} onClick={()=>onOpen(item)}>{item.title}<ArrowRight size={17}/></button>)}</div>:null}</div>})}</MotionList>;
}
export function CompanionPanelView({panel,state,act,onClose,onPanel,onFollow,onGuide,onRefresh,onSignOut,onContinue,continueLabel}:{panel:CompanionPanel;state:AppState;act:Act;onClose:()=>void;onPanel:(p:CompanionPanel)=>void;onFollow:(a:Activity)=>void;onGuide:()=>void;onRefresh:()=>Promise<void>;onSignOut:()=>Promise<void>;onContinue:()=>void;continueLabel:string}){
 const [older,setOlder]=useState<Activity[]>([]),[more,setMore]=useState(true),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [trail,setTrail]=useState<CompanionPanel[]>([]),[marking,setMarking]=useState(false),[readThrough,setReadThrough]=useState(0);
 useEffect(()=>{if(!panel)setTrail([]);},[panel]);
 function navigate(next:CompanionPanel){setTrail(t=>[...t,panel]);onPanel(next);}
 function back(){const previous=trail[trail.length-1];setTrail(t=>t.slice(0,-1));onPanel(previous);}
 useEffect(()=>{setOlder([]);setMore(true);setError('');setReadThrough(0);},[panel,state.user.id]);
 if(!panel)return null;
 const items=[...state.companion.activity,...older.filter(a=>!state.companion.activity.some(x=>x.id===a.id))].map(a=>!a.read_at&&a.updated_at<=readThrough?{...a,read_at:readThrough}:a);
 const unread=items.filter(a=>!a.read_at),read=items.filter(a=>a.read_at);
 const hasUnread=unread.length>0||(state.companion.unread>0&&readThrough===0);
 async function markAll(){const through=Math.max(0,...items.map(a=>a.updated_at));setMarking(true);setError('');try{await act('readActivity',{through});setReadThrough(through);setOlder(v=>v.map(a=>a.updated_at<=through?{...a,read_at:Date.now()}:a));}catch(e){setError(e instanceof Error?e.message:'Those updates couldn’t be marked read. Try again.');}finally{setMarking(false);}}
 async function loadMore(){setLoading(true);setError('');try{const page=await request(`/api/activity?before=${items[items.length-1].updated_at}`);setOlder(v=>[...v,...page.items]);setMore(page.hasMore);}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
 if(panel==='travel')return <TravelStylePanel state={state} act={act} onClose={onClose} onBack={trail.length?back:undefined} onContinue={onContinue} continueLabel={continueLabel}/>;
 return <Dialog title={panel==='updates'?'What’s new':panel==='notifications'?'Notifications':panel==='settings'?'Settings':'A little help'} onClose={onClose} onBack={trail.length?back:undefined} backLabel="Back" side>
 {panel==='settings'?<Settings person={state.user} onSaved={onRefresh} onOpen={navigate} onSignOut={onSignOut}/>:panel==='updates'?<><div className="activity-actions">{hasUnread?<button className="text-button" disabled={marking} onClick={()=>void markAll()}><Check size={18}/>{marking?"Marking read…":"Mark all as read"}</button>:null}<button className="icon-button" title="Notification settings" aria-label="Notification settings" onClick={()=>navigate('notifications')}><Settings2 size={21}/></button></div>{unread.length?<ActivityRows items={unread} onOpen={onFollow}/>:<div className="companion-empty caught-up" role="status"><span>{hasUnread?<Bell size={35}/>:<Check size={35}/>}</span><h3>{hasUnread?"A few earlier updates to catch up on.":"You’re all caught up."}</h3></div>}{read.length||state.companion.activityMore?<details className="activity-history"><summary>Earlier updates</summary><ActivityRows items={read} onOpen={onFollow}/>{state.companion.activityMore&&more?<button className="text-button" disabled={loading} onClick={()=>void loadMore()}>{loading?"Loading…":"Load more"}</button>:null}</details>:null}{error?<p className="form-error" role="alert">{error}</p>:null}</>:panel==='notifications'?<><NotificationSettings state={state} act={act}/></>:<div className="help-content"><h3>A little inspiration. An actual plan.</h3><TripOverview/><details><summary>Reactions & favourites</summary><p>Love is yes, Interested is maybe, and a star is a must-do. Favourites in Ideas shows hearts and stars together.</p><p>You react separately. If either of you passes, the idea leaves Ideas and Plan. It stays in the Passed filter, where you can undo your Pass. Scout keeps the search history. Both love shows ideas you’ve both loved.</p></details><details><summary>Edit names & details</summary><p>Click the trip’s name to edit it. Open any idea and choose Edit idea—even one from Scout.</p></details><details><summary>Ideas, the plan & Scout</summary><p>In Plan, drag an idea into a day, move it to another day, or drag it back to Your ideas. Prefer clicking? Use the six dots to choose a day.</p><p>Click an idea for its details. Flights and booked stays use their booking dates. Ask Scout from a day when you’d like a hand planning it.</p></details><details><summary>Putting ideas on the map</summary><p>Choose a map pin, check the preview, then Pin here. A town works for a broad idea; directions need an exact starting point.</p></details><button className="text-button" onClick={()=>navigate('travel')}><Compass size={20}/>Our travel style</button><button className="primary" onClick={onGuide}>Show me around<ArrowRight size={18}/></button><button className="text-button" onClick={()=>navigate('notifications')}><Bell size={19}/>Notifications</button></div>}
 </Dialog>;
}
function TripOverview(){
 return <div className="welcome-sections">
  <div className="welcome-section scout"><Sparkles size={27}/><h3>Scout</h3><p>Find places and possibilities that feel like us.</p></div>
  <div className="welcome-section ideas"><LayoutGrid size={27}/><h3>Ideas</h3><p>Keep the good ones. See what we both love.</p></div>
  <div className="welcome-section plan"><CalendarDays size={27}/><h3>Plan</h3><p>Put ideas into days. Move things around.</p></div>
 </div>;
}
export function ContextGuide({kind,act}:{kind:'reactions'|'plan'|'scout';act:Act}){
 const [busy,setBusy]=useState(false);
 const copy={
  reactions:['What do you think?','Love is yes, Interested is maybe, and a star is a must-do. If either of you passes, it leaves Ideas and Plan. You can bring it back from the Passed filter.'],
  plan:['Make a day of it.','Drag an idea into a day, move it to another day, or drag it back out. You can also click the six dots to move it.'],
  scout:['Keep what catches your eye.','Save each suggestion you like, or Pass to set it aside. Nothing joins your ideas until you choose it.'],
 }[kind];
 return <section className="companion-card context-guide no-print" aria-label={`${kind==='reactions'?'Ideas':kind==='scout'?'Scout':'Plan'} tip`}>
  <span className="companion-symbol">{kind==='reactions'?<Heart size={25}/>:kind==='plan'?<Map size={25}/>:<Sparkles size={25}/>}</span>
  <div className="companion-card-copy"><h2>{copy[0]}</h2><p>{copy[1]}</p></div>
  <button className="icon-button card-close" aria-label="Dismiss tip" disabled={busy} onClick={()=>{setBusy(true);void act('guide',{[kind==='reactions'?'reactionsSeen':kind==='plan'?'planSeen':'scoutSeen']:true}).catch(()=>{}).finally(()=>setBusy(false));}}><X size={20}/></button>
 </section>;
}
export function CompanionCard({state,view,act,onPanel,onFollow,showInvitations=true}:{showInvitations?:boolean;state:AppState;view:string;act:Act;onPanel:(p:CompanionPanel)=>void;onFollow:(a:Activity)=>void}){
 const [busy,setBusy]=useState(false);
 const trip=state.trip,p=state.companion.preferences,g=p.guide;
 const fresh=state.companion.activity.filter(a=>(!trip||a.trip_id===trip.id)&&!a.read_at&&a.updated_at>(p.dismissedCards[a.trip_id]||0));
 function save(data:unknown,after?:()=>void){setBusy(true);void act('guide',data).then(after).catch(()=>{}).finally(()=>setBusy(false));}
 if(g.mode==='new'||g.mode==='active')return <section className="welcome-intro no-print" aria-label="Welcome to Wanderlust">
  <button className="icon-button card-close" aria-label="Dismiss introduction" disabled={busy} onClick={()=>save({mode:'paused',travelStyleAsked:true})}><X size={20}/></button>
  <h2>A little inspiration. An actual plan.</h2>
  <TripOverview/>
  <div className="welcome-style"><span className="welcome-style-icon"><Compass size={29}/></span><div><h3>{state.travelStyle.updatedAt?'Our travel style is already here.':'First, what sounds like us?'}</h3><p>{state.travelStyle.updatedAt?'Shared by both of you. Take a look and change anything together.':'Your choices help Scout find the places you’ll actually want to go.'}</p></div><button className="primary" disabled={busy} onClick={()=>save({mode:'done',travelStyleAsked:true},()=>onPanel('travel'))}>{state.travelStyle.updatedAt?'Review our travel style':'Find our travel style'}<ArrowRight size={20}/></button></div>
 </section>;
 if(showInvitations&&!state.travelStyle.updatedAt&&!g.travelStyleAsked)return <section className="companion-card travel-style-invite no-print"><span className="companion-symbol"><Compass size={28}/></span><div className="companion-card-copy"><h2>What sounds like us?</h2><p>Your choices help Scout find places you’ll love.</p><div className="guide-actions"><button className="text-button" disabled={busy} onClick={()=>save({travelStyleAsked:true},()=>onPanel('travel'))}>Find our travel style<ArrowRight size={18}/></button></div></div><button className="icon-button card-close" disabled={busy} aria-label="Dismiss travel style invitation" onClick={()=>save({travelStyleAsked:true})}><X size={20}/></button></section>;
 if(fresh.length)return <section className="companion-card whats-new-card no-print" aria-label="Recent trip activity"><div className="companion-card-heading"><h2><Sparkles size={23}/>What’s new</h2><button className="icon-button" aria-label="Dismiss activity card" disabled={busy} onClick={()=>{setBusy(true);void(async()=>{for(const id of new Set(fresh.map(a=>a.trip_id)))await act('dismissActivity',{tripId:id,through:Math.max(...fresh.filter(a=>a.trip_id===id).map(a=>a.updated_at))});})().catch(()=>{}).finally(()=>setBusy(false));}}><X size={20}/></button></div><ActivityRows items={fresh} onOpen={onFollow} compact/><button className="text-button" onClick={()=>onPanel('updates')}>See all updates<ArrowRight size={18}/></button></section>;
 if(!trip)return null;
 const ideas=state.ideas.filter(i=>i.category!=='flight'&&!isPassed(i));
 if(view==='ideas'&&ideas.length&&!g.reactionsSeen&&!g.reacted)return <ContextGuide kind="reactions" act={act}/>;
 if(view==='plan'&&state.days.length&&ideas.some(i=>i.category!=='stay'||!i.booked)&&!g.planSeen)return <ContextGuide kind="plan" act={act}/>;
 if(showInvitations&&!g.notificationsAsked&&(g.added||g.reacted))return <section className="companion-card notification-invite no-print"><span className="companion-symbol"><Bell size={25}/></span><div className="companion-card-copy"><h2>A heads-up from {state.people.find(person=>person.id!==state.user.id)?.name||'each other'}?</h2><div className="guide-actions"><button className="text-button" disabled={busy} onClick={()=>save({notificationsAsked:true},()=>onPanel('notifications'))}>Set up notifications<ArrowRight size={18}/></button></div></div><button className="icon-button card-close" disabled={busy} aria-label="Dismiss notification invitation" onClick={()=>save({notificationsAsked:true})}><X size={20}/></button></section>;
 return null;
}
