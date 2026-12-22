/** Известия на телефона (Web Push) без зависимости: VAPID (RFC 8292) и шифроване aes128gcm (RFC 8291). */
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from 'node:crypto';

const url64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const raw = (s: string) => Buffer.from(s, 'base64url');

export interface Keys {
	pub: string;
	priv: string;
}
export function newKeys(): Keys {
	const e = createECDH('prime256v1');
	return { pub: url64(e.generateKeys()), priv: url64(e.getPrivateKey()) };
}

export interface Subscription {
	endpoint: string;
	p256dh: string;
	auth: string;
}
/** Само услугите на браузърите: адресът идва от клиента, а сървърът не бива да праща заявки където му кажат. */
const SERVICES = /^https:\/\/([\w-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
export const isSubscription = (v: unknown): v is Subscription => {
	const s = v as Subscription | null;
	return !!s && typeof s.endpoint === 'string' && s.endpoint.length < 1000 && SERVICES.test(s.endpoint) && typeof s.p256dh === 'string' && raw(s.p256dh).length === 65 && typeof s.auth === 'string' && raw(s.auth).length === 16;
};

const hkdf = (salt: Buffer, key: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', key, salt, info, n));

export function encrypt(text: string, to: Pick<Subscription, 'p256dh' | 'auth'>, salt = randomBytes(16), me: ECDH = createECDH('prime256v1')): Buffer {
	const mine = hasKeys(me) ? me.getPublicKey() : me.generateKeys();
	const theirs = raw(to.p256dh);
	const secret = hkdf(raw(to.auth), me.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
	const cipher = createCipheriv('aes-128-gcm', hkdf(salt, secret, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, secret, 'Content-Encoding: nonce\0', 12));
	const size = Buffer.alloc(4);
	size.writeUInt32BE(4096);
	return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, cipher.update(text, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}
function hasKeys(e: ECDH): boolean {
	try {
		e.getPrivateKey();
		return true;
	} catch {
		return false;
	}
}

export function vapid(keys: Keys, endpoint: string, subject: string, now = Date.now()): string {
	const pub = raw(keys.pub);
	const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: url64(pub.subarray(1, 33)), y: url64(pub.subarray(33)), d: keys.priv } });
	const data = `${url64('{"typ":"JWT","alg":"ES256"}')}.${url64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }))}`;
	return `vapid t=${data}.${url64(sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.pub}`;
}

/** true — прието; false — телефонът вече не приема известия и абонаментът се маха. */
export async function sendPush(keys: Keys, to: Subscription, message: { title: string; body: string; url: string; tag: string }, subject: string, urgent = false): Promise<boolean> {
	const r = await fetch(to.endpoint, {
		method: 'POST',
		headers: { Authorization: vapid(keys, to.endpoint, subject), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(3 * 86400), Urgency: urgent ? 'high' : 'normal' },
		body: new Uint8Array(encrypt(JSON.stringify(message), to)),
		redirect: 'error',
		signal: AbortSignal.timeout(15_000)
	});
	if (r.status === 404 || r.status === 410) return false;
	if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
	return true;
}
