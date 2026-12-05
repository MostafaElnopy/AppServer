QR NQAL - نقل وجرد (إصدار 6)
================================

الملفات اللي محتاجها (3 خطوات بالترتيب):

1) apps_script/apps_script.gs   <-- السيرفر (الدخول والمستخدمين)
   - افتح ملف الجداول > Extensions > Apps Script
   - امسح الكود القديم والصق محتوى apps_script.gs كله
   - شغّل الدالة setup() مرة واحدة وسمح بالصلاحيات
   - Deploy > Manage deployments > (قلم التعديل) > Version: New version > Deploy
     (الرابط بيفضل زي ما هو، ومتحط جوه التطبيق بالفعل)
   - الورقتين المطلوبين في الشيت:
       licenses: code | company | phone | email | max_devices | expires | active | devices
       users:    code | username | password | name | role | active   (بيتملوا من التطبيق)

2) github/   <-- ارفع الـ 5 ملفات دول كلهم على جيت هاب (نفس الريبو القديم)
   - index.html   (هو نفس app.html)
   - sw.js
   - manifest.json
   - icon-192.png
   - icon-512.png
   بعد الرفع افتح الرابط وزوّد في آخره  ?v=6  أول مرة (عشان كروم يسيب النسخة القديمة).

3) أول دخول: اختار "دخول مدير" > اكتب كود الشركة (مثال JN-TEST-123) > اعمل حساب المدير.
   بعدها المدير يضيف الموظفين من زر "إدارة المستخدمين".

اختياري (لو بتشغّل على Termux): termux_optional/ فيه app_server.py و app.html
   python app_server.py local   ثم افتح  http://localhost:8000
   (الدخول محتاج نت لأنه بيكلم Apps Script)

ملاحظات سريعة:
- لو المدير نسي كلمة السر: امسح خانة password بتاعته في ورقة users واكتب كلمة جديدة عادية.
- اسم المستخدم لازم يكون فريد على كل الشركات، 3 حروف على الأقل ومعاه حرف إنجليزي.
