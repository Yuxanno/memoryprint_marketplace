const fs = require('fs');
const path = require('path');
const https = require('https');
const mongoose = require('mongoose');
const { Order, Product, Category, Banner, PriceGroup, Settings } = require('../models/schemas');

const BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const CHAT_IDS = String(process.env.TELEGRAM_CHAT_ID || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const NOTIFY_ALL = String(process.env.TELEGRAM_NOTIFY_ALL || '').toLowerCase() === 'true';
const SITE_URL = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const STATUS_META = {
  new: { label: 'Новый', icon: '🆕' },
  processing: { label: 'В работе', icon: '⏳' },
  shipped: { label: 'Отправлен', icon: '🚚' },
  completed: { label: 'Выполнен', icon: '✅' },
  cancelled: { label: 'Отменён', icon: '❌' }
};

const ADMIN_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: '🎨 Свой дизайн' }, { text: '📦 Обычные заказы' }],
    [{ text: '🆕 Новые заявки' }, { text: '✅ Выполненные' }],
    [{ text: '📊 Статистика' }, { text: '🔍 Поиск заказа' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

const CLIENT_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: '🛍 Каталог' }, { text: '💰 Прайс-лист' }],
    [{ text: '✨ Заказать дизайн' }, { text: '📦 Статус заказа' }],
    [{ text: '🔥 Акции и новости' }, { text: '📞 Контакты' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

// Состояния диалогов
const awaitingSearch = new Set(); // админ ждёт поисковый запрос
const adminInClientMode = new Set(); // если админ хочет посмотреть режим клиента (/client -> /admin)
const clientSessions = new Map(); // chatId -> { step: 'track' | 'design_desc' | 'design_phone', productTitle?, details? }

function isAdminChat(chatId) {
  return CHAT_IDS.includes(String(chatId));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtSum(n) {
  return `${Number(n || 0).toLocaleString('ru-RU')} сум`;
}

function fmtTime(dt) {
  try {
    return new Date(dt || Date.now()).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function tgApiRequest(method, payload = {}) {
  return new Promise((resolve, reject) => {
    if (!BOT_TOKEN) return resolve({ ok: false, skipped: true });
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${BOT_TOKEN}/${method}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 28000
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve({ ok: false, raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Telegram API timeout')));
    req.write(body);
    req.end();
  });
}

function tgUploadPhoto(chatId, filePath, fields = {}) {
  return new Promise((resolve, reject) => {
    if (!BOT_TOKEN || !filePath || !fs.existsSync(filePath)) {
      return resolve({ ok: false, skipped: true });
    }
    const boundary = `----MPBotBoundary${Date.now().toString(16)}`;
    const chunks = [];
    const pushStr = (s) => chunks.push(Buffer.from(s, 'utf8'));

    const allFields = { chat_id: String(chatId), ...fields };
    for (const [k, v] of Object.entries(allFields)) {
      if (v === undefined || v === null || v === '') continue;
      const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
      pushStr(`--${boundary}\r\n`);
      pushStr(`Content-Disposition: form-data; name="${k}"\r\n\r\n`);
      pushStr(`${val}\r\n`);
    }

    const fileName = path.basename(filePath);
    const ext = path.extname(fileName).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const fileBuf = fs.readFileSync(filePath);

    pushStr(`--${boundary}\r\n`);
    pushStr(`Content-Disposition: form-data; name="photo"; filename="${fileName}"\r\n`);
    pushStr(`Content-Type: ${mime}\r\n\r\n`);
    chunks.push(fileBuf);
    pushStr(`\r\n--${boundary}--\r\n`);

    const body = Buffer.concat(chunks);
    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${BOT_TOKEN}/sendPhoto`,
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': body.length
        },
        timeout: 20000
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve({ ok: false, raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Telegram upload timeout')));
    req.write(body);
    req.end();
  });
}

function tgUploadMediaGroup(chatId, photos) {
  return new Promise((resolve, reject) => {
    if (!BOT_TOKEN || !Array.isArray(photos) || photos.length === 0) {
      return resolve({ ok: false, skipped: true });
    }
    const valid = photos.filter((p) => p && p.path && fs.existsSync(p.path)).slice(0, 10);
    if (!valid.length) return resolve({ ok: false, skipped: true });

    const boundary = `----MPBotAlbum${Date.now().toString(16)}`;
    const chunks = [];
    const pushStr = (s) => chunks.push(Buffer.from(s, 'utf8'));

    const mediaArr = valid.map((p, idx) => ({
      type: 'photo',
      media: `attach://photo${idx}`,
      ...(idx === 0 && p.caption ? { caption: p.caption, parse_mode: 'HTML' } : {})
    }));

    pushStr(`--${boundary}\r\n`);
    pushStr(`Content-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`);
    pushStr(`--${boundary}\r\n`);
    pushStr(`Content-Disposition: form-data; name="media"\r\n\r\n${JSON.stringify(mediaArr)}\r\n`);

    valid.forEach((p, idx) => {
      const fileName = path.basename(p.path);
      const ext = path.extname(fileName).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      const fileBuf = fs.readFileSync(p.path);
      pushStr(`--${boundary}\r\n`);
      pushStr(`Content-Disposition: form-data; name="photo${idx}"; filename="${fileName}"\r\n`);
      pushStr(`Content-Type: ${mime}\r\n\r\n`);
      chunks.push(fileBuf);
      pushStr('\r\n');
    });

    pushStr(`--${boundary}--\r\n`);
    const body = Buffer.concat(chunks);

    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${BOT_TOKEN}/sendMediaGroup`,
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': body.length
        },
        timeout: 30000
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve({ ok: false, raw });
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Telegram album upload timeout')));
    req.write(body);
    req.end();
  });
}

function resolveLocalImagePath(relUrl) {
  if (!relUrl || typeof relUrl !== 'string') return '';
  const cleaned = decodeURIComponent(relUrl.split('?')[0]).replace(/^\/+/, '');
  if (!cleaned || /^https?:\/\//i.test(cleaned)) return '';
  const abs = path.resolve(PUBLIC_DIR, cleaned);
  if (!abs.startsWith(PUBLIC_DIR)) return '';
  return fs.existsSync(abs) ? abs : '';
}

async function resolveOrderProducts(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  const ids = items
    .map((i) => String(i.productId || '').trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id));

  if (!ids.length) return new Map();
  try {
    const docs = await Product.find({ _id: { $in: ids } })
      .select('_id title slug image images catalogSheet')
      .lean();
    return new Map(docs.map((d) => [String(d._id), d]));
  } catch {
    return new Map();
  }
}

function buildOrderMessage(order, productMap) {
  const isCustom = Boolean(order.isCustomDesign);
  const st = STATUS_META[order.status] || STATUS_META.new;
  const badge = isCustom ? '🎨 <b>СВОЙ ДИЗАЙН</b>' : '🛍 <b>ОБЫЧНЫЙ ЗАКАЗ</b>';
  const timeStr = fmtTime(order.createdAt);

  const lines = [
    `${badge}  ·  <code>${escapeHtml(order.orderNumber)}</code>`,
    `${st.icon} Статус: <b>${st.label}</b>${timeStr ? `  ·  <i>${escapeHtml(timeStr)}</i>` : ''}`,
    ''
  ];

  const clientLines = [
    `👤 <b>Клиент:</b> ${escapeHtml(order.customerName)}`,
    `📞 <b>Телефон:</b> <code>${escapeHtml(order.phone)}</code>`
  ];
  if (order.telegram) {
    const handle = String(order.telegram).trim().replace(/^@/, '');
    if (handle) clientLines.push(`✈️ <b>Telegram:</b> @${escapeHtml(handle)}`);
  }
  clientLines.push(`📍 <b>Город:</b> ${escapeHtml(order.city || 'г. Бухара')}`);
  if (order.deliveryMethod && order.deliveryMethod !== '—' && order.deliveryMethod !== 'По Бухаре') {
    clientLines.push(`🚚 <b>Получение:</b> ${escapeHtml(order.deliveryMethod)}`);
  }
  lines.push(`<blockquote>${clientLines.join('\n')}</blockquote>`);

  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length > 0) {
    lines.push('', '📦 <b>Состав заказа:</b>');
    items.forEach((it, idx) => {
      const prod = productMap.get(String(it.productId || ''));
      const titleSafe = escapeHtml(it.title);
      const titleHtml =
        SITE_URL && prod
          ? `<a href="${SITE_URL}/product/${encodeURIComponent(String(prod._id))}"><b>${titleSafe}</b></a>`
          : `<b>${titleSafe}</b>`;
      const variant = it.variant ? ` <i>(${escapeHtml(it.variant)})</i>` : '';
      const qty = Number(it.qty) || 1;
      const sum = (Number(it.price) || 0) * qty;
      lines.push(`  ${idx + 1}. ${titleHtml}${variant}\n      ${qty} шт. × ${fmtSum(it.price)} = <b>${fmtSum(sum)}</b>`);
    });
    if (Number(order.totalAmount) > 0) {
      lines.push('', `💰 <b>Итого: ${fmtSum(order.totalAmount)}</b>`);
    }
  }

  if (order.customDetails) {
    lines.push('', `💬 <b>Пожелания / детали:</b>\n<blockquote>${escapeHtml(order.customDetails)}</blockquote>`);
  }

  return lines.join('\n');
}

function buildOrderKeyboard(order) {
  const oid = String(order._id || '');
  const cur = order.status || 'new';
  const rows = [];

  if (oid) {
    const stBtn = (code, label) => ({
      text: cur === code ? `• ${label} •` : label,
      callback_data: `st:${oid}:${code}`
    });
    rows.push([stBtn('processing', '⏳ В работе'), stBtn('shipped', '🚚 Отправлен')]);
    rows.push([stBtn('completed', '✅ Выполнен'), stBtn('cancelled', '❌ Отменён')]);
  }

  const contactRow = [];
  const digits = String(order.phone || '').replace(/\D/g, '');
  if (digits.length >= 9) {
    const waNum = digits.startsWith('998') ? digits : `998${digits.slice(-9)}`;
    contactRow.push({ text: '💬 WhatsApp', url: `https://wa.me/${waNum}` });
  }
  const tgHandle = String(order.telegram || '').trim().replace(/^@/, '');
  if (tgHandle) {
    contactRow.push({ text: '✈️ Telegram', url: `https://t.me/${tgHandle}` });
  }
  if (contactRow.length) rows.push(contactRow);

  if (SITE_URL && /^https:\/\//i.test(SITE_URL)) {
    rows.push([{ text: '📋 Открыть заказы в админке', url: `${SITE_URL}/admin/orders` }]);
  }

  return rows.length ? { inline_keyboard: rows } : undefined;
}

function collectOrderPhotos(order, productMap) {
  const items = Array.isArray(order.items) ? order.items : [];
  const seen = new Set();
  const photos = [];

  for (const it of items) {
    const prod = productMap.get(String(it.productId || ''));
    if (!prod) continue;
    const rawList = [
      ...(Array.isArray(prod.images) ? prod.images : []),
      prod.image,
      prod.catalogSheet
    ].filter(Boolean);

    for (const imgUrl of rawList) {
      const localPath = resolveLocalImagePath(imgUrl);
      if (localPath && !seen.has(localPath)) {
        seen.add(localPath);
        photos.push({ path: localPath, title: prod.title || it.title });
      }
      if (photos.length >= 10) return photos;
    }
  }
  return photos;
}

async function sendOrderToChat(chatId, order) {
  const productMap = await resolveOrderProducts(order);
  const text = buildOrderMessage(order, productMap);
  const reply_markup = buildOrderKeyboard(order);
  const photos = collectOrderPhotos(order, productMap);

  if (photos.length >= 2) {
    await tgUploadMediaGroup(chatId, photos).catch(() => {});
    return tgApiRequest('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(reply_markup ? { reply_markup } : {})
    });
  }

  if (photos.length === 1 && text.length <= 1000) {
    const res = await tgUploadPhoto(chatId, photos[0].path, {
      caption: text,
      parse_mode: 'HTML',
      ...(reply_markup ? { reply_markup } : {})
    });
    if (res && res.ok) return res;
  }

  const msgRes = await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(reply_markup ? { reply_markup } : {})
  });
  if (photos.length === 1) {
    await tgUploadPhoto(chatId, photos[0].path, {
      caption: `🖼 <b>${escapeHtml(photos[0].title)}</b>`,
      parse_mode: 'HTML'
    }).catch(() => {});
  }
  return msgRes;
}

async function notifyOrder(order) {
  if (!BOT_TOKEN || CHAT_IDS.length === 0) return { ok: false, skipped: true };
  if (!order.isCustomDesign && !NOTIFY_ALL) return { ok: false, skipped: true };

  const results = await Promise.allSettled(
    CHAT_IDS.map((chat_id) => sendOrderToChat(chat_id, order))
  );

  const failed = results.filter((r) => r.status === 'rejected' || !r.value?.ok);
  if (failed.length) {
    console.warn('[TelegramBot] Часть уведомлений не доставлена:', failed.length);
  }
  return { ok: failed.length === 0, sent: results.length - failed.length };
}

// ==========================================================================
// КЛИЕНТСКИЙ РЕЖИМ БОТА (УДОБНЫЙ ПОМОЩНИК ДЛЯ ПОКУПАТЕЛЕЙ)
// ==========================================================================
async function sendClientWelcome(chatId, firstName = '') {
  clientSessions.delete(chatId);
  const hi = firstName ? `Привет, <b>${escapeHtml(firstName)}</b>!` : 'Добро пожаловать!';
  const rows = [];
  if (SITE_URL) {
    rows.push([{ text: '🌐 Открыть сайт Memory Print', url: SITE_URL }]);
  }
  rows.push([
    { text: '🛍 Каталог', callback_data: 'cl:cats' },
    { text: '💰 Прайс-лист', callback_data: 'cl:prices' }
  ]);
  rows.push([
    { text: '✨ Заказать свой дизайн', callback_data: 'cl:design' },
    { text: '📞 Контакты', callback_data: 'cl:contacts' }
  ]);

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `🌸 <b>Memory Print</b> — онлайн-типография и студия фотоподарков!\n\n` +
      `${hi} Через этот бот вы можете:\n` +
      `• 🛍 Посмотреть <b>каталог товаров</b> и цены\n` +
      `• 💰 Открыть <b>прайс-лист</b> с фото-листами\n` +
      `• ✨ Оформить <b>заказ со своим дизайном</b> за 1 минуту\n` +
      `• 📦 Проверить <b>статус вашего заказа</b> по номеру\n` +
      `• 🔥 Увидеть актуальные <b>акции и новости</b>\n\n` +
      `Выберите нужный раздел в меню ниже 👇`,
    parse_mode: 'HTML',
    reply_markup: CLIENT_REPLY_KEYBOARD
  });

  if (rows.length) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '⚡️ <b>Быстрый переход:</b>',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: rows }
    });
  }
}

