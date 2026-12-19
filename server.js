const fs = require('fs');
const path = require('path');

// Автоматическая установка зависимостей при первом запуске через `node server`
if (!fs.existsSync(path.join(__dirname, 'node_modules', 'express')) || !fs.existsSync(path.join(__dirname, 'node_modules', 'swiper'))) {
  require('./setup');
}

require('dotenv').config();
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const crypto = require('crypto');
const multer = require('multer');

const store = require('./models/db');
const { Product, User, Order } = require('./models/schemas');
const telegramBot = require('./services/telegramBot');
const mediaService = require('./services/mediaService');
const seoService = require('./services/seoService');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const IS_LOCAL_PREVIEW = String(process.env.LOCAL_PREVIEW || process.env.DISABLE_TG_BOT || '').toLowerCase() === 'true';
const SITE_URL = String(process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const CANONICAL_ORIGIN = /^https?:\/\/(?!localhost|127\.0\.0\.1|\d+\.\d+\.\d+\.\d+)/i.test(SITE_URL)
  ? SITE_URL.replace(/^http:\/\/memoryprint\.uz$/i, 'https://memoryprint.uz')
  : 'https://memoryprint.uz';
const CANONICAL_HOST = new URL(CANONICAL_ORIGIN).hostname;

const ADMIN_LOGIN = process.env.ADMIN_LOGIN || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'memoryprint2026';
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'memory_print_super_secret_token_key_2026';

// Ensure uploads & temp directories exist
const UPLOADS_DIR = mediaService.UPLOADS_DIR;
mediaService.ensureDirs();

// Configure Multer 2.x for photo & video uploads (raw files go to .tmp, then compressed before saving)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    mediaService.ensureDirs();
    cb(null, mediaService.UPLOAD_TMP_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
    const safeExt = ext.replace(/[^a-z0-9.]/gi, '') || '.bin';
    cb(null, `raw_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  }
});

const uploadChunk = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = mediaService.isAllowedMediaFile(file);
    cb(
      ok
        ? null
        : new Error('Разрешена загрузка только фото (JPG, PNG, WebP, GIF, SVG) и видео (MP4, MOV, WebM)'),
      ok
    );
  }
});

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve local UI vendor libraries and immutable image folders with 7-day browser caching for instant mobile loads
app.use('/vendor/swiper', express.static(path.join(__dirname, 'node_modules', 'swiper'), { maxAge: '7d' }));
app.use('/vendor/lucide', express.static(path.join(__dirname, 'node_modules', 'lucide', 'dist', 'umd'), { maxAge: '7d' }));
app.use('/vendor/confetti', express.static(path.join(__dirname, 'node_modules', 'canvas-confetti', 'dist'), { maxAge: '7d' }));
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));
app.use('/catalog', express.static(path.join(__dirname, 'public', 'catalog'), { maxAge: '7d', index: false, redirect: false }));

// SEO: единое зеркало (редирект с www. на основной домен) и склейка дублей со слэшем в конце
app.use((req, res, next) => {
  const hostHeader = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (hostHeader === `www.${CANONICAL_HOST}`) {
    return res.redirect(301, `${CANONICAL_ORIGIN}${req.originalUrl}`);
  }
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    req.path.length > 1 &&
    req.path.endsWith('/') &&
    !req.path.startsWith('/admin') &&
    !req.path.startsWith('/uploads/') &&
    !req.path.startsWith('/vendor/') &&
    !req.path.startsWith('/api/')
  ) {
    const query = req.url.slice(req.path.length);
    return res.redirect(301, req.path.replace(/\/+$/, '') + query);
  }
  next();
});

// Авто-сброс SEO-кэша при любых изменениях в админ-панели
app.use('/api/admin', (req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => seoService.invalidateSeoCache());
  }
  next();
});

// Запрещаем индексацию технических JSON API
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// SEO: robots.txt, подтверждение Google Search Console & динамический sitemap.xml с картинками
app.get('/robots.txt', (_req, res) => {
  res.type('text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /admin/',
      'Disallow: /api/',
      'Disallow: /auth',
      'Disallow: /login',
      'Disallow: /register',
      'Disallow: /account',
      '',
      `Host: ${CANONICAL_HOST}`,
      `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`
    ].join('\n')
  );
});

app.get('/sitemap.xml', async (_req, res) => {
  try {
    await seoService.renderSitemapXml(res, CANONICAL_ORIGIN);
  } catch (err) {
    console.error('GET /sitemap.xml error:', err);
    res.status(500).type('text/plain').send('Error generating sitemap');
  }
});

// 301-склейка технических и дублирующих адресов
app.get('/index.html', (_req, res) => res.redirect(301, '/'));
app.get('/admin.html', (_req, res) => res.redirect(301, '/admin'));
app.get('/contacts', (_req, res) => res.redirect(301, '/delivery'));
app.get('/pdf', (_req, res) => res.redirect(301, '/catalog/pdf-format'));

// Посадочные страницы с серверной SEO-разметкой, уникальными Title/Description/Canonical и Schema.org
app.get('/', (req, res) => seoService.renderPage(req, res, CANONICAL_ORIGIN, 'home'));
app.get('/catalog', (req, res) => seoService.renderPage(req, res, CANONICAL_ORIGIN, 'catalog'));
app.get('/catalog/:categorySlug', (req, res) =>
  seoService.renderPage(req, res, CANONICAL_ORIGIN, 'category', { categorySlug: req.params.categorySlug })
);
app.get('/prices', (req, res) => seoService.renderPage(req, res, CANONICAL_ORIGIN, 'prices'));
app.get('/delivery', (req, res) => seoService.renderPage(req, res, CANONICAL_ORIGIN, 'delivery'));
app.get('/product/:id', (req, res) =>
  seoService.renderPage(req, res, CANONICAL_ORIGIN, 'product', { productId: req.params.id })
);
app.get(['/auth', '/login', '/register'], (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return seoService.renderPage(req, res, CANONICAL_ORIGIN, 'auth');
});
app.get('/account', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return seoService.renderPage(req, res, CANONICAL_ORIGIN, 'account');
});

app.use(express.static(path.join(__dirname, 'public'), { index: false, redirect: false, maxAge: IS_LOCAL_PREVIEW ? 0 : '1h' }));

// ==================== SIMPLE SIGNED TOKEN AUTH ====================
function signAdminToken(login) {
  const payload = Buffer.from(
    JSON.stringify({ login, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!verifyAdminToken(token)) {
    return res.status(401).json({ error: 'Требуется авторизация администратора' });
  }
  next();
}

// ==================== USER AUTH & PASSWORD HELPERS ====================
function normalizePhoneDigits(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00998') && digits.length === 14) digits = digits.slice(2);
  else if (digits.startsWith('8998') && digits.length === 13) digits = digits.slice(1);
  else if (digits.length === 9) digits = `998${digits}`;
  else if (digits.length === 10 && (digits.startsWith('8') || digits.startsWith('0'))) digits = `998${digits.slice(1)}`;
  return digits;
}

function normalizeLogin(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidLoginFormat(login) {
  return /^[a-z0-9._-]{3,24}$/i.test(login);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signUserToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ uid: String(userId), role: 'user', exp: Date.now() + 1000 * 60 * 60 * 24 * 30 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_SECRET).update(`u:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUserToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', ADMIN_SECRET).update(`u:${payload}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (decoded && decoded.uid && decoded.exp > Date.now()) return decoded;
    return null;
  } catch {
    return null;
  }
}

function publicUserDto(u) {
  if (!u) return null;
  const isAdmin = String(u.login || '').toLowerCase() === ADMIN_LOGIN.toLowerCase();
  const history = Array.isArray(u.cashbackHistory) ? [...u.cashbackHistory].slice(-50).reverse() : [];
  return {
    id: String(u._id),
    fullName: u.fullName || '',
    login: u.login || '',
    phone: u.phone || '',
    telegram: u.telegram || '',
    city: u.city || 'г. Бухара',
    address: u.address || '',
    favorites: Array.isArray(u.favorites) ? u.favorites : [],
    cashbackBalance: Math.max(0, Math.round(Number(u.cashbackBalance) || 0)),
    cashbackHistory: history,
    isAdmin,
    createdAt: u.createdAt
  };
}

async function requireUser(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const decoded = verifyUserToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Войдите или зарегистрируйтесь для продолжения' });
  }
  try {
    const user = await User.findById(decoded.uid).lean();
    if (!user) {
      return res.status(401).json({ error: 'Аккаунт не найден — войдите снова' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка проверки аккаунта' });
  }
}

// ==================== PUBLIC API ====================
app.get('/api/bootstrap', async (_req, res) => {
  try {
    const data = await store.getPublicBootstrap();
    res.json(data);
  } catch (err) {
    console.error('GET /api/bootstrap error:', err);
    res.status(500).json({ error: 'Ошибка загрузки данных каталога' });
  }
});

// ==================== USER AUTH & ACCOUNT API ====================
// Моментальная проверка занятости логина и телефона
app.get('/api/auth/check', async (req, res) => {
  try {
    const rawLogin = req.query.login;
    const rawPhone = req.query.phone;
    const out = {};

    if (rawLogin !== undefined) {
      const cleanLogin = normalizeLogin(rawLogin);
      if (!cleanLogin) {
        out.loginAvailable = false;
        out.loginMessage = '';
      } else if (!isValidLoginFormat(cleanLogin)) {
        out.loginAvailable = false;
        out.loginMessage = 'От 3 до 24 символов: латиница, цифры, _ . -';
      } else if (cleanLogin === ADMIN_LOGIN.toLowerCase()) {
        out.loginAvailable = false;
        out.loginMessage = 'Этот логин занят';
      } else {
        const exists = await User.exists({ login: cleanLogin });
        out.loginAvailable = !exists;
        out.loginMessage = exists ? 'Этот логин уже занят' : 'Логин свободен';
      }
    }

    if (rawPhone !== undefined) {
      const digits = normalizePhoneDigits(rawPhone);
      if (!digits || digits.length < 12) {
        out.phoneAvailable = false;
        out.phoneMessage = digits.length > 0 ? 'Введите полный номер (9 цифр)' : '';
      } else {
        const last9 = digits.slice(-9);
        const exists = await User.exists({
          $or: [{ phoneDigits: digits }, { phoneDigits: { $regex: `${last9}$` } }]
        });
        out.phoneAvailable = !exists;
        out.phoneMessage = exists ? 'Этот номер уже зарегистрирован' : 'Номер свободен';
      }
    }

    return res.json({ ok: true, ...out });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка проверки' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { fullName, login, phone, password, telegram, city } = req.body || {};
    const cleanName = String(fullName || '').trim();
    const cleanLogin = normalizeLogin(login);
    const cleanPhone = String(phone || '').trim();
    const phoneDigits = normalizePhoneDigits(cleanPhone);
    const cleanPassword = String(password || '');

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Введите ваше имя (минимум 2 символа)' });
    }
    if (!isValidLoginFormat(cleanLogin)) {
      return res.status(400).json({ error: 'Логин: от 3 до 24 символов (латиница, цифры, _ . -)' });
    }
    if (cleanLogin === ADMIN_LOGIN.toLowerCase()) {
      return res.status(409).json({ error: 'Этот логин занят — выберите другой' });
    }
    if (phoneDigits.length < 12) {
      return res.status(400).json({ error: 'Введите корректный номер телефона' });
    }
    if (cleanPassword.length < 6) {
      return res.status(400).json({ error: 'Пароль должен содержать минимум 6 символов' });
    }

    const last9 = phoneDigits.slice(-9);
    const [loginExists, phoneExists] = await Promise.all([
      User.exists({ login: cleanLogin }),
      User.exists({ $or: [{ phoneDigits }, { phoneDigits: { $regex: `${last9}$` } }] })
    ]);
    if (loginExists) {
      return res.status(409).json({ error: 'Этот логин уже занят — выберите другой' });
    }
    if (phoneExists) {
      return res.status(409).json({ error: 'Аккаунт с этим номером уже существует — попробуйте войти' });
    }

    const created = await User.create({
      fullName: cleanName,
      login: cleanLogin,
      phone: cleanPhone,
      phoneDigits,
      telegram: String(telegram || '').trim(),
      city: String(city || 'г. Бухара').trim() || 'г. Бухара',
      passwordHash: hashPassword(cleanPassword),
      favorites: []
    });

    const token = signUserToken(created._id);
    return res.status(201).json({ ok: true, role: 'user', token, user: publicUserDto(created.toObject()) });
  } catch (err) {
    console.error('POST /api/auth/register error:', err);
    return res.status(500).json({ error: 'Не удалось завершить регистрацию' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { identifier, password } = req.body || {};
    const cleanId = String(identifier || '').trim();
    const cleanPassword = String(password || '');

    if (!cleanId || !cleanPassword) {
      return res.status(400).json({ error: 'Введите телефон (или логин) и пароль' });
    }

    // Вход через аккаунт администратора: выдаём и user-сессию (с доступом к профилю), и adminToken
    if (cleanId.toLowerCase() === ADMIN_LOGIN.toLowerCase() && cleanPassword === ADMIN_PASSWORD) {
      const adminLoginLower = ADMIN_LOGIN.toLowerCase();
      let adminUser = await User.findOne({ login: adminLoginLower }).lean();
      if (!adminUser) {
        const created = await User.create({
          fullName: 'Администратор',
          phone: '+998 (93) 000-53-38',
          phoneDigits: `admin_${adminLoginLower}`,
          login: adminLoginLower,
          telegram: '@memoryprint_uz',
          city: 'г. Бухара',
          passwordHash: hashPassword(ADMIN_PASSWORD),
          favorites: []
        });
        adminUser = created.toObject();
      }
      const adminToken = signAdminToken(ADMIN_LOGIN);
      const token = signUserToken(adminUser._id);
      return res.json({
        ok: true,
        role: 'admin',
        token,
        adminToken,
        login: ADMIN_LOGIN,
        user: publicUserDto(adminUser)
      });
    }

    const lowerId = cleanId.toLowerCase();
    const hasLetters = /[a-zа-яё]/i.test(cleanId);
    const phoneDigits = hasLetters ? '' : normalizePhoneDigits(cleanId);

    let query;
    if (phoneDigits.length >= 9) {
      const last9 = phoneDigits.slice(-9);
      query = {
        $or: [
          { phoneDigits },
          { phoneDigits: { $regex: `${last9}$` } },
          { login: lowerId }
        ]
      };
    } else {
      query = { login: lowerId };
    }

    const user = await User.findOne(query).lean();
    if (!user || !verifyPassword(cleanPassword, user.passwordHash)) {
      return res.status(401).json({ error: 'Неверный телефон/логин или пароль' });
    }

    const token = signUserToken(user._id);
    return res.json({ ok: true, role: 'user', token, user: publicUserDto(user) });
  } catch (err) {
    console.error('POST /api/auth/login error:', err);
    return res.status(500).json({ error: 'Ошибка входа в аккаунт' });
  }
});

app.get('/api/auth/me', requireUser, (req, res) => {
  const dto = publicUserDto(req.user);
  const adminToken = dto?.isAdmin ? signAdminToken(ADMIN_LOGIN) : undefined;
  res.json({ ok: true, user: dto, ...(adminToken ? { adminToken } : {}) });
});

app.put('/api/account/profile', requireUser, async (req, res) => {
  try {
    const { fullName, login, phone, telegram, city, address } = req.body || {};
    const cleanName = String(fullName || '').trim();
    const cleanPhone = String(phone || '').trim();
    const phoneDigits = normalizePhoneDigits(cleanPhone);
    const isAdminUser = String(req.user.login || '').toLowerCase() === ADMIN_LOGIN.toLowerCase();
    const cleanLogin = isAdminUser ? req.user.login : normalizeLogin(login ?? req.user.login);

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Укажите корректное имя' });
    }
    if (!isAdminUser && cleanLogin) {
      if (!isValidLoginFormat(cleanLogin)) {
        return res.status(400).json({ error: 'Логин: от 3 до 24 символов (латиница, цифры, _ . -)' });
      }
      if (cleanLogin === ADMIN_LOGIN.toLowerCase()) {
        return res.status(409).json({ error: 'Этот логин занят' });
      }
      const loginConflict = await User.findOne({ login: cleanLogin, _id: { $ne: req.user._id } }).lean();
      if (loginConflict) {
        return res.status(409).json({ error: 'Этот логин уже занят другим аккаунтом' });
      }
    }
    if (phoneDigits.length < 9) {
      return res.status(400).json({ error: 'Укажите корректный номер телефона' });
    }

    const last9 = phoneDigits.slice(-9);
    const conflict = await User.findOne({
      $or: [{ phoneDigits }, { phoneDigits: { $regex: `${last9}$` } }],
      _id: { $ne: req.user._id }
    }).lean();
    if (conflict) {
      return res.status(409).json({ error: 'Этот номер телефона уже привязан к другому аккаунту' });
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      {
        fullName: cleanName,
        login: cleanLogin,
        phone: cleanPhone,
        phoneDigits,
        telegram: String(telegram || '').trim(),
        city: String(city || 'г. Бухара').trim() || 'г. Бухара',
        address: String(address || '').trim()
      },
      { new: true }
    ).lean();

    return res.json({ ok: true, user: publicUserDto(updated) });
  } catch (err) {
    console.error('PUT /api/account/profile error:', err);
    return res.status(500).json({ error: 'Не удалось обновить профиль' });
  }
});

app.put('/api/account/password', requireUser, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!verifyPassword(String(currentPassword || ''), req.user.passwordHash)) {
      return res.status(400).json({ error: 'Текущий пароль указан неверно' });
    }
    if (String(newPassword || '').length < 6) {
      return res.status(400).json({ error: 'Новый пароль должен быть не короче 6 символов' });
    }
    await User.findByIdAndUpdate(req.user._id, { passwordHash: hashPassword(newPassword) });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Не удалось сменить пароль' });
  }
});

