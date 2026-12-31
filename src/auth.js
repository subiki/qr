import { createRemoteJWKSet, jwtVerify } from 'jose';
const issuers = new Map();

export function accessConfig(env) {
  const team = String(env.ACCESS_TEAM_DOMAIN || '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  const aud = String(env.ACCESS_AUD || '').trim();
  const emails = String(env.ACCESS_ADMIN_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud || !emails.length) return null;
  return { issuer: `https://${team}`, aud, emails };
}

async function verifyToken(token, config) {
  if (!issuers.has(config.issuer)) {
    issuers.set(config.issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', config.issuer), { timeoutDuration: 5000 }));
  }
  return jwtVerify(token, issuers.get(config.issuer), {
    issuer: config.issuer, audience: config.aud, algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'email'], clockTolerance: 5,
  });
}

// The verifier is injectable for tests only; production uses the signed Access JWT.
export async function authenticate(request, env, verify = verifyToken) {
  const config = accessConfig(env);
  if (!config) return { status: 503, error: 'Admin access is not configured.' };
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion) return { status: 401, error: 'Sign in through Cloudflare Access.' };
  try {
    const { payload } = await verify(assertion, config);
    const email = String(payload.email || '').trim().toLowerCase();
    if (!config.emails.includes(email)) return { status: 403, error: 'This account is not authorized.' };
    return { email };
  } catch {
    return { status: 401, error: 'Your sign-in is invalid or expired.' };
  }
}