async function sendClientCategories(chatId, editMessageId = null) {
  const [cats, prods] = await Promise.all([
    Category.find({ active: { $ne: false } }).sort({ order: 1 }).lean(),
    Product.find({ active: { $ne: false } }).select('categorySlug').lean()
  ]);

  if (!cats.length) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '🛍 Каталог сейчас обновляется — вы можете посмотреть прайс-лист или оформить индивидуальный заказ!',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💰 Открыть прайс-лист', callback_data: 'cl:prices' }],
          [{ text: '✨ Заказать свой дизайн', callback_data: 'cl:design' }]
        ]
      }
    });
    return;
  }

  const countMap = new Map();
  prods.forEach((p) => countMap.set(p.categorySlug, (countMap.get(p.categorySlug) || 0) + 1));

  const kbRows = [];
  for (let i = 0; i < cats.length; i += 2) {
    const pair = cats.slice(i, i + 2).map((c) => {
      const cnt = countMap.get(c.slug) || 0;
      const label = cnt > 0 ? `${c.shortName || c.name} (${cnt})` : c.shortName || c.name;
      return { text: label, callback_data: `cl:cat:${c.slug}:0` };
    });
    kbRows.push(pair);
  }
  if (SITE_URL) {
    kbRows.push([{ text: '🌐 Весь каталог на сайте', url: `${SITE_URL}/catalog` }]);
  }

  const payload = {
    chat_id: chatId,
    text: '🛍 <b>Каталог Memory Print</b>\n\nВыберите интересующий раздел:',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  };
  if (editMessageId) {
    await tgApiRequest('editMessageText', { ...payload, message_id: editMessageId });
  } else {
    await tgApiRequest('sendMessage', payload);
  }
}