app.put('/api/account/favorites', requireUser, async (req, res) => {
  try {
    const favs = Array.isArray(req.body?.favorites)
      ? Array.from(new Set(req.body.favorites.map((x) => String(x || '').trim()).filter(Boolean)))
      : [];
    const updated = await User.findByIdAndUpdate(req.user._id, { favorites: favs }, { new: true }).lean();
    return res.json({ ok: true, favorites: updated?.favorites || [] });
  } catch (err) {
    return res.status(500).json({ error: 'Не удалось обновить избранное' });
  }
});

app.get('/api/account/orders', requireUser, async (req, res) => {
  try {
    const [orders, freshUser] = await Promise.all([
      Order.find({ userId: String(req.user._id) })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      User.findById(req.user._id).lean()
    ]);
    return res.json({ ok: true, orders, user: publicUserDto(freshUser || req.user) });
  } catch (err) {
    return res.status(500).json({ error: 'Не удалось загрузить заказы' });
  }
});

app.post('/api/account/orders/:id/cancel', requireUser, async (req, res) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, userId: String(req.user._id) });
    if (!order) {
      return res.status(404).json({ error: 'Заказ не найден' });
    }
    if (order.status !== 'new') {
      return res.status(400).json({
        error: 'Работа над заказом уже началась — отменить его нельзя. Напишите нам в Telegram.'
      });
    }
    const updatedOrder = await store.updateOrder(order._id, { status: 'cancelled' });
    const freshUser = await User.findById(req.user._id).lean();
    return res.json({ ok: true, order: updatedOrder, user: publicUserDto(freshUser || req.user) });
  } catch (err) {
    return res.status(400).json({ error: 'Не удалось отменить заказ' });
  }
});

