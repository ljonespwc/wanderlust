import {execFileSync} from 'node:child_process';
import {sharedTravelStyle,resetTravelStyle} from '../src/lib/travel-style-store';
import {closeDb} from '../src/lib/db';

if(process.argv.length!==3||process.argv[2]!=='--confirm')throw new Error('Usage: npm run reset:travel-style -- --confirm. Clears the shared survey for both people after a verified private backup.');
try{
 const version=sharedTravelStyle().version;
 execFileSync(process.execPath,['--import','tsx','scripts/backup.ts'],{cwd:process.cwd(),env:process.env,stdio:'inherit'});
 resetTravelStyle(version);
 console.log('Shared travel preferences cleared. The survey is ready to start again for both people.');
}finally{closeDb();}
