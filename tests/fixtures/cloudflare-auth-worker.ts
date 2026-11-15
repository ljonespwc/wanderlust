// Test harness only. Never deploy: it permits changing the fixture's gates.
// Auth, confirmation, eligibility checks and the sender are actual app modules.
import {auth} from '../../src/lib/auth';
import {POST as confirm} from '../../src/app/api/email-auth/route';
import {GET as sharingState,POST as sharing} from '../../src/app/api/sharing/route';
import {POST as join} from '../../src/app/api/join/route';
import {GET as data} from '../../src/app/api/data/route';
export default {
  async fetch(request:Request,env:Record<string,unknown>){
    Reflect.set(globalThis,Symbol.for('__cloudflare-context__'),{env});
    for(const [key,value] of Object.entries(env))if(typeof value==='string')process.env[key]=value;
    const pathname=new URL(request.url).pathname;
    if(pathname==='/fixture/gates'){
      const values=await request.json() as Record<string,string>;
      for(const key of ['WANDERLUST_PUBLIC_SIGNUP','WANDERLUST_EMAIL_ENABLED'])if(values[key])env[key]=process.env[key]=values[key];
      return new Response('fixture updated');
    }
    if(pathname==='/api/email-auth')return confirm(request);
    if(pathname==='/api/sharing')return request.method==='GET'?sharingState(request):sharing(request);
    if(pathname==='/api/join')return join(request);
    if(pathname==='/api/data')return data(request);
    return auth().handler(request);
  }
};
