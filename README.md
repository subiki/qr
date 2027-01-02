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

## QR design studio

Use **Design** on any existing admin card to customize its sticker without changing the permanent URL. Choose a classic, rounded, dotted, or experimental diamond data-module shape; pick a high-contrast palette; add a small uploaded logo; or choose a frame, circular badge, ticket, photo card, or photo poster with optional captions. Photos are uploaded by the administrator and remain outside an opaque QR panel; the editor does not synthesize photographs from QR data modules. Download the styled SVG or 1200/2400 px PNG. The plain QR export remains available. The preview checks the exact permanent URL at 300 and 600 pixels using a locally bundled jsQR decoder; saving or styled export is blocked on a failed digital check.

Designs are stored in the additive `qr_designs` table; the Worker initializes the table automatically. Existing redirect records and destinations are unchanged. The studio and design API are private. Uploaded artwork is normalized in the browser to bounded PNG/JPEG and embedded into the SVG; no image-hosting account or external CDN is required.

### Scan reliability and physical stickers

- The [DENSO WAVE QR specification overview](https://www.qrcode.com/en/about/standards.html) describes recovery levels L/M/Q/H (~7/15/25/30% of codewords). This is **not** a safe percentage of the graphic to obscure. The renderer uses M for standard symbols, at least Q for decorative modules, H for logos/diamonds, and does not cover reserved function modules with art. Higher ECC can increase matrix density and reduce physical module size at the same print width.
- Preserve the [four-module quiet zone](https://www.qrcode.com/en/howto/code.html) on all sides. Finder, timing, alignment, format and other reserved patterns stay square and intact. Stickers keep an opaque QR panel, including on photographs. Avoid inverted or low-contrast symbols, gradients within modules, reflective finishes, and busy backgrounds within the quiet zone.
- [DENSO WAVE's module-size guidance](https://www.qrcode.com/en/howto/cell.html) recommends four or more printer dots per module and larger modules when possible. The editor estimates physical module size from the **entire artwork width**, not just QR panel width, and recommends at least 0.5 mm/module as a conservative application starting point, not a universal QR standard. Its 7:1 color contrast check is also an application safeguard, not an ISO verification score.
- GS1's [2D barcode guidance](https://www.gs1.org/standards/2d-barcodes) emphasizes proper quiet zones, strong reflectance contrast, consistent modules, and verification of modified symbols. This consumer redirect tool is not a certified retail barcode verifier; digital decoding cannot establish ISO/IEC 15415 print quality.
- Before ordering a batch of stickers, print a proof at final size, test actual iOS and Android cameras in expected light, distance and angles, and retest after applying to the intended surface. Use matte material as the default. Limit artwork inside the matrix; the current small, guarded logo is the only intentional data-module overlay. True photo-integrated/halftone QR designs require a separate experimental optimization and validation workflow.

Automated tests rasterize real SVG artwork, including artwork uploads and long identifiers, and verify the exact URL using jsQR, with an independent ZXing check of all nine styles for a short alias, plus mild blur and JPEG compression on representative layouts. In exploratory ZXing checks of a 64-character alias at two widths, four of 18 cases failed (including a plain symbol); keep sticker aliases short and proof them on actual cameras. These tests complement, rather than replace, physical proofs.

## Tournament TV short links

The named `OrganizerTvLinks` Worker RPC entrypoint accepts only a 43-character opaque display ID from a same-account service binding. It can read or allocate a permanent `?tv123456`-style identifier. It cannot change an arbitrary redirect or access admin accounts. The destination is derived exclusively as `https://organize.subikistudios.com/screen/<display>`; no supplied destination is accepted. An additive owner mapping and the normal QR record are created atomically, with collisions retried; existing QR codes, scan counts, designs and login remain intact. Managed link destinations cannot be changed in the QR admin (disable/reactivate/design are still available). A normal public QR GET continues to redirect and count scans; unknown links still return 404. The short alias is intentionally public, not an authentication mechanism.

Deploy QR first, then configure the organizer Worker service binding to service `qr`, entrypoint `OrganizerTvLinks`. No shared secret, new OAuth credential, or database binding is required. Rotating a TV's display token invalidates both old direct and short links at the organizer; a fresh alias must be allocated for the new token. Unpublishing keeps the same alias pointing at an empty display. Alias strings never get reused.
