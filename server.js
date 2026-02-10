const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');

// Try to load nodemailer
try {
  var nodemailer = require('nodemailer');
} catch (e) {
  console.log('⚠️  Nodemailer not installed. Run: npm install nodemailer');
  var nodemailer = null;
}

const readFile = promisify(fs.readFile);
const writeFile = promisify(fs.writeFile);
const mkdir = promisify(fs.mkdir);

// Configuration
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const DATA_DIR = path.join(__dirname, 'data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Database file paths
const DB = {
  users: path.join(DATA_DIR, 'users.json'),
  purchases: path.join(DATA_DIR, 'purchases.json'),
  sales: path.join(DATA_DIR, 'sales.json'),
  branches: path.join(DATA_DIR, 'branches.json'),
  resetCodes: path.join(DATA_DIR, 'resetCodes.json'),
  emails: path.join(DATA_DIR, 'emails.json') // Store "sent" emails
};

// Initialize DB files if they don't exist
Object.values(DB).forEach(file => {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, '[]');
  }
});

// Helper functions
const readDB = async (dbName) => {
  try {
    const data = await readFile(DB[dbName], 'utf8');
    return JSON.parse(data);
  } catch (e) {
    return [];
  }
};

const writeDB = async (dbName, data) => {
  await writeFile(DB[dbName], JSON.stringify(data, null, 2));
};

const hashPassword = (password) => {
  return crypto.createHash('sha256').update(password + JWT_SECRET).digest('hex');
};

const generateToken = (user) => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ 
    id: user.id, 
    login: user.login, 
    email: user.email,
    name: user.name,
    iat: Date.now()
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
};

const verifyToken = (token) => {
  try {
    const [header, payload, signature] = token.split('.');
    const expectedSignature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
    if (signature !== expectedSignature) return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch (e) {
    return null;
  }
};

const generateResetCode = () => {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
};

// Gmail SMTP Configuration
const GMAIL_USER = process.env.GMAIL_USER; // your-email@gmail.com
const GMAIL_PASS = process.env.GMAIL_PASS; // App Password (NOT your Gmail password!)

// Create Gmail transporter if credentials are set
let gmailTransporter = null;
if (nodemailer && GMAIL_USER && GMAIL_PASS) {
  gmailTransporter = nodemailer.createTransporter({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_PASS
    }
  });
  console.log('✉️  Gmail SMTP configured for:', GMAIL_USER);
} else if (!nodemailer) {
  console.log('⚠️  Run "npm install nodemailer" to enable email sending');
} else {
  console.log('⚠️  Set GMAIL_USER and GMAIL_PASS environment variables to enable email sending');
  console.log('   See GMAIL_SETUP.md for instructions');
}

