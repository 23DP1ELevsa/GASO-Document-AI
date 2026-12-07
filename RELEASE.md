# GASO Document AI Android laidieni

Pirmais laidiens ar iebūvētu atjaunināšanu ir **0.1.1**, `versionCode 2` un `applicationId lv.gaso.documentai.prototype`. Versijas nosaka [Android build.gradle](frontend/android/app/build.gradle). Produkcijas APK izmanto `https://gaso-api-production.up.railway.app` un līdzi iekļautos tīmekļa un OCR resursus.

No 0.1.1 laidienus paraksta ar pastāvīgo PKCS#12 atslēgu `gaso-release-v2.p12`. `release-manifest.mjs` pārbauda APK digitālo parakstu un salīdzina parakstītāja sertifikāta SHA-256 nospiedumu ar šīs atslēgas publiskā sertifikāta nospiedumu `5d45f49d86909bf263630d8e23520ffc78a77689731c7ac86018059afe9a9f5c`. Android saglabā lokālos dokumentus, iestatījumus un derīgo sesiju, instalējot jaunāku versiju virs esošās lietotnes ar to pašu pakotnes ID un parakstu.

## Pirmā 0.1.1 APK būvēšana lokāli

Vajadzīgs Node.js 22.13 vai jaunāks, JDK 21, Android SDK Platform 36, Build Tools 36.0.0 un parakstīšanas atslēga `gaso-release-v2.p12`. Glabā atslēgu un paroles ārpus repozitorija. PowerShell terminālī projekta saknē iestati savus SDK un JDK ceļus. Vides mainīgajos `GASO_RELEASE_KEYSTORE` un `GASO_RELEASE_ALIAS` norādi ceļu līdz `gaso-release-v2.p12` un atslēgas aliasu. Ja `apksigner` pieprasa gan glabātuves, gan privātās atslēgas paroli, ievadi vienu un to pašu paroli.

```powershell
$env:VITE_API_BASE_URL = 'https://gaso-api-production.up.railway.app'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android/Sdk'
$env:JAVA_HOME = 'C:/Program Files/Android/Android Studio/jbr'
Push-Location frontend
npm.cmd ci
npm.cmd run test:unit
npm.cmd run android:build:production
Pop-Location

$tools = Join-Path $env:ANDROID_HOME 'build-tools/36.0.0'
New-Item -ItemType Directory -Force .cache/android-release | Out-Null
& "$tools/zipalign.exe" -P 16 -f 4 frontend/android/app/build/outputs/apk/release/app-release-unsigned.apk .cache/android-release/aligned.apk
& "$tools/apksigner.bat" sign --ks $env:GASO_RELEASE_KEYSTORE --ks-type PKCS12 --ks-key-alias $env:GASO_RELEASE_ALIAS --out .cache/android-release/gaso-document-ai.apk .cache/android-release/aligned.apk
'Patstāvīga reģistrācija un lietotnes atjauninājumi.' | Set-Content -Encoding utf8 .cache/android-release/changelog.txt
node frontend/scripts/release-manifest.mjs prepare .cache/android-release/gaso-document-ai.apk .cache/android-release .cache/android-release/changelog.txt
node frontend/scripts/release-manifest.mjs verify .cache/android-release/gaso-document-ai.apk .cache/android-release/update.json
```

Skripts iegūst faktisko versiju un pakotnes ID no APK, pārbauda parakstu un līdzinājumu un aprēķina faila izmēru un SHA-256. `update.json` satur `versionCode`, `versionName`, `apkUrl`, `sha256`, `size` baitos un `changelog` kā tekstu latviešu valodā ar vienu izmaiņu katrā rindā. `apkUrl` norāda uz konkrētā taga APK, lai manifestā aprakstītie baiti atbilstu lejupielādētajam failam.

## GitHub Actions Secrets

Repozitorijā atver **Settings → Secrets and variables → Actions** un atjaunini esošos noslēpumus ar jaunās atslēgas vērtībām.

| Secret | Vērtība |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `gaso-release-v2.p12` Base64 formātā |
| `ANDROID_KEYSTORE_PASSWORD` | PKCS#12 glabātuves parole |
| `ANDROID_KEY_ALIAS` | Jaunās parakstīšanas atslēgas aliass |
| `ANDROID_KEY_PASSWORD` | Tā pati parole, kas `ANDROID_KEYSTORE_PASSWORD` |

