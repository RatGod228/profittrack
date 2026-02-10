# ProfitTrack - Приложение с бэкендом

Полноценное приложение для учета закупок и продаж с серверной частью.

## Структура проекта

```
profittrack/
├── server.js          # Backend API (Node.js + Express-like на чистом Node.js)
├── public/
│   └── index.html     # Frontend (React)
├── data/              # Данные (JSON файлы)
│   ├── users.json
│   ├── purchases.json
│   ├── sales.json
│   ├── branches.json
│   ├── resetCodes.json
│   └── emails.json    # Лог отправленных писем
└── package.json
```

## Функции

### 🔐 Авторизация
- Регистрация с обязательным email
- Вход по логину и паролю
- **Восстановление пароля через email с кодом подтверждения**
- JWT токены

### 📊 Основной функционал
- Учет закупок и продаж в евро (€)
- Автоматический расчет прибыли
- Фото товаров
- Заметки к сделкам
- Категории товаров (ветки)
- Учет остатков
- Месячная сводка

### 🎨 Интерфейс
- Landing page с фейковой статистикой
- Система отзывов
- Темная/светлая тема
- Боковое меню
- Личный профиль

## API Endpoints

### Auth
- `POST /api/auth/register` - Регистрация
- `POST /api/auth/login` - Вход
- `POST /api/auth/forgot-password` - Запрос кода сброса
- `POST /api/auth/verify-code` - Проверка кода
- `POST /api/auth/reset-password` - Сброс пароля
- `POST /api/auth/change-password` - Смена пароля (требуется авторизация)
- `PUT /api/auth/profile` - Обновление профиля

### Purchases
- `GET /api/purchases` - Список закупок
- `POST /api/purchases` - Создать закупку
- `PUT /api/purchases/:id` - Обновить закупку
- `DELETE /api/purchases/:id` - Удалить закупку

### Sales
- `GET /api/sales` - Список продаж
- `POST /api/sales` - Создать продажу
- `DELETE /api/sales/:id` - Удалить продажу

### Branches
- `GET /api/branches` - Список веток
- `POST /api/branches` - Создать ветку
- `DELETE /api/branches/:id` - Удалить ветку

### Reviews
- `GET /api/reviews` - Список отзывов
- `POST /api/reviews` - Создать отзыв

## Запуск локально

```bash
# Перейти в папку проекта
cd profittrack

# Запустить сервер
node server.js
```

Сервер запустится на `http://localhost:3001`

Откройте в браузере: http://localhost:3001

## Как работает восстановление пароля

1. Пользователь вводит email на странице "Забыли пароль?"
2. Сервер генерирует код и **сохраняет "письмо" в файл** `data/emails.json`
3. Код также **отображается на экране** для демонстрации
4. Пользователь вводит код и новый пароль
5. Пароль обновляется

В реальном приложении нужно подключить SMTP (SendGrid, Mailgun, etc.) для реальной отправки писем.

## Деплой

### Вариант 1: Простой хостинг (Glitch, Replit, Railway)
1. Загрузите файлы
2. Установите зависимости (если нужно)
3. Запустите `node server.js`

### Вариант 2: VPS (DigitalOcean, AWS, etc.)
```bash
# Установить Node.js
# Скопировать файлы
# Запустить
node server.js
```

### Вариант 3: Docker
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY . .
EXPOSE 3001
CMD ["node", "server.js"]
```

## Подключение реальной отправки email

В `server.js` замените функцию `sendEmail`:

```javascript
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransporter({
  service: 'gmail', // или SendGrid, Mailgun
  auth: {
    user: 'your-email@gmail.com',
    pass: 'your-password'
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

## Безопасность

- Пароли хешируются (SHA-256 + соль)
- JWT токены для авторизации
- Коды сброса действуют 15 минут
- CORS защита

## Технологии

- **Backend**: Node.js (чистый, без Express - использует встроенный `http`)
- **Frontend**: React (CDN)
- **База данных**: JSON файлы (можно заменить на SQLite, MongoDB, PostgreSQL)
- **Аутентификация**: JWT