app.post('/api/orders', requireUser, async (req, res) => {
  try {
    const { customerName, phone, telegram } = req.body || {};
    const phoneDigits = normalizePhoneDigits(phone);
    const cleanTg = String(telegram || '')
      .trim()
      .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
      .replace(/^@+/, '')
      .replace(/\s+/g, '');

    if (!String(customerName || '').trim() || phoneDigits.length < 12) {
      return res.status(400).json({ error: 'Пожалуйста, укажите ваше имя и полный номер телефона' });
    }
    if (cleanTg.length < 3) {
      return res.status(400).json({ error: 'Пожалуйста, укажите ваш Telegram (@username)' });
    }
    const order = await store.createOrder({
      ...req.body,
      isCustomDesign: false,
      telegram: `@${cleanTg}`,
      userId: String(req.user._id)
    });
    const freshUser = await User.findById(req.user._id).lean();
    // Отправляем уведомление о каждом новом заказе в Telegram-бот (не блокируя ответ)
    telegramBot.notifyOrder(order).catch((err) => {
      console.error('TelegramBot notifyOrder error:', err.message || err);
    });
    res.status(201).json({ ok: true, order, user: publicUserDto(freshUser || req.user) });
  } catch (err) {
    console.error('POST /api/orders error:', err);
    const code = err.statusCode === 400 ? 400 : 500;
    res.status(code).json({ error: err.statusCode === 400 ? err.message : 'Не удалось сохранить заказ' });
  }
});

