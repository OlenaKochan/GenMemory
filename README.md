# GenMemory — «Preserving Generations»

## 1 Опис проєкту

GenMemory — вебзастосунок для побудови та дослідження генеалогічного дерева і збереження сімейної історії. Застосунок працює в браузері, а всі його частини (клієнтська частина, сервер, база даних PostgreSQL і локальний AI-модуль) запускаються на комп’ютері користувача.

## 2 Основні можливості

- реєстрація, вхід і профіль користувача (автентифікація за JWT-токенами, паролі зберігаються як bcrypt-хеші);
- кілька родинних дерев в одному обліковому записі та перемикання між ними;
- відомості про людей: імена, дати й місця народження та смерті, біографія, фото, події життя;
- зв’язки «батьки – діти» і «подружжя»; брати й сестри, дідусі й бабусі та інші родичі визначаються автоматично;
- три режими перегляду дерева: «Дерево», «Віяло» і «Список»;
- фотоархів дерева з позначенням людей на фото;
- запрошення родичів до спільної роботи з ролями owner, editor і viewer, журнал дій і статистика дерева;
- AI-обробка старих фото на сторінці «Реставрація»: аналіз якості, відновлення, колоризація чорно-білих фото та анімація облич;
- українська та англійська мови інтерфейсу, світла і темна теми оформлення.

## 3 Використані технології

**Таблиця 1. Технології частин застосунку**

| Частина | Технології |
|---|---|
| Клієнтська частина (`client`) | React 19, Vite 8, Tailwind CSS 4, React Flow (`@xyflow/react`), react-router-dom 7, lucide-react |
| Сервер (`server`) | Node.js, Express 5, pg, bcrypt, jsonwebtoken, zod, multer, helmet, dotenv |
| База даних (`database`) | PostgreSQL 16 у контейнері Docker |
| AI-модуль (`ai-service`) | Python, FastAPI, Uvicorn, PyTorch (CPU), GFPGAN v1.4, Real-ESRGAN x2plus, DDColor, LivePortrait, OpenCV |
| Тести | вбудований засіб тестування Node.js (`node --test`) |

## 4 Структура проєкту

```
GenMemory/
├── ai-service/
│   ├── gfpgan/
│   │   └── weights/
│   ├── models/
│   │   ├── animation/
│   │   │   └── LivePortrait/
│   │   ├── colorization/
│   │   │   ├── ddcolor/ — __init__.py, convnext.py, LICENSE, model.py,
│   │   │   │              position_encoding.py, transformer_utils.py,
│   │   │   │              unet.py
│   │   │   └── __init__.py, ddcolor_artistic.pth
│   │   ├── restoration/ — GFPGANv1.4.pth, RealESRGAN_x2plus.pth
│   │   └── __init__.py
│   ├── pipelines/ — __init__.py, animation.py, colorization.py,
│   │                restoration.py
│   ├── preprocessing/ — __init__.py, image_io.py
│   └── analyzer.py, download_weights.py, main.py, requirements.txt,
│       setup.ps1
├── client/
│   ├── public/ — logo.jpg
│   ├── scripts/ — check-i18n.mjs
│   ├── src/
│   │   ├── components/
│   │   │   ├── layout/ — AppLayout.jsx, InvitationsBell.jsx,
│   │   │   │             TreeSwitcher.jsx
│   │   │   ├── person/ — Events.jsx, PersonForms.jsx,
│   │   │   │             PersonProfilePanel.jsx, PersonSections.jsx
│   │   │   ├── photos/ — PhotoViewer.jsx, UploadModal.jsx
│   │   │   ├── tree/ — FanChart.jsx, ListView.jsx, StandardTree.jsx,
│   │   │   │           TreeControls.jsx
│   │   │   ├── ui/ — Display.jsx, Form.jsx, index.js, Modal.jsx
│   │   │   └── ErrorBoundary.jsx, TreeModals.jsx
│   │   ├── context/ — AuthContext.jsx, InvitationsContext.jsx,
│   │   │              ToastContext.jsx, TreeContext.jsx
│   │   ├── i18n/ — en.js, index.jsx, uk.js
│   │   ├── lib/ — api.js, eventTypes.js, format.js, kinship.js,
│   │   │          treeLayout.js
│   │   ├── pages/ — AuthPage.jsx, DashboardPage.jsx, JoinTreePage.jsx,
│   │   │            PersonProfilePage.jsx, PhotosPage.jsx, ProfilePage.jsx,
│   │   │            RestorationPage.jsx, SettingsPage.jsx, TreePage.jsx
│   │   └── App.jsx, index.css, main.jsx
│   └── .env.example, index.html, package.json, package-lock.json,
│       vite.config.js
├── database/ — schema.sql
├── scripts/ — dev.mjs
├── server/
│   ├── src/
│   │   ├── middleware/ — auth.js, errorHandler.js, upload.js
│   │   ├── routes/ — account.js, invitations.js, media.js, persons.js,
│   │   │             restoration.js, trees.js
│   │   ├── scripts/ — initDb.js, seedDemo.js
│   │   ├── services/ — access.js, activity.js, family.js,
│   │   │               localRestoration.js
│   │   └── app.js, config.js, db.js, i18n.js, index.js, utils.js
│   ├── tests/ — ai.test.js, api.test.js, multiTree.test.js
│   ├── uploads/
│   └── .env.example, package.json, package-lock.json
└── .gitignore, docker-compose.yml, package.json, README.md

```

