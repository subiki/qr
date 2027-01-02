// This module is reachable for writes only through the named Worker RPC entrypoint.
import { database } from './db.js';
import { publicLink } from './health.js';
const origin='https://organize.subikistudios.com';
const displayPattern=/^[A-Za-z0-9_-]{43}$/;
const aliasPattern=/^tv[0-9]{6}$/;
const destination=display=>origin+'/screen/'+display;
function validate(display){
  if(typeof display!=='string'||!displayPattern.test(display))throw Error('Invalid TV display identifier');
}
function newSlug(){
  const value=crypto.getRandomValues(new Uint32Array(1))[0];
  return 'tv'+String(value%1000000).padStart(6,'0');
}
export async function readTvLink(env,display){
  validate(display);
  const db=await database(env);
  const row=await db.prepare('SELECT c.slug,c.destination,c.enabled FROM organizer_tv_links t JOIN codes c ON c.slug=t.slug WHERE t.display=?').bind(display).first();
  if(!row)return null;
  if(!aliasPattern.test(row.slug)||row.destination!==destination(display))throw Error('TV link mapping invalid');
  return {url:publicLink(row.slug),enabled:Boolean(row.enabled)};
}
export async function ensureTvLink(env,display,makeSlug=newSlug){
  validate(display);
  const db=await database(env);
  for(let attempt=0;attempt<12;attempt++){
    const prior=await readTvLink(env,display);
    if(prior)return prior;
    const slug=makeSlug();
    if(!aliasPattern.test(slug))throw Error('Invalid generated TV alias');
    const now=new Date().toISOString();
    try {
      // All-or-nothing: a collision on either unique key rolls back both inserts.
      await db.batch([
        db.prepare('INSERT INTO codes(slug,destination,created_at,updated_at) VALUES(?,?,?,?)').bind(slug,destination(display),now,now),
        db.prepare('INSERT INTO organizer_tv_links(display,slug) VALUES(?,?)').bind(display,slug)
      ]);
    } catch(error) {
      const concurrent=await readTvLink(env,display);
      if(concurrent)return concurrent;
      if(await db.prepare('SELECT slug FROM codes WHERE slug=?').bind(slug).first())continue;
      throw error;
    }
    return readTvLink(env,display);
  }
  throw Error('Unable to allocate a TV alias; retry');
}
