import { base64url, createRemoteJWKSet, jwtVerify } from 'jose';
import { database } from './db.js';
const TTL_LOGIN = 600;
const TTL_SESSION = 8 * 60 * 60;
const SESSION = '__Host-qr_session';
const LOGIN = '__Host-qr_login';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration:5000 });
const now = () => Math.floor(Date.now()/1000);
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const opaque = value => typeof value==='string' && /^[A-Za-z0-9_-]{43}$/.test(value);
function getCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [key,...value]=part.trim().split('=');
    if (key===name) return value.join('=');
  }
  return null;
}
function cookie(name,value,ttl) { return `${name}=${value}; Path=/; Max-Age=${ttl}; Secure; HttpOnly; SameSite=Lax`; }
export const clearSession = () => cookie(SESSION,'',0);
export const clearLogin = () => cookie(LOGIN,'',0);
export function loginConfig(env) {
  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  const emails = String(env.ADMIN_EMAILS || '').split(',').map(e=>e.trim().toLowerCase()).filter(Boolean);
  if (!/^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) || !emails.length || emails.some(e=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) return null;
  return { clientId, emails };
}
export async function authenticate(request, env) {
  const config=loginConfig(env);
  if (!config) return {status:503,error:'Admin access is not configured.'};
  const session=getCookie(request,SESSION);
  if (!opaque(session)) return {status:401,error:'Sign in with Google.'};
  const db=await database(env);
  const row=await db.prepare('SELECT email FROM admin_sessions WHERE token_hash=? AND expires_at>?').bind(await digest(session),now()).first();
  if (!row || !config.emails.includes(row.email)) return {status:401,error:'Your sign-in expired or is not authorized.'};
  return {email:row.email};
}
export async function beginLogin(env) {
  const config=loginConfig(env);
  if (!config) return {status:503,error:'Admin access is not configured.'};
  const db=await database(env);
  const nonce=random();
  await db.prepare('INSERT INTO admin_login_challenges(nonce_hash,expires_at) VALUES(?,?)').bind(await digest(nonce),now()+TTL_LOGIN).run();
  return {clientId:config.clientId,nonce,cookie:cookie(LOGIN,nonce,TTL_LOGIN)};
}
async function verifyGoogle(token,clientId) {
  return jwtVerify(token,keys,{
    issuer:['https://accounts.google.com','accounts.google.com'],audience:clientId,algorithms:['RS256'],
    requiredClaims:['exp','iat','sub','nonce','email','email_verified'],clockTolerance:5,
  });
}
// The injected verifier is for unit tests; production always verifies Google's signed JWT.
export async function completeLogin(request,env,credential,verify=verifyGoogle) {
  const config=loginConfig(env);
  if (!config) return {status:503,error:'Admin access is not configured.'};
  const nonce=getCookie(request,LOGIN);
  if (!opaque(nonce) || typeof credential!=='string' || credential.length>8192 || !credential) return {status:401,error:'Sign-in expired. Reload and try again.'};
  const db=await database(env);
  const hash=await digest(nonce);
  const challenge=await db.prepare('SELECT nonce_hash FROM admin_login_challenges WHERE nonce_hash=? AND expires_at>?').bind(hash,now()).first();
  if (!challenge) return {status:401,error:'Sign-in expired. Reload and try again.'};
  let payload;
  try { ({payload}=await verify(credential,config.clientId)); } catch { return {status:401,error:'Google could not verify this sign-in.'}; }
  if (payload.nonce!==nonce || !payload.sub || (payload.azp && payload.azp!==config.clientId)) return {status:401,error:'Invalid sign-in challenge.'};
  const email=String(payload.email||'').trim().toLowerCase();
  if (payload.email_verified!==true || !config.emails.includes(email)) return {status:403,error:'This Google account is not authorized.'};
  // Atomically consume the QR-specific nonce. Even a copied Google JWT cannot be replayed.
  const consumed=await db.prepare('DELETE FROM admin_login_challenges WHERE nonce_hash=? AND expires_at>?').bind(hash,now()).run();
  if (!consumed.meta.changes) return {status:401,error:'Sign-in expired. Reload and try again.'};
  const session=random();
  const previous=getCookie(request,SESSION);
  if (opaque(previous)) await db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(await digest(previous)).run();
  await db.prepare('INSERT INTO admin_sessions(token_hash,email,expires_at) VALUES(?,?,?)').bind(await digest(session),email,now()+TTL_SESSION).run();
  return {email,cookie:cookie(SESSION,session,TTL_SESSION)};
}
export async function endSession(request,env) {
  const session=getCookie(request,SESSION);
  if (opaque(session)) {
    const db=await database(env);
    await db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(await digest(session)).run();
  }
}
export async function pruneAuth(db) {
  await db.prepare('DELETE FROM admin_login_challenges WHERE expires_at <= ?').bind(now()).run();
  await db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now()).run();
}
