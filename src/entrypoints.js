import { WorkerEntrypoint } from 'cloudflare:workers';
import { readTvLink, ensureTvLink } from './tv-links.js';
export { default } from './index.js';

// Only another Worker with this explicit service binding has RPC access.
// No public HTTP endpoint, admin session, or shared credential is needed.
export class OrganizerTvLinks extends WorkerEntrypoint {
  async read(display){return readTvLink(this.env,display)}
  async ensure(display){return ensureTvLink(this.env,display)}
}
