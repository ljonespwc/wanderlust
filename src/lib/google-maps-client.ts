// One SDK for maps and restaurant details, regardless of which opens first.
// Loading a library does not create a billable map or place-details component.
export type GoogleMaps = Record<string, any>;
type GoogleWindow = Window & {google?:{maps:GoogleMaps};wanderlustGoogleReady?:()=>void};

export function createGoogleMapsLoader(){
 let pending:Promise<GoogleMaps>|undefined;
 return async function loadGoogleMaps(tripId:string,library:'maps'|'places'='maps'){
  const win=window as GoogleWindow;
  if(!pending)pending=(async()=>{
   if(win.google?.maps?.importLibrary)return win.google.maps;
   const response=await fetch('/api/places',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'config',trip_id:tripId}),cache:'no-store',signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw new Error('Google couldn’t load. Try again.');
   const {key}=await response.json();
   if(typeof key!=='string'||!key)throw new Error('Google isn’t connected yet.');
   return new Promise<GoogleMaps>((resolve,reject)=>{
    const script=document.createElement('script');let finished=false;
    const finish=(error?:Error)=>{
     if(finished)return;finished=true;clearTimeout(timer);delete win.wanderlustGoogleReady;script.onerror=null;
     if(error){script.remove();reject(error);}else if(win.google?.maps?.importLibrary)resolve(win.google.maps);else{script.remove();reject(new Error('Google couldn’t load. Try again.'));}
    };
    const timer=setTimeout(()=>finish(new Error('Google took too long to load. Try again.')),20000);
    win.wanderlustGoogleReady=()=>finish();
    // UI Kit is available on Google's documented weekly channel. Both callers
    // must share it: a second SDK would conflict with an already-open map.
    script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key,loading:'async',v:'weekly',callback:'wanderlustGoogleReady'});
    script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';
    script.onerror=()=>finish(new Error('Google couldn’t load. Try again.'));
    document.head.appendChild(script);
   });
  })().catch(error=>{pending=undefined;throw error;});
  const maps=await pending;
  await Promise.all((library==='maps'?['maps','marker']:['places']).map(name=>maps.importLibrary(name)));
  return maps;
 };
}

export const loadGoogleMaps=createGoogleMapsLoader();
