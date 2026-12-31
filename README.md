# Subiki QR

A Cloudflare Worker for permanent, private-managed QR redirects at `https://qr.subikistudios.com/?identifier`.

## Deployment

- Cloudflare Worker: `qr`, connected to `subiki/qr`, production branch `main`, repository root `/`.
- Build command: `npm run check && npm test` (optional). Deploy command: `npx wrangler deploy`.
- Wrangler automatically provisions D1 for binding `DB` on the first successful production deploy; the Worker initializes its table if missing. **After that deployment**, copy its D1 database ID from the Cloudflare dashboard into `wrangler.jsonc` (`database_id` and `database_name`) and commit that configuration before a future deployment to keep the persistent database pinned. Do not create a new database for subsequent deployments. The migrations directory documents the initial schema; future changes should use migrations.
- The custom domain is explicitly declared, and workers.dev / preview URLs are disabled. If your Worker build API token lacks permission to provision D1, adjust its authorized permissions or provision D1 in the dashboard and pin its existing ID in the config.

## Private administration

1. In Cloudflare Zero Trust → Access controls → Applications, create a self-hosted application for `qr.subikistudios.com/admin` and `qr.subikistudios.com/admin/*` (include both the exact path and wildcard) and permit **only** your authorized Google account(s). Do not protect the root `/`, as stickers must redirect without login.
2. Under your Worker `qr` → Settings → Variables and Secrets, add runtime variables:
   - `ACCESS_TEAM_DOMAIN`: your Zero Trust team domain, e.g. `your-team.cloudflareaccess.com`.
   - `ACCESS_AUD`: application's Audience (AUD) tag (Access application Additional settings).
   - `ACCESS_ADMIN_EMAILS`: comma-separated list of authorized account emails. All three are required. Do not put private identities in this public repository.
3. Open `https://qr.subikistudios.com/admin`. Access handles sign-in; the app also validates the signed JWT (issuer, audience, lifetime, RS256 signature, allowed email) for every admin page/API/image. There are no public list/read/write APIs. Missing configuration fails closed.

## Usage

Create a permanent identifier (letters, digits, hyphens or underscores, 1–64 characters, normalized lowercase) and a public HTTP(S) destination. `?dogs` is the literal short query form, not `?id=dogs`. No `=` is required. Copy the link or download the 1200 px PNG / scalable SVG. The QR image encodes the permanent link, never the destination. The admin card provides both clickable links and image. Edit the destination, disable or reactivate; identifier reuse/deletion is deliberately not supported. Unknown and disabled links return the same generic 404. Redirects are 302 with no-store, so changing destinations takes effect immediately.

Scan count is the number of GET redirects, including direct link visits and repeat scans; no IP address or user-agent is stored. HEAD redirects do not increment the count. Clicking a destination check issues a bounded unauthenticated HEAD request (GET fallback); no cookies or client headers are forwarded. A restriction or timeout may be a false negative, so open the destination manually when uncertain. Five stale active codes are checked hourly, targeting a 24-hour cadence for up to 120 codes (catch-up may take longer). Check results and timestamps are saved. No health checks are performed for unknown links. Public-looking hostnames without user credentials, IP literals, private suffixes or custom ports are required; this also prevents internal-network probing and redirect loops back to this service.

## Local development and verification

`npm ci` then `npm test` and `npx wrangler deploy --dry-run`. Tests simulate D1 via SQLite and verify auth behavior, root privacy, permanent links, redirect updates, scan semantics, QR export, status checks, input validation and CSRF. Local admin intentionally requires actual authenticated Access assertions; tests inject the verifier without adding a production bypass.