// ==================== ADMIN AUTH & API ====================
app.post('/api/admin/login', (req, res) => {
  const { login, password } = req.body || {};
  const cleanLogin = String(login || '').trim();
  const cleanPassword = String(password || '');
  if (cleanLogin && cleanPassword && cleanLogin === ADMIN_LOGIN && cleanPassword === ADMIN_PASSWORD) {
    const token = signAdminToken(ADMIN_LOGIN);
    return res.json({ ok: true, token, login: ADMIN_LOGIN });
  }
  return res.status(401).json({ error: 'Неверный логин или пароль' });
});

app.get('/api/admin/bootstrap', requireAdmin, async (_req, res) => {
  try {
    const data = await store.getAdminBootstrap();
    let uploadedImages = [];
    if (fs.existsSync(UPLOADS_DIR)) {
      uploadedImages = fs
        .readdirSync(UPLOADS_DIR)
        .filter((f) => /\.(jpe?g|png|webp|gif|svg|mp4|webm|mov|m4v)$/i.test(f))
        .map((f) => `/uploads/${f}`);
    }
    res.json({ ...data, uploadedImages });
  } catch (err) {
    console.error('GET /api/admin/bootstrap error:', err);
    res.status(500).json({ error: 'Ошибка загрузки админ-данных' });
  }
});