Ja lieto autentificētu GitHub CLI, Base64 vērtību vari ievadīt tieši no faila, neizdrukājot to terminālī.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes($env:GASO_RELEASE_KEYSTORE)) |
  gh secret set ANDROID_KEYSTORE_BASE64 --repo 23DP1ELevsa/GASO-Document-AI
```

## Pirmā laidiena publicēšana

1. Izvieto backend ar patstāvīgo reģistrāciju esošajā Railway servisā un saglabā pašreizējo `AUTH_EMAIL_DOMAIN`. Pārbaudi reģistrāciju ar saskaņotu testa kontu.
2. Kad commits ir GitHub, atver **Actions → Android release → Run workflow**. Ievadi izmaiņu aprakstu latviski un atstāj `publish` izslēgtu. Lejupielādē artefaktu `gaso-document-ai-android` un pārbaudi APK testa ierīcē.
3. Pēc atsevišķa apstiprinājuma palaid workflow no noklusējuma zara ar to pašu izmaiņu aprakstu un ieslēdz `publish`. Tas izveido laidiena melnrakstu un publicē `v0.1.1` kā **Latest** pēc abu failu pārbaudes un augšupielādes.
4. Pārbaudi, ka `v0.1.1` ir stabils laidiens un abi pielikumi lejupielādējami. Cloudflare landing iestatījumā `APK_URL` izmanto [pastāvīgo APK saiti](https://github.com/23DP1ELevsa/GASO-Document-AI/releases/latest/download/gaso-document-ai.apk).

Ja publicē GitHub saskarnē, izveido laidiena melnrakstu uz pārbaudītā commita ar tagu `v0.1.1`, pievieno `gaso-document-ai.apk` un `update.json` un iestati `Latest` pēc abu failu pārbaudes. Ierīcēs ar pilotversiju, kas parakstīta ar citu sertifikātu, 0.1.1 jāinstalē no jauna. Pirms pilotversijas atinstalēšanas izveido lokālo dokumentu rezerves kopiju.

## Nākamie atjauninājumi

1. Palielini `versionName` un `versionCode` failā `frontend/android/app/build.gradle`. Nākamajam laidienam izmanto 0.1.2 un 3.
2. Atkārto būvēšanu un testēšanu ar `publish` izslēgtu. Pārbaudi atjaunināšanu no iepriekšējās versijas, instalēšanas apstiprināšanu un lokālo datu saglabāšanos.
3. Apstiprini jaunu stabilo laidienu. Workflow salīdzina `versionCode` ar visu publicēto stabilo laidienu manifestiem un aptur publicēšanu, ja jaunais kods ir vienāds vai mazāks vai iepriekšējo manifestu nevar pārbaudīt. Manuālai publicēšanai veic to pašu salīdzinājumu ar `node frontend/scripts/release-manifest.mjs newer JAUNAIS_MANIFESTS IEPRIEKŠĒJAIS_MANIFESTS IEPRIEKŠĒJAIS_TAGS` katram stabilajam laidienam.

Ja kļūme atstāj melnrakstu, pārbaudi tā tagu un pielikumus, pirms publicēšanas vai atkārtota mēģinājuma. Izmaiņām jau publicētā APK sagatavo jaunu tagu ar lielāku `versionCode`.

## Atjauninājumu darbība ierīcē

Capacitor spraudnis nolasa instalētā APK versiju un pieprasa jaunāko stabilo laidienu un tā manifestu no publiskā GitHub repozitorija. Automātiskās pārbaudes palaiž fonā ar sešu stundu intervālu. Sadaļa **Par lietotni** piedāvā pārbaudīt manuāli un atvērt arī atliktu atjauninājumu. Darba laikā paziņojums gaida līdz iziešanai no skenēšanas darbplūsmas vai līdz aktīvās dokumenta vai PDF darbības beigām. [GitHub Releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)

APK tiek lejupielādēts lietotnes privātajā kešā. Spraudnis pārbauda faila izmēru, SHA-256, pakotni, versiju un instalētās lietotnes parakstīšanas sertifikātu. Android instalētājam piešķir lasīšanas piekļuvi tikai pārbaudītajam failam ar FileProvider. Ja sistēma pieprasa atļauju instalēt no šī avota, lietotājs to piešķir sistēmas iestatījumos un pēc tam atsevišķi apstiprina instalēšanu. Ja Android izbeidz lietotnes procesu lejupielādes laikā, nākamajā palaišanas reizē lejupielādi var sākt no jauna.