Не показано службові каталоги `node_modules`, `client/dist`, `ai-service/.venv` і `__pycache__`, файли, завантажені користувачами в `server/uploads`, а також вміст каталогів `ai-service/gfpgan/weights` і `ai-service/models/animation/LivePortrait`, які заповнює скрипт `download_weights.py`. Файл `server/.env` створюється під час налаштування і до складу проєкту не входить.

Призначення основних каталогів і файлів:

- `docker-compose.yml` — опис контейнера PostgreSQL 16 і тому для збереження даних;
- `database/schema.sql` — структура бази даних;
- `package.json` (у корені) — спільні команди `npm run setup`, `db:init`, `db:seed`, `dev`, `ai`, `build`, `start`, `test`;
- `scripts/dev.mjs` — одночасний запуск PostgreSQL, сервера та клієнта під час розробки;
- `server/src/app.js`, `index.js` — налаштування Express і запуск сервера; `config.js` — параметри з файлу `.env`; `db.js` — пул з’єднань і транзакції;
- `server/src/routes` — маршрути REST API; `server/src/middleware` — автентифікація, валідація, завантаження файлів; `server/src/services` — правила доступу, родинних зв’язків, журнал дій, клієнт AI-сервісу; `server/src/scripts` — створення таблиць і демонстраційних даних;
- `server/tests` — автоматизовані тести;
- `client/src/App.jsx` — маршрути клієнта; `pages` — сторінки; `components` — компоненти інтерфейсу; `context` — спільний стан; `lib` — HTTP-клієнт, обчислення спорідненості і розміщення дерева; `i18n` — словники перекладу;
- `ai-service/main.py` — HTTP API AI-сервісу; `analyzer.py` — аналіз якості фото; `pipelines` — конвеєри відновлення, колоризації та анімації; `preprocessing` — читання і підготовка зображень; `download_weights.py` і `setup.ps1` — встановлення бібліотек і моделей.

## 5 Необхідні інструменти та залежності

Для встановлення і запуску потрібні:

- Windows 10 або 11 і PowerShell (усі команди в цьому файлі написано для PowerShell);
- Node.js 20 або новіший разом із npm;
- Docker Desktop — для бази даних PostgreSQL;
- Python 3.10–3.13 із запускачем `py` — лише для AI-модуля;
- сучасний веббраузер, наприклад Google Chrome;
- підключення до інтернету під час першого встановлення і близько 3,5 ГБ вільного місця для AI-модуля (PyTorch і моделі).

AI-модуль встановлюється у варіанті для центрального процесора (CPU), тому окрема відеокарта не потрібна.

**Таблиця 2. Залежності частин застосунку**

| Файл | Залежності |
|---|---|
| `server/package.json` | bcrypt, dotenv, express, helmet, jsonwebtoken, multer, pg, zod |
| `client/package.json` | @xyflow/react, lucide-react, react, react-dom, react-router-dom; для розробки — @tailwindcss/vite, @vitejs/plugin-react, tailwindcss, vite |
| `ai-service/requirements.txt` | fastapi, uvicorn, python-multipart, numpy, opencv-python-headless, pillow, basicsr, facexlib, gfpgan, realesrgan, huggingface_hub, safetensors, onnx, onnxruntime, imageio, imageio-ffmpeg, pyyaml, scipy, scikit-image, rich, tqdm; PyTorch і torchvision для CPU встановлює `setup.ps1` |

