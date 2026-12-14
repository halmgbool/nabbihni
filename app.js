// نبّهني: الاتصال بـ Supabase وأدوات مشتركة بين الصفحات
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const cfg = window.NABBIHNI_CONFIG;
if (!cfg) throw new Error('config.js ناقص: شغّل node scripts/env-to-config.mjs');

export const supabase = createClient(cfg.supabaseUrl, cfg.supabaseKey);

// ---------- الدخول ----------
export async function requireUser() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { location.replace('index.html'); return null; }
  return session.user;
}

export async function redirectIfSignedIn() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) location.replace('documents.html');
}

// ---------- التواريخ ----------
const DAY = 86400000;

function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }

export function todayISO() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

export function daysLeft(iso) {
  return Math.round((parseISO(iso) - parseISO(todayISO())) / DAY);
}

export function formatDate(iso, calendar) {
  const ca = calendar === 'hijri' ? 'islamic-umalqura' : 'gregory';
  return new Intl.DateTimeFormat(`ar-SA-u-ca-${ca}-nu-arab`, { day: 'numeric', month: 'long', year: 'numeric' })
    .format(parseISO(iso));
}

export const toArabic = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

// التاريخ الهجري (أم القرى) لتاريخ ميلادي
export function hijriParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
    timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric'
  }).formatToParts(new Date(Date.UTC(y, m - 1, d)));
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

// التاريخ الميلادي لتاريخ هجري. يرجع null إذا اليوم ما هو موجود في الشهر
export function hijriToISO(hy, hm, hd) {
  const epoch = Date.UTC(622, 6, 19);
  const estimate = epoch + ((hy - 1) * 354.367 + (hm - 1) * 29.53 + (hd - 1)) * DAY;
  for (let off = -45; off <= 45; off++) {
    const dt = new Date(estimate + off * DAY);
    const iso = dt.toISOString().slice(0, 10);
    const h = hijriParts(iso);
    if (h.y === hy && h.m === hm && h.d === hd) return iso;
  }
  return null;
}

// ---------- حالة الوثيقة (اللون يتحسب، ما ينحفظ) ----------
function leftText(n) {
  if (n === 0) return 'تنتهي اليوم';
  if (n === 1) return 'باقي يوم';
  if (n === 2) return 'باقي يومين';
  return `باقي ${toArabic(n)} ${n <= 10 ? 'أيام' : 'يوم'}`;
}

export function statusOf(days) {
  if (days < 0)   return { key: 'expired', left: 'انتهت', edge: '#7A1F2B', tint: '#F3E3E5', ink: '#7A1F2B', renew: true };
  if (days <= 7)  return { key: 'urgent',  left: leftText(days), edge: '#E0344B', tint: '#FBE4E7', ink: '#B01F35', renew: true };
  if (days <= 14) return { key: 'soon',    left: leftText(days), edge: '#F07A4A', tint: '#FDEBE3', ink: '#A8461F', renew: true };
  if (days <= 30) return { key: 'soon',    left: leftText(days), edge: '#3B82C4', tint: '#E3EEF8', ink: '#24609E', renew: true };
  return { key: 'valid', left: 'سارية', edge: '#E3E6EA', tint: '#DFF3F0', ink: '#0B6E61', renew: false };
}

// ---------- أدوات صغيرة ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function arabicError(err) {
  const msg = err?.message || String(err);
  if (/Invalid login credentials/i.test(msg)) return 'الإيميل أو كلمة المرور غلط.';
  if (/already registered/i.test(msg)) return 'هذا الإيميل مسجّل من قبل. سجّل دخول بداله.';
  if (/Email not confirmed/i.test(msg)) return 'لازم تأكد إيميلك أول، من الرابط اللي وصلك.';
  if (/Password should be/i.test(msg)) return 'كلمة المرور قصيرة.';
  if (/rate limit/i.test(msg)) return 'محاولات كثيرة. انتظر دقيقة وجرّب مرة ثانية.';
  if (/Registration failed|push service|AbortError/i.test(msg)) return 'المتصفح ما قدر يسجّل الإشعارات. تأكد إنها مسموحة للموقع، وإنك فاتحه من رابط https (مو من ملف على جهازك).';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'ما فيه اتصال بالإنترنت. تأكد من الشبكة وجرّب مرة ثانية.';
  return 'صار خطأ: ' + msg;
}

