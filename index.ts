// نبّهني: إرسال إشعارات الجوال
// - يومياً (من الجدولة، بالهيدر x-cron-secret): يرسل لكل مستخدم عنده وثائق وصلت مرحلة جديدة (٣٠ / ١٤ / ٧ / انتهت)
// - تجربة (من زر «أرسل إشعار تجربة»، بتوكن المستخدم): يرسل للمستخدم نفسه ملخص وثائقه الحين
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildPushHTTPRequest } from 'npm:@pushforge/builder@2.0.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const secretKeys = Deno.env.get('SUPABASE_SECRET_KEYS');
const SERVICE_KEY = secretKeys ? JSON.parse(secretKeys).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE_KEY, { auth: { persistSession: false } });

const ar = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
const b64url = (a: Uint8Array) => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// اليوم بتوقيت الرياض
function todayRiyadh() { return new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10); }
function daysBetween(from: string, to: string) { return Math.round((Date.parse(to) - Date.parse(from)) / 86400_000); }

function stageOf(days: number): string | null {
  if (days < 0) return 'expired';
  if (days <= 7) return '7';
  if (days <= 14) return '14';
  if (days <= 30) return '30';
  return null;
}
function leftText(days: number) {
  if (days < 0) return 'انتهت';
  if (days === 0) return 'تنتهي اليوم';
  if (days === 1) return 'باقي يوم';
  if (days === 2) return 'باقي يومين';
  return `باقي ${ar(days)} ${days <= 10 ? 'أيام' : 'يوم'}`;
}

type Doc = { id: string; user_id: string; doc_type: string; owner_name: string; expiry_date: string; days: number; stage: string };

function buildMessage(docs: Doc[]) {
  docs.sort((a, b) => a.days - b.days);
  const line = (d: Doc) => `${d.doc_type} · ${d.owner_name}: ${leftText(d.days)}`;
  const title = docs.length === 1
    ? (docs[0].days < 0 ? 'وثيقة انتهت وتحتاج تجديد' : 'وثيقة قربت تنتهي')
    : `${ar(docs.length)} وثائق تحتاج انتباهك`;
  const body = docs.slice(0, 4).map(line).join('\n') + (docs.length > 4 ? `\nو${ar(docs.length - 4)} غيرها` : '');
  const urgent = docs.some((d) => d.days <= 7);
  return { title, body, urgent };
}

// المفاتيح: تنولد مرة وحدة على الخادم وتنحفظ في قاعدة البيانات
async function getConfig() {
  const { data, error } = await admin.rpc('get_push_config');
  if (error) throw error;
  let cfg = data[0];
  if (!cfg.vapid_public) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const { error: e2 } = await admin.rpc('init_push_keys', {
      pub: b64url(raw), priv: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }
    });
    if (e2) throw e2;
    cfg = (await admin.rpc('get_push_config')).data[0];
  }
  return cfg as { vapid_public: string; vapid_private_jwk: JsonWebKey; cron_secret: string };
}

// يرسل لكل أجهزة المستخدم. يرجع عدد الأجهزة اللي وصلها
async function sendToUser(userId: string, msg: { title: string; body: string; urgent: boolean }, privateJWK: JsonWebKey) {
  const { data: devices } = await admin.from('push_devices').select('id, endpoint, p256dh, auth_key').eq('user_id', userId);
  let delivered = 0;
  for (const d of devices ?? []) {
    try {
      const { endpoint, headers, body } = await buildPushHTTPRequest({
        privateJWK,
        subscription: { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth_key } },
        message: {
          payload: { title: msg.title, body: msg.body, url: 'documents.html' },
          adminContact: 'mailto:noreply@nabbihni.app',
          options: { ttl: 86400, urgency: msg.urgent ? 'high' : 'normal', topic: 'nabbihni' }
        }
      });
      const res = await fetch(endpoint, { method: 'POST', headers, body });
      if (res.status === 404 || res.status === 410) {
        await admin.from('push_devices').delete().eq('id', d.id); // الجهاز ألغى الاشتراك
      } else if (res.ok) {
        delivered++;
      } else {
        console.error('push failed', res.status, await res.text());
      }
    } catch (e) {
      console.error('push error', e);
    }
  }
  return { devices: devices?.length ?? 0, delivered };
}

async function dueDocs(today: string, userId?: string) {
  const limit = new Date(Date.parse(today) + 30 * 86400_000).toISOString().slice(0, 10);
  let q = admin.from('documents').select('id, user_id, doc_type, owner_name, expiry_date').lte('expiry_date', limit);
  if (userId) q = q.eq('user_id', userId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((d) => {
    const days = daysBetween(today, d.expiry_date);
    return { ...d, days, stage: stageOf(days)! } as Doc;
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cfg = await getConfig();
    const today = todayRiyadh();

    // ---- تشغيل يومي من الجدولة ----
    if (req.headers.get('x-cron-secret') === cfg.cron_secret) {
      const docs = await dueDocs(today);
      const ids = docs.map((d) => d.id);
      const { data: sent } = ids.length
        ? await admin.from('alerts_sent').select('document_id, stage, expiry_date').in('document_id', ids)
        : { data: [] };
      const done = new Set((sent ?? []).map((s) => `${s.document_id}|${s.stage}|${s.expiry_date}`));
      const fresh = docs.filter((d) => !done.has(`${d.id}|${d.stage}|${d.expiry_date}`));

      const byUser = new Map<string, Doc[]>();
      for (const d of fresh) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);

      let users = 0, delivered = 0;
      for (const [userId, list] of byUser) {
        const r = await sendToUser(userId, buildMessage(list), cfg.vapid_private_jwk);
        if (r.delivered > 0) {
          users++; delivered += r.delivered;
          await admin.from('alerts_sent').upsert(
            list.map((d) => ({ document_id: d.id, stage: d.stage, expiry_date: d.expiry_date })),
            { onConflict: 'document_id,stage,expiry_date', ignoreDuplicates: true }
          );
        }
      }
      return json({ mode: 'daily', today, due: fresh.length, users, delivered });
    }

    // ---- إشعار تجربة للمستخدم نفسه ----
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: 'unauthorized' }, 401);

    const docs = await dueDocs(today, user.id);
    const msg = docs.length
      ? buildMessage(docs)
      : { title: 'نبّهني شغال', body: 'ما عندك وثائق تحتاج تجديد خلال ٣٠ يوم.', urgent: false };
    const r = await sendToUser(user.id, msg, cfg.vapid_private_jwk);
    return json({ mode: 'test', ...r });
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