Залежності Node.js встановлює команда `npm run setup`, а залежності Python — скрипт `ai-service\setup.ps1`.

## 6 Налаштування змінних середовища

Параметри сервера задаються у файлі `server\.env`, який створюється копіюванням зразка `server\.env.example`. Значення зі зразка вже відповідають `docker-compose.yml`; обов’язково потрібно змінити лише `JWT_SECRET`.

**Таблиця 3. Параметри файлу server/.env**

| Параметр | Призначення | Значення у зразку |
|---|---|---|
| `PORT` | порт сервера | `4000` |
| `DATABASE_URL` | підключення до PostgreSQL (обов’язковий) | `postgres://genmemory:genmemory@localhost:5432/genmemory` |
| `JWT_SECRET` | ключ підпису токенів (обов’язковий) | `change-me`, замінити на довгий випадковий рядок |
| `JWT_EXPIRES_IN` | строк дії токена | `7d` |
| `RESTORATION_SERVICE_URL` | адреса AI-сервісу | `http://127.0.0.1:5000` |
| `NODE_ENV` | `production` — сервер також віддає зібраний клієнт | не задано |

Для клієнтської частини окремий файл `.env` не потрібен: у `client\.env.example` описано лише необов’язковий параметр `VITE_API_URL` (за замовчуванням `/api`). Для AI-сервісу можна задати необов’язкові змінні `AI_SERVICE_PORT` (за замовчуванням `5000`) і `AI_MAX_SIDE` — найбільшу сторону зображення перед обробкою (за замовчуванням `1024`).

Файл `server\.env` містить секретний ключ, тому його не можна публікувати чи додавати до архіву проєкту.

## 7 Перший запуск

Перший запуск виконується один раз. Усі команди виконуються в PowerShell з кореневої теки `GenMemory`.

1. Встановити Node.js, Docker Desktop і Python (розділ 5) та запустити Docker Desktop.
2. Встановити залежності сервера і клієнта:

```
npm run setup
```

3. Створити файл налаштувань сервера, відкрити `server\.env` у текстовому редакторі і замінити `JWT_SECRET=change-me` на довгий випадковий рядок:

```
copy server\.env.example server\.env
```

4. Запустити PostgreSQL у Docker і створити таблиці бази даних:

```
docker compose up -d
npm run db:init
```

5. За бажанням створити демонстраційну родину (вхід: `demo.family@genmemory.test`, пароль `demo12345`):

```
npm run db:seed
```

6. Встановити AI-модуль (потрібен лише для сторінки «Реставрація»; завантажується близько 3,5 ГБ):

```
powershell -ExecutionPolicy Bypass -File ai-service\setup.ps1
```

Скрипт створює віртуальне середовище `ai-service\.venv`, встановлює PyTorch для CPU, бібліотеку basicsr 1.4.2 (з виправленням для Python 3.13) і бібліотеки з `requirements.txt`, а потім запускає `download_weights.py`, який завантажує ваги моделей (близько 2,5 ГБ). Файли, які вже є, пропускаються, тому скрипт можна запускати повторно.

7. Запустити застосунок, як описано в розділі 8, і відкрити в браузері http://localhost:5173.

## 8 Щоденний запуск

Після першого налаштування достатньо запустити Docker Desktop і виконати в PowerShell з теки `GenMemory`:

```
npm run dev
```

Команда (скрипт `scripts/dev.mjs`) запускає контейнер PostgreSQL, сервер на порту 4000 і клієнтську частину на порту 5173; повідомлення обох частин виводяться з позначками `[api]` і `[web]`. Для сторінки «Реставрація» в окремому вікні PowerShell запускається AI-сервіс:

```
npm run ai
```

Після запуску застосунок відкривається за адресою http://localhost:5173. Зупинити застосунок можна комбінацією клавіш `Ctrl+C` у кожному вікні, а контейнер PostgreSQL — командою `docker compose stop`.

