تشغيل متجر الهاشمي مع Firebase
================================

الموقع يستخدم Firebase Realtime Database لاستقبال الطلبات ورسائل التواصل وتحديث بيانات المتجر لحظيًا. إعدادات المشروع موجودة في assets/js/firebase-config.js ومربوطة بالمشروع elhashimi-40b8c.

حالة المشروع الحالي
-------------------

تم العثور على مشروع Firebase والاتصال به يعمل، لكن قاعدة البيانات الحالية فارغة. بيانات العرض الأولية موجودة محليًا في assets/data/store-data.js، لذلك سيظهر المتجر قبل إضافة بيانات الإدارة إلى Firebase.

الأمان
------

الملف firebase/database.rules.json الحالي يسمح بالقراءة والكتابة العامة حتى تعمل النسخة الأمامية الحالية التي لا تحتوي على تسجيل دخول Firebase حقيقي. هذا مناسب للاختبار فقط وغير مناسب لمتجر عام؛ أي شخص يستطيع نظريًا قراءة البيانات أو تعديلها. قبل التشغيل التجاري يجب إضافة Firebase Authentication أو Cloud Functions مع صلاحيات إدارة حقيقية، ثم تغيير القواعد لتسمح بالكتابة الموثقة فقط. لا تضع مفاتيح خادم أو service account داخل الموقع.

النشر على Firebase Hosting
--------------------------

من جذر المشروع شغّل: npx firebase-tools login ثم npx firebase-tools deploy --config firebase/firebase.json

النشر على GitHub Pages
-----------------------

ارفع جذر المشروع كما هو إلى GitHub. سيبقى Firebase خدمة البيانات الخارجية، بينما GitHub Pages يخدم ملفات HTML وCSS وJavaScript فقط. اترك assets/js/firebase-config.js وملفات Firebase SDK داخل المشروع.