app.post('/api/admin/upload', requireAdmin, (req, res) => {
  upload.any()(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Файл слишком большой (максимум 100 МБ)' });
      }
      return res.status(400).json({ error: uploadErr.message || 'Ошибка загрузки файла' });
    }

    const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];
    if (!files.length) {
      return res.status(400).json({ error: 'Файл не выбран' });
    }

    try {
      const items = [];
      for (const file of files) {
        const processed = await mediaService.processUploadedFile(file);
        items.push(processed);
      }
      const urls = items.map((it) => it.url);
      return res.json({
        ok: true,
        url: urls[0],
        urls,
        filename: items[0].filename,
        items
      });
    } catch (err) {
      console.error('POST /api/admin/upload compression error:', err);
      // Cleanup any remaining temp files
      for (const f of files) {
        try {
          if (f?.path && fs.existsSync(f.path)) fs.unlinkSync(f.path);
        } catch {}
      }
      return res.status(500).json({ error: err.message || 'Ошибка сжатия и сохранения файла' });
    }
  });
});

// Чанковая загрузка (по ~700 КБ) — обходит лимит 1 МБ в Nginx без ошибки 413
app.post('/api/admin/upload-chunk', requireAdmin, (req, res) => {
  uploadChunk.single('chunk')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message || 'Ошибка загрузки части файла' });
    }
    const chunkFile = req.file;
    if (!chunkFile) {
      return res.status(400).json({ error: 'Часть файла не получена' });
    }

    const rawId = String(req.body?.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const chunkIndex = Number(req.body?.chunkIndex);
    const totalChunks = Number(req.body?.totalChunks);
    const originalName = String(req.body?.originalName || 'upload.bin');
    const mimetype = String(req.body?.mimetype || 'application/octet-stream');

    const cleanupChunk = () => {
      try {
        if (chunkFile?.path && fs.existsSync(chunkFile.path)) fs.unlinkSync(chunkFile.path);
      } catch {}
    };

    if (
      !rawId ||
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      chunkIndex < 0 ||
      totalChunks < 1 ||
      totalChunks > 300 ||
      chunkIndex >= totalChunks
    ) {
      cleanupChunk();
      return res.status(400).json({ error: 'Некорректные параметры загрузки' });
    }

    if (!mediaService.isAllowedMediaFile({ originalname: originalName, mimetype })) {
      cleanupChunk();
      return res.status(400).json({
        error: 'Разрешена загрузка только фото (JPG, PNG, WebP, GIF, SVG) и видео (MP4, MOV, WebM)'
      });
    }

    const ext = (path.extname(originalName).toLowerCase() || '.bin').replace(/[^a-z0-9.]/gi, '') || '.bin';
    const assembledPath = path.join(mediaService.UPLOAD_TMP_DIR, `assembled_${rawId}${ext}`);

    try {
      mediaService.ensureDirs();
      const buf = await fs.promises.readFile(chunkFile.path);
      cleanupChunk();

      if (chunkIndex === 0) {
        await fs.promises.writeFile(assembledPath, buf);
      } else {
        await fs.promises.appendFile(assembledPath, buf);
      }

      if (chunkIndex < totalChunks - 1) {
        return res.json({ ok: true, done: false, chunkIndex });
      }

      const processed = await mediaService.processUploadedFile({
        path: assembledPath,
        originalname: originalName,
        mimetype
      });

      return res.json({
        ok: true,
        done: true,
        url: processed.url,
        urls: [processed.url],
        filename: processed.filename,
        items: [processed]
      });
    } catch (err) {
      cleanupChunk();
      try {
        if (fs.existsSync(assembledPath)) fs.unlinkSync(assembledPath);
      } catch {}
      console.error('POST /api/admin/upload-chunk error:', err);
      return res.status(500).json({ error: err.message || 'Ошибка обработки файла' });
    }
  });
});

