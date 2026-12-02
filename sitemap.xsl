<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9"
  exclude-result-prefixes="sm">
  <xsl:output method="html" encoding="UTF-8" indent="yes" />
  <xsl:template match="/">
    <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title>خريطة الموقع | الهاشمي للعسل الجبلي</title>
        <style>
          body{font-family:Tahoma,Arial,sans-serif;background:#faf7f2;color:#2b2118;margin:0;padding:24px}
          .wrap{max-width:900px;margin:0 auto;background:#fff;border:1px solid #eadfce;border-radius:14px;padding:24px}
          h1{margin:0 0 8px;font-size:28px;color:#6b4a1f}
          p{margin:0 0 20px;color:#6b5b4b}
          table{width:100%;border-collapse:collapse}
          th,td{padding:12px 10px;border-bottom:1px solid #efe3d2;text-align:right;vertical-align:top}
          th{background:#fff8ef;color:#6b4a1f;font-weight:700}
          a{color:#8a5a1f;text-decoration:none;word-break:break-all}
          a:hover{text-decoration:underline}
          .badge{display:inline-block;padding:2px 10px;border-radius:999px;background:#fff3df;color:#7a5318;font-size:12px}
        </style>
      </head>
      <body>
        <div class="wrap">
          <h1>خريطة موقع الهاشمي للعسل الجبلي</h1>
          <p>هذه الصفحة تعرض روابط الموقع بشكل مقروء. ملف XML الأصلي متاح للفهرسة لمحركات البحث.</p>
          <table>
            <thead>
              <tr>
                <th>الرابط</th>
                <th>آخر تعديل</th>
                <th>التكرار</th>
                <th>الأولوية</th>
              </tr>
            </thead>
            <tbody>
              <xsl:for-each select="sm:urlset/sm:url">
                <tr>
                  <td><a href="{sm:loc}"><xsl:value-of select="sm:loc"/></a></td>
                  <td><span class="badge"><xsl:value-of select="sm:lastmod"/></span></td>
                  <td><xsl:value-of select="sm:changefreq"/></td>
                  <td><xsl:value-of select="sm:priority"/></td>
                </tr>
              </xsl:for-each>
            </tbody>
          </table>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
