// Makes a VAPID key pair for Web Push (RFC 8292), on this computer, with WebCrypto (Node 20+).
//   node scripts/generate-vapid-keys.mjs
// Prints the two values to give `wrangler secret put` (see docs/cloudflare-setup.md, Part 3).
// The private key is a secret: never commit it, paste it in chat or save it in the repo.
// Changing the keys later turns notifications off on every device until each turns them on again.
import { webcrypto } from 'node:crypto';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

const { publicKey, privateKey } = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const raw = new Uint8Array(await webcrypto.subtle.exportKey('raw', publicKey)); // 0x04 || x || y, 65 bytes
const { d } = await webcrypto.subtle.exportKey('jwk', privateKey); // the 32-byte private scalar, base64url

if (raw.length !== 65 || raw[0] !== 4 || Buffer.from(d, 'base64url').length !== 32) throw new Error('unexpected key shape');

console.log(`VAPID_PUBLIC_KEY=${b64url(raw)}`);
console.log(`VAPID_PRIVATE_KEY=${d}`);
console.log('');
console.log('Set each with `npx wrangler secret put <NAME>` and paste the value at the prompt.');
console.log('Keep the private key out of the repo, chat and screenshots.');
