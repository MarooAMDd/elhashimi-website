#!/bin/sh
# ملاحظة: GitHub Actions (.github/workflows/pages.yml) بينشر الموقع من الـ root
# مباشرة، ومش محتاج مجلد public/ ده خالص. السكريبت ده باقي بس لو حابب تعمل نسخة
# محلية منفصلة لأي غرض تاني (معاينة بأداة بتحتاج مجلد مستقل مثلاً).
rm -rf public
mkdir -p public
cp -a index.html shop.html product.html cart.html checkout.html favorites.html my-orders.html about.html contact.html privacy.html 404.html favicon.ico manus-routes.json robots.txt sitemap.xml sitemap-pages.xml 0c8b9aa424f28063db69aee817cfa7b2.txt public/
cp -a assets public/
