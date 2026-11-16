import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {getMigrations} from 'better-auth/db/migration';
import {db,closeDb} from '../src/lib/db';
import {authOptions} from '../src/lib/auth';
import {appState,mutate} from '../src/lib/store';
import {emptyTravelStyle} from '../src/lib/travel-style';
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wanderlust-sharing-migration-'));
process.env.WANDERLUST_DATA_DIR=directory;process.env.BETTER_AUTH_SECRET='isolated-migration-only-secret-at-least-thirty-two';
await (await getMigrations(authOptions())).runMigrations();
for(const name of (await fs.readdir('migrations')).filter(n=>n.endsWith('.sql')&&n<'004').sort())db().exec(await fs.readFile(path.join('migrations',name),'utf8'));
for(const [id,name] of [['l','Lance'],['t','Tina']])db().prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)').run(id,name,`${name.toLowerCase()}@wanderlust.local`,Date.now(),Date.now());
db().prepare("INSERT INTO trips(id,title,created_at,updated_at) VALUES('original','Original trip','2026-01-01','2026-01-01')").run();
const style={...emptyTravelStyle(),version:4,updatedAt:'2026-01-01',dietary:'Vegetarian options'};
db().prepare('INSERT INTO app_settings VALUES(?,?)').run('shared-travel-style',JSON.stringify(style));
const before=db().prepare('SELECT * FROM trips').all();
const sql=await fs.readFile('migrations/004-trip-sharing.sql','utf8');
db().transaction(()=>db().exec(sql))();
// The current appState reader also expects the suggestion-photo cache.
db().exec(await fs.readFile('migrations/007-scout-photos.sql','utf8'));
db().exec(await fs.readFile('migrations/008-data-flow-reliability.sql','utf8'));
db().exec(await fs.readFile('migrations/009-day-names.sql','utf8'));
test('migration preserves existing trips, both original owners and their travel preferences',()=>{
 assert.deepEqual(db().prepare('SELECT * FROM trips').all(),before);
 for(const person of [{id:'l',name:'Lance'},{id:'t',name:'Tina'}]){
  const state=appState(person,'original');assert.equal(state.trips.length,1);assert.equal(state.canShare,true);assert.equal(state.people.length,2);assert.deepEqual(state.travelStyle,style);assert.deepEqual(appState(person).travelStyle,style);
 }
 const id=String(mutate({id:'l',name:'Lance'},{action:'createTrip',data:{title:'Still planning together'}}).tripId);
 assert.equal(appState({id:'t',name:'Tina'},id).trip!.id,id);
});
test('accounts created after migration do not inherit the original household',()=>{
 db().prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('new','New','new@example.invalid',0,?,?)").run(Date.now(),Date.now());
 const state=appState({id:'new',name:'New'});assert.deepEqual(state.trips,[]);assert.deepEqual(state.travelStyle,emptyTravelStyle());assert.equal(state.people.length,1);
 assert.equal(db().pragma('integrity_check',{simple:true}),'ok');assert.deepEqual(db().pragma('foreign_key_check'),[]);
});
after(async()=>{closeDb();await fs.rm(directory,{recursive:true,force:true});});