## 9 База даних PostgreSQL

База даних працює в контейнері Docker, описаному у файлі `docker-compose.yml`: образ `postgres:16`, контейнер `genmemory-db`, користувач, пароль і назва бази — `genmemory`, порт 5432. Дані зберігаються в томі Docker `genmemory-data`, тому не зникають після зупинки контейнера.

Контейнер запускає команда `docker compose up -d` (її також виконує `npm run dev`) і зупиняє `docker compose stop`. Структуру бази даних задано у файлі `database/schema.sql`, який виконує команда `npm run db:init`; повторне виконання безпечне, бо таблиці створюються командами `CREATE TABLE IF NOT EXISTS`. Команда `npm run db:seed` додає демонстраційну родину.

База містить таблиці `users`, `trees`, `persons`, `tree_members`, `relations`, `events`, `media`, `photo_tags`, `invitations`, `restorations` і `activity`. Зберігаються лише два типи зв’язків — «батьки – діти» і «подружжя», решта родинних зв’язків обчислюється.

## 10 Локальний AI-модуль

AI-модуль (`ai-service`) — окремий сервіс на Python і FastAPI, з яким працює лише сервер GenMemory. Він запускається командою `npm run ai` (виконує `ai-service\.venv\Scripts\python main.py`), завантажує моделі в пам’ять під час старту і приймає запити за адресою http://127.0.0.1:5000 лише з цього ж комп’ютера. Сервер звертається до нього за адресою з параметра `RESTORATION_SERVICE_URL`. Без AI-модуля працює вся решта застосунку, крім сторінки «Реставрація». Кожен запит передає фото в полі `image`, найбільший розмір файлу — 20 МБ.

**Таблиця 4. Операції AI-сервісу**

| Запит | Результат | Модель |
|---|---|---|
| `GET /health` | готовність операцій | — |
| `POST /analyze` | аналіз фото у форматі JSON | facexlib (RetinaFace) |
| `POST /restore` | відновлене фото PNG | GFPGAN v1.4, Real-ESRGAN x2plus |
| `POST /colorize` | кольорове фото PNG | DDColor |
| `POST /restore-colorize` | відновлення, потім колоризація, PNG | GFPGAN, Real-ESRGAN, DDColor |
| `POST /animate` | відео MP4, поле `mode` — режим руху | LivePortrait |

**Таблиця 5. Моделі AI-модуля та їхні файли**

| Модель | Призначення | Файл і джерело |
|---|---|---|
| GFPGAN v1.4 | відновлення облич | `models/restoration/GFPGANv1.4.pth` (GitHub, TencentARC/GFPGAN) |
| Real-ESRGAN x2plus | відновлення і збільшення тла | `models/restoration/RealESRGAN_x2plus.pth` (GitHub, xinntao/Real-ESRGAN) |
| facexlib (RetinaFace, ParseNet) | пошук і розбір облич | `gfpgan/weights/detection_Resnet50_Final.pth`, `gfpgan/weights/parsing_parsenet.pth` (GitHub, xinntao/facexlib) |
| DDColor (artistic) | колоризація чорно-білих фото | `models/colorization/ddcolor_artistic.pth` (Hugging Face, piddnad/ddcolor_artistic) |
| LivePortrait | анімація облич | `models/animation/LivePortrait` — код зафіксованої версії (GitHub) і ваги (Hugging Face, KwaiVGI/LivePortrait) |

Шляхи в цій таблиці наведено відносно каталогу `ai-service`.

Колоризація: фото переводиться у відтінки сірого, мережа DDColor отримує копію розміром 512 × 512 і передбачає колірні канали a і b простору Lab. Канали масштабуються до розміру оригіналу і згладжуються керованим фільтром, обмежується насиченість, білі ділянки й тіні майже не забарвлюються, колір шкіри утримується в природному діапазоні, а яскравість L береться з оригіналу. Код мережі розміщено в каталозі `ai-service/models/colorization/ddcolor` разом із файлом ліцензії `LICENSE`.

Анімація: відео тривалістю 5,5 с; режими руху (поле `mode`): `natural`, `blink`, `smile`, `head`, `nod`, `tilt`, `lean`, `brows`, `look`.