async function sendClientCategoryProducts(chatId, slug, page = 0, editMessageId = null) {
  const PAGE_SIZE = 6;
  const [cat, total] = await Promise.all([
    Category.findOne({ slug }).lean(),
    Product.countDocuments({ categorySlug: slug, active: { $ne: false } })
  ]);

  const catTitle = cat ? cat.name : 'Раздел каталога';
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const items = await Product.find({ categorySlug: slug, active: { $ne: false } })
    .sort({ order: 1, createdAt: -1 })
    .skip(safePage * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const kbRows = [];
  let text = `🛍 <b>${escapeHtml(catTitle)}</b>`;
  if (cat?.description) text += `\n<i>${escapeHtml(cat.description)}</i>`;

  if (items.length === 0) {
    text += '\n\nВ этом разделе товары сейчас наполняются. Вы можете посмотреть цены в прайс-листе или заказать индивидуально!';
    kbRows.push([{ text: '💰 Смотреть прайс-лист', callback_data: 'cl:prices' }]);
    kbRows.push([{ text: '✨ Заказать со своим дизайном', callback_data: 'cl:design' }]);
  } else {
    text += `\n\nВыберите товар, чтобы увидеть фото и подробности (стр. ${safePage + 1}/${totalPages}):`;
    items.forEach((p) => {
      const priceShort = p.priceLabel || fmtSum(p.price);
      kbRows.push([
        { text: `${p.title} · ${priceShort}`, callback_data: `cl:prod:${String(p._id)}` }
      ]);
    });
    if (totalPages > 1) {
      const nav = [];
      if (safePage > 0) nav.push({ text: '⬅️ Назад', callback_data: `cl:cat:${slug}:${safePage - 1}` });
      if (safePage < totalPages - 1) nav.push({ text: 'Вперёд ➡️', callback_data: `cl:cat:${slug}:${safePage + 1}` });
      kbRows.push(nav);
    }
  }
  kbRows.push([{ text: '↩️ Все разделы', callback_data: 'cl:cats' }]);

  const payload = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  };
  if (editMessageId) {
    await tgApiRequest('editMessageText', { ...payload, message_id: editMessageId });
  } else {
    await tgApiRequest('sendMessage', payload);
  }
}

