const fs = require('fs');
const path = require('path');
const https = require('https');
const mongoose = require('mongoose');
const { Order, Product, Category, Banner, PriceGroup } = require('../models/schemas');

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

// Состояние ожидания поискового запроса для каждого chat_id
const awaitingSearch = new Set();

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
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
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
    lines.push('', `💰 <b>Итого: ${fmtSum(order.totalAmount)}</b>`);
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

  // Быстрая смена статуса в 1 клик прямо из Telegram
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

  // Если у товара/заказа несколько фото (2–10) — отправляем все фото сразу одним альбомом + карточку заказа с кнопками!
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

  // Если ровно 1 фото и текст помещается в подпись (<= 1000 символов) — фото + карточка одним сообщением
  if (photos.length === 1 && text.length <= 1000) {
    const res = await tgUploadPhoto(chatId, photos[0].path, {
      caption: text,
      parse_mode: 'HTML',
      ...(reply_markup ? { reply_markup } : {})
    });
    if (res && res.ok) return res;
  }

  // Запасной вариант: текстовая карточка + фото отдельно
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

// ==================== АДМИН-СПИСКИ, СТАТИСТИКА И ПОИСК В БОТЕ ====================
async function renderOrdersListMessage(chatId, mode = 'custom', page = 0, editMessageId = null) {
  const PAGE_SIZE = 6;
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

  if (t === '/start' || t === '/menu') {
    awaitingSearch.delete(chatId);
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
        `• 🔍 <b>Поиск заказа</b> — ищет по всем заказам (включая выполненные)`,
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

  // Любой другой текст тоже удобно искать по заказам
  if (t.length >= 3 && !t.startsWith('/')) {
    await handleOrderSearch(chatId, t);
  }
}

async function handleCallbackQuery(cb) {
  const chatId = cb.message?.chat?.id;
  const msgId = cb.message?.message_id;
  const data = String(cb.data || '');

  if (!chatId || !isAdminChat(chatId)) {
    await tgApiRequest('answerCallbackQuery', {
      callback_query_id: cb.id,
      text: 'Доступ только для администраторов',
      show_alert: true
    });
    return;
  }

  try {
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

      // Обновляем либо caption (если сообщение с фото), либо text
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
  console.log('🤖 Telegram-бот Memory Print (админ-меню + уведомления) активен.');

  // Регистрируем команды в меню "/" Telegram
  tgApiRequest('setMyCommands', {
    commands: [
      { command: 'menu', description: 'Открыть админ-меню' },
      { command: 'custom', description: 'Заказы «Свой дизайн»' },
      { command: 'regular', description: 'Обычные (готовые) заказы' },
      { command: 'new', description: 'Новые заявки' },
      { command: 'completed', description: 'Выполненные заказы' },
      { command: 'today', description: 'Заказы за сегодня' },
      { command: 'stats', description: 'Статистика и выручка' },
      { command: 'search', description: 'Поиск заказа' }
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
          const txt = String(msg.text || '').trim();
          if (!txt) continue;

          if (isAdminChat(cid)) {
            await handleAdminMessage(cid, txt);
          } else if (txt === '/start' || txt === '/id') {
            await tgApiRequest('sendMessage', {
              chat_id: cid,
              text:
                `👋 <b>Бот Memory Print</b>\n\n` +
                `Доступ к заказам открыт только администраторам.\n` +
                `Ваш <code>TELEGRAM_CHAT_ID</code>: <code>${cid}</code>`,
              parse_mode: 'HTML'
            });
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
