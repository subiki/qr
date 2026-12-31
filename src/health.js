export const ORIGIN = 'https://qr.subikistudios.com';
export function slugFor(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) return null;
  return value.toLowerCase();
}
export function parseAlias(url) {
  const raw = url.search.slice(1);
  if (!raw) return null;
  try { return slugFor(decodeURIComponent(raw)); } catch { return null; }
}
export function destinationFor(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    const h = url.hostname.toLowerCase().replace(/\.$/, '');
    // Permit only public-looking HTTP(S) hostnames, no credentials, private suffixes,
    // literal IPs, or a route back to this QR service.
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        url.port || !h.includes('.') || h.includes(':') || /^\d+(?:\.\d+){3}$/.test(h) ||
        /(?:^|\.)(?:localhost|local|internal|lan|home|arpa|test|invalid|onion)$/.test(h) ||
        h === new URL(ORIGIN).hostname) return null;
    return url.href;
  } catch { return null; }
}
export function publicLink(slug) { return `${ORIGIN}/?${slug}`; }

// Probe destinations without credentials, client data, cookies or body retention.
// Restrict every redirect hop, bound both total requests and elapsed time.
export async function probeDestination(destination, fetcher = fetch) {
  let current = destinationFor(destination);
  if (!current) return { health_status: 'error', http_status: null, health_detail: 'Unsupported destination' };
  const signal = AbortSignal.timeout(8000);
  try {
    for (let hop = 0; hop < 4; hop++) {
      let response = await fetcher(current, { method:'HEAD', redirect:'manual', signal });
      if ([405,501].includes(response.status)) {
        response.body?.cancel().catch(() => {});
        response = await fetcher(current, { method:'GET', redirect:'manual', signal, headers:{ Range:'bytes=0-0' } });
      }
      const status = response.status;
      const location = response.headers.get('location');
      response.body?.cancel().catch(() => {});
      if ([301,302,303,307,308].includes(status) && location) {
        const next = destinationFor(new URL(location, current).href);
        if (!next) return { health_status:'error', http_status:status, health_detail:'Redirect to unsupported destination' };
        current = next;
        continue;
      }
      if (status >= 200 && status < 300) return { health_status:'live', http_status:status, health_detail:'Destination responded' };
      if ([401,403].includes(status)) return { health_status:'restricted', http_status:status, health_detail:'Destination requires access or blocks automated checks' };
      return { health_status:'error', http_status:status, health_detail:'Unexpected response' };
    }
    return { health_status:'error', http_status:null, health_detail:'Too many redirects' };
  } catch { return { health_status:'error', http_status:null, health_detail:'Connection failed or timed out' }; }
}