// Products CRUD
app.post('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveProduct(req.body);
    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveProduct(req.body, req.params.id);
    res.json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    await store.deleteProduct(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Categories CRUD
app.post('/api/admin/categories', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveCategory(req.body);
    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/admin/categories/:id', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveCategory(req.body, req.params.id);
    res.json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/categories/:id', requireAdmin, async (req, res) => {
  try {
    await store.deleteCategory(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Banners CRUD
app.post('/api/admin/banners', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveBanner(req.body);
    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/admin/banners/:id', requireAdmin, async (req, res) => {
  try {
    const item = await store.saveBanner(req.body, req.params.id);
    res.json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/banners/:id', requireAdmin, async (req, res) => {
  try {
    await store.deleteBanner(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Price Groups CRUD
app.post('/api/admin/prices', requireAdmin, async (req, res) => {
  try {
    const item = await store.savePriceGroup(req.body);
    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/admin/prices/:id', requireAdmin, async (req, res) => {
  try {
    const item = await store.savePriceGroup(req.body, req.params.id);
    res.json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/prices/:id', requireAdmin, async (req, res) => {
  try {
    await store.deletePriceGroup(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Orders CRUD
app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    const order = await store.updateOrder(req.params.id, req.body || {});
    if (!order) return res.status(404).json({ error: 'Заказ не найден' });
    res.json({ ok: true, order });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    await store.deleteOrder(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Users / Accounts & Cashback
app.get('/api/admin/users', requireAdmin, async (_req, res) => {
  try {
    const users = await store.listAdminUsers();
    res.json({ ok: true, users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/admin/users/:id/cashback', requireAdmin, async (req, res) => {
  try {
    const user = await store.adjustUserCashback(req.params.id, req.body || {});
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Settings
app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const settings = await store.saveSettings(req.body);
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get(['/admin', '/admin/', '/admin/*'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API маршрут не найден' });
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return seoService.renderPage(req, res, CANONICAL_ORIGIN, 'not_found');
});

async function start() {
  await store.initDatabase();
  app.listen(PORT, HOST, () => {
    const localUrl = `http://localhost:${PORT}`;
    console.log(`🌸 Memory Print v2.0 запущен: ${IS_LOCAL_PREVIEW ? localUrl : SITE_URL} (${HOST}:${PORT})`);
    console.log(`🔐 Админ-панель:              ${IS_LOCAL_PREVIEW ? localUrl : SITE_URL}/admin`);
    if (IS_LOCAL_PREVIEW) {
      console.log('👀 Режим локального просмотра: Telegram-бот отключён (прод не затрагивается), кэш статики выключен.');
    } else {
      telegramBot.startBotPolling();
    }
  });
}

start();
