# Subiki QR

A Cloudflare Worker for permanent, private-managed QR redirects at `https://qr.subikistudios.com/?identifier`.

## Deployment

- Cloudflare Worker: `qr`, connected to `subiki/qr`, production branch `main`, repository root `/`.
- Build command: `npm run check && npm test` (optional). Deploy command: `npx wrangler deploy`.
- The production D1 database `qr-db` is already provisioned and pinned in `wrangler.jsonc`; keep this binding intact. The Worker initializes new schema objects if missing. Do not create a new database for future deployments.
- The custom domain is declared, and workers.dev / preview URLs are disabled.

## Private administration: Google sign-in

1. The Rackmap web OAuth client ID is set in `wrangler.jsonc`. In its Google Cloud Console settings, authorize `https://qr.subikistudios.com` as a JavaScript origin. The app uses Google Identity Services **Sign in with Google** (ID tokens only); no OAuth client secret, API access, refresh token, or redirect-based code exchange is needed. The previously registered callback URL is harmless but not needed for this popup flow.
2. Under Worker `qr` → Settings → Variables and Secrets, create a runtime variable `ADMIN_EMAILS` containing a comma-separated allowlist of exact authorized account emails. Do not commit private identities in this public repository. `keep_vars` retains dashboard variables on deployment. Missing allowlist or client ID causes admin to fail closed.
3. If the Google OAuth consent screen is in testing mode, make sure the authorized email is a permitted test user. Open `https://qr.subikistudios.com/admin` and choose **Sign in with Google**.
4. Login validates Google's RS256 ID-token signature, issuer, audience, lifetime, verified email, exact admin allowlist and QR-specific single-use nonce. The authenticating browser receives an eight-hour, opaque HTTP-only Secure SameSite=Lax cookie; only its hash is stored in D1. Sign out revokes the session. Expired challenges/sessions are removed hourly. No Google access tokens or ID tokens are stored.
5. Do not enable a separate Zero Trust Access application for the QR domain; the login UI and public links need no Cloudflare Access subscription.

## Usage

Create a permanent identifier (letters, digits, hyphens or underscores, 1–64 characters, normalized lowercase) and a public HTTP(S) destination. `?dogs` is the literal short query form, not `?id=dogs`. No `=` is required. Copy the link or download the 1200 px PNG / scalable SVG. The QR image encodes the permanent link, never the destination. The admin card provides both clickable links and image. Edit the destination, disable or reactivate; identifier reuse/deletion is deliberately not supported. Unknown and disabled links return the same generic 404. Redirects are 302 with no-store, so changing destinations takes effect immediately.

Scan count is the number of GET redirects, including direct link visits and repeat scans; no IP address or user-agent is stored. HEAD redirects do not increment the count. Clicking a destination check issues a bounded unauthenticated HEAD request (GET fallback); no cookies or client headers are forwarded. A restriction or timeout may be a false negative, so open the destination manually when uncertain. Five stale active codes are checked hourly, targeting a 24-hour cadence for up to 120 codes (catch-up may take longer). Check results and timestamps are saved. No health checks are performed for unknown links. Public-looking hostnames without user credentials, IP literals, private suffixes or custom ports are required; this also prevents internal-network probing and redirect loops back to this service.

## Local development and verification

`npm ci` then `npm test` and `npx wrangler deploy --dry-run`. Tests simulate D1 via SQLite and verify auth behavior, root privacy, permanent links, redirect updates, scan semantics, QR export, status checks, input validation and CSRF. Local admin intentionally requires a valid Google-backed session; tests inject a verifier and use signed test JWTs without adding a production bypass.
