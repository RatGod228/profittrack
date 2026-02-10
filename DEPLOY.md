# 🚀 Деплой ProfitTrack

## Быстрый старт (Glitch) - 2 минуты

Glitch - бесплатный хостинг для Node.js с автоматическим деплоем.

### Шаг 1: Создать аккаунт на Glitch
1. Откройте https://glitch.com
2. Нажмите "Sign In" → "Sign up with Email" (можно использовать временную почту)
3. Подтвердите email

### Шаг 2: Импортировать проект
1. Нажмите "New Project" → "Import from GitHub"
2. Введите: `https://github.com/yourusername/profittrack` (нужно загрузить на GitHub первым)

**ИЛИ** (если нет GitHub):

1. Нажмите "New Project" → "hello-express"
2. Удалите все файлы
3. Создайте файлы вручную и скопируйте код

### Шаг 3: Запустить
1. Нажмите "Show" → "In a New Window"
2. Готово! Сайт доступен по ссылке типа `https://profittrack.glitch.me`

---

## Альтернатива: Railway (5 минут)

Railway предоставляет $5 бесплатно каждый месяц.

1. Зарегистрируйтесь на https://railway.app (через GitHub)
2. Создайте новый проект → "Deploy from GitHub repo"
3. Выберите репозиторий с проектом
4. Добавьте переменную окружения: `JWT_SECRET` = случайная строка
5. Нажмите "Deploy"

---

## Альтернатива: Render (5 минут)

1. Зарегистрируйтесь на https://render.com (через GitHub)
2. Нажмите "New" → "Web Service"
3. Подключите GitHub репозиторий
4. Укажите:
   - Build Command: `echo "No build needed"`
   - Start Command: `node server.js`
5. Добавьте Environment Variable: `JWT_SECRET`
6. Нажмите "Create Web Service"

---

## Локальный запуск

```bash
# Установка (не требуется - чистый Node.js)
# Просто запустите:
node server.js

# Сервер запустится на http://localhost:3001
```

---

## Подключение реальной отправки email

### Вариант 1: SendGrid (бесплатно 100 писем/день)

1. Зарегистрируйтесь на https://sendgrid.com
2. Получите API Key
3. Установите nodemailer:
   ```bash
   npm install nodemailer
   ```
4. Замените функцию `sendEmail` в `server.js`:

```javascript
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransporter({
  host: 'smtp.sendgrid.net',
  port: 587,
  auth: {
    user: 'apikey',
    pass: process.env.SENDGRID_API_KEY
  }
});

const sendEmail = async (to, subject, text) => {
  await transporter.sendMail({
    from: 'ProfitTrack <noreply@profittrack.com>',
    to,
    subject,
    text
  });
};
```

### Вариант 2: Gmail

```javascript
const transporter = nodemailer.createTransporter({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});
```

---

## После деплоя

1. Откройте сайт
2. Зарегистрируйтесь (email обязателен)
3. Проверьте восстановление пароля:
   - Выйдите
   - Нажмите "Забыли пароль?"
   - Введите email
   - Код будет в консоли сервера (Glitch: "Logs" → "Console")
   - Введите код и новый пароль

---

## Файлы проекта

- `server.js` - Backend API
- `public/index.html` - Frontend
- `data/` - База данных (JSON)
- `glitch.json` - Настройки Glitch