async function sendClientProductDetail(chatId, productId) {
  if (!mongoose.Types.ObjectId.isValid(productId)) return;
  const p = await Product.findById(productId).lean();
  if (!p) {
    await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Товар не найден.' });
    return;
  }

  const lines = [
    `✨ <b>${escapeHtml(p.title)}</b>`,
    `💰 <b>Цена:</b> ${escapeHtml(p.priceLabel || fmtSum(p.price))}`
  ];
  if (Array.isArray(p.variants) && p.variants.length > 0) {
    lines.push('', '<b>Варианты:</b>');
    p.variants.forEach((v) => lines.push(`  • ${escapeHtml(v.label)} — <b>${fmtSum(v.price)}</b>`));
  }
  if (p.description) {
    lines.push('', `<blockquote>${escapeHtml(p.description)}</blockquote>`);
  }

  const kbRows = [
    [{ text: '✨ Заказать этот товар', callback_data: `cl:orderp:${String(p._id)}` }]
  ];
  if (SITE_URL) {
    kbRows.push([{ text: '🌐 Открыть на сайте', url: `${SITE_URL}/product/${String(p._id)}` }]);
  }
  kbRows.push([{ text: '↩️ К разделам каталога', callback_data: 'cl:cats' }]);

  const rawPhotos = [
    ...(Array.isArray(p.images) ? p.images : []),
    p.image,
    p.catalogSheet
  ].filter(Boolean);
  const uniquePaths = [];
  const seen = new Set();
  for (const u of rawPhotos) {
    const abs = resolveLocalImagePath(u);
    if (abs && !seen.has(abs)) {
      seen.add(abs);
      uniquePaths.push({ path: abs });
    }
  }

  const text = lines.join('\n');
  const reply_markup = { inline_keyboard: kbRows };

  if (uniquePaths.length >= 2) {
    await tgUploadMediaGroup(chatId, uniquePaths.slice(0, 10)).catch(() => {});
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup
    });
    return;
  }

  if (uniquePaths.length === 1 && text.length <= 1000) {
    const res = await tgUploadPhoto(chatId, uniquePaths[0].path, {
      caption: text,
      parse_mode: 'HTML',
      reply_markup
    });
    if (res && res.ok) return;
  }

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup
  });
}

async function sendClientPricesList(chatId, editMessageId = null) {
  const groups = await PriceGroup.find({}).sort({ order: 1 }).lean();
  if (!groups.length) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '💰 Прайс-лист сейчас обновляется — напишите нам для расчёта цены!'
    });
    return;
  }

  const kbRows = groups.map((g) => [
    { text: `${g.categoryTitle} (${(g.items || []).length})`, callback_data: `cl:price:${String(g._id)}` }
  ]);
  if (SITE_URL) {
    kbRows.push([{ text: '🌐 Калькулятор цен на сайте', url: `${SITE_URL}/prices` }]);
  }

  const payload = {
    chat_id: chatId,
    text: '💰 <b>Прайс-лист Memory Print</b>\n\nВыберите раздел, чтобы увидеть цены и фото-лист:',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  };
  if (editMessageId) {
    await tgApiRequest('editMessageText', { ...payload, message_id: editMessageId });
  } else {
    await tgApiRequest('sendMessage', payload);
  }
}

async function sendClientPriceGroup(chatId, groupId) {
  if (!mongoose.Types.ObjectId.isValid(groupId)) return;
  const g = await PriceGroup.findById(groupId).lean();
  if (!g) return;

  const lines = [`💰 <b>${escapeHtml(g.categoryTitle)}</b>`];
  if (g.note) lines.push(`<i>${escapeHtml(g.note)}</i>`);
  lines.push('');

  (g.items || []).forEach((it, idx) => {
    const det = it.details ? ` <i>(${escapeHtml(it.details)})</i>` : '';
    lines.push(`${idx + 1}. <b>${escapeHtml(it.name)}</b>${det}\n    💵 ${escapeHtml(it.priceLabel)}`);
  });

  const text = lines.join('\n');
  const reply_markup = {
    inline_keyboard: [
      [{ text: '✨ Заказать по этому прайсу', callback_data: 'cl:design' }],
      [{ text: '↩️ Все разделы прайса', callback_data: 'cl:prices' }]
    ]
  };

  const sheetPath = resolveLocalImagePath(g.catalogImage);
  if (sheetPath) {
    await tgUploadPhoto(chatId, sheetPath, {
      caption: `📄 <b>${escapeHtml(g.categoryTitle)}</b>`,
      parse_mode: 'HTML'
    }).catch(() => {});
  }

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup
  });
}

async function sendClientBanners(chatId) {
  const banners = await Banner.find({ active: { $ne: false } }).sort({ order: 1 }).limit(5).lean();
  if (!banners.length) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '🔥 Сейчас новых акций нет — следите за обновлениями на сайте и в нашем Instagram!',
      parse_mode: 'HTML',
      reply_markup: CLIENT_REPLY_KEYBOARD
    });
    return;
  }

  for (const b of banners) {
    const lines = [
      b.badgeText ? `🔥 <b>${escapeHtml(b.badgeText)}</b>` : '🔥 <b>Акция Memory Print</b>',
      b.title ? `\n<b>${escapeHtml(b.title)}</b>` : '',
      b.subtitle ? `\n${escapeHtml(b.subtitle)}` : ''
    ].filter(Boolean);
    const caption = lines.join('');
    const kb = [];
    if (b.buttonLink && /^https?:\/\//i.test(b.buttonLink)) {
      kb.push([{ text: b.buttonText || 'Подробнее', url: b.buttonLink }]);
    } else if (SITE_URL) {
      kb.push([{ text: b.buttonText || 'Открыть на сайте', url: SITE_URL }]);
    }
    const imgPath = resolveLocalImagePath(b.image);
    if (imgPath && caption.length <= 1000) {
      await tgUploadPhoto(chatId, imgPath, {
        caption,
        parse_mode: 'HTML',
        ...(kb.length ? { reply_markup: { inline_keyboard: kb } } : {})
      }).catch(() => {});
    } else {
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: caption,
        parse_mode: 'HTML',
        ...(kb.length ? { reply_markup: { inline_keyboard: kb } } : {})
      });
    }
  }
}

