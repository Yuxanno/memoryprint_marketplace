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
const { Product } = require('./models/schemas');
const telegramBot = require('./services/telegramBot');
const mediaService = require('./services/mediaService');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const SITE_URL = String(process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const CANONICAL_ORIGIN = /^https?:\/\/(?!localhost|127\.0\.0\.1|\d+\.\d+\.\d+\.\d+)/i.test(SITE_URL)
  ? SITE_URL
  : 'https://memoryprint.uz';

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
app.use('/catalog', express.static(path.join(__dirname, 'public', 'catalog'), { maxAge: '7d' }));

// SEO: robots.txt & динамический sitemap.xml для Google и Яндекс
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
      '',
      `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`
    ].join('\n')
  );
});

app.get('/sitemap.xml', async (_req, res) => {
  try {
    const products = await Product.find({ active: { $ne: false } })
      .select('_id updatedAt createdAt')
      .sort({ order: 1, updatedAt: -1 })
      .lean();

    const today = new Date().toISOString().split('T')[0];
    const staticUrls = [
      { loc: `${CANONICAL_ORIGIN}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      { loc: `${CANONICAL_ORIGIN}/catalog`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      { loc: `${CANONICAL_ORIGIN}/prices`, lastmod: today, changefreq: 'weekly', priority: '0.9' },
      { loc: `${CANONICAL_ORIGIN}/contacts`, lastmod: today, changefreq: 'monthly', priority: '0.7' }
    ];

    const productUrls = products.map((p) => {
      const dt = p.updatedAt || p.createdAt || new Date();
      return {
        loc: `${CANONICAL_ORIGIN}/product/${encodeURIComponent(String(p._id))}`,
        lastmod: new Date(dt).toISOString().split('T')[0],
        changefreq: 'weekly',
        priority: '0.8'
      };
    });

    const xmlItems = [...staticUrls, ...productUrls]
      .map(
        (u) =>
          `  <url>\n` +
          `    <loc>${u.loc}</loc>\n` +
          `    <lastmod>${u.lastmod}</lastmod>\n` +
          `    <changefreq>${u.changefreq}</changefreq>\n` +
          `    <priority>${u.priority}</priority>\n` +
          `  </url>`
      )
      .join('\n');

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `${xmlItems}\n` +
      `</urlset>\n`;

    res.type('application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(xml);
  } catch (err) {
    console.error('GET /sitemap.xml error:', err);
    res.status(500).type('text/plain').send('Error generating sitemap');
  }
});

// Dedicated clean page routes (placed before static so /catalog serves the Catalog page while /catalog/*.jpg serves images)
app.get(['/', '/catalog', '/pdf', '/prices', '/delivery', '/contacts', '/product/:id'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use(express.static(path.join(__dirname, 'public'), { redirect: false, maxAge: '1h' }));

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

app.post('/api/orders', async (req, res) => {
  try {
    const { customerName, phone } = req.body || {};
    if (!customerName || !phone) {
      return res.status(400).json({ error: 'Пожалуйста, укажите ваше имя и телефон' });
    }
    const order = await store.createOrder(req.body);
    // Если клиент выбрал «Нужен свой дизайн» — отправляем заказ в Telegram-бот (не блокируя ответ)
    telegramBot.notifyOrder(order).catch((err) => {
      console.error('TelegramBot notifyOrder error:', err.message || err);
    });
    res.status(201).json({ ok: true, order });
  } catch (err) {
    console.error('POST /api/orders error:', err);
    res.status(500).json({ error: 'Не удалось сохранить заказ' });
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
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API маршрут не найден' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function start() {
  await store.initDatabase();
  app.listen(PORT, HOST, () => {
    console.log(`🌸 Memory Print v2.0 запущен: ${SITE_URL} (${HOST}:${PORT})`);
    console.log(`🔐 Админ-панель:              ${SITE_URL}/admin`);
    telegramBot.startBotPolling();
  });
}

start();
