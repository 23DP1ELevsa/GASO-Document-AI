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

## Диагностика вкладки PDF на физическом Android

Вариант `pdfDiagnostic` устанавливается рядом с обычным приложением, в отдельный пакет `lv.gaso.documentai.prototype.pdfdiag`. Он использует собственные IndexedDB и настройки, версию 0.1.2/3 и тот же режим упакованного WebView, что и релиз. Для проверки используйте тестовый аккаунт и синтетические документы. Если ошибка зависит от состояния рабочей базы, сначала зафиксируйте, воспроизводится ли она на установленном 0.1.2, и отдельно проверьте диагностическую сборку с разрешённым тестовым набором.

### Сборка и подключение

1. На Galaxy S25 Ultra откройте **Настройки → Сведения о телефоне → Сведения о ПО**, нажмите **Номер сборки** семь раз, затем включите **Отладку по USB** в параметрах разработчика. Подключите телефон кабелем и подтвердите запрос на отладку.
2. В PowerShell из корня проекта соберите APK. Для проверки синхронизации укажите HTTPS-адрес согласованного тестового API с MongoDB. При использовании штатного API тестируйте только в выделенном тестовом аккаунте.

```powershell
$env:JAVA_HOME = 'C:/Program Files/Android/Android Studio/jbr'
$env:VITE_API_BASE_URL = 'https://gaso-api-production.up.railway.app'
$env:GASO_PDF_DIAGNOSTICS = '1'
Push-Location frontend
npm.cmd run android:sync:production
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'Capacitor sync failed' }
Push-Location android
.\gradlew.bat :app:assemblePdfDiagnostic --console=plain
$buildExit = $LASTEXITCODE
Pop-Location
Pop-Location
if ($buildExit -ne 0) { throw 'Diagnostic APK build failed' }
```

Для сборки и запуска из Android Studio после `android:sync:production` откройте `frontend/android`, выберите **Build Variants → app → pdfDiagnostic**, затем Galaxy S25 Ultra и **Run**. В Logcat выберите телефон и запрос `package:lv.gaso.documentai.prototype.pdfdiag tag:GasoPdfDiag`.

Для установки и сбора диагностического лога через ADB откройте отдельный терминал. Укажите серийный номер из первой команды.

```powershell
$adb = Join-Path $env:LOCALAPPDATA 'Android/Sdk/platform-tools/adb.exe'
& $adb devices -l
$serial = 'СЕРИЙНЫЙ_НОМЕР'
$package = 'lv.gaso.documentai.prototype.pdfdiag'
$apk = 'frontend/android/app/build/outputs/apk/pdfDiagnostic/app-pdfDiagnostic.apk'
& $adb -s $serial install -r $apk
& $adb -s $serial shell am start -n "$package/lv.gaso.documentai.prototype.MainActivity"
New-Item -ItemType Directory -Force .cache | Out-Null
& $adb -s $serial logcat -T 1 -v threadtime -s 'GasoPdfDiag:I' '*:S' |
  Tee-Object -FilePath '.cache/pdf-diagnostic-logcat.txt'
```

Включите сбор до открытия PDF и оставьте его работать до проверки вкладки. Фильтр по тегу сохраняет события после пересоздания Activity или процесса. Остановите запись через **Ctrl+C**. Передайте только отфильтрованный файл и укажите сценарий, режим синхронизации, результат сохранения и состояние вкладки. В теге `GasoPdfDiag` есть только фиксированные имена событий, числа и логические признаки.

### Сценарии на телефоне

1. Оставьте хранение на устройстве. В сканере начните новый документ с тестовым изображением, перейдите к PDF, выберите **Tikai skenējums** и нажмите **Saglabāt PDF**. В системном окне выберите **Загрузки** и подтвердите сохранение. Откройте **Dokumenti → PDF**. Проверьте карточку сразу и после перезапуска диагностического приложения.
2. Создайте другой документ и сохраните его без экспорта. Откройте его из **Dokumenti → Visi**, затем **Izveidot PDF → Saglabāt PDF**. Один раз отмените системный диалог кнопкой «Назад» и проверьте отсутствие карточки во вкладке PDF. Повторите с подтверждением и проверьте появление карточки сразу и после перезапуска. Для перезапуска можно использовать **Stop → Run** в Android Studio или `adb shell am force-stop` для пакета `lv.gaso.documentai.prototype.pdfdiag`, затем запустить его снова.
3. Повторите оба сценария с включённой синхронизацией на тестовом аккаунте. Проверьте результат сразу после сохранения и после завершения синхронизации. Если виден конфликт, зафиксируйте его до выбора версии. Отдельно запишите, в каком системном хранилище воспроизводится ошибка.
4. Если обычный возврат работает, повторите сохранение в диагностической сборке с включённым параметром разработчика **Не сохранять действия**. Снимите отдельный лог. После проверки верните прежнее значение параметра.

Для отдельной проверки восстановления процесса откройте системный диалог сохранения из карточки уже сохранённого тестового документа. Пока диалог открыт, выполните команды ниже и затем подтвердите сохранение в диалоге. Используйте только диагностический пакет. Android доставляет сохранённый результат в новый процесс через Capacitor.

```powershell
$diagnosticPid = (& $adb -s $serial shell pidof -s $package).Trim()
if ($package -eq 'lv.gaso.documentai.prototype.pdfdiag' -and $diagnosticPid -match '^\d+$') {
    & $adb -s $serial shell run-as $package kill -9 $diagnosticPid
}
```

| События Logcat | Что проверить |
| --- | --- |
| `native.picker.result`, `native.write.saved`, `delivery.result` | `ok=true` и `saved=true` показывают, что Android записал файл и WebView получил результат оригинального вызова. При отмене ожидается `cancelled=true`. |
| `activity.destroy`, `activity.create`, `web.restoredResult` | `restoredCall=true` и восстановленный результат без `delivery.result` показывают разрыв исходного JS-вызова после пересоздания. |
| `web.visibility`, `web.account.locked`, `scan.disposed`, `saved.disposed` | Проверьте, остались ли аккаунт и экран экспорта активными, пока результат передавался из Android. |
| `scan.delivery.return`, `actions.delivery.return`, `saved.recordSave`, `record.start` | У сканера после возврата ожидается `record.start`. У сохранённого документа сначала ожидается `saved.recordSave` с `ready=true`. |
| `idb.revision`, `idb.committed`, `idb.readback` | Сравните ожидаемую и фактическую ревизии. После записи ожидаются `present=true matched=true sameSignature=true`. При расхождении подписи лог показывает совпадение отдельных частей без их значений. |
| `sync.publish`, `sync.ack`, `sync.failed`, `sync.restore.applied` | Сравните счётчик экспортов в отправке и после восстановления, а также ревизию и наличие конфликта. |
| `workflow.signature`, `list.ready`, `list.pdfFilter` | Проверьте совпадение подписи, число экспортированных записей и число карточек с текущим поиском. |

После диагностики закройте терминал сборки или снимите `GASO_PDF_DIAGNOSTICS` перед обычной сборкой. Диагностический вариант не требует ключа подписи релиза.
