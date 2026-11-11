import fs from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { db,dataDir,now } from '../src/lib/db';
import { avatarFilename } from '../src/lib/profile';
const destination=path.resolve(process.argv[2]||path.join('backups',now().replace(/[:.]/g,'-')));
const locked=db().prepare("INSERT INTO app_settings(key,value) VALUES('maintenance','1') ON CONFLICT(key) DO UPDATE SET value='1' WHERE app_settings.value='0'").run();
if(locked.changes!==1)throw new Error('A backup is already in progress. Leave its maintenance lock in place.');
try{
  await fs.mkdir(destination,{recursive:false,mode:0o700}).catch(async e=>{if(e.code==='ENOENT'){await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});await fs.mkdir(destination,{mode:0o700});}else throw e;});
  const backupPath=path.join(destination,'wanderlust.sqlite');
  await db().backup(backupPath);await fs.chmod(backupPath,0o600);
  const snapshot=new Database(backupPath);
  snapshot.pragma('journal_mode = DELETE');snapshot.prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();
  const media=snapshot.prepare('SELECT filename,thumbnail FROM media').all() as {filename:string;thumbnail:string}[];
  const avatars=(snapshot.prepare('SELECT image FROM user WHERE image IS NOT NULL').all() as {image:string}[]).map(p=>avatarFilename(p.image)).filter((name):name is string=>Boolean(name));
  await fs.mkdir(path.join(destination,'uploads'),{mode:0o700});
  for(const file of media.flatMap(m=>[m.filename,m.thumbnail]))await fs.copyFile(path.join(dataDir(),'uploads',path.basename(file)),path.join(destination,'uploads',path.basename(file)));
  for(const file of new Set(avatars))await fs.copyFile(path.join(dataDir(),'uploads',file),path.join(destination,'uploads',file));
  const integrity=snapshot.pragma('integrity_check',{simple:true}),foreignKeys=snapshot.pragma('foreign_key_check');
  snapshot.close();if(integrity!=='ok'||(foreignKeys as unknown[]).length)throw new Error('Backup verification failed.');
  await fs.writeFile(path.join(destination,'manifest.json'),JSON.stringify({createdAt:now(),integrity,mediaFiles:media.length*2,avatarFiles:new Set(avatars).size,scope:'database and referenced uploads including avatars; credentials excluded'},null,2),{mode:0o600});
  const pushKey=path.join(dataDir(),'push-key.json');
  try{await fs.copyFile(pushKey,path.join(destination,'push-key.json'));await fs.chmod(path.join(destination,'push-key.json'),0o600);await fs.writeFile(path.join(destination,'manifest.json'),JSON.stringify({createdAt:now(),integrity,mediaFiles:media.length*2,avatarFiles:new Set(avatars).size,scope:'private database, referenced uploads including avatars and notification signing key; environment credentials excluded',pushKeyIncluded:true},null,2),{mode:0o600});}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  console.log(`Verified backup: ${destination}`);
}finally{db().prepare("UPDATE app_settings SET value='0' WHERE key='maintenance'").run();}