// Email sender - uses Gmail if configured, otherwise logs to file
const sendEmail = async (to, subject, text) => {
  const email = {
    id: crypto.randomUUID(),
    to,
    subject,
    text,
    sentAt: new Date().toISOString()
  };
  
  // Always save to file for logging
  const emails = await readDB('emails');
  emails.push(email);
  await writeDB('emails', emails);
  
  // Try to send real email via Gmail
  if (gmailTransporter) {
    try {
      await gmailTransporter.sendMail({
        from: `"ProfitTrack" <${GMAIL_USER}>`,
        to,
        subject,
        text,
        html: text.replace(/\n/g, '<br>')
      });
      console.log(`✅ Email sent to ${to}`);
      return { ...email, sent: true };
    } catch (err) {
      console.error('❌ Failed to send email:', err.message);
      console.log('   Email saved to data/emails.json for debugging');
    }
  }
  
  // Fallback: log to console
  console.log('\n=== EMAIL (not sent - Gmail not configured) ===');
  console.log(`To: ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(`Body: ${text}`);
  console.log('================================================\n');
  console.log('To enable real email sending, see GMAIL_SETUP.md');
  
  return { ...email, sent: false };
};

// CORS headers
const setCORS = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

// Parse JSON body
const parseBody = (req) => {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
};

// Get auth user from token
const getAuthUser = async (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.substring(7);
  const decoded = verifyToken(token);
  if (!decoded) return null;
  const users = await readDB('users');
  return users.find(u => u.id === decoded.id);
};

// API Routes
const routes = {
  // Auth routes
  'POST /api/auth/register': async (req, res) => {
    const { name, login, password, email } = await parseBody(req);
    
    if (!name || !login || !password) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Заполните все обязательные поля' }));
    }
    
    if (!email) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Email обязателен для восстановления пароля' }));
    }
    
    const users = await readDB('users');
    
    if (users.find(u => u.login === login)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Пользователь с таким логином уже существует' }));
    }
    
    const newUser = {
      id: crypto.randomUUID(),
      name,
      login,
      email,
      password: hashPassword(password),
      createdAt: new Date().toISOString()
    };
    
    users.push(newUser);
    await writeDB('users', users);
    
    const token = generateToken(newUser);
    
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      token, 
      user: { id: newUser.id, name: newUser.name, login: newUser.login, email: newUser.email }
    }));
  },
  
  'POST /api/auth/login': async (req, res) => {
    const { login, password } = await parseBody(req);
    
    if (!login || !password) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Введите логин и пароль' }));
    }
    
    const users = await readDB('users');
    const user = users.find(u => u.login === login && u.password === hashPassword(password));
    
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Неверный логин или пароль' }));
    }
    
    const token = generateToken(user);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      token, 
      user: { id: user.id, name: user.name, login: user.login, email: user.email }
    }));
  },
  
  'POST /api/auth/forgot-password': async (req, res) => {
    const { email } = await parseBody(req);
    
    if (!email) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Введите email' }));
    }
    
    const users = await readDB('users');
    const user = users.find(u => u.email === email);
    
    if (!user) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Пользователь с таким email не найден' }));
    }
    
    const code = generateResetCode();
    const resetCodes = await readDB('resetCodes');
    
    // Remove old codes for this email
    const filtered = resetCodes.filter(c => c.email !== email);
    
    filtered.push({
      email,
      code,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + 15 * 60 * 1000 // 15 minutes
    });
    
    await writeDB('resetCodes', filtered);
    
    // Send email
    await sendEmail(
      email,
      'Восстановление пароля - ProfitTrack',
      `Здравствуйте, ${user.name}!\n\nВы запросили восстановление пароля для ProfitTrack.\n\nВаш код подтверждения: ${code}\n\nКод действителен в течение 15 минут.\n\nЕсли вы не запрашивали восстановление пароля, проигнорируйте это письмо.`
    );
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      message: 'Код отправлен на email',
      code: code // For demo purposes, also return in response
    }));
  },
  
  'POST /api/auth/verify-code': async (req, res) => {
    const { email, code } = await parseBody(req);
    
    const resetCodes = await readDB('resetCodes');
    const resetCode = resetCodes.find(c => c.email === email && c.code === code.toUpperCase());
    
    if (!resetCode) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Неверный код подтверждения' }));
    }
    
    if (Date.now() > resetCode.expiresAt) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Код истек' }));
    }
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Код подтвержден' }));
  },
  
  'POST /api/auth/reset-password': async (req, res) => {
    const { email, code, newPassword } = await parseBody(req);
    
    if (!newPassword || newPassword.length < 4) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Пароль должен быть минимум 4 символа' }));
    }
    
    const resetCodes = await readDB('resetCodes');
    const resetCode = resetCodes.find(c => c.email === email && c.code === code.toUpperCase());
    
    if (!resetCode || Date.now() > resetCode.expiresAt) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Неверный или истекший код' }));
    }
    
    const users = await readDB('users');
    const userIndex = users.findIndex(u => u.email === email);
    
    if (userIndex === -1) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Пользователь не найден' }));
    }
    
    users[userIndex].password = hashPassword(newPassword);
    await writeDB('users', users);
    
    // Remove used code
    const filtered = resetCodes.filter(c => c.code !== code.toUpperCase());
    await writeDB('resetCodes', filtered);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Пароль успешно изменен' }));
  },
  
  'POST /api/auth/change-password': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const { currentPassword, newPassword } = await parseBody(req);
    
    if (!currentPassword || !newPassword) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Заполните все поля' }));
    }
    
    if (user.password !== hashPassword(currentPassword)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Текущий пароль неверный' }));
    }
    
    if (newPassword.length < 4) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Пароль должен быть минимум 4 символа' }));
    }
    
    const users = await readDB('users');
    const userIndex = users.findIndex(u => u.id === user.id);
    users[userIndex].password = hashPassword(newPassword);
    await writeDB('users', users);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Пароль успешно изменен' }));
  },
  
  'PUT /api/auth/profile': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const { name, email } = await parseBody(req);
    const users = await readDB('users');
    const userIndex = users.findIndex(u => u.id === user.id);
    
    if (name) users[userIndex].name = name;
    if (email) users[userIndex].email = email;
    
    await writeDB('users', users);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      user: { id: users[userIndex].id, name: users[userIndex].name, login: users[userIndex].login, email: users[userIndex].email }
    }));
  },
  
  // Purchases routes
  'GET /api/purchases': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const purchases = await readDB('purchases');
    const userPurchases = purchases.filter(p => p.userId === user.id);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(userPurchases));
  },
  
  'POST /api/purchases': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const data = await parseBody(req);
    const purchases = await readDB('purchases');
    
    const newPurchase = {
      id: crypto.randomUUID(),
      userId: user.id,
      ...data,
      createdAt: new Date().toISOString()
    };
    
    purchases.push(newPurchase);
    await writeDB('purchases', purchases);
    
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(newPurchase));
  },
  
  'DELETE /api/purchases/:id': async (req, res, id) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const purchases = await readDB('purchases');
    const filtered = purchases.filter(p => !(p.id === id && p.userId === user.id));
    
    if (filtered.length === purchases.length) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }
    
    await writeDB('purchases', filtered);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Deleted' }));
  },
  
  'PUT /api/purchases/:id': async (req, res, id) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const data = await parseBody(req);
    const purchases = await readDB('purchases');
    const index = purchases.findIndex(p => p.id === id && p.userId === user.id);
    
    if (index === -1) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }
    
    purchases[index] = { ...purchases[index], ...data };
    await writeDB('purchases', purchases);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(purchases[index]));
  },
  
  // Sales routes
  'GET /api/sales': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const sales = await readDB('sales');
    const userSales = sales.filter(s => s.userId === user.id);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(userSales));
  },
  
  'POST /api/sales': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const data = await parseBody(req);
    const sales = await readDB('sales');
    
    const newSale = {
      id: crypto.randomUUID(),
      userId: user.id,
      ...data,
      createdAt: new Date().toISOString()
    };
    
    sales.push(newSale);
    await writeDB('sales', sales);
    
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(newSale));
  },
  
  'DELETE /api/sales/:id': async (req, res, id) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const sales = await readDB('sales');
    const filtered = sales.filter(s => !(s.id === id && s.userId === user.id));
    
    if (filtered.length === sales.length) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }
    
    await writeDB('sales', filtered);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Deleted' }));
  },
  
  // Branches routes
  'GET /api/branches': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const branches = await readDB('branches');
    const userBranches = branches.filter(b => b.userId === user.id);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(userBranches));
  },
  
  'POST /api/branches': async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const data = await parseBody(req);
    const branches = await readDB('branches');
    
    const newBranch = {
      id: crypto.randomUUID(),
      userId: user.id,
      ...data,
      createdAt: new Date().toISOString()
    };
    
    branches.push(newBranch);
    await writeDB('branches', branches);
    
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(newBranch));
  },
  
  'DELETE /api/branches/:id': async (req, res, id) => {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    
    const branches = await readDB('branches');
    const filtered = branches.filter(b => !(b.id === id && b.userId === user.id));
    
    if (filtered.length === branches.length) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }
    
    await writeDB('branches', filtered);
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Deleted' }));
  },
  
  // Reviews
  'GET /api/reviews': async (req, res) => {
    const reviews = await readDB('reviews') || [
      { id: 1, name: 'Александр К.', rating: 5, text: 'Отличное приложение! Теперь всегда знаю свою прибыль.', date: '2024-01-15' },
      { id: 2, name: 'Мария С.', rating: 5, text: 'Пользуюсь уже полгода. Все работает стабильно!', date: '2024-02-03' },
      { id: 3, name: 'Дмитрий В.', rating: 4, text: 'Хороший инструмент для малого бизнеса.', date: '2024-02-20' }
    ];
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(reviews));
  },
  
  'POST /api/reviews': async (req, res) => {
    const user = await getAuthUser(req);
    const data = await parseBody(req);
    
    let reviews = await readDB('reviews');
    if (!Array.isArray(reviews)) reviews = [];
    
    const newReview = {
      id: crypto.randomUUID(),
      name: user?.name || data.name || 'Аноним',
      rating: data.rating,
      text: data.text,
      date: new Date().toISOString().split('T')[0]
    };
    
    reviews.unshift(newReview);
    await writeDB('reviews', reviews);
    
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(newReview));
  }
};

// Static files for frontend
const serveStatic = async (req, res) => {
  const url = req.url === '/' ? '/index.html' : req.url;
  const filePath = path.join(__dirname, 'public', url);
  
  try {
    const content = await readFile(filePath);
    const ext = path.extname(filePath);
    const contentType = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml'
    }[ext] || 'application/octet-stream';
    
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
};

// Create server
const server = http.createServer(async (req, res) => {
  setCORS(res);
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    return res.end();
  }
  
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);
  const routeKey = `${req.method} ${pathname}`;
  
  // Check for exact route match
  if (routes[routeKey]) {
    try {
      await routes[routeKey](req, res);
    } catch (e) {
      console.error('Route error:', e);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
    return;
  }
  
  // Check for parameterized routes
  for (const [key, handler] of Object.entries(routes)) {
    const [method, pathPattern] = key.split(' ');
    if (method !== req.method) continue;
    
    const paramMatch = pathPattern.match(/:(\w+)$/);
    if (paramMatch) {
      const basePath = pathPattern.replace(/:\w+$/, '');
      const regex = new RegExp(`^${basePath}(.+)$`);
      const match = pathname.match(regex);
      
      if (match) {
        try {
          await handler(req, res, match[1]);
        } catch (e) {
          console.error('Route error:', e);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Internal server error' }));
        }
        return;
      }
    }
  }
  
  // Serve static files
  await serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════════════════════════╗
║                    ProfitTrack Server                      ║
╠════════════════════════════════════════════════════════════╣
║  Server running on: http://localhost:${PORT}                  ║
║                                                            ║
║  API Endpoints:                                            ║
║  POST /api/auth/register      - Регистрация                ║
║  POST /api/auth/login         - Вход                       ║
║  POST /api/auth/forgot-password - Запрос кода сброса       ║
║  POST /api/auth/verify-code   - Проверка кода              ║
║  POST /api/auth/reset-password - Сброс пароля              ║
║                                                            ║
║  Data stored in: ./data/                                   ║
║  Emails logged to: ./data/emails.json                      ║
╚════════════════════════════════════════════════════════════╝
  `);
});

module.exports = server;