async function sendClientContacts(chatId) {
  const s = (await Settings.findOne({ key: 'main' }).lean()) || {};
  const tgUser = String(s.telegram || process.env.TELEGRAM_USERNAME || 'memoryprint_uz').replace(/^@/, '');
  const igUser = String(s.instagram || process.env.INSTAGRAM_USERNAME || 'memoryprint_uz').replace(/^@/, '');
  const waNum = String(s.whatsapp || process.env.WHATSAPP_PHONE || '998930005338').replace(/\D/g, '');
  const phoneDisp = s.phoneDisplay || process.env.PHONE_DISPLAY || '+998 93 000 53 38';
  const city = s.city || process.env.CITY_NAME || 'г. Бухара';
  const hours = s.workingHours || 'Ежедневно 09:00–20:00';

  const text =
    `📞 <b>Контакты Memory Print</b>\n\n` +
    `<blockquote>` +
    `📍 <b>Город:</b> ${escapeHtml(city)}\n` +
    `🕒 <b>Режим работы:</b> ${escapeHtml(hours)}\n` +
    `📞 <b>Телефон:</b> <code>${escapeHtml(phoneDisp)}</code>\n` +
    `✈️ <b>Telegram:</b> @${escapeHtml(tgUser)}\n` +
    `📸 <b>Instagram:</b> @${escapeHtml(igUser)}` +
    `</blockquote>`;

  const kb = [
    [
      { text: '✈️ Написать в Telegram', url: `https://t.me/${tgUser}` },
      { text: '💬 WhatsApp', url: `https://wa.me/${waNum}` }
    ],
    [{ text: '📸 Instagram', url: `https://instagram.com/${igUser}` }]
  ];
  if (SITE_URL) {
    kb.push([{ text: '🌐 Открыть сайт', url: SITE_URL }]);
  }

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kb }
  });
}

async function startClientDesignFlow(chatId, productTitle = '') {
  clientSessions.set(chatId, { step: 'design_desc', productTitle });
  const intro = productTitle
    ? `✨ <b>Заказ: ${escapeHtml(productTitle)}</b>\n\nНапишите ваши пожелания (размер, количество, надпись или описание идеи):`
    : `✨ <b>Индивидуальный заказ (Свой дизайн)</b>\n\nОпишите, что вы хотите заказать (товар, размер, количество, пожелания):`;

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: `${intro}\n\n<i>Для отмены нажмите «❌ Отмена»</i>`,
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '❌ Отмена' }]],
      resize_keyboard: true
    }
  });
}

async function handleClientOrderTrack(chatId, rawInput) {
  const num = String(rawInput || '').trim().toUpperCase();
  const order = await Order.findOne({ orderNumber: num }).lean();
  if (!order) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `🔍 Заказ <code>${escapeHtml(num)}</code> не найден.\nПроверьте номер (например <code>MP-141059</code>) и попробуйте снова.`,
      parse_mode: 'HTML',
      reply_markup: CLIENT_REPLY_KEYBOARD
    });
    return;
  }

  const st = STATUS_META[order.status] || STATUS_META.new;
  const itemsLines = (order.items || [])
    .map((i, idx) => `${idx + 1}. ${escapeHtml(i.title)}${i.variant ? ` (${escapeHtml(i.variant)})` : ''} × ${i.qty}`)
    .join('\n');

  const text =
    `📦 <b>Заказ <code>${escapeHtml(order.orderNumber)}</code></b>\n\n` +
    `${st.icon} <b>Статус:</b> ${st.label}\n` +
    `🕒 <b>Оформлен:</b> ${escapeHtml(fmtTime(order.createdAt))}\n` +
    (itemsLines ? `\n<b>Состав:</b>\n${itemsLines}\n` : '') +
    (Number(order.totalAmount) > 0 ? `\n💰 <b>Сумма:</b> ${fmtSum(order.totalAmount)}` : '');

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: CLIENT_REPLY_KEYBOARD
  });
}

