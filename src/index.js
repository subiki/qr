import QRCode from 'qrcode';
import { authenticate, beginLogin, completeLogin, endSession, clearLogin, clearSession, pruneAuth } from './auth.js';
import { database, getCode, checkCode } from './db.js';
import { ORIGIN, parseAlias, slugFor, destinationFor, publicLink, probeDestination } from './health.js';
import { DEFAULT_DESIGN, normalizeDesign, renderDesign } from './design.js';
import { DESIGN_HTML, DESIGN_CSS, DESIGN_JS } from './designer-ui.js';
import DECODER from './generated/decoder.js';
import { ADMIN_HTML, ADMIN_CSS, ADMIN_JS, PUBLIC_HTML, PUBLIC_CSS, loginPage, LOGIN_JS } from './admin.js';

const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options':'nosniff', 'X-Robots-Tag':'noindex, nofollow',
  'Referrer-Policy':'no-referrer', 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
function response(body, status=200, type='text/plain; charset=utf-8', extra={}) {
  return new Response(body, { status, headers:{ ...headers, 'Content-Type':type, ...extra } });
}
function json(value,status=200) { return response(JSON.stringify(value),status,'application/json; charset=utf-8'); }
function error(message,status) { return json({error:message},status); }
function serialize(record) { return { ...record, enabled:Boolean(record.enabled), qr_url:publicLink(record.slug) }; }
async function readBody(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return null;
  try {
    const raw = await request.text();
    if (raw.length > 12288) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

const loginHeaders = { 'Content-Security-Policy':"default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'", 'Cross-Origin-Opener-Policy':'same-origin-allow-popups', 'Referrer-Policy':'strict-origin-when-cross-origin' };
async function readDesignBody(request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw Error('Expected a JSON design.');
  if (Number(request.headers.get('Content-Length')) > 800000) throw Error('Design is too large.');
  const raw=await request.text();if(raw.length>800000)throw Error('Design is too large.');
  try { return normalizeDesign(JSON.parse(raw)); } catch(err) { throw Error(err.message || 'Invalid design.'); }
}
async function savedDesign(db,slug) {
  const row=await db.prepare('SELECT design_json FROM qr_designs WHERE slug=?').bind(slug).first();
  return row?normalizeDesign(JSON.parse(row.design_json)):{...DEFAULT_DESIGN};
}
export function createApp({ auth=authenticate, probe=probeDestination, verifyGoogle }={}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method;
      try {
        if (path === '/admin' || path.startsWith('/admin/')) {
          if (!['GET','HEAD'].includes(method) && request.headers.get('Origin') !== url.origin) return error('Request origin not allowed.',403);
          if (method === 'GET' && path === '/admin/login.js') return response(LOGIN_JS,200,'text/javascript; charset=utf-8');
          if (method === 'POST' && path === '/admin/callback') {
            const input=await readBody(request);
            if (!input) return error('Expected a Google sign-in credential.',400);
            const result=await completeLogin(request,env,input.credential,verifyGoogle);
            if (result.status) return error(result.error,result.status);
            const res=json({ok:true});
            res.headers.append('Set-Cookie',result.cookie);
            res.headers.append('Set-Cookie',clearLogin());
            return res;
          }
          if (method === 'POST' && path === '/admin/logout') {
            await endSession(request,env);
            const res=response(null,303,'text/plain; charset=utf-8',{Location:'/admin'});
            res.headers.append('Set-Cookie',clearSession());
            res.headers.append('Set-Cookie',clearLogin());
            return res;
          }
          const identity = await auth(request, env);
          if (identity.status) {
            if (identity.status === 401 && method === 'GET' && ['/admin','/admin/','/admin/create','/admin/login','/admin/design'].includes(path)) {
              const login=await beginLogin(env);
              if (login.status) return error(login.error,login.status);
              return response(loginPage(login.clientId,login.nonce),200,'text/html; charset=utf-8',{...loginHeaders,'Set-Cookie':login.cookie});
            }
            return error(identity.error,identity.status);
          }
          if (method === 'GET' && ['/admin','/admin/','/admin/create','/admin/login'].includes(path)) return response(ADMIN_HTML,200,'text/html; charset=utf-8');
          if (method === 'GET' && path === '/admin/design') return response(DESIGN_HTML,200,'text/html; charset=utf-8');
          if (method === 'GET' && path === '/admin/designer.css') return response(DESIGN_CSS,200,'text/css; charset=utf-8');
          if (method === 'GET' && path === '/admin/designer.js') return response(DESIGN_JS,200,'text/javascript; charset=utf-8');
          if (method === 'GET' && path === '/admin/decoder.js') return response(DECODER,200,'text/javascript; charset=utf-8');
          if (method === 'GET' && path === '/admin/style.css') return response(ADMIN_CSS,200,'text/css; charset=utf-8');
          if (method === 'GET' && path === '/admin/app.js') return response(ADMIN_JS,200,'text/javascript; charset=utf-8');
          if (method === 'GET' && path === '/admin/api/me') return json({email:identity.email});
          if (!path.startsWith('/admin/api/')) return error('Not found.',404);
          const db = await database(env);
          if (path === '/admin/api/codes') {
            if (method === 'GET') {
              const {results} = await db.prepare('SELECT * FROM codes ORDER BY created_at DESC, slug').all();
              return json(results.map(serialize));
            }
            if (method === 'POST') {
              const input = await readBody(request);
              if (!input) return error('Expected a JSON object.',400);
              const slug = slugFor(input.slug), destination = destinationFor(input.destination);
              if (!slug) return error('Use 1–64 letters, numbers, hyphens or underscores.',400);
              if (!destination) return error('Enter a public HTTP(S) destination without credentials or a custom port.',400);
              const now = new Date().toISOString();
              const insert = await db.prepare('INSERT INTO codes(slug,destination,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(slug) DO NOTHING').bind(slug,destination,now,now).run();
              if (!insert.meta.changes) return error('This permanent identifier already exists.',409);
              return json(serialize(await getCode(db,slug)),201);
            }
            return error('Method not allowed.',405);
          }
          const match = /^\/admin\/api\/codes\/([a-z0-9_-]{1,64})(?:\/(check|qr\.svg|qr\.png|design|design-preview|design\.svg))?$/.exec(path);
          if (!match) return error('Not found.',404);
          const [,slug,action] = match;
          const record = await getCode(db,slug);
          if (!record) return error('Code not found.',404);
          if (action==='design' && method==='GET') return json({design:await savedDesign(db,slug),url:publicLink(slug)});
          if ((action==='design-preview' && method==='POST') || (action==='design' && method==='PUT')) {
            let rendered;
            try { rendered=renderDesign(slug,await readDesignBody(request)); } catch(err) { return error(err.message,400); }
            if (method==='PUT') {
              await db.prepare('INSERT INTO qr_designs(slug,design_json,updated_at) VALUES(?,?,?) ON CONFLICT(slug) DO UPDATE SET design_json=excluded.design_json, updated_at=excluded.updated_at').bind(slug,JSON.stringify(rendered.design),new Date().toISOString()).run();
              return json({ok:true});
            }
            return json(rendered);
          }
          if (action==='design.svg' && method==='GET') {
            const rendered=renderDesign(slug,await savedDesign(db,slug));
            const disposition=url.searchParams.has('download')?{'Content-Disposition':`attachment; filename="${slug}-design.svg"`}:{};
            return response(rendered.svg,200,'image/svg+xml',disposition);
          }

          if (action === 'check' && method === 'POST') return json(serialize(await checkCode(db,record,probe)));
          if (['qr.svg','qr.png'].includes(action) && method === 'GET') {
            const opts = { errorCorrectionLevel:'M', margin:4, width:1200, color:{dark:'#000000',light:'#ffffff'} };
            const png = action === 'qr.png';
            const data = png ? await QRCode.toBuffer(publicLink(slug), { ...opts, type:'png' }) : await QRCode.toString(publicLink(slug), { ...opts, type:'svg' });
            const disposition = url.searchParams.has('download') ? { 'Content-Disposition':`attachment; filename="${slug}.${png?'png':'svg'}"` } : {};
            return response(png ? new Uint8Array(data) : data,200,png?'image/png':'image/svg+xml',disposition);
          }
          if (!action && method === 'PATCH') {
            const input = await readBody(request);
            if (!input || 'slug' in input) return error('The permanent identifier cannot change.',400);
            const destination = 'destination' in input ? destinationFor(input.destination) : record.destination;
            if (!destination || ('enabled' in input && typeof input.enabled !== 'boolean')) return error('Invalid destination or status.',400);
            const enabled = 'enabled' in input ? Number(input.enabled) : record.enabled;
            const changed = destination !== record.destination;
            if (changed && await db.prepare('SELECT slug FROM organizer_tv_links WHERE slug=?').bind(slug).first()) return error('This TV link is managed by its organizer; reset it there instead.',409);
            const now = new Date().toISOString();
            const update = await db.prepare('UPDATE codes SET destination=?, enabled=?, updated_at=?, last_checked_at=?, health_status=?, http_status=?, health_detail=? WHERE slug=? AND updated_at=?')
              .bind(destination,enabled,now,changed?null:record.last_checked_at,changed?null:record.health_status,changed?null:record.http_status,changed?null:record.health_detail,slug,record.updated_at).run();
            if (!update.meta.changes) return error('Code changed in another session. Refresh and try again.',409);
            return json(serialize(await getCode(db,slug)));
          }
          return error('Method not allowed.',405);
        }
        if (path === '/site.css' && method === 'GET') return response(PUBLIC_CSS,200,'text/css; charset=utf-8');
        if (path !== '/') return response('Not found.',404);
        if (!['GET','HEAD'].includes(method)) return response('Method not allowed.',405);
        if (!url.search) return response(method==='HEAD'?null:PUBLIC_HTML,200,'text/html; charset=utf-8');
        const slug = parseAlias(url);
        if (!slug) return response('QR link not found.',404);
        const db = await database(env);
        const record = await getCode(db,slug);
        // Disabled and unknown identifiers intentionally return the same generic result.
        if (!record?.enabled) return response('QR link not found.',404);
        if (method === 'GET') {
          const update = db.prepare('UPDATE codes SET scans=scans+1, last_scan_at=? WHERE slug=?').bind(new Date().toISOString(),slug).run().catch(() => {});
          ctx.waitUntil(update);
        }
        return response(null,302,'text/plain; charset=utf-8',{Location:record.destination});
      } catch (err) {
        console.error('QR service: request failed', String(err?.message || err).slice(0,150));
        return path.startsWith('/admin') ? error('Service temporarily unavailable.',503) : response('Service temporarily unavailable.',503);
      }
    },
    async scheduled(_event, env, ctx) {
      ctx.waitUntil((async () => {
        const db = await database(env);
        await pruneAuth(db);
        const cutoff = new Date(Date.now()-24*60*60*1000).toISOString();
        // Up to five due checks/hour; each check is bounded to eight fetches.
        const {results} = await db.prepare('SELECT * FROM codes WHERE enabled=1 AND (last_checked_at IS NULL OR last_checked_at < ?) ORDER BY last_checked_at ASC, slug LIMIT 5').bind(cutoff).all();
        for (const record of results) await checkCode(db,record,probe);
      })());
    },
  };
}
export default createApp();