GFPGAN, Real-ESRGAN, DDColor і LivePortrait — проєкти з відкритим кодом; моделі InsightFace, які використовує LivePortrait, дозволено застосовувати лише в некомерційних цілях.

## 11 Адреси та перевірка роботи

**Таблиця 6. Адреси частин застосунку**

| Частина | Адреса | Примітка |
|---|---|---|
| Клієнтська частина | http://localhost:5173 | відкривається в браузері |
| Сервер API | http://localhost:4000/api | перевірка роботи: http://localhost:4000/api/health |
| AI-сервіс | http://127.0.0.1:5000 | перевірка роботи: http://127.0.0.1:5000/health |
| PostgreSQL | localhost:5432 | база даних, користувач і пароль — `genmemory` |

Маршрути REST API сервера (префікс `/api`):

- обліковий запис: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout-all`, `PATCH /users/me`, `POST /users/me/avatar`, `PUT /users/me/password`;
- дерева: `GET` і `POST /trees`, `GET`, `PATCH` і `DELETE /trees/:treeId`, `PUT /trees/:treeId/root`, `GET /trees/:treeId/graph`, `PUT /trees/:treeId/settings`, `GET /trees/:treeId/stats`, `GET /trees/:treeId/activity`, `GET /trees/:treeId/members`, `PATCH` і `DELETE /trees/:treeId/members/:userId`;
- особи й події: `POST /trees/:treeId/persons`, `GET`, `PATCH` і `DELETE /persons/:id`, `POST /persons/:id/avatar`, `POST /persons/:id/relatives`, `POST /persons/:id/events`, `PATCH` і `DELETE /events/:id`;
- фото: `GET` і `POST /trees/:treeId/media`, `GET`, `PATCH` і `DELETE /media/:id`, `PUT /media/:id/tags`, `DELETE /media/:id/tags/:personId`;
- запрошення: `GET` і `POST /trees/:treeId/invitations`, `DELETE /invitations/:id`, `GET /invitations/token/:token`, `POST /invitations/token/:token/accept`, `POST /invitations/token/:token/decline`, `GET /invitations/incoming`, `POST /invitations/:id/accept`, `POST /invitations/:id/decline`;
- реставрація: `GET /restoration/status`, `GET /restoration`, `POST /restoration/analyze`, `POST /restoration`, `GET` і `DELETE /restoration/:id`;
- службовий: `GET /health`.

Команди перевірки:

```
npm run build
npm test
npm --prefix client run i18n:check
```

`npm run build` збирає клієнтську частину в `client\dist`; `npm test` запускає 26 автоматизованих тестів сервера (PostgreSQL має працювати; тести AI-модуля пропускаються, якщо AI-сервіс не запущено); `i18n:check` перевіряє, що всі ключі перекладу є в обох мовах.

Для робочого розгортання після `npm run build` сервер запускається командою:

```
$env:NODE_ENV="production"; npm start
```

У цьому режимі Express віддає зібраний клієнт і API з однієї адреси http://localhost:4000.

## 12 Типові проблеми та їх вирішення

**Таблиця 7. Типові проблеми під час запуску**

| Проблема | Вирішення |
|---|---|
| `npm run dev` повідомляє, що не вдалося запустити PostgreSQL | запустити Docker Desktop, дочекатися його готовності і повторити команду |
| порт 5432, 4000 або 5173 зайнятий | зупинити програму, яка використовує порт (наприклад, інший сервер PostgreSQL) |
| сервер не запускається через відсутні `DATABASE_URL` або `JWT_SECRET` | перевірити, що файл `server\.env` створено і заповнено (розділ 6) |
| помилки підключення до бази або відсутні таблиці | переконатися, що контейнер `genmemory-db` працює (`docker compose up -d`), і виконати `npm run db:init` |
| PowerShell забороняє виконання `setup.ps1` | запускати скрипт саме командою `powershell -ExecutionPolicy Bypass -File ai-service\setup.ps1` |
| `npm run ai` не знаходить каталог `.venv` | спочатку виконати `setup.ps1` (розділ 7, крок 6) |
| сторінка «Реставрація» повідомляє, що AI-сервіс недоступний | запустити `npm run ai` в окремому вікні і дочекатися завантаження моделей |
| AI-обробка триває довго | обробка виконується на CPU; анімація може тривати кілька хвилин |