async function handleClientMessage(msg) {
  const chatId = String(msg.chat.id);
  const t = String(msg.text || msg.caption || '').trim();
  const contactPhone = msg.contact?.phone_number ? String(msg.contact.phone_number).trim() : '';
  const firstName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || 'Клиент';
  const username = msg.from?.username ? `@${msg.from.username}` : '';

  if (t === '/admin' && isAdminChat(chatId)) {
    adminInClientMode.delete(chatId);
    clientSessions.delete(chatId);
    await handleAdminMessage(chatId, '/menu');
    return;
  }

  if (t === '/start' || t === '/menu' || t === '❌ Отмена') {
    clientSessions.delete(chatId);
    await sendClientWelcome(chatId, msg.from?.first_name || '');
    return;
  }

  // Обработка активного диалога клиента
  const sess = clientSessions.get(chatId);
  if (sess) {
    if (sess.step === 'track') {
      clientSessions.delete(chatId);
      await handleClientOrderTrack(chatId, t);
      return;
    }

    if (sess.step === 'design_desc') {
      if (!t) {
        await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Пожалуйста, напишите текстом описание заказа.' });
        return;
      }
      sess.details = t;
      sess.step = 'design_phone';
      clientSessions.set(chatId, sess);
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '📞 Отлично! Теперь отправьте ваш <b>номер телефона</b> (нажмите кнопку ниже или введите вручную):',
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [
            [{ text: '📱 Отправить мой номер', request_contact: true }],
            [{ text: '❌ Отмена' }]
          ],
          resize_keyboard: true
        }
      });
      return;
    }

    if (sess.step === 'design_phone') {
      const phone = contactPhone || t;
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 9) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Пожалуйста, укажите корректный номер телефона (минимум 9 цифр) или нажмите «📱 Отправить мой номер».'
        });
        return;
      }

      const orderNumber = `MP-${String(Date.now()).slice(-6)}`;
      const created = await Order.create({
        orderNumber,
        customerName: firstName,
        phone: phone.startsWith('+') ? phone : `+${digits.startsWith('998') ? digits : `998${digits.slice(-9)}`}`,
        telegram: username,
        city: 'г. Бухара',
        deliveryMethod: '',
        isCustomDesign: true,
        customDetails: sess.details || '',
        items: sess.productTitle
          ? [{ title: sess.productTitle, variant: 'Свой дизайн', price: 0, qty: 1 }]
          : [{ title: 'Индивидуальный заказ (бот)', variant: 'Свой дизайн', price: 0, qty: 1 }],
        totalAmount: 0,
        channel: 'telegram_bot',
        status: 'new'
      });

      clientSessions.delete(chatId);
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `✅ <b>Заявка <code>${orderNumber}</code> принята!</b>\n\n` +
          `Наш дизайнер уже получил ваше сообщение и свяжется с вами в ближайшее время.\n` +
          `Статус заказа вы всегда можете проверить по кнопке <b>«📦 Статус заказа»</b>.`,
        parse_mode: 'HTML',
        reply_markup: CLIENT_REPLY_KEYBOARD
      });

      // Отправляем уведомление всем админам!
      notifyOrder(created.toObject()).catch(() => {});
      return;
    }
  }

  // Кнопки главного клиентского меню
  if (t === '🛍 Каталог' || t === '/catalog') {
    await sendClientCategories(chatId);
    return;
  }
  if (t === '💰 Прайс-лист' || t === '/prices') {
    await sendClientPricesList(chatId);
    return;
  }
  if (t === '✨ Заказать дизайн' || t === '/design') {
    await startClientDesignFlow(chatId);
    return;
  }
  if (t === '📦 Статус заказа' || t === '/track') {
    clientSessions.set(chatId, { step: 'track' });
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '📦 Введите <b>номер вашего заказа</b> (например <code>MP-141059</code>):',
      parse_mode: 'HTML',
      reply_markup: {
        keyboard: [[{ text: '❌ Отмена' }]],
        resize_keyboard: true
      }
    });
    return;
  }
  if (t === '🔥 Акции и новости' || t === '/promos') {
    await sendClientBanners(chatId);
    return;
  }
  if (t === '📞 Контакты' || t === '/contacts') {
    await sendClientContacts(chatId);
    return;
  }

  // Если клиент просто прислал номер заказа MP-...
  if (/^MP-\d+/i.test(t)) {
    await handleClientOrderTrack(chatId, t);
    return;
  }

  // Подсказка по умолчанию
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: 'Выберите нужный раздел в меню ниже 👇 Или нажмите <b>«✨ Заказать дизайн»</b>, чтобы оставить заявку!',
    parse_mode: 'HTML',
    reply_markup: CLIENT_REPLY_KEYBOARD
  });
}

// ==========================================================================
// АДМИН-СПИСКИ, СТАТИСТИКА И ПОИСК В БОТЕ
// ==========================================================================
async function renderOrdersListMessage(chatId, mode = 'custom', page = 0, editMessageId = null) {
  const PAGE_SIZE = 8;
  const query = {};
  let title = '📋 Заказы';

  if (mode === 'custom') {
    query.isCustomDesign = true;
    query.status = { $nin: ['completed', 'cancelled'] };
    title = '🎨 Индивидуальные заказы (в работе)';
  } else if (mode === 'regular') {
    query.isCustomDesign = { $ne: true };
    query.status = { $nin: ['completed', 'cancelled'] };
    title = '📦 Обычные заказы (в работе)';
  } else if (mode === 'new') {
    query.status = 'new';
    title = '🆕 Новые необработанные заявки';
  } else if (mode === 'completed') {
    query.status = 'completed';
    title = '✅ Выполненные заказы';
  } else if (mode === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    query.createdAt = { $gte: start };
    title = '📋 Заказы за сегодня';
  }

  const total = await Order.countDocuments(query);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const orders = await Order.find(query)
    .sort({ createdAt: -1 })
    .skip(safePage * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const lines = [
    `<b>${title}</b>`,
    `Всего: <b>${total}</b>  ·  Стр. ${safePage + 1} из ${totalPages}`,
    ''
  ];

  const kbRows = [];

  if (orders.length === 0) {
    lines.push('<i>В этом списке пока нет заказов.</i>');
  } else {
    lines.push('<i>Нажмите на заказ ниже, чтобы открыть карточку, фото и сменить статус:</i>');
    orders.forEach((o) => {
      const st = STATUS_META[o.status] || STATUS_META.new;
      const typeIco = o.isCustomDesign ? '🎨' : '📦';
      const shortName = String(o.customerName || 'Клиент').slice(0, 16);
      const sumShort = `${Number(o.totalAmount || 0).toLocaleString('ru-RU')} сум`;
      kbRows.push([
        {
          text: `${st.icon}${typeIco} ${o.orderNumber} · ${shortName} · ${sumShort}`,
          callback_data: `ord:${String(o._id)}`
        }
      ]);
    });
  }

  const navRow = [];
  if (safePage > 0) navRow.push({ text: '⬅️ Назад', callback_data: `lst:${mode}:${safePage - 1}` });
  navRow.push({ text: '🔄 Обновить', callback_data: `lst:${mode}:${safePage}` });
  if (safePage < totalPages - 1) navRow.push({ text: 'Вперёд ➡️', callback_data: `lst:${mode}:${safePage + 1}` });
  kbRows.push(navRow);

  const payload = {
    chat_id: chatId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  };

  if (editMessageId) {
    await tgApiRequest('editMessageText', { ...payload, message_id: editMessageId });
  } else {
    await tgApiRequest('sendMessage', payload);
  }
}

async function sendAdminStats(chatId, editMessageId = null) {
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);

  const [orders, prodCount, catCount, bannerCount, priceCount] = await Promise.all([
    Order.find({}).select('status isCustomDesign totalAmount createdAt').lean(),
    Product.countDocuments({}),
    Category.countDocuments({}),
    Banner.countDocuments({}),
    PriceGroup.countDocuments({})
  ]);

  const customCnt = orders.filter((o) => o.isCustomDesign).length;
  const regularCnt = orders.length - customCnt;
  const todayOrders = orders.filter((o) => o.createdAt && new Date(o.createdAt) >= startToday);

  const bySt = { new: 0, processing: 0, shipped: 0, completed: 0, cancelled: 0 };
  let totalRev = 0;
  let todayRev = 0;

  orders.forEach((o) => {
    if (bySt[o.status] !== undefined) bySt[o.status] += 1;
    if (o.status !== 'cancelled') {
      totalRev += Number(o.totalAmount) || 0;
      if (o.createdAt && new Date(o.createdAt) >= startToday) {
        todayRev += Number(o.totalAmount) || 0;
      }
    }
  });

  const text = [
    '📊 <b>Статистика Memory Print</b>',
    '',
    '<blockquote>' +
      `📦 <b>Всего заказов:</b> ${orders.length}\n` +
      `  • 🎨 Свой дизайн: <b>${customCnt}</b>\n` +
      `  • 🛍 Обычные: <b>${regularCnt}</b>\n` +
      `  • 📅 За сегодня: <b>${todayOrders.length}</b>` +
      '</blockquote>',
    '',
    '<b>По статусам:</b>',
    `  🆕 Новые: <b>${bySt.new}</b>  |  ⏳ В работе: <b>${bySt.processing}</b>`,
    `  🚚 Отправлены: <b>${bySt.shipped}</b>  |  ✅ Выполнены: <b>${bySt.completed}</b>`,
    `  ❌ Отменены: <b>${bySt.cancelled}</b>`,
    '',
    `💰 <b>Сумма заказов:</b> ${fmtSum(totalRev)}`,
    `💵 <b>За сегодня:</b> ${fmtSum(todayRev)}`,
    '',
    `🗂 <b>Каталог:</b> ${prodCount} тов. · ${catCount} разд. · ${priceCount} прайс. · ${bannerCount} банн.`
  ].join('\n');

  const kb = {
    inline_keyboard: [
      [
        { text: '🎨 Свой дизайн', callback_data: 'lst:custom:0' },
        { text: '📦 Обычные', callback_data: 'lst:regular:0' }
      ],
      [
        { text: '🆕 Новые', callback_data: 'lst:new:0' },
        { text: '✅ Выполненные', callback_data: 'lst:completed:0' },
        { text: '🔄', callback_data: 'stats:refresh' }
      ]
    ]
  };

  if (editMessageId) {
    await tgApiRequest('editMessageText', {
      chat_id: chatId,
      message_id: editMessageId,
      text,
      parse_mode: 'HTML',
      reply_markup: kb
    });
  } else {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup: kb
    });
  }
}