// رفع صورة الوثيقة لمجلد المستخدم. يرجع المسار
export async function uploadImage(userId, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('doc-images').upload(path, file, { contentType: file.type });
  if (error) throw error;
  return path;
}

// ---------- منتقي التاريخ (هجري / ميلادي) ----------
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];

export function mountDatePicker(el, { calendar = 'hijri', iso = null } = {}) {
  const thisHijriYear = hijriParts(todayISO()).y;
  const years = Array.from({ length: 14 }, (_, i) => thisHijriYear - 3 + i);
  el.innerHTML = `
    <div class="seg" role="group" aria-label="نوع التقويم">
      <button type="button" data-cal="hijri">هجري</button>
      <button type="button" data-cal="gregorian">ميلادي</button>
    </div>
    <input class="f" type="date" data-greg aria-label="تاريخ الانتهاء الميلادي">
    <div data-hijri style="display: grid; grid-template-columns: 1fr 1.6fr 1.2fr; gap: 8px">
      <select class="f" data-hd aria-label="اليوم">${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}">${toArabic(i + 1)}</option>`).join('')}</select>
      <select class="f" data-hm aria-label="الشهر">${HIJRI_MONTHS.map((n, i) => `<option value="${i + 1}">${n}</option>`).join('')}</select>
      <select class="f" data-hy aria-label="السنة">${years.map((y) => `<option value="${y}">${toArabic(y)}</option>`).join('')}</select>
    </div>`;
  const greg = el.querySelector('[data-greg]');
  const hijri = el.querySelector('[data-hijri]');
  const [hd, hm, hy] = ['[data-hd]', '[data-hm]', '[data-hy]'].map((s) => el.querySelector(s));
  let cal = calendar;

  const setHijriFrom = (isoDate) => { const h = hijriParts(isoDate); hd.value = h.d; hm.value = h.m; hy.value = h.y; };
  const start = iso || todayISO();
  greg.value = start;
  setHijriFrom(start);

  function show() {
    el.querySelectorAll('[data-cal]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cal === cal)));
    greg.hidden = cal !== 'gregorian';
    hijri.hidden = cal !== 'hijri';
  }
  el.querySelectorAll('[data-cal]').forEach((b) => b.addEventListener('click', () => {
    const current = api.value();
    cal = b.dataset.cal;
    if (current) { greg.value = current; setHijriFrom(current); }
    show();
  }));
  show();

  const api = {
    get calendar() { return cal; },
    value() {
      if (cal === 'gregorian') return greg.value || null;
      return hijriToISO(Number(hy.value), Number(hm.value), Number(hd.value));
    }
  };
  return api;
}

// صوت تنبيه قصير (للوثائق العاجلة). المتصفح أحياناً يمنعه قبل أول ضغطة
export function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.18);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* بدون صوت */ }
}

// ---------- إشعارات الجوال ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function b64ToBytes(b64) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export async function currentPushSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

// يطلب الإذن ويسجّل الجهاز. يرجع رسالة خطأ بالعربي أو null إذا نجح
export async function enablePush(userId) {
  if (!pushSupported()) return isIOS() && !isStandalone()
    ? 'في الآيفون: أضف التطبيق للشاشة الرئيسية أول (زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية»)، وافتحه من هناك.'
    : 'متصفحك ما يدعم الإشعارات. جرّب Chrome أو Safari الحديث.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'الإشعارات مقفلة. فعّلها من إعدادات المتصفح لهذا الموقع.';
  const { data: key, error: keyErr } = await supabase.rpc('get_vapid_public_key');
  if (keyErr || !key) return 'الخادم ما جهز للإشعارات. جرّب بعد شوي.';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  const { error } = await supabase.rpc('register_push_device', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) return arabicError(error);
  await supabase.from('settings').upsert({ user_id: userId, push_alerts: true });
  return null;
}

export async function disablePush(userId) {
  const sub = await currentPushSubscription();
  if (sub) {
    await supabase.from('push_devices').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  await supabase.from('settings').upsert({ user_id: userId, push_alerts: false });
}

// يطلب من الخادم يرسل إشعار تجربة لأجهزة المستخدم
export async function sendTestPush() {
  const { data, error } = await supabase.functions.invoke('send-reminders', { body: { mode: 'test' } });
  if (error) throw error;
  return data;
}
