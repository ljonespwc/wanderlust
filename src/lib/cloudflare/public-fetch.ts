import {publicUrl} from '../public-url';
export {publicUrl,publicIp} from '../public-url';

// Use only Workers' public global fetch, never a service/VPC/origin binding.
// global_fetch_strictly_public is required in Wrangler: same-zone requests
// must go through the public front door. Workers enforces the public network
// boundary at connection time, unlike a racy DNS check followed by fetch.
export async function publicGet(value:string,maxBytes=1_500_000,redirects=0,validateUrl?:(url:URL)=>void):Promise<{bytes:Buffer;type:string;url:string}> {
  let next=value;
  for(let hop=redirects;hop<=4;hop++){
    const url=publicUrl(next);validateUrl?.(url);
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await fetch(url.href,{
        method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',signal:controller.signal,
        headers:{'User-Agent':'Wanderlust/0.1 (private travel link preview)','Accept':'text/html,image/*;q=0.9','Accept-Encoding':'identity'}
      });
      const location=response.headers.get('location');
      if(response.status>=300&&response.status<400&&location){
        await response.body?.cancel();
        try{next=new URL(location,url).href;}catch{throw new Error('The source returned an invalid redirect.');}
        continue;
      }
      if(!response.ok){await response.body?.cancel();throw new Error(`Source returned HTTP ${response.status}.`);}
      if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel();throw new Error('The source response is too large.');}
      const reader=response.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
      if(reader)try{
        for(;;){
          const {done,value}=await reader.read();if(done)break;
          size+=value.byteLength;
          if(size>maxBytes){await reader.cancel();throw new Error('The source response is too large.');}
          chunks.push(value);
        }
      }finally{reader.releaseLock();}
      return {bytes:Buffer.concat(chunks),type:response.headers.get('content-type')||'',url:url.href};
    }catch(error){
      if(controller.signal.aborted)throw new Error('The source took too long to respond.');
      throw error;
    }finally{clearTimeout(timer);}
  }
  throw new Error('Too many redirects.');
}
