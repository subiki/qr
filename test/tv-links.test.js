import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {database,getCode} from '../src/db.js';
import {readTvLink,ensureTvLink} from '../src/tv-links.js';
const displayA='A'.repeat(43),displayB='B'.repeat(43);
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 const db={
   prepare(query){const stmt=sql.prepare(query);function bound(args){return {first:async()=>stmt.get(...args)??null,run:async()=>({meta:{changes:stmt.run(...args).changes}}),execute:()=>stmt.run(...args)}}return {...bound([]),bind:(...args)=>bound(args)}},
   async batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>s.execute());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}
 };
 return {env:{DB:db},sql};
}
const dest=id=>'https://organize.subikistudios.com/screen/'+id;
test('permanent link creates normal QR record and remains idempotent',async()=>{
 const {env,sql}=fixture();
 assert.equal(await readTvLink(env,displayA),null);
 const a=await ensureTvLink(env,displayA,()=> 'tv123456');
 assert.deepEqual(a,{url:'https://qr.subikistudios.com/?tv123456',enabled:true});
 assert.deepEqual(await ensureTvLink(env,displayA,()=> 'tv999999'),a);
 assert.equal((await getCode(env.DB,'tv123456')).destination,dest(displayA));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM codes').get().n,1);
 sql.prepare('UPDATE codes SET enabled=0 WHERE slug=?').run('tv123456');
 assert.equal((await ensureTvLink(env,displayA)).enabled,false);
 sql.close();
});
test('manual alias collisions and other display aliases cannot be overwritten',async()=>{
 const {env,sql}=fixture();await database(env);
 sql.prepare('INSERT INTO codes(slug,destination,created_at,updated_at) VALUES(?,?,?,?)').run('tv100000','https://example.com','now','now');
 const choices=['tv100000','tv111111'];
 const a=await ensureTvLink(env,displayA,()=>choices.shift());
 const more=['tv111111','tv222222'];
 const b=await ensureTvLink(env,displayB,()=>more.shift());
 assert.notEqual(a.url,b.url);
 assert.equal((await getCode(env.DB,'tv100000')).destination,'https://example.com');
 assert.equal((await getCode(env.DB,'tv111111')).destination,dest(displayA));
 assert.equal((await getCode(env.DB,'tv222222')).destination,dest(displayB));
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM organizer_tv_links').get().n,2);
 sql.close();
});
test('concurrent requests for a display allocate one code; rotation never repoints old link',async()=>{
 const {env,sql}=fixture();let n=0;
 const [a,b]=await Promise.all([ensureTvLink(env,displayA,()=> 'tv'+String(++n).padStart(6,'0')),ensureTvLink(env,displayA,()=> 'tv'+String(++n).padStart(6,'0'))]);
 assert.deepEqual(a,b);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM codes').get().n,1);
 const next=await ensureTvLink(env,displayB,()=> 'tv999999');
 assert.notEqual(next.url,a.url);
 assert.equal((await getCode(env.DB,a.url.split('?')[1])).destination,dest(displayA));
 sql.close();
});
test('only exact display IDs accepted; corrupt mapping fails closed',async()=>{
 const {env,sql}=fixture();
 for(const id of [null,'https://example.com','A'.repeat(42),'A'.repeat(42)+'/'])await assert.rejects(ensureTvLink(env,id),/Invalid TV display/);
 await ensureTvLink(env,displayA,()=> 'tv123456');
 sql.prepare('UPDATE codes SET destination=? WHERE slug=?').run('https://example.com','tv123456');
 await assert.rejects(readTvLink(env,displayA),/mapping invalid/);
 sql.close();
});
