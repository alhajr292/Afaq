# نشر مجلة آفاق على afaq.utas.edu.om

## المتطلبات

| البند | المطلوب |
|---|---|
| الخادم | Linux (‏Ubuntu 24.04 أو ما يماثله)، معالجان، ذاكرة 2 ج.ب، قرص 40 ج.ب |
| البرامج | Docker Engine مع Compose |
| النطاق | سجل `A` للاسم `afaq` في نطاق `utas.edu.om` يشير إلى عنوان الخادم |
| المنافذ الواردة | 80 و443 من الإنترنت (المنفذ 80 يلزم لإصدار الشهادة تلقائيًا) |
| الاتصال الصادر | عند البناء: Docker Hub وregistry.npmjs.org. وللشهادة: خوادم Let's Encrypt |

## التشغيل

```bash
git clone --branch claude/brave-tesla-7jaj4a https://github.com/alhajr292/Afaq.git afaq
cd afaq
cp .env.example .env
nano .env              # اكتب ADMIN_PASSWORD
chmod 600 .env
docker compose up -d --build
docker compose ps      # يجب أن تظهر خدمة site بحالة healthy
```

تصدر شهادة HTTPS تلقائيًا بعد أن يشير النطاق إلى الخادم. للتجربة قبل ذلك اضبط `SITE_ADDRESS=localhost` في `.env`.

**إذا كان للجامعة خادم nginx وشهادة خاصة:** شغّل الموقع وحده على المنفذ 3000، واستخدم `deploy/nginx.conf` بعد تعديل مساري الشهادة:

```bash
docker build -t afaq .
docker run -d --name afaq --init --restart unless-stopped -p 127.0.0.1:3000:3000 \
  --env-file .env -e TRUST_PROXY=1 -v afaq-data:/data -v afaq-backups:/backups afaq
```

في هذه الحالة أضف النسخ اليومي إلى crontab: `0 2 * * * docker exec afaq node scripts/backup.js`

## بعد التشغيل

1. افتح `https://afaq.utas.edu.om/healthz`؛ الاستجابة السليمة `{"ok":true}`.
2. ادخل من «الإدارة» بكلمة المرور، وأرسل مساهمة تجريبية وتأكد من وصولها، ثم احذفها.
3. اربط `/healthz` بنظام المراقبة في الجامعة.

## التحديث

```bash
git pull
docker compose up -d --build
```

البيانات محفوظة في وحدة تخزين مستقلة ولا تتأثر بالتحديث. الأعداد تُدار من اللوحة بعد أول تشغيل؛ وتعديل `data/issues.json` لا يغيّر موقعًا يعمل.

## النسخ الاحتياطي

تُؤخذ نسخة يومية تلقائيًا ويُحفظ آخر 14 نسخة. النسخ على الخادم نفسه، لذلك **يلزم نقلها إلى خادم آخر بانتظام**، وفيها بيانات القراء الشخصية:

```bash
docker compose cp backup:/backups ./afaq-backups
```

الاستعادة (تستبدل البيانات الحالية بنسخة سابقة):

```bash
docker compose stop site backup
docker compose run --rm --no-deps site sh -c 'rm -rf /data/afaq.db* /data/contributions /data/issues && tar -xzf /backups/اسم-النسخة.tar.gz -C /data'
docker compose up -d
```

## كلمة مرور الإدارة

كلمة مرور واحدة لفريق التحرير. لتغييرها عدّل `.env` ثم نفّذ `docker compose up -d`؛ وتنتهي بذلك الجلسات المفتوحة. وبعد 10 محاولات خاطئة يُوقف الدخول من العنوان نفسه ربع ساعة.
