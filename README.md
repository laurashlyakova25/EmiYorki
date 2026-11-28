# Дневник питомца (GitHub Pages + Google Firebase)

Совместный семейный дневник питомца для двоих: профиль питомца, лента записей с категориями и фото, напоминания, график веса, поиск и фильтры, офлайн-работа и автоматическая синхронизация в реальном времени.

- Версия для публикации на **GitHub Pages** находится в папке `docs/`.
- Правила доступа к базе данных — в `firestore.rules`.
- Всё работает на **бесплатном плане Google Firebase (Spark)** — банковская карта не нужна, база не «засыпает».

---

## Шаг 1. Настройте бесплатный Google Firebase (3–4 минуты)

1. Откройте [console.firebase.google.com](https://console.firebase.google.com/) и войдите в Google-аккаунт.
2. Нажмите **Create a project** (Создать проект), назовите например `pet-diary`. Google Analytics можно отключить.
3. **Включите вход**:
   - В левом меню откройте **Build → Authentication** → **Get started**.
   - Во вкладке **Sign-in method** включите **Google** (укажите ваш email поддержки и нажмите *Save*).
   - Там же можно включить **Email/Password** (чтобы при желании входить и по почте).
4. **Создайте базу Cloud Firestore**:
   - В левом меню откройте **Build → Firestore Database** → **Create database**.
   - Выберите ближайший регион (например, `eur3 (europe-west)`) и нажмите **Start in production mode**.
   - Перейдите во вкладку **Rules** (Правила), удалите текст по умолчанию и вставьте содержимое файла `firestore.rules` из этого проекта, затем нажмите **Publish**.
5. **Получите ключи для сайта**:
   - Нажмите шестерёнку слева вверху → **Project settings** → внизу в разделе *Your apps* нажмите иконку **`</>` (Web)**.
   - Придумайте имя (например, `pet-diary-web`) и нажмите **Register app**.
   - Скопируйте объект `firebaseConfig` и вставьте его в файл `docs/firebase-config.js` (вместо заглушек `YOUR_API_KEY` и т. д.).

---

## Шаг 2. Опубликуйте через GitHub Pages (2 минуты)

1. На [github.com](https://github.com) создайте новый репозиторий (например, `pet-diary`).
2. Загрузите проект из папки `/Users/laura/.gemini/antigravity/scratch/pet-diary`:
   ```bash
   cd /Users/laura/.gemini/antigravity/scratch/pet-diary
   git init
   git branch -M main
   git add .
   git commit -m "Дневник питомца для GitHub Pages и Firebase"
   git remote add origin https://github.com/<ВАШ_ЛОГИН>/pet-diary.git
   git push -u origin main
   ```
3. В репозитории на GitHub откройте **Settings → Pages**:
   - В разделе **Build and deployment → Source** выберите **Deploy from a branch**.
   - Branch: **`main`**, папка: **`/docs`** → нажмите **Save**.
4. Через 1–2 минуты сайт появится по адресу:
   `https://<ВАШ_ЛОГИН>.github.io/pet-diary/`
5. **Обязательно для входа через Google**:
   - В Firebase Console → **Authentication → Settings → Authorized domains** нажмите **Add domain** и добавьте `<ВАШ_ЛОГИН>.github.io`.

---

## Шаг 3. Как пользоваться вам и маме с телефонов

1. Откройте `https://<ВАШ_ЛОГИН>.github.io/pet-diary/` на телефоне и войдите через Google (или почту).
2. Создайте дневник и карточку питомца.
3. Откройте **Профиль и Семья** → нажмите **«🔗 Создать и скопировать ссылку для мамы»** (или **«📤 Отправить маме»**).
4. Отправьте ссылку маме в WhatsApp/Telegram — она перейдёт по ней, нажмёт **«Войти через Google»** и сразу попадёт в ваш общий дневник.
5. **Чтобы выглядело как обычное приложение**:
   - **iPhone (Safari)**: кнопка «Поделиться» → *На экран «Домой»*.
   - **Android (Chrome)**: меню `⋮` → *Добавить на гл. экран* / *Установить приложение*.
