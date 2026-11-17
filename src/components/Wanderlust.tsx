'use client';
import {APP_HOME,authReturn} from '@/lib/auth-return';
import {HttpError} from '@/lib/errors';
import {dayLabel} from '@/lib/day-order';
import {isTransportCategory} from '@/lib/types';
import { useCallback,useEffect,useRef,useState } from 'react';
import { ArrowLeft,ArrowRight,Check,ChevronRight,Heart,MapPin,Pencil,Plus,Search,Sparkles,Star,X,LayoutGrid,CalendarDays,ThumbsUp,ArrowUpRight,Plane,Map } from 'lucide-react';
import {createAppRefresh} from '@/lib/app-refresh';
import {applyPlanUpdate,planSnapshot,previewPlanMove,samePlan,type PlanUpdate} from '@/lib/plan-update';
import {ShareTrip} from './ShareTrip';
import {PlanningInvite} from './PlanningInvite';
import {TripPageEditor} from './TripPageEditor';
import {Share2,Users} from 'lucide-react';
import {CompleteName} from './EmailSignIn';
import { SignIn } from './SignIn';
import { ActionForm,Dialog,field,Image,Mark,Avatar,request,type Act } from './shared';
import { IdeaCapture } from './IdeaForm';
import {PhotoPicker,uploadPhoto,type PhotoSelection} from './PhotoPicker';
import { IdeaDetail } from './IdeaDetail';
import { Plan } from './Plan';
import {TrainForm} from './Trains';
import {TrainFront} from 'lucide-react';
import {DayPage,DiningPage,ResearchPage} from './TaskPages';
import {useChangePulse,motionAllowed,MomentBurst} from './Delight';
import {Workspace} from './Workspace';
import {jobUrl,tripUrl,readIdeaBoard,writeIdeaBoard,matchesIdeaShow,reviewableScoutJob,type IdeaBoard,type TripView} from '@/lib/journeys';
import {TripMap} from './TripMap';
import {ReactionSummary} from './ReactionSummary';
import {isMapIdea} from '@/lib/place-types';
import {hasRestaurantTips} from '@/lib/restaurant-tips';
import {IdeaPhoto,CategoryLabel,categoryStyle,boardCategories} from './IdeaPhoto';
import {type DiningIntent} from './Dining';
import { Scout } from './Scout';
import { CompanionButtons,CompanionCard,CompanionPanelView,type CompanionPanel } from './Companion';
import { clearDeviceOwner } from './Notifications';
import { activityLink,isLoved,hasPriority,isPassed,type Activity } from '@/lib/companion-types';
import { categories,categoryLabels,type AppState,type Idea,type Trip,type Day } from '@/lib/types';
type View=TripView;
const viewIcons={ideas:LayoutGrid,plan:CalendarDays,scout:Sparkles};
const tripDates=new Intl.DateTimeFormat('en-CA',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
function dateRange(start:string,end:string|null){return end?tripDates.formatRange(new Date(start),new Date(end)):tripDates.format(new Date(start));}
export default function Wanderlust(){
 const [state,setState]=useState<AppState|null>(null),[signedIn,setSignedIn]=useState<boolean|null>(null),[tripId,setTripId]=useState(''),[view,setView]=useState<View>('ideas');
 const [dialog,setDialog]=useState<'trip'|'editTrip'|'idea'|'flight'|'train'|'day'|null>(null),[opened,setOpened]=useState(''),[route,setRoute]=useState(''),[toast,setToast]=useState(''),[connection,setConnection]=useState(false);
 const [filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[favourite,setFavourite]=useState('all');
 const [sharing,setSharing]=useState<false|'choose'|'invite'>(false);
 const [panel,setPanel]=useState<CompanionPanel>(null);
 const [dining,setDining]=useState<DiningIntent|null>(null);
 const [mapView,setMapView]=useState(false);
 const [addedDay,setAddedDay]=useState<{id:string;stamp:number}>();
 const [tripSnapshot,setTripSnapshot]=useState<Trip|undefined>();
 const [pick,setPick]=useState<string[]|null>(null),[pickTotal,setPickTotal]=useState(0),[success,setSuccess]=useState<{text:string;stamp:number;dayId?:string;celebrate?:boolean;undo?:{idea_id:string;response:'love'|'interested'|'pass'|null}}|null>(null);
 const celebrated=useRef(0);
 function confirm(text:string,dayId?:string,celebrate=true){setSuccess({text,dayId,celebrate,stamp:Date.now()});}
 useEffect(()=>{if(!success?.dayId||celebrated.current===success.stamp)return;const frame=requestAnimationFrame(()=>{const target=document.getElementById(`day-${success.dayId}`);if(!target)return;celebrated.current=success.stamp;if(motionAllowed())target.animate([{backgroundColor:'#dff5ec'},{backgroundColor:getComputedStyle(target).backgroundColor}],{duration:750,easing:'ease-out'});});return()=>cancelAnimationFrame(frame);},[success,route]);
 useEffect(()=>{if(!success)return;const timer=setTimeout(()=>setSuccess(null),success.undo?8000:3000);return()=>clearTimeout(timer);},[success]);
 useEffect(()=>{if(!pick)return;const frame=requestAnimationFrame(()=>document.querySelector<HTMLElement>(pick.length?'.review-card .reaction-buttons button':'.review-finish button')?.focus({preventScroll:true}));return()=>cancelAnimationFrame(frame);},[pick?.[0],pick?.length===0]);
 function beginPick(ids:string[]){setPickTotal(ids.length);setPick(ids);}
const latestState=useRef<AppState|null>(null),active=useRef(''),restoreScroll=useRef<number|null>(null),focusPage=useRef(false);
 const [loader]=useState(()=>createAppRefresh({state:next=>{latestState.current=next;setState(next);},signedIn:value=>{setSignedIn(value);if(!value){latestState.current=null;setState(null);}},connectionLost:setConnection,unavailable:()=>{latestState.current=null;setState(null);setSharing(false);history.replaceState({},'',APP_HOME);window.dispatchEvent(new PopStateEvent('popstate'));}}));
 const refresh=useCallback(async(background=false)=>{await loader.refresh(`/api/data${active.current?`?trip=${encodeURIComponent(active.current)}`:''}`,background);},[loader]);
 const readLocation=useCallback(()=>{const p=new URLSearchParams(window.location.search),addingDay=p.get('day')==='new'&&!p.has('job')&&!p.has('assist');if(addingDay){p.delete('day');p.set('view','plan');history.replaceState(history.state,'',`/app?${p}`);}const id=p.get('trip')||'',board=readIdeaBoard(p,history.state?.board);if(p.get('view')==='favourites'||p.has('show')&&p.get('show')!==board.favourite){writeIdeaBoard(p,board);history.replaceState({...history.state,board},'',`/app?${p}`);}active.current=id;setTripId(id);const v=p.get('view')||'ideas';setView(['ideas','plan','scout'].includes(v)?v as View:'ideas');setOpened(p.get('idea')||'');setRoute(p.toString());setPanel(p.get('preferences')==='travel'?'travel':p.get('updates')?'updates':null);setDialog(addingDay?'day':null);setAddedDay(undefined);setPick(null);setFilter(board.filter);setSearch(board.search);setFavourite(board.favourite);setMapView(board.mapView);restoreScroll.current=history.state?.scroll??0;focusPage.current=true;void refresh();},[refresh]);
 useEffect(()=>{history.scrollRestoration='manual';readLocation();window.addEventListener('popstate',readLocation);const poll=()=>{if(document.visibilityState==='visible')void refresh(true);};const timer=setInterval(poll,5000);document.addEventListener('visibilitychange',poll);return()=>{clearInterval(timer);loader.cancel();window.removeEventListener('popstate',readLocation);document.removeEventListener('visibilitychange',poll);};},[readLocation,refresh,loader]);
 useEffect(()=>{if(!state||state.trip?.id!==(tripId||undefined))return;const frame=requestAnimationFrame(()=>{const fromTop=restoreScroll.current===0;if(restoreScroll.current!==null){window.scrollTo({top:restoreScroll.current,behavior:'instant'});restoreScroll.current=null;}if(focusPage.current){document.querySelector<HTMLElement>('[data-page-title]')?.focus({preventScroll:true});focusPage.current=false;}const p=new URLSearchParams(route);if(fromTop&&p.get('idea')&&p.get('job'))document.getElementById('idea-scout')?.scrollIntoView({block:'start'});});return()=>cancelAnimationFrame(frame);},[route,tripId,Boolean(state),state?.trip?.id]);
 function go(url:string,replace=false){const current=location.pathname+location.search;if(current===url&&!replace)return;history.replaceState({...history.state,scroll:scrollY,board:{filter,search,favourite,mapView}},'',current);if(replace)history.replaceState({...history.state,scroll:0},'',url);else history.pushState({from:current,scroll:0},'',url);readLocation();}
 function back(fallback=tripId?tripUrl(tripId,view):APP_HOME){if(history.state?.from)history.back();else go(fallback,true);}
 const act:Act=useCallback(async(action,data)=>{
  const before=latestState.current,preview=before?previewPlanMove(before,action,data):null;
  const resume=preview?loader.suspend():undefined;
  const controller=preview?new AbortController():undefined,timeout=controller?setTimeout(()=>controller.abort(),15_000):undefined;
  const publish=(plan:PlanUpdate)=>{const current=latestState.current;if(current&&active.current===plan.tripId&&current.user.id===before?.user.id)loader.publish(applyPlanUpdate(current,plan));};
  const reaction=action==='reaction'?data as {idea_id:string;response:string}:null;
  const prior=reaction?before?.ideas.find(i=>i.id===reaction.idea_id)?.reactions.find(r=>r.user_id===before?.user.id):undefined;
  try{
   if(preview)publish(preview);
   const result=await request('/api/data',{action,data},controller?.signal);setToast('');
   if(preview&&result.plan)publish(result.plan as PlanUpdate);else await refresh();
   if(reaction?.response==='pass'&&prior?.response!=='pass')setSuccess({text:'Passed. It’s out of the active trip.',stamp:Date.now(),undo:{idea_id:reaction.idea_id,response:prior?.response||null}});if(action==='acceptCandidate'&&latestState.current?.candidates.some(c=>c.id===(data as {id:string}).id&&c.target_idea_id))confirm(latestState.current?.candidates.some(c=>c.id===(data as {id:string}).id&&hasRestaurantTips(c.details))?'Tips saved.':'Details saved.');if(action==='deleteDay')confirm('Day deleted. Your ideas are still saved.',undefined,false);if(action==='applyDayDraft'||action==='addDay')confirm(action==='applyDayDraft'?'Day saved to the plan.':'Day added.',String(result.dayId));if((action==='schedule'&&!(data as {direction?:string;placement?:unknown}).direction&&!(data as {placement?:unknown}).placement)||(action==='acceptCandidate'&&result.dayId)){const day=latestState.current?.days.find(d=>d.id===result.dayId);confirm(day?`Saved to ${dayLabel(day)}.`:'Back in Ideas.',day?.id);}
   return result;
  }catch(caught){
   let error=caught;
   if(preview&&before){
    const refreshed=await loader.refresh(`/api/data${active.current?`?trip=${encodeURIComponent(active.current)}`:''}`),current=latestState.current;
    const uncertain=!(caught instanceof HttpError)||caught.status>=500;
    if(uncertain&&refreshed&&current?.trip?.id===preview.tripId&&current.trip.revision===preview.revision+1&&samePlan(preview,planSnapshot(current))){
     setToast('');return {revision:current.trip.revision,changed:true,datesUpdated:current.days.some(d=>d.date!==before.days.find(old=>old.id===d.id)?.date),plan:planSnapshot(current)};
    }
    if(!refreshed)publish(planSnapshot(before));
    if(uncertain)error=new Error(refreshed?'The move could not be confirmed. Your latest plan is shown.':'Couldn’t confirm the move. Reconnect to check your plan before trying again.');
   }
   const message=error instanceof Error?error.message:'Could not save. Try again.';
   setSuccess(null);setToast(error instanceof HttpError&&error.code==='DETAILS_CHANGED'?'':message);throw error;
  }finally{clearTimeout(timeout);resume?.();}
 },[refresh,loader]);
 useEffect(()=>{
  if(!state||!signedIn)return;
  let frame=0,reading=false;
  const inspect=()=>{
   frame=0;if(reading||document.visibilityState!=='visible')return;
   const p=new URLSearchParams(location.search),day=p.get('day');
   const visible=(selector:string)=>{const e=document.querySelector(selector);if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0;};
   const items=state.companion.activity.filter(a=>!a.read_at&&a.trip_id===state.trip?.id&&((opened&&a.entity_id===opened&&visible(a.kind==='comment'?'.idea-workspace .comments':'.idea-workspace .detail-gallery'))||(day===a.entity_id&&visible(`[id="day-${day}"]`)))).map(a=>({id:a.id,version:a.updated_at}));
   if(items.length){reading=true;void act('readActivity',{items}).catch(()=>{}).finally(()=>{reading=false;});}
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(inspect);};
  schedule();window.addEventListener('scroll',schedule,{passive:true});document.addEventListener('visibilitychange',schedule);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',schedule);document.removeEventListener('visibilitychange',schedule);};
 },[state,opened,signedIn,act]);
 function ideasUrl(extra:Record<string,string|undefined>={}){return '/app?'+writeIdeaBoard(new URLSearchParams(tripUrl(tripId,'ideas',extra).split('?')[1]),{filter,favourite,search,mapView});}
 function updateBoard(patch:Partial<IdeaBoard>){const board={filter,favourite,search,mapView,...patch},p=writeIdeaBoard(new URLSearchParams(location.search),board);history.replaceState({...history.state,board},'',`/app?${p}`);setFilter(board.filter);setFavourite(board.favourite);setSearch(board.search);setMapView(board.mapView);setRoute(p.toString());}
 function showFavourites(){go(tripUrl(tripId,'ideas',{show:'favourites'}));}
 function openIdea(id:string){go(view==='ideas'?ideasUrl({idea:id}):tripUrl(tripId,view,{idea:id}));}
 function openJob(id:string,replace=false){const job=latestState.current?.jobs.find(j=>j.id===id);if(job)go(jobUrl(job),replace);else go(tripUrl(tripId,view,{job:id}),replace);}
 function planDay(day?:Day){if(day)go(tripUrl(tripId,'plan',{day:day.id,assist:'1'}));else setDialog('day');}
 function openDay(id:string){go(tripUrl(tripId,'plan',{day:id}));}
 function savedDay(id:string){const url=tripUrl(tripId,'plan',{day:id});if(history.state?.from===url)back(url);else go(url,true);}
 function openDining(i:DiningIntent={}){setDining(i);go(tripUrl(tripId,i.day_id?'plan':i.idea_id?'ideas':'scout',{dining:'1',fromIdea:i.idea_id,fromDay:i.day_id,parent:i.parent_id,area:i.area,lat:i.near?String(i.near.lat):undefined,lng:i.near?String(i.near.lng):undefined}));}
 function changeView(next:View){go(next==='ideas'&&view==='ideas'?ideasUrl():tripUrl(tripId,next));}
 function followActivity(a:Activity){if(a.kind==='travel_style'){go(activityLink(a));void act('readActivity',{items:[{id:a.id,version:a.updated_at}]}).catch(()=>{});return;}go(activityLink(a));if(a.kind==='trip')void act('readActivity',{items:[{id:a.id,version:a.updated_at}]}).catch(()=>{});}
 async function signOut(){await request('/api/auth/sign-out',{});loader.signedOut();latestState.current=null;setSignedIn(false);setState(null);setPanel(null);setSharing(false);history.replaceState({},'',APP_HOME);active.current='';setTripId('');setRoute('');await clearDeviceOwner();location.assign('/');}
 function startGuide(){setPanel(null);if(state!.trip)changeView('ideas');else navigate('');void act('guide',{mode:'active'}).catch(()=>{});}
 function continueFromStyle(){setPanel(null);const current=latestState.current,first=current?.trip||current?.trips.find(t=>!t.archived);if(first)navigate(first.id);else setDialog('trip');}
 function navigate(id:string,nextView:View='ideas'){go(id?tripUrl(id,nextView):APP_HOME);}
 const entryHandled=useRef<string|null>(null);
 useEffect(()=>{
  if(!state?.user.name.trim()||!signedIn||entryHandled.current===state.user.id)return;
  entryHandled.current=state.user.id;
  const params=new URLSearchParams(location.search),start=params.get('new')==='trip';
  if(start||(!state.trips.length&&!state.trip&&state.companion.preferences.guide.mode==='new')){
   if(start){params.delete('new');history.replaceState(history.state,'',APP_HOME+(params.size?'?'+params:''));setRoute(params.toString());}
   setDialog('trip');
  }
 },[state?.user.id,state?.user.name,signedIn]);
 const params=new URLSearchParams(route),selectedJob=state?.jobs.find(j=>j.id===params.get('job'));
 const pageIdea=opened||(selectedJob?.kind==='extract'?selectedJob.selected_ids[0]:'');
 const pageDay=selectedJob?.planning?.applied_day_id||params.get('day')||(selectedJob?.planning?(selectedJob.planning.day_id||'new'):'');
 const sharingPage=params.get('share')==='page';
 const taskPage=Boolean(sharingPage||pageIdea||pageDay||params.get('job')||params.get('dining'));
 useEffect(()=>{if(!selectedJob)return;const canonical=new URLSearchParams(jobUrl(selectedJob).split('?')[1]);if(canonical.get('view')!==view){const p=new URLSearchParams(location.search);p.set('view',canonical.get('view')!);history.replaceState(history.state,'',`/app?${p}`);setRoute(p.toString());setView(canonical.get('view') as View);}},[selectedJob?.id,view]);
 useEffect(()=>{
  if(!selectedJob||!state)return;
  let reading=false;
  const inspect=()=>{if(reading||document.visibilityState!=='visible')return;const items=state.companion.activity.filter(a=>!a.read_at&&a.entity_id===selectedJob.id&&a.kind.startsWith('scout')).map(a=>({id:a.id,version:a.updated_at}));if(items.length){reading=true;void act('readActivity',{items}).catch(()=>{}).finally(()=>{reading=false;});}};
  inspect();document.addEventListener('visibilitychange',inspect);return()=>document.removeEventListener('visibilitychange',inspect);
 },[selectedJob,state,act]);
 if(signedIn===false)return <SignIn returnTo={authReturn(location.pathname+location.search+location.hash)} onSignedIn={()=>void refresh()}/>;
 if(!state||state.trip?.id!==(tripId||undefined))return <main className="loading-shell"><Mark/><h1>{connection?'Couldn’t reach your trips.':'Getting your trips…'}</h1>{connection?<button className="primary" onClick={()=>void refresh()}>Try again</button>:<span className="loading-line"/>}</main>;
 if(!state.user.name.trim())return <CompleteName onSaved={refresh}/>;
 const trip=state.trip, people=state.people, me=state.user;
 const both=(i:Idea)=>people.length>=2&&people.every(p=>i.reactions.some(r=>r.user_id===p.id&&r.response==='love'));
 const activeFilter=isTransportCategory(filter)?'all':filter;
 const boardIdeas=state.ideas.filter(i=>!isTransportCategory(i.category));
 const canShowMap=Boolean(state.mapsReady&&boardIdeas.some(i=>!isPassed(i))),showingMap=mapView&&canShowMap;
 const visible=boardIdeas.filter(i=>(!showingMap||isMapIdea(i))&&(activeFilter==='all'||i.category===activeFilter)&&`${i.title} ${i.location} ${i.note}`.toLowerCase().includes(search.toLowerCase())&&matchesIdeaShow(i,favourite,people));
 const scoutToReview=reviewableScoutJob(state);
 const favourites=boardIdeas.filter(i=>isLoved(i,'all',people));
 const filtered=Boolean(search||activeFilter!=='all'||favourite!=='all');
 const emptyFavourites=favourite==='favourites'&&!favourites.length;
 const showPlanningInvite=Boolean(state.canShare&&people.length===1&&!boardIdeas.length&&!filtered&&state.companion.preferences.guide.mode!=='active');
 const compact=Boolean(trip&&(view!=='ideas'||showingMap||taskPage));
 const openedIdea=state.ideas.find(i=>i.id===pageIdea), pickedIdea=state.ideas.find(i=>i.id===pick?.[0]);
 function nextPick(){setPick(current=>current?current.slice(1):null);}
 return <><header className="masthead"><button className="brand-button" onClick={()=>navigate('')} aria-label="Wanderlust home"><Mark/></button><div className="header-right"><CompanionButtons latest={Math.max(0,...state.companion.activity.filter(a=>!a.read_at).map(a=>a.updated_at))} unread={state.companion.unread} onOpen={setPanel}/><span className="profile" title={`Signed in as ${me.name}`} role="img" aria-label={`Signed in as ${me.name}`}><Avatar person={me}/></span></div></header>
 {connection?<div className="connection" role="alert">Connection lost. Your saved trips are still here.<button onClick={()=>void refresh()}>Reconnect</button></div>:null}
 {toast?<div className="toast" role="status"><span>{toast}</span><button className="icon-button" aria-label="Dismiss message" onClick={()=>setToast('')}><X size={17}/></button></div>:null}
 {success&&!toast?<div key={success.stamp} className={`save-notice no-print${success.celebrate?' save-celebration':''}`} role="status"><span className="save-notice-icon"><Check size={23}/>{success.celebrate?<MomentBurst/>:null}</span>{success.text}{success.undo?<button autoFocus className="text-button" onClick={()=>void act('reaction',success.undo!).then(()=>confirm('Your Pass was undone.',undefined,false)).catch(()=>{})}>Undo</button>:null}</div>:null}
 <main className={`app-main${compact?' task-layout':''}`}>{!trip?<><section className="home-heading"><div><h1>{people.length===2?'Tina and Lance':me.name}<br/>{people.length===1?'is':'are'} <em>going places.</em></h1><p>Big adventures. Little detours. All yours.</p></div><button className="primary" onClick={()=>setDialog('trip')}><Plus size={19}/>Start a trip</button></section>
 <CompanionCard showInvitations={!compact||view==='scout'} state={state} view={view} act={act} onPanel={setPanel} onFollow={followActivity}/>
 <div className="trip-grid">{state.trips.filter(t=>!t.archived).map(t=><TripCard key={t.id} trip={t} onOpen={()=>navigate(t.id)}/>)}{!state.trips.some(t=>!t.archived)&&!['new','active'].includes(state.companion.preferences.guide.mode)?<button className="first-trip" onClick={()=>setDialog('trip')}><img className="travel-art" src="/art/travel-cluster.png" alt=""/><div><h2>Where to<br/>next?</h2><span>Pick a place. See what happens.<ArrowRight size={22}/></span></div></button>:null}</div>
 {state.trips.some(t=>t.archived)?<details className="archived-trips"><summary>Past adventures</summary><div className="trip-grid">{state.trips.filter(t=>t.archived).map(t=><TripCard key={t.id} trip={t} onOpen={()=>navigate(t.id)}/>)}</div></details>:null}</>:<>
 {!taskPage?<><div className="trip-back"><button className="text-button" onClick={()=>navigate('')}><ArrowLeft size={17}/>Your trips</button></div>
 <section className="trip-heading"><div className="trip-heading-copy"><div className="trip-title-row"><div className="trip-title-name"><h1><button className="trip-title-button" aria-label={`Edit ${trip.title}`} title="Edit trip details" onClick={()=>{setTripSnapshot(trip);setDialog('editTrip');}}>{trip.title}</button></h1><button className="icon-button trip-title-edit no-print" aria-label="Edit trip" title="Edit trip" onClick={()=>{setTripSnapshot(trip);setDialog('editTrip');}}><Pencil size={21} aria-hidden="true"/></button></div><button className={`${state.canShare?'trip-share':'text-button'} no-print`} onClick={()=>setSharing('choose')}>{state.canShare?<Share2 size={19} aria-hidden="true"/>:<Users size={19} aria-hidden="true"/>}{state.canShare?'Share trip':'Who’s coming'}</button></div><p className="trip-meta">{trip.destination?<><MapPin size={18}/>{trip.destination}</>:null}{trip.start_date?<span><CalendarDays size={18}/>{dateRange(trip.start_date,trip.end_date)}</span>:null}{trip.archived?<span>Past adventure</span>:null}</p>{trip.description?<p className="trip-description">{trip.description}</p>:null}</div><TripCollage key={trip.id} trip={trip} ideas={state.ideas}/></section></>:null}
 {!sharingPage?<div className="trip-toolbar no-print"><nav className="trip-nav" aria-label="Trip sections">{(['ideas','scout','plan'] as View[]).map(v=>{const Icon=viewIcons[v];return <button aria-current={view===v?'page':undefined} className={`view-${v} ${view===v?'active':''}`} key={v} onClick={()=>changeView(v)}><span className="nav-icon"><Icon size={26} strokeWidth={2}/></span><span>{v[0].toUpperCase()+v.slice(1)}</span></button>;})}</nav>{!taskPage?view==='plan'?<div className="plan-create-actions"><button className="secondary" onClick={()=>setDialog('train')}><TrainFront size={20}/>Add a train</button><button className="secondary" onClick={()=>setDialog('flight')}><Plane size={20}/>Add a flight</button><button className="primary" onClick={()=>planDay()}><Plus size={21}/>Add a day</button></div>:view==='ideas'?<button className="primary" onClick={()=>setDialog('idea')}><Plus size={21}/>Add your own idea</button>:null:null}</div>:null}
 {!taskPage?<CompanionCard showInvitations={!compact||view==='scout'} state={state} view={view} act={act} onPanel={setPanel} onFollow={followActivity}/>:null}
 {taskPage?(sharingPage?<TripPageEditor key={trip.id} tripId={trip.id} userId={me.id} onBack={()=>back(tripUrl(tripId,view))}/>:openedIdea?<IdeaDetail key={openedIdea.id} idea={openedIdea} state={state} act={act} refresh={refresh} onClose={()=>back(ideasUrl())} onJob={id=>openJob(id,latestState.current?.jobs.find(j=>j.id===id)?.kind==='extract')} onDining={()=>openDining({idea_id:openedIdea.id,area:openedIdea.location,day_id:state.dayItems.find(i=>i.idea_id===openedIdea.id)?.day_id})} onDay={openDay} onPlan={()=>changeView('plan')} onOpen={openIdea} jobId={selectedJob?.id} editing={params.get('edit')==='1'} setEditing={v=>{if(v===(params.get('edit')==='1'))return;if(v)go(view==='ideas'?ideasUrl({idea:openedIdea.id,edit:'1'}):tripUrl(tripId,view,{idea:openedIdea.id,edit:'1'}));else back(view==='ideas'?ideasUrl({idea:openedIdea.id}):tripUrl(tripId,view,{idea:openedIdea.id}));}}/>:
 pageDay?<DayPage key={`${pageDay}:${selectedJob?.id||''}:${params.get('assist')||''}`} state={state} act={act} dayId={pageDay} job={selectedJob?.planning?selectedJob:undefined} assist={params.has('assist')} onBack={()=>back(tripUrl(tripId,'plan'))} backLabel={!history.state?.from||history.state.from===tripUrl(tripId,'plan')?'Back to plan':'Back'} onSaved={savedDay} onDayDeleted={()=>go(tripUrl(tripId,'plan'),true)} onOpen={openIdea} onDay={openDay} onJob={openJob} onDining={openDining}/>:
 params.has('dining')?<DiningPage key={route} state={state} act={act} initial={{...dining,idea_id:params.get('fromIdea')||undefined,day_id:params.get('fromDay')||undefined,parent_id:params.get('parent')||undefined,area:params.get('area')||undefined,near:params.has('lat')&&params.has('lng')?{lat:Number(params.get('lat')),lng:Number(params.get('lng'))}:undefined}} onBack={()=>back(tripUrl(tripId,params.has('fromDay')?'plan':params.has('fromIdea')?'ideas':'scout',{idea:params.get('fromIdea')||undefined,day:params.get('fromDay')||undefined}))} onJob={openJob}/>:
 selectedJob?<ResearchPage key={selectedJob.id+':'+(params.get('candidate')||'')} job={selectedJob} state={state} act={act} onBack={()=>back(params.has('candidate')?jobUrl(selectedJob):tripUrl(tripId,selectedJob.dining?.day_id?'plan':selectedJob.dining?.idea_id?'ideas':'scout',{idea:selectedJob.dining?.idea_id,day:selectedJob.dining?.day_id}))} onOpen={openIdea} onDay={openDay} onJob={openJob} onDining={openDining} candidateId={params.get('candidate')||undefined} onInspect={id=>go(jobUrl(selectedJob)+'&candidate='+id)}/>:
 <Workspace title="This page isn’t here." onBack={()=>back(tripUrl(tripId,view))}/>):view==='plan'?<Plan state={state} act={act} revealDay={addedDay} onScout={()=>changeView('scout')} onAddIdea={()=>setDialog('idea')} onOpen={openIdea} onDining={openDining} onPlanDay={day=>planDay(day)} onDay={openDay} onJob={openJob}/>:view==='scout'?<Scout key={trip.id} state={state} act={act} onJob={openJob}/>:<>
 {boardIdeas.length||filtered||showingMap?<div className="board-tools"><div className="idea-filters"><label className="board-filter"><span>Show</span><select aria-label="Show ideas" value={favourite} onChange={e=>updateBoard({favourite:e.target.value})}>{[['all','All ideas'],['favourites','Loved'],['interested','Interested'],['must','Priorities'],['passed','Passed']].map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label><label className="board-filter"><span>Type</span><select aria-label="Filter ideas by category" value={activeFilter} onChange={e=>updateBoard({filter:e.target.value})}><option value="all">All types</option>{categories.filter(category=>!isTransportCategory(category)).map(c=><option value={c} key={c}>{categoryLabels[c]}</option>)}</select></label><span className="idea-count" aria-live="polite" aria-label={`${visible.length} ideas`}>{visible.length}</span></div><label className="search"><Search size={21}/><span className="sr-only">Search saved ideas</span><input value={search} onChange={e=>updateBoard({search:e.target.value})} placeholder="Find an idea below"/></label>{canShowMap?<div className="map-view-switch" aria-label="Ideas view"><button aria-pressed={!showingMap} onClick={()=>updateBoard({mapView:false})}><LayoutGrid size={19}/>List</button><button aria-pressed={showingMap} onClick={()=>updateBoard({mapView:true})}><Map size={19}/>Map</button></div>:null}</div>:null}
 <div className="board-actions">{!showingMap&&visible.length?<button className="text-button" onClick={()=>beginPick(visible.map(i=>i.id))}><Heart size={18}/>Review ideas one at a time</button>:null}</div>
 {showingMap?<TripMap key={trip.id} state={state} ideas={visible} act={act} onOpen={openIdea} onDining={openDining}/>:visible.length?<><div className="idea-groups">{(activeFilter==='all'?boardCategories.map(category=>({category,ideas:visible.filter(i=>i.category===category)})).filter(g=>g.ideas.length):[{category:null,ideas:visible}]).map(group=>{const style=group.category?categoryStyle[group.category]:null;return <section className={`idea-group ${group.category?`category-${group.category}`:''}`} key={group.category||'filtered'} aria-label={style?.heading}>{style?<header className="idea-group-heading"><span className="category-symbol"><style.Icon size={27} aria-hidden="true"/></span><h2>{style.heading}</h2><span className="group-count">{group.ideas.length}</span></header>:null}<div className="idea-board">{group.ideas.map(idea=><IdeaCard key={idea.id} idea={idea} state={state} onOpen={()=>openIdea(idea.id)} act={act} both={both(idea)} react={async response=>{await act('reaction',{idea_id:idea.id,response});}}/>)}</div></section>;})}</div></>:<><div className="board-empty"><div className="empty-drawing"><MapPin size={42} strokeWidth={1.2}/></div><h2>{favourite==='passed'?'Nothing passed on.':emptyFavourites?'No loved ideas yet.':filtered?'No matching ideas.':'Good trips start with a few ideas.'}</h2><p>{favourite==='passed'?'Passed ideas are kept here.':emptyFavourites?'Love an idea to find it here.':filtered?'Try another filter or search.':'Let Scout find a few places you’ll love.'}</p><button className={`primary${filtered?'':' explore-scout'}`} onClick={()=>{if(filtered)updateBoard({search:'',filter:'all',favourite:'all'});else changeView('scout');}}>{!filtered?<Sparkles size={20}/>:null}{filtered?'Show all ideas':'Explore with Scout'}<ArrowRight size={18}/></button></div>{showPlanningInvite?<PlanningInvite key={trip.id} tripId={trip.id} dialogOpen={Boolean(sharing)} onInvite={()=>setSharing('invite')}/>:null}</>}
 {scoutToReview?<button className="scout-nudge" onClick={()=>openJob(scoutToReview.id)}><Sparkles size={23}/><span>Scout has ideas for you to review.</span><ArrowRight size={22}/></button>:null}
 </>}
 </>}
 </main>
 {sharing&&trip?<ShareTrip trip={trip} canShare={Boolean(state.canShare)} initialMode={sharing} onPublic={()=>{setSharing(false);go(tripUrl(tripId,view,{share:'page'}));}} onClose={()=>setSharing(false)} onChanged={refresh}/>:null}
 {dialog==='trip'||dialog==='editTrip'?<Dialog title={dialog==='trip'?'Where are you thinking?':'Your trip'} onClose={()=>setDialog(null)}><TripForm userId={me.id} trip={dialog==='editTrip'?tripSnapshot:undefined} act={act} onSaved={id=>{const first=dialog==='trip'&&!latestState.current?.trips.some(t=>t.id!==id&&!t.archived);setDialog(null);navigate(id);if(first&&['new','active'].includes(latestState.current?.companion.preferences.guide.mode||''))void act('guide',{mode:'done'}).catch(()=>{});confirm('Trip saved.');}} refresh={refresh}/></Dialog>:null}
 {trip&&dialog==='day'?<Dialog title="Add a day" onClose={()=>setDialog(null)}><ActionForm retrySafe draftKey={`${me.id}:new-day:${trip.id}`} label="Add day" onSubmit={async f=>{const result=await act('addDay',{trip_id:trip.id,title:field(f,'title'),date:field(f,'date')||null,entry_id:field(f,'entry_id')});setDialog(null);setAddedDay({id:String(result.dayId),stamp:Date.now()});}}><label>Day name <span>(optional)</span><input name="title" data-autofocus placeholder="A day exploring downtown" maxLength={120}/></label><label>Date <span>(optional)</span><input type="date" name="date"/></label></ActionForm></Dialog>:null}
 {trip&&dialog==='train'?<Dialog title="Add a train" onClose={()=>setDialog(null)}><TrainForm tripId={trip.id} userId={me.id} aiReady={state.aiReady} act={act} onSaved={(id,plan,dayId)=>{setDialog(null);if(plan){changeView('plan');if(dayId)setAddedDay({id:dayId,stamp:Date.now()});}else openIdea(id);confirm('Train saved.');}}/></Dialog>:null}
 {trip?<IdeaCapture key={`${me.id}:${trip.id}`} open={dialog==='idea'||dialog==='flight'} flight={dialog==='flight'} onFlightsSaved={(ids,plan)=>{setDialog(null);if(plan)changeView('plan');else openIdea(ids[0]);confirm(ids.length===1?'Flight saved.':'Flights saved.');}} userId={me.id} tripId={trip.id} state={state} act={act} refresh={refresh} onClose={()=>setDialog(null)} onSaved={id=>{setDialog(null);openIdea(id);confirm('Idea saved.');void act('preview',{idea_id:id}).catch(()=>{});}}/>:null}
 {pick?<Dialog title={pickedIdea?"What do you think?":"That’s the lot."} onClose={()=>setPick(null)}>{pickedIdea?<><p className="review-position">{pickTotal-pick.length+1} of {pickTotal}</p><div className="review-card" key={pickedIdea.id}><IdeaCard idea={pickedIdea} state={state} onOpen={()=>{openIdea(pickedIdea.id);setPick(null);}} act={act} both={both(pickedIdea)} react={async response=>{await act('reaction',{idea_id:pickedIdea.id,response});nextPick();}}/></div><button className="text-button pick-next" onClick={nextPick}>Skip for now<ChevronRight size={18}/></button></>:<div className="review-finish"><span className="review-finish-heart"><Heart size={33}/></span><p>A few more things to look forward to.</p><button className="primary" onClick={()=>{setPick(null);showFavourites();}}>See loved ideas<ArrowRight size={18}/></button></div>}</Dialog>:null}
 <CompanionPanelView panel={panel} state={state} act={act} onClose={()=>{setPanel(null);const p=new URLSearchParams(location.search);p.delete("updates");p.delete("preferences");window.history.replaceState(window.history.state,"",`/app?${p}`);}} onPanel={setPanel} onFollow={followActivity} onGuide={startGuide} onContinue={continueFromStyle} continueLabel={trip?'See your ideas':state.trips.some(t=>!t.archived)?'Open your trip':'Start a trip'} onRefresh={refresh} onSignOut={signOut}/>
 <footer className="app-footer no-print"><Plane size={20}/><span>Something to look forward to!</span><a href="/?home=1">About Wanderlust</a></footer></>;
}
function TripCard({trip,onOpen}:{trip:Trip;onOpen:()=>void}){return <button className="trip-card" onClick={onOpen}>{trip.cover_id?<Image id={trip.cover_id} alt=""/>:<div className="trip-art"><img src="/art/travel-cluster.png" alt=""/></div>}<div className="trip-card-caption"><div><h2>{trip.title}</h2><p>{trip.destination||'Destination still undecided.'}</p></div><ArrowRight size={24}/></div></button>;}
function IdeaCard({idea,state,onOpen,both,react,act}:{idea:Idea;state:AppState;onOpen:()=>void;both:boolean;act:Act;react:(response:'love'|'interested'|'pass'|null)=>Promise<void>}){
 const mine=idea.reactions.find(r=>r.user_id===state.user.id),[busy,setBusy]=useState(false),[starHint,setStarHint]=useState<'first'|'added'|null>(null);
 useEffect(()=>{if(starHint!=='added')return;const timer=setTimeout(()=>setStarHint(null),4500);return()=>clearTimeout(timer);},[starHint]);
 const priority=hasPriority(idea);
 async function choose(response:'love'|'interested'|'pass'|null){setBusy(true);try{await react(response);}catch{}finally{setBusy(false);}}
 async function prioritize(enabled:boolean){setBusy(true);try{await act('priority',{idea_id:idea.id,enabled});setStarHint(enabled?(state.companion.preferences.guide.starSeen?'added':'first'):null);}catch{}finally{setBusy(false);}}
 const author=state.people.find(p=>p.id===idea.contributor_id)?.name||'You';
 const responseMoment=useChangePulse(mine?.response==='pass'?'':mine?.response||''),starMoment=useChangePulse(priority),togetherMoment=useChangePulse(both,1800);
 const partnerUpdate=both?(state.people.length===2?'You both love this':'Everyone loves this'):'';
 return <article className={`idea-card category-${idea.category}`}><div className="idea-visual"><IdeaPhoto idea={idea} onOpen={onOpen}/><button className={`icon-button must-do ${priority?'chosen':''} ${starMoment?'star-moment':''}`} aria-label={priority?'Remove trip priority':'Make a trip priority'} title={priority?'Trip priority':'Make a trip priority'} aria-pressed={priority} disabled={busy||isPassed(idea)} onClick={()=>void prioritize(!priority)}><Star size={23} fill={priority?'currentColor':'none'} strokeWidth={1.8}/>{starMoment?<MomentBurst kind="star"/>:null}</button>{starHint?<div className="star-explanation" role="status"><strong>{starHint==="first"?"A trip priority.":"Added to priorities."}</strong>{starHint==="first"?<p>One to make room for.</p>:null}<div><button onClick={()=>{void act("guide",{starSeen:true}).then(()=>setStarHint(null)).catch(()=>{});}}>Got it</button><button disabled={busy} onClick={()=>void prioritize(false)}>Undo</button></div></div>:null}</div><div className="idea-caption"><div className="idea-meta"><CategoryLabel category={idea.category}/><p className="credit">{idea.origin==='ai'?'Scout’s find':`${author}’s find`}</p></div><button className="idea-title" onClick={onOpen}><h3>{idea.title}</h3><ArrowUpRight size={21}/></button>{idea.note?<p className="idea-note">{idea.note}</p>:null}
 <div className="reaction-area"><div className="reaction-buttons" role="group" aria-label={`Your reaction to ${idea.title}`}>{(['love','interested','pass'] as const).map(response=>{const chosen=mine?.response===response;const Icon=response==='love'?Heart:response==='pass'?X:chosen?Check:ThumbsUp;return <button key={response} disabled={busy} aria-pressed={chosen} className={`reaction-${response} ${chosen?'chosen':''} ${chosen&&responseMoment?'reaction-moment':''}`} onClick={()=>void choose(chosen?null:response)}><span className="reaction-symbol"><Icon size={19} fill={response==='love'&&chosen?'currentColor':'none'} aria-hidden="true"/>{chosen&&responseMoment?<MomentBurst kind={response==='love'?'love':'confetti'}/>:null}</span>{response==='pass'&&chosen?'Passed':response[0].toUpperCase()+response.slice(1)}</button>;})}</div><ReactionSummary idea={idea} people={state.people}/>{partnerUpdate?<p className={`partner-reaction ${both?'both-love':''} ${togetherMoment?'together-moment':''}`}>{togetherMoment?<span className="together-avatars" aria-hidden="true">{state.people.map(person=><Avatar key={person.id} person={person}/>)}<MomentBurst kind="love"/></span>:null}{both?<Heart size={16} fill="currentColor" aria-hidden="true"/>:null}{partnerUpdate}</p>:null}</div></div></article>;

}
function TripCollage({trip,ideas}:{trip:Trip;ideas:Idea[]}){
 const photos=[...(trip.cover_id?[trip.cover_id]:[]),...ideas.flatMap(i=>i.media.slice(0,1).map(m=>m.id))].filter((id,i,all)=>all.indexOf(id)===i).slice(0,3);
 return photos.length?<div className={`trip-collage collage-${photos.length}`} aria-hidden="true">{photos.map(id=><div className="collage-photo" key={id}><Image id={id} alt=""/></div>)}<span className="collage-spark"><Sparkles size={35} fill="currentColor"/></span></div>:<div className="trip-collage empty-collage" aria-hidden="true"><img src="/art/travel-cluster.png" alt=""/></div>;
}
function TripForm({trip,userId,act,onSaved,refresh}:{trip?:Trip;userId:string;act:Act;onSaved:(id:string)=>void;refresh:()=>Promise<void>}){
 const [photo,setPhoto]=useState<PhotoSelection|null>(null),[photoBusy,setPhotoBusy]=useState(false),[saved,setSaved]=useState<{id:string;revision:number}|null>(null);
 return <ActionForm draftKey={trip?undefined:`${userId}:new-trip`} disabled={photoBusy} label={trip?'Save trip':'Create trip'} onSubmit={async f=>{
 const values={title:field(f,'title'),destination:field(f,'destination'),description:field(f,'description'),start_date:field(f,'start_date')||null,end_date:field(f,'end_date')||null};
 const current=saved||(trip?{id:trip.id,revision:trip.revision}:null);
 const result=await act(current?'editTrip':'createTrip',current?{...values,id:current.id,revision:current.revision,archived:f.get('archived')==='on'}:values);
 const id=current?.id||String(result.tripId);setSaved({id,revision:current?current.revision+1:1});if(photo)await uploadPhoto(photo,id);await refresh();onSaved(id);
 }}><label>Trip name<input name="title" defaultValue={trip?.title} placeholder="Madeira, perhaps?" required maxLength={160} data-autofocus/></label><label>Destination<input name="destination" defaultValue={trip?.destination} placeholder="A city, region, or country" maxLength={200}/></label><details className="trip-optional" open={trip?true:undefined}><summary>Add details <span>(optional)</span></summary><label>A thought about this trip<textarea name="description" defaultValue={trip?.description} placeholder="A week with nowhere to rush." rows={2} maxLength={4000}/></label><section className="trip-extras" aria-label="Dates and cover photo"><h3>Dates &amp; cover photo</h3><div className="form-row"><label>From<input name="start_date" type="date" defaultValue={trip?.start_date||''}/></label><label>Until<input name="end_date" type="date" defaultValue={trip?.end_date||''}/></label></div><PhotoPicker context={{kind:"trip",tripId:trip?.id,title:trip?.title||"",location:trip?.destination}} fromForm value={photo} onChange={setPhoto} onBusy={setPhotoBusy}/></section></details>{trip?<label className="check-label"><input name="archived" type="checkbox" defaultChecked={Boolean(trip.archived)}/>Move to past adventures</label>:null}</ActionForm>;
}
