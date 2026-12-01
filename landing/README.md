# GASO Document AI prezentācijas vietne

Viena statiska lapa ar Lovable noformējumu. Būvēšanai vajadzīgs Node.js 22.13 vai jaunāks.

## Lokālā palaišana

No repozitorija saknes izpildiet šīs komandas.

```sh
cd landing
npm run build
npm run preview
```

Atveriet vietni pārlūkā. Pēc avota izmaiņām vēlreiz izpildiet `npm run build` un pārlādējiet lapu. Ja ports ir aizņemts, norādiet citu, piemēram, `npm run preview -- 4180`. [Lokālais priekšskatījums](http://127.0.0.1:4174/)

## APK lejupielāde

Pēc APK publicēšanas GitHub Releases izveidojiet `landing/.env.local` pēc `.env.example` parauga. Iestatiet `APK_URL` uz tiešo publiskā APK faila HTTPS saiti un vēlreiz izpildiet `npm run build`. Ja vērtība ir tukša vai nederīga, poga būs neaktīva.

Cloudflare Pages Git integrācijā to pašu `APK_URL` vērtību pievienojiet kā būvēšanas vides mainīgo sadaļā **Settings → Variables and Secrets** un palaidiet jaunu izvietošanu. [GitHub Releases dokumentācija](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)

## Publicēšana Cloudflare Pages

Pievienojiet izmaiņas attālajam GitHub repozitorijam. Cloudflare panelī atveriet **Workers & Pages**, izvēlieties **Create application**, pārejiet uz **Pages** un atlasiet **Import an existing Git repository**. Izvēlieties `GASO-Document-AI` un zaru, no kura publicēsiet vietni.

| Iestatījums | Vērtība |
| --- | --- |
| Framework preset | `None` |
| Root directory | `landing` |
| Build command | `npm run build` |
| Build output directory | `dist` |

Nospiediet **Save and Deploy**. Pēc veiksmīgas izvietošanas Cloudflare panelī būs pieejama vietnes `pages.dev` adrese. [Git integrācija](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Būvēšanas iestatījumi](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [Bezmaksas plāna limiti](https://developers.cloudflare.com/pages/platform/limits/)

Manrope un Lucide licences ir pieejamas mapē `public/licenses/`.
