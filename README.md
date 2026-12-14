# نبّهني: تطبيق الويب

## الملفات
- `index.html` الترحيب · `login.html` الدخول بالإيميل · `documents.html` وثائقي والتجديد · `add.html` إضافة وثيقة · `settings.html` الإعدادات
- `js/app.js` الاتصال بـ Supabase والأدوات المشتركة · `style.css` الألوان والخط · `fonts/` خط ثمانية
- `sw.js` و `manifest.json` و `icons/` إشعارات الجوال وإضافة التطبيق للشاشة الرئيسية
- `supabase/functions/send-reminders/index.ts` دالة الإشعارات على الخادم (منشورة من قبل، وتشتغل كل يوم ٩ الصبح)
- `vercel.json` إعدادات النشر على Vercel · `scripts/build.mjs` يجهز مجلد `dist` ويكتب `config.js` من المتغيرات
- `.env.example` مثال للمتغيرات · `scripts/schema.sql` الجداول والصلاحيات (منفّذة من قبل)

## المتغيرات
SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY
- على Vercel: Settings > Environment Variables
- على جهازك: انسخ .env.example باسم .env وعبّه

## التجربة على جهازك
    node scripts/build.mjs
    python3 -m http.server 8000 --directory dist
ثم افتح http://localhost:8000


## إشعارات الجوال
- تشتغل بس من موقع https (بعد النشر)، ما تشتغل من ملف على جهازك.
- أندرويد: افتح الموقع في Chrome، ثم الإعدادات، ثم شغّل «إشعارات الجوال».
- آيفون (iOS 16.4 أو أحدث): Safari، ثم زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية». افتح نبّهني من الشاشة الرئيسية، وبعدها فعّل الإشعارات من الإعدادات.
- زر «أرسل إشعار تجربة» يرسل لك ملخص وثائقك الحين، عشان ما تنتظر الساعة ٩ وقت العرض.
