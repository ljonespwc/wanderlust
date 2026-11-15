// Test harness only. Never deploy: it permits changing the fixture's gates.
// Auth, confirmation, eligibility checks and the sender are actual app modules.
import {auth} from '../../src/lib/auth';
import {POST as confirm} from '../../src/app/api/email-auth/route';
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
    return auth().handler(request);
  }
};
