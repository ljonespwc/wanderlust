import {createHash,randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {db,maintenance} from '../src/lib/db';
const name=process.argv[2];
if(!name||(!['Lance','Tina'].includes(name)&&!/^\S+@\S+\.\S+$/.test(name)))throw new Error('Usage: npm run invite -- Lance|Tina|email');
const email=['Lance','Tina'].includes(name)?`${name.toLowerCase()}@wanderlust.local`:name.trim().toLowerCase();
const person=db().prepare('SELECT id FROM user WHERE email=?').get(email) as {id:string}|undefined;
if(!person)throw new Error('Run account provisioning first.');
const token=randomBytes(32).toString('base64url');
fs.mkdirSync('access',{recursive:true,mode:0o700});
const filename=`access/${['Lance','Tina'].includes(name)?name:person.id}-setup-${Date.now()}.md`;
db().transaction(()=>{
  if(maintenance())throw new Error('A backup is in progress. Try again shortly.');
  db().prepare('INSERT INTO enrollments (token_hash,user_id,expires_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,used_at=NULL').run(createHash('sha256').update(token).digest('hex'),person.id,new Date(Date.now()+7*86400_000).toISOString());
  fs.writeFileSync(filename,`# ${name}’s private setup link\n\nExpires in seven days. Using it replaces this person’s password and signs out their old sessions.\n\n[Choose your password](${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/setup#token=${token})\n`,{mode:0o600,flag:'wx'});
})();
console.log(`Private setup link saved in ${filename}; no password was changed yet.`);
