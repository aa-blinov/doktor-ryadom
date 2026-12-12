import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readdirSync,rmSync,chmodSync,renameSync,copyFileSync,existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const scriptDirectory=dirname(fileURLToPath(import.meta.url));
import {setTimeout as delay} from 'node:timers/promises';
const source=process.env.DATABASE_PATH??'/data/ryadom.sqlite';
const directory=process.env.BACKUP_DIRECTORY??'/backups';
mkdirSync(directory,{recursive:true,mode:0o700});
chmodSync(directory,0o700);
function backup(){
 // A copy killed mid-run leaves its .partial behind; each run starts by sweeping the leftovers of the previous ones.
 for(const name of readdirSync(directory))if(name.endsWith('.partial'))rmSync(join(directory,name),{force:true});
 const stamp=new Date().toISOString().replaceAll(':','-');
 const target=join(directory,`ryadom-${stamp}.sqlite`);
 const partial=target+'.partial';
 try{
  const db=new DatabaseSync(source,{readOnly:true});
  try{db.exec(`VACUUM INTO '${partial.replaceAll("'","''")}'`);}finally{db.close();}
  chmodSync(partial,0o600);
  const restored=new DatabaseSync(partial,{readOnly:true});
  try{
   if(restored.prepare('PRAGMA integrity_check').all().some(r=>Object.values(r)[0]!=='ok')||restored.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Backup validation failed');
  }finally{restored.close();}
  renameSync(partial,target);
  // The push keys live next to the database, not in it: without this copy a restore on a new server silently invalidates every push subscription.
  const vapidSource=join(dirname(source),'vapid.json');
  if(existsSync(vapidSource)){const vapidTarget=join(directory,'vapid.json');copyFileSync(vapidSource,vapidTarget);chmodSync(vapidTarget,0o600);}
 }catch(error){rmSync(partial,{force:true});throw error;}
 const names=readdirSync(directory).filter(n=>/^ryadom-\d{4}-\d{2}-\d{2}T[\d.-]+Z\.sqlite$/.test(n)).sort().reverse();
 for(const name of names.slice(14))rmSync(join(directory,name));
 console.log(JSON.stringify({backupAt:stamp,integrity:'ok',retained:Math.min(names.length,14)}));
}
function restoreCheck(){
 const latest=readdirSync(directory).filter(n=>/^ryadom-\d{4}-\d{2}-\d{2}T[\d.-]+Z\.sqlite$/.test(n)).sort().reverse()[0];
 if(!latest)return;
 execFileSync(process.execPath,[join(scriptDirectory,'check-backup.mjs'),join(directory,latest)],{stdio:'pipe'});
 console.log(JSON.stringify({restoreCheck:'ok',copy:latest,at:new Date().toISOString()}));
}
if(process.argv.includes('--once'))backup();
else{
 let lastRestoreCheck=0;
 while(true){
  let wait=24*60*60*1000;
  try{backup();}catch(error){console.error('Backup failed:',error.name);wait=30*60*1000;}
  // A backup that has never been restored is a hope, not a copy: once a week the loop proves the newest one opens, writes and rolls back.
  if(Date.now()-lastRestoreCheck>7*86400000){lastRestoreCheck=Date.now();try{restoreCheck();}catch(error){console.error('Restore check failed:',error.name);}}
  await delay(wait);
 }
}
