# GASO Document AI

GASO Document AI ir tīmekļa un Android lietotne dokumentu digitalizēšanai. Lietotājs fotografē vai pievieno dokumenta lapas, ievada datus manuāli vai ar MI palīdzību, pārskata tos un apstiprina dokumentu. Dokumentus var apvienot komplektos un eksportēt PDF formātā.

## Izmantotās tehnoloģijas

- **Saskarne:** Vue 3, Vuetify un Vite. Lietotne ir pieejama kā PWA un kā Android lietotne ar Capacitor.
- **Serveris:** Laravel 12 API un Sanctum autentifikācijai. OpenAI API pēc lietotāja piekrišanas analizē dokumentu attēlus un atgriež strukturētus datus.
- **Glabāšana:** IndexedDB glabā katra konta lokālo darba kopiju. MongoDB glabā kontu datus un, ja ieslēgta sinhronizācija, arī dokumentus un komplektus. Attēlus serverī glabā MongoDB GridFS.
- **PDF:** pdf-lib ģenerē PDF lokāli. Manuālajai datu ievadei un PDF eksportam OpenAI atslēga nav vajadzīga.

## Ātra palaišana

Nepieciešams PHP 8.2+ ar Argon2id un MongoDB paplašinājumu, Composer, Node.js 22.13+ un pieejama MongoDB datubāze.

1. Mapē `backend/` izpildi `composer install`, jaunai instalācijai izveido `.env` no `.env.example` un ģenerē lietotnes atslēgu ar `php artisan key:generate`. MongoDB savienojumu un indeksus sagatavo pēc [MongoDB instrukcijas](docs/mongodb-windows.md#5-konfigurē-un-pārbaudi-laravel).
2. Mapē `frontend/` izpildi `npm ci`. Windows vidē ar WSL2 Ubuntu vari izmantot VS Code uzdevumu **Start GASO Document AI**. Manuāli palaid `php artisan serve` no `backend/` un `npm run dev` no `frontend/`.
3. Atver <http://127.0.0.1:5173> un reģistrējies ar darba e-pastu no domēna, kas norādīts `AUTH_EMAIL_DOMAIN`.

## BUJ

### Kā mainīt MI modeli vai pieslēgt citu pakalpojumu?

OpenAI modeli var mainīt servera `backend/.env` failā ar `OPENAI_MODEL`. Lai ieslēgtu analīzi, iestati `DOCUMENT_AI_ENABLED=true`, `DOCUMENT_AI_PROVIDER=openai` un norādi `OPENAI_API_KEY`.

[DocumentAnalysisController.php](backend/app/Http/Controllers/DocumentAnalysisController.php) pārbauda piekrišanu un lapu attēlus un izsauc [OpenAiAnalyzer.php](backend/app/DocumentAi/OpenAiAnalyzer.php), kas nosūta attēlus OpenAI un normalizē rezultātu. Pārejai uz citu MI pakalpojumu vajadzīgs servera adapteris ar attiecīgā pakalpojuma API un autentifikāciju.

Piemēram, pārejot uz **Microsoft Copilot**, var izmantot publicētu **Copilot Studio** aģentu. Aģentam ieslēdz attēlu ievadi un konfigurē dokumentu lauku izguvi strukturētā formātā. Laravel adapterī ar metodi `analyze(array $pages): array` izmanto Direct Line API, lai nosūtītu lapas aģentam, saņemtu atbildi un pārveidotu to lietotnes [analīzes rezultāta formātā](docs/requirements/document-vision.schema.json). Savienojuma akreditācijas datus glabā serverī. [Aģenta pieslēgšana lietotnei](https://learn.microsoft.com/en-us/microsoft-copilot-studio/publication-connect-bot-to-custom-application) · [Attēlu ievades iestatīšana](https://learn.microsoft.com/en-us/microsoft-copilot-studio/image-input-analysis)

Lai varētu izvēlēties, piemēram, `DOCUMENT_AI_PROVIDER=copilot`, sasaisti iestatījumu ar adaptera izvēli kontrolierī. Papildini atļauto pakalpojumu un konfigurācijas pārbaudes [DocumentAiAccess.php](backend/app/Http/Middleware/DocumentAiAccess.php) un [routes/console.php](backend/routes/console.php). Saskarnē pielāgo pakalpojuma izvēli [workflow.js](frontend/src/features/documents/workflow.js), atbildes validāciju un saglabāšanu [openai.js](frontend/src/features/documents/openai.js), kā arī saglabāto dokumentu pārbaudi [model.js](frontend/src/features/documents/model.js), kur pašlaik tiek pārbaudīta vērtība `openai`.

### Kā pieslēgt datubāzi?

Ja izmanto MongoDB, servera `backend/.env` norādi `MONGODB_URI` un `MONGODB_DATABASE`. Dokumentu sinhronizācijai iestati `DOCUMENT_STORAGE_ENABLED=true` un indeksu izveidei izpildi `php artisan document-storage:check --indexes`. [database.php](backend/config/database.php) konfigurē savienojumu, un [StorageDatabase.php](backend/app/DocumentStorage/StorageDatabase.php) nodrošina piekļuvi kolekcijām un GridFS.

Ja izmanto SQL datubāzi vai iekšējo API, pielāgo [dokumentu glabāšanas slāni](backend/app/DocumentStorage). Pārnes metadatu lasīšanu un rakstīšanu uz mērķa sistēmu un aizstāj [GridFS attēlu glabāšanu](backend/app/DocumentStorage/GridImages.php) ar uzņēmuma failu glabātuvi. Saglabā dokumentu īpašumtiesību pārbaudes un esošo API atbildes formātu. Ja uz jauno datubāzi pārceļ arī kontus, pielāgo [lietotāju un tokenu modeļus](backend/app/Models) un sesiju glabāšanu. [Datu modelis un API](docs/mongodb-windows.md#8-datu-modelis-un-api)

## Papildu dokumentācija

- [MongoDB iestatīšana, datu migrācija un integrācijas testi](docs/mongodb-windows.md)
- [Android būvējums, parakstīšana un publicēšana](RELEASE.md)
- [Frontend būvēšanas un testu komandas](frontend/package.json)
- [Fontu un citu resursu licences](frontend/public/licenses/)