async function handleOrderSearch(chatId, rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(escaped, 'i');

  const found = await Order.find({
    $or: [{ orderNumber: rx }, { customerName: rx }, { phone: rx }, { telegram: rx }, { city: rx }]
  })
    .sort({ createdAt: -1 })
    .limit(8)
    .lean();

  if (found.length === 0) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `🔍 По запросу «<b>${escapeHtml(q)}</b>» заказов не найдено.`,
      parse_mode: 'HTML',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  if (found.length === 1) {
    await sendOrderToChat(chatId, found[0]);
    return;
  }

  const kbRows = found.map((o) => {
    const st = STATUS_META[o.status] || STATUS_META.new;
    const typeIco = o.isCustomDesign ? '🎨' : '📦';
    return [
      {
        text: `${st.icon}${typeIco} ${o.orderNumber} · ${String(o.customerName || '').slice(0, 16)} · ${fmtSum(o.totalAmount)}`,
        callback_data: `ord:${String(o._id)}`
      }
    ];
  });

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: `🔍 Найдено заказов по запросу «<b>${escapeHtml(q)}</b>»: <b>${found.length}</b>`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  });
}

async function handleAdminMessage(chatId, text) {
  const t = String(text || '').trim();

  if (t === '/client') {
    adminInClientMode.add(chatId);
    await sendClientWelcome(chatId, 'Админ (режим клиента · /admin чтобы вернуться)');
    return;
  }

  if (t === '/start' || t === '/menu' || t === '/admin') {
    awaitingSearch.delete(chatId);
    adminInClientMode.delete(chatId);
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text:
        `✅ <b>Админ-бот Memory Print готов к работе!</b>\n\n` +
        `Выберите раздел на клавиатуре ниже:\n` +
        `• 🎨 <b>Свой дизайн</b> — активные индивидуальные заявки\n` +
        `• 📦 <b>Обычные заказы</b> — активные готовые заказы\n` +
        `• 🆕 <b>Новые заявки</b> — требуют обработки\n` +
        `• ✅ <b>Выполненные</b> — архив завершённых заказов\n` +
        `• 📊 <b>Статистика</b> — сводка по заказам и выручке\n` +
        `• 🔍 <b>Поиск заказа</b> — ищет по всем заказам (включая выполненные)\n\n` +
        `<i>Команда /client — посмотреть бот глазами клиента.</i>`,
      parse_mode: 'HTML',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  if (t === '/id') {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `Ваш <code>TELEGRAM_CHAT_ID</code>: <code>${chatId}</code>`,
      parse_mode: 'HTML',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  if (t === '🎨 Свой дизайн' || t === '/custom') {
    awaitingSearch.delete(chatId);
    await renderOrdersListMessage(chatId, 'custom', 0);
    return;
  }

  if (t === '📦 Обычные заказы' || t === '/regular') {
    awaitingSearch.delete(chatId);
    await renderOrdersListMessage(chatId, 'regular', 0);
    return;
  }

  if (t === '🆕 Новые заявки' || t === '/new') {
    awaitingSearch.delete(chatId);
    await renderOrdersListMessage(chatId, 'new', 0);
    return;
  }

  if (t === '✅ Выполненные' || t === '/completed') {
    awaitingSearch.delete(chatId);
    await renderOrdersListMessage(chatId, 'completed', 0);
    return;
  }

  if (t === '📋 Сегодня' || t === '/today') {
    awaitingSearch.delete(chatId);
    await renderOrdersListMessage(chatId, 'today', 0);
    return;
  }

  if (t === '📊 Статистика' || t === '/stats') {
    awaitingSearch.delete(chatId);
    await sendAdminStats(chatId);
    return;
  }

  if (t === '🔍 Поиск заказа' || t === '/search') {
    awaitingSearch.add(chatId);
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '🔍 Введите <b>номер заказа</b> (например <code>MP-441580</code>), <b>имя клиента</b> или <b>телефон</b>:',
      parse_mode: 'HTML',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  if (awaitingSearch.has(chatId) || /^MP-\d+/i.test(t)) {
    awaitingSearch.delete(chatId);
    await handleOrderSearch(chatId, t);
    return;
  }

  if (t.length >= 3 && !t.startsWith('/')) {
    await handleOrderSearch(chatId, t);
  }
}

async function handleCallbackQuery(cb) {
  const chatId = String(cb.message?.chat?.id || '');
  const msgId = cb.message?.message_id;
  const data = String(cb.data || '');
  if (!chatId) return;

  try {
    // 1. Клиентские коллбэки (доступны ВСЕМ пользователям!)
    if (data.startsWith('cl:')) {
      if (data === 'cl:cats') {
        await sendClientCategories(chatId, cb.message?.photo ? null : msgId);
      } else if (data.startsWith('cl:cat:')) {
        const parts = data.split(':');
        await sendClientCategoryProducts(chatId, parts[2], Number(parts[3]) || 0, cb.message?.photo ? null : msgId);
      } else if (data.startsWith('cl:prod:')) {
        await sendClientProductDetail(chatId, data.slice(8));
      } else if (data === 'cl:prices') {
        await sendClientPricesList(chatId, cb.message?.photo ? null : msgId);
      } else if (data.startsWith('cl:price:')) {
        await sendClientPriceGroup(chatId, data.slice(9));
      } else if (data === 'cl:design') {
        await startClientDesignFlow(chatId);
      } else if (data.startsWith('cl:orderp:')) {
        const pid = data.slice(10);
        const prod = mongoose.Types.ObjectId.isValid(pid) ? await Product.findById(pid).select('title').lean() : null;
        await startClientDesignFlow(chatId, prod?.title || '');
      } else if (data === 'cl:contacts') {
        await sendClientContacts(chatId);
      }
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    // 2. Админские коллбэки (строго только для TELEGRAM_CHAT_ID!)
    if (!isAdminChat(chatId)) {
      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Доступ только для администраторов',
        show_alert: true
      });
      return;
    }

    if (data.startsWith('lst:')) {
      const [, mode, pageStr] = data.split(':');
      await renderOrdersListMessage(chatId, mode, Number(pageStr) || 0, msgId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data === 'stats:refresh') {
      await sendAdminStats(chatId, msgId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Обновлено' });
      return;
    }

    if (data.startsWith('ord:')) {
      const oid = data.slice(4);
      if (mongoose.Types.ObjectId.isValid(oid)) {
        const order = await Order.findById(oid).lean();
        if (order) {
          await sendOrderToChat(chatId, order);
          await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
          return;
        }
      }
      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Заказ не найден или удалён',
        show_alert: true
      });
      return;
    }

    if (data.startsWith('st:')) {
      const [, oid, nextStatus] = data.split(':');
      if (!mongoose.Types.ObjectId.isValid(oid) || !STATUS_META[nextStatus]) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Ошибка статуса' });
        return;
      }
      const updated = await Order.findByIdAndUpdate(oid, { status: nextStatus }, { new: true }).lean();
      if (!updated) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Заказ не найден' });
        return;
      }
      const productMap = await resolveOrderProducts(updated);
      const newText = buildOrderMessage(updated, productMap);
      const newKb = buildOrderKeyboard(updated);

      if (cb.message?.photo) {
        await tgApiRequest('editMessageCaption', {
          chat_id: chatId,
          message_id: msgId,
          caption: newText,
          parse_mode: 'HTML',
          reply_markup: newKb
        });
      } else {
        await tgApiRequest('editMessageText', {
          chat_id: chatId,
          message_id: msgId,
          text: newText,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          reply_markup: newKb
        });
      }
      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: `Статус: ${STATUS_META[nextStatus].label}`
      });
    }
  } catch (err) {
    console.error('[TelegramBot] callback error:', err.message || err);
    await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  }
}

