import crypto from "crypto";
import type { Firestore } from "firebase-admin/firestore";

/** Web Push (VAPID + aes128gcm, RFC 8291/8292) with Node's own crypto —
 *  no extra package. Keys are created once and kept in Firestore
 *  (secrets/vapid, readable only by the server). */

const b64u = (b: Buffer) => b.toString("base64url");
const unb64u = (s: string) => Buffer.from(s, "base64url");
const SUBJECT = "mailto:admin@flyrate.exchange";

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
interface Vapid {
  publicKey: string;
  privateKey: string;
}

export async function getVapid(db: Firestore): Promise<Vapid> {
  const ref = db.doc("secrets/vapid");
  const snap = await ref.get();
  const d = snap.data();
  if (d?.publicKey && d?.privateKey) return { publicKey: d.publicKey, privateKey: d.privateKey };
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const v = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
  await ref.set({ ...v, createdAt: new Date() });
  return v;
}

export function vapidJwt(audience: string, v: Vapid): string {
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
  const pub = unb64u(v.publicKey);
  const key = crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: v.privateKey },
    format: "jwk",
  });
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${b64u(sig)}`;
}

const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, len: number) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, len));

export function encryptPayload(sub: PushSub, payload: Buffer): Buffer {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const local = crypto.createECDH("prime256v1");
  local.generateKeys();
  const asPublic = local.getPublicKey();
  const shared = local.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);
  const ikm = hkdf(authSecret, shared, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

async function sendOne(sub: PushSub, data: object, v: Vapid): Promise<number> {
  const aud = new URL(sub.endpoint).origin;
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      TTL: "86400",
      Urgency: "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: `vapid t=${vapidJwt(aud, v)}, k=${v.publicKey}`,
    },
    body: new Uint8Array(encryptPayload(sub, Buffer.from(JSON.stringify(data)))),
    signal: AbortSignal.timeout(5000),
  });
  return res.status;
}

export const subId = (endpoint: string) => crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 40);

/** Sends to every saved admin device; drops devices that unsubscribed.
 *  Never throws — a failed notification must not break an order. */
export async function notifyAdmins(db: Firestore, msg: { title: string; body: string; url?: string; tag?: string }) {
  try {
    const [v, snap] = await Promise.all([getVapid(db), db.collection("pushSubs").get()]);
    await Promise.all(
      snap.docs.map(async (d) => {
        try {
          const status = await sendOne(d.data() as PushSub, msg, v);
          if (status === 404 || status === 410) await d.ref.delete();
        } catch {}
      })
    );
    return snap.size;
  } catch {
    return 0;
  }
}