let pollingStarted = false;
let pollOffset = 0;

function startBotPolling() {
  if (!BOT_TOKEN || pollingStarted) return;
  pollingStarted = true;
  console.log('🤖 Telegram-бот Memory Print (клиент + админ) активен.');

  tgApiRequest('setMyCommands', {
    commands: [
      { command: 'start', description: 'Главное меню' },
      { command: 'catalog', description: 'Каталог товаров' },
      { command: 'prices', description: 'Прайс-лист' },
      { command: 'design', description: 'Заказать свой дизайн' },
      { command: 'track', description: 'Проверить статус заказа' },
      { command: 'contacts', description: 'Контакты студии' }
    ]
  }).catch(() => {});

  const poll = async () => {
    try {
      const res = await tgApiRequest('getUpdates', {
        offset: pollOffset,
        timeout: 25,
        allowed_updates: ['message', 'callback_query']
      });
      if (res && res.ok && Array.isArray(res.result)) {
        for (const upd of res.result) {
          pollOffset = Math.max(pollOffset, Number(upd.update_id) + 1);
          if (upd.callback_query) {
            await handleCallbackQuery(upd.callback_query);
            continue;
          }
          const msg = upd.message;
          if (!msg || !msg.chat?.id) continue;
          const cid = String(msg.chat.id);
          const txt = String(msg.text || msg.caption || '').trim();

          if (isAdminChat(cid) && !adminInClientMode.has(cid)) {
            if (txt) await handleAdminMessage(cid, txt);
          } else {
            await handleClientMessage(msg);
          }
        }
      }
    } catch {
      // Тихо повторяем при сетевом сбое
    }
    setTimeout(poll, 1500);
  };

  setTimeout(poll, 1200);
}

module.exports = {
  notifyOrder,
  startBotPolling,
  isConfigured: () => Boolean(BOT_TOKEN && CHAT_IDS.length > 0)
};
