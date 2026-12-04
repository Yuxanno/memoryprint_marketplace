const fs = require('fs');
const path = require('path');
const https = require('https');
const mongoose = require('mongoose');
const { Order, Product, Category, Banner, PriceGroup, Settings, Agent } = require('../models/schemas');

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

function getClientKeyboard(isApprovedAgent = false) {
  return {
    keyboard: [
      [{ text: '🌐 Открыть сайт' }, { text: '📦 Статус заказа' }],
      [
        { text: '💬 Написать менеджеру' },
        { text: isApprovedAgent ? '💼 Кабинет агента' : '🤝 Стать агентом' }
      ]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

// Состояния диалогов
const awaitingSearch = new Set(); // админ ждёт поисковый запрос
const adminInClientMode = new Set(); // если админ хочет посмотреть режим клиента (/client -> /admin)
const clientSessions = new Map(); // chatId -> { step: 'track' | 'agent_name_city' | 'agent_phone' | 'lead_client' | 'lead_details', ... }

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
  if (order.agentName) {
    clientLines.push(`🤝 <b>Агент:</b> ${escapeHtml(order.agentName)}`);
  }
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
// КЛИЕНТСКИЙ РЕЖИМ: МИНИМАЛИЗМ-ВИЗИТКА + КАБИНЕТ ТОРГОВОГО АГЕНТА (12%–20%)
// ==========================================================================
function getPublicSiteUrl() {
  return SITE_URL || 'http://189.74.101.30';
}

async function getStudioContacts() {
  const s = (await Settings.findOne({ key: 'main' }).lean()) || {};
  return {
    tgUser: String(s.telegram || process.env.TELEGRAM_USERNAME || 'memoryprint_uz').replace(/^@/, ''),
    igUser: String(s.instagram || process.env.INSTAGRAM_USERNAME || 'memoryprint_uz').replace(/^@/, ''),
    waNum: String(s.whatsapp || process.env.WHATSAPP_PHONE || '998930005338').replace(/\D/g, ''),
    phoneDisp: s.phoneDisplay || process.env.PHONE_DISPLAY || '+998 93 000 53 38',
    city: s.city || process.env.CITY_NAME || 'г. Бухара',
    hours: s.workingHours || 'Ежедневно 09:00–20:00'
  };
}

async function getAgentByChatId(chatId) {
  try {
    return await Agent.findOne({ chatId: String(chatId) }).lean();
  } catch {
    return null;
  }
}

function calcAgentTier(completedMonthCount) {
  const n = Number(completedMonthCount) || 0;
  if (n >= 30) {
    return { percent: 20, icon: '🥇', title: 'Топ-агент (VIP)', nextTarget: null, nextPercent: null };
  }
  if (n >= 15) {
    return { percent: 15, icon: '🥈', title: 'Активный агент', nextTarget: 30, nextPercent: 20 };
  }
  return { percent: 12, icon: '🥉', title: 'Начинающий агент', nextTarget: 15, nextPercent: 15 };
}

async function sendClientWelcome(chatId, firstName = '') {
  clientSessions.delete(chatId);
  const [agent, contacts] = await Promise.all([
    getAgentByChatId(chatId),
    getStudioContacts()
  ]);
  const isApproved = agent?.status === 'approved';
  const siteUrl = getPublicSiteUrl();
  const hi = firstName ? `Привет, <b>${escapeHtml(firstName)}</b>!` : 'Добро пожаловать!';

  const text =
    `🌸 <b>Memory Print</b> — типография и студия фотоподарков\n\n` +
    `${hi}\n` +
    `• 🌐 Весь каталог и цены — на нашем сайте\n` +
    `• 📦 Проверить статус заказа по номеру <code>MP-...</code>\n` +
    `• 💬 Быстрая связь с менеджером\n` +
    `• 🤝 Партнёрская программа для агентов — <b>доход 12%–20%</b>\n\n` +
    `Выберите действие в меню ниже 👇`;

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: getClientKeyboard(isApproved)
  });

  const inlineRows = [
    [{ text: '🌐 Открыть сайт Memory Print', url: siteUrl }],
    [{ text: '💬 Написать менеджеру', url: `https://t.me/${contacts.tgUser}` }],
    [
      isApproved
        ? { text: '💼 Открыть Кабинет агента', callback_data: 'ag:cabinet' }
        : { text: '🤝 Стать агентом (12%–20%)', callback_data: 'ag:info' }
    ]
  ];

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: '⚡️ <b>Быстрые ссылки:</b>',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineRows }
  });
}

async function sendClientSiteLink(chatId) {
  const siteUrl = getPublicSiteUrl();
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `🌐 <b>Сайт Memory Print</b>\n\n` +
      `Весь актуальный каталог, прайс-лист, фото товаров и оформление заказа доступны на нашем сайте:\n` +
      `<a href="${siteUrl}">${escapeHtml(siteUrl)}</a>`,
    parse_mode: 'HTML',
    disable_web_page_preview: false,
    reply_markup: {
      inline_keyboard: [[{ text: '🌐 Перейти в магазин', url: siteUrl }]]
    }
  });
}

async function sendClientContacts(chatId) {
  const c = await getStudioContacts();
  const siteUrl = getPublicSiteUrl();

  const text =
    `💬 <b>Связаться с менеджером Memory Print</b>\n\n` +
    `<blockquote>` +
    `📍 <b>Город:</b> ${escapeHtml(c.city)}\n` +
    `🕒 <b>Режим работы:</b> ${escapeHtml(c.hours)}\n` +
    `📞 <b>Телефон:</b> <code>${escapeHtml(c.phoneDisp)}</code>\n` +
    `✈️ <b>Telegram:</b> @${escapeHtml(c.tgUser)}\n` +
    `📸 <b>Instagram:</b> @${escapeHtml(c.igUser)}` +
    `</blockquote>`;

  const kb = [
    [
      { text: '✈️ Написать в Telegram', url: `https://t.me/${c.tgUser}` },
      { text: '💬 WhatsApp', url: `https://wa.me/${c.waNum}` }
    ],
    [
      { text: '📸 Instagram', url: `https://instagram.com/${c.igUser}` },
      { text: '🌐 Открыть сайт', url: siteUrl }
    ]
  ];

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kb }
  });
}

async function handleClientOrderTrack(chatId, rawInput) {
  const agent = await getAgentByChatId(chatId);
  const replyKb = getClientKeyboard(agent?.status === 'approved');
  const num = String(rawInput || '').trim().toUpperCase();
  const order = await Order.findOne({ orderNumber: num }).lean();

  if (!order) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `🔍 Заказ <code>${escapeHtml(num)}</code> не найден.\nПроверьте номер (например <code>MP-141059</code>) и попробуйте снова.`,
      parse_mode: 'HTML',
      reply_markup: replyKb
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
    reply_markup: replyKb
  });
}

async function sendAgentProgramInfo(chatId, forceTermsOnly = false) {
  const [agent, contacts] = await Promise.all([
    getAgentByChatId(chatId),
    getStudioContacts()
  ]);

  if (!forceTermsOnly && agent?.status === 'approved') {
    await sendAgentCabinet(chatId);
    return;
  }

  if (!forceTermsOnly && agent?.status === 'pending') {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text:
        `⏳ <b>Ваша заявка агента на рассмотрении</b>\n\n` +
        `👤 ${escapeHtml(agent.fullName)} · ${escapeHtml(agent.city)}\n` +
        `📞 <code>${escapeHtml(agent.phone)}</code>\n\n` +
        `Как только менеджер подтвердит заявку, бот пришлёт уведомление и откроет ваш <b>Кабинет агента</b>.`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '💬 Написать менеджеру', url: `https://t.me/${contacts.tgUser}` }]]
      }
    });
    return;
  }

  const caption =
    `🤝 <b>Стань торговым агентом Memory Print!</b>\n\n` +
    `Зарабатывайте <b>от 12% до 20%</b> с каждого оплаченного заказа — в свободном графике, без вложений и из любого города.\n\n` +
    `<b>Уровни комиссии за месяц:</b>\n` +
    `🥉 <b>12%</b> — Начинающий агент (с первого заказа)\n` +
    `🥈 <b>15%</b> — Активный агент (от 15 заказов/мес)\n` +
    `🥇 <b>20%</b> — Топ-агент VIP (от 30 заказов/мес)\n` +
    `🏆 <b>Ежемесячный приз</b> лучшему агенту!\n\n` +
    `Передавайте заявки клиентов прямо в этом боте и отслеживайте свой процент в личном кабинете.`;

  const kbRows = [];
  if (agent?.status === 'approved') {
    kbRows.push([{ text: '↩️ Вернуться в Кабинет агента', callback_data: 'ag:cabinet' }]);
  } else {
    kbRows.push([{ text: '📝 Подать заявку агента', callback_data: 'ag:apply' }]);
    kbRows.push([{ text: '💬 Задать вопрос менеджеру', url: `https://t.me/${contacts.tgUser}` }]);
  }

  const posterPath = resolveLocalImagePath('/uploads/баннер агентов.jpg');
  if (posterPath && caption.length <= 1000) {
    const res = await tgUploadPhoto(chatId, posterPath, {
      caption,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: kbRows }
    }).catch(() => null);
    if (res && res.ok) return;
  }

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: caption,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: kbRows }
  });
}

async function sendAgentCabinet(chatId, editMessageId = null) {
  const agent = await getAgentByChatId(chatId);
  if (!agent || agent.status !== 'approved') {
    await sendAgentProgramInfo(chatId);
    return;
  }

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const agentOrders = await Order.find({ agentChatId: String(chatId) })
    .select('status totalAmount createdAt')
    .lean();

  const totalValid = agentOrders.filter((o) => o.status !== 'cancelled').length;
  const activeCount = agentOrders.filter((o) => ['new', 'processing', 'shipped'].includes(o.status)).length;
  const monthCompletedOrders = agentOrders.filter(
    (o) => o.status === 'completed' && o.createdAt && new Date(o.createdAt) >= monthStart
  );
  const monthCompleted = monthCompletedOrders.length;
  const monthRevenue = monthCompletedOrders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);

  const tier = calcAgentTier(monthCompleted);
  const estReward = Math.round((monthRevenue * tier.percent) / 100);
  const progressLine = tier.nextTarget
    ? `📈 До ставки <b>${tier.nextPercent}%</b> осталось: <b>${Math.max(0, tier.nextTarget - monthCompleted)}</b> вып. заказов`
    : `🏆 Вы на максимальной ставке <b>20%</b> и участвуете в розыгрыше приза месяца!`;

  const text =
    `💼 <b>Кабинет торгового агента</b>\n\n` +
    `<blockquote>` +
    `👤 <b>Агент:</b> ${escapeHtml(agent.fullName)}\n` +
    `📍 <b>Город:</b> ${escapeHtml(agent.city || 'г. Бухара')}\n` +
    `${tier.icon} <b>Уровень:</b> ${tier.title} (<b>${tier.percent}%</b>)` +
    `</blockquote>\n\n` +
    `<b>Статистика за этот месяц:</b>\n` +
    `• ✅ Выполнено заказов: <b>${monthCompleted}</b>\n` +
    `• ⏳ В работе сейчас: <b>${activeCount}</b>\n` +
    `• 📊 Всего передано заявок: <b>${totalValid}</b>\n` +
    (monthRevenue > 0
      ? `• 💵 Оборот (выполн.): <b>${fmtSum(monthRevenue)}</b>\n` +
        `• 💰 Расчётная комиссия (${tier.percent}%): <b>${fmtSum(estReward)}</b>\n`
      : '') +
    `\n${progressLine}`;

  const kb = {
    inline_keyboard: [
      [{ text: '➕ Передать заявку клиента', callback_data: 'ag:lead' }],
      [
        { text: `📋 Мои заявки (${totalValid})`, callback_data: 'ag:leads:0' },
        { text: '🔄 Обновить', callback_data: 'ag:cabinet_refresh' }
      ],
      [{ text: '📖 Условия программы (12%–20%)', callback_data: 'ag:terms' }]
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

async function sendAgentLeads(chatId, page = 0, editMessageId = null) {
  const PAGE_SIZE = 8;
  const query = { agentChatId: String(chatId) };
  const total = await Order.countDocuments(query);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));

  const orders = await Order.find(query)
    .sort({ createdAt: -1 })
    .skip(safePage * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const lines = [
    `📋 <b>Мои заявки клиентов</b>  ·  Стр. ${safePage + 1}/${totalPages}`,
    ''
  ];

  if (orders.length === 0) {
    lines.push('<i>Вы ещё не передали ни одной заявки. Нажмите «➕ Передать заявку клиента»!</i>');
  } else {
    orders.forEach((o, idx) => {
      const st = STATUS_META[o.status] || STATUS_META.new;
      const sumPart = Number(o.totalAmount) > 0 ? ` · <b>${fmtSum(o.totalAmount)}</b>` : '';
      lines.push(
        `${safePage * PAGE_SIZE + idx + 1}. ${st.icon} <code>${escapeHtml(o.orderNumber)}</code> — <b>${escapeHtml(o.customerName)}</b>${sumPart}\n` +
        `    <i>${st.label} · ${escapeHtml(fmtTime(o.createdAt))}</i>`
      );
    });
  }

  const kbRows = [[{ text: '➕ Передать новую заявку', callback_data: 'ag:lead' }]];
  if (totalPages > 1) {
    const nav = [];
    if (safePage > 0) nav.push({ text: '⬅️ Назад', callback_data: `ag:leads:${safePage - 1}` });
    if (safePage < totalPages - 1) nav.push({ text: 'Вперёд ➡️', callback_data: `ag:leads:${safePage + 1}` });
    kbRows.push(nav);
  }
  kbRows.push([{ text: '↩️ В Кабинет агента', callback_data: 'ag:cabinet' }]);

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

async function startAgentApplyFlow(chatId) {
  clientSessions.set(chatId, { step: 'agent_name_city' });
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `📝 <b>Заявка на торгового агента Memory Print</b>\n\n` +
      `Шаг 1 из 2: напишите ваше <b>Имя и город</b> (например: <i>Алишер, Бухара</i>):`,
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '❌ Отмена' }]],
      resize_keyboard: true
    }
  });
}

async function startAgentLeadFlow(chatId) {
  const agent = await getAgentByChatId(chatId);
  if (!agent || agent.status !== 'approved') {
    await sendAgentProgramInfo(chatId);
    return;
  }
  clientSessions.set(chatId, { step: 'lead_client', agentName: agent.fullName, agentCity: agent.city });
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `➕ <b>Передать заявку клиента</b>\n\n` +
      `Шаг 1 из 2: напишите <b>Имя и телефон клиента</b>\n` +
      `<i>Например: Мадина, +998 90 123 45 67</i>`,
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '❌ Отмена' }]],
      resize_keyboard: true
    }
  });
}

async function notifyAdminsNewAgent(agent) {
  if (!BOT_TOKEN || CHAT_IDS.length === 0) return;
  const tgLine = agent.username ? `\n✈️ <b>Telegram:</b> @${escapeHtml(String(agent.username).replace(/^@/, ''))}` : '';
  const text =
    `🤝 <b>НОВАЯ ЗАЯВКА НА ТОРГОВОГО АГЕНТА</b>\n\n` +
    `<blockquote>` +
    `👤 <b>Имя:</b> ${escapeHtml(agent.fullName)}\n` +
    `📍 <b>Город:</b> ${escapeHtml(agent.city)}\n` +
    `📞 <b>Телефон:</b> <code>${escapeHtml(agent.phone)}</code>` +
    `${tgLine}` +
    `</blockquote>\n\n` +
    `Нажмите ниже, чтобы одобрить или отклонить заявку:`;

  const kb = {
    inline_keyboard: [
      [
        { text: '✅ Одобрить агента', callback_data: `ag:approve:${agent.chatId}` },
        { text: '❌ Отклонить', callback_data: `ag:reject:${agent.chatId}` }
      ]
    ]
  };

  await Promise.allSettled(
    CHAT_IDS.map((cid) =>
      tgApiRequest('sendMessage', {
        chat_id: cid,
        text,
        parse_mode: 'HTML',
        reply_markup: kb
      })
    )
  );
}

async function handleClientMessage(msg) {
  const chatId = String(msg.chat.id);
  const t = String(msg.text || msg.caption || '').trim();
  const contactPhone = msg.contact?.phone_number ? String(msg.contact.phone_number).trim() : '';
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

  // Обработка активного диалога
  const sess = clientSessions.get(chatId);
  if (sess) {
    if (sess.step === 'track') {
      clientSessions.delete(chatId);
      await handleClientOrderTrack(chatId, t);
      return;
    }

    if (sess.step === 'agent_name_city') {
      if (!t || t.length < 2) {
        await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Пожалуйста, напишите ваше имя и город.' });
        return;
      }
      const parts = t.split(/[,/|-]+/).map((s) => s.trim()).filter(Boolean);
      sess.fullName = parts[0] || t;
      sess.city = parts[1] || 'г. Бухара';
      sess.step = 'agent_phone';
      clientSessions.set(chatId, sess);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '📞 Шаг 2 из 2: отправьте ваш <b>номер телефона</b> (кнопкой ниже или текстом):',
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

    if (sess.step === 'agent_phone') {
      const phoneRaw = contactPhone || t;
      const digits = phoneRaw.replace(/\D/g, '');
      if (digits.length < 9) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Укажите корректный номер телефона (минимум 9 цифр) или нажмите «📱 Отправить мой номер».'
        });
        return;
      }
      const phone = phoneRaw.startsWith('+')
        ? phoneRaw
        : `+${digits.startsWith('998') ? digits : `998${digits.slice(-9)}`}`;

      const saved = await Agent.findOneAndUpdate(
        { chatId },
        {
          chatId,
          username,
          fullName: sess.fullName,
          city: sess.city || 'г. Бухара',
          phone,
          status: 'pending'
        },
        { upsert: true, new: true }
      ).lean();

      clientSessions.delete(chatId);
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `✅ <b>Заявка на торгового агента отправлена!</b>\n\n` +
          `Менеджер рассмотрит её в ближайшее время. Как только доступ будет одобрен, вам придёт уведомление и откроется <b>💼 Кабинет агента</b>.`,
        parse_mode: 'HTML',
        reply_markup: getClientKeyboard(false)
      });

      notifyAdminsNewAgent(saved).catch(() => {});
      return;
    }

    if (sess.step === 'lead_client') {
      if (!t || t.length < 3) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Пожалуйста, укажите имя и телефон клиента.'
        });
        return;
      }
      const phoneMatch = t.match(/(\+?\d[\d\s\-()]{7,}\d)/);
      const phoneFound = phoneMatch ? phoneMatch[1].trim() : 'Уточнить у агента';
      const nameFound = phoneMatch
        ? t.replace(phoneMatch[1], '').replace(/[,—\-]+/g, ' ').trim() || 'Клиент от агента'
        : t;

      sess.customerName = nameFound;
      sess.customerPhone = phoneFound;
      sess.step = 'lead_details';
      clientSessions.set(chatId, sess);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `📝 Шаг 2 из 2: опишите <b>что хочет заказать клиент</b> (товар, формат, количество, пожелания):`,
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [[{ text: '❌ Отмена' }]],
          resize_keyboard: true
        }
      });
      return;
    }

    if (sess.step === 'lead_details') {
      if (!t) {
        await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Напишите текстом детали заказа клиента.' });
        return;
      }
      const orderNumber = `MP-${String(Date.now()).slice(-6)}`;
      const created = await Order.create({
        orderNumber,
        customerName: sess.customerName || 'Клиент от агента',
        phone: sess.customerPhone || 'Уточнить у агента',
        telegram: '',
        city: sess.agentCity || 'г. Бухара',
        deliveryMethod: '',
        isCustomDesign: true,
        customDetails: t,
        items: [{ title: 'Заявка от агента', variant: sess.agentName || 'Агент', price: 0, qty: 1 }],
        totalAmount: 0,
        channel: 'agent',
        agentChatId: chatId,
        agentName: sess.agentName || 'Агент',
        status: 'new'
      });

      clientSessions.delete(chatId);
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `✅ <b>Заявка клиента <code>${orderNumber}</code> передана!</b>\n\n` +
          `👤 Клиент: ${escapeHtml(created.customerName)}\n` +
          `📞 Телефон: <code>${escapeHtml(created.phone)}</code>\n\n` +
          `Менеджер уже получил её. Статус заказа вы можете отслеживать в <b>💼 Кабинете агента</b>.`,
        parse_mode: 'HTML',
        reply_markup: getClientKeyboard(true)
      });

      notifyOrder(created.toObject()).catch(() => {});
      return;
    }
  }

  // Кнопки главного минималистичного меню
  if (t === '🌐 Открыть сайт' || t === '/site') {
    await sendClientSiteLink(chatId);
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
  if (t === '💬 Написать менеджеру' || t === '/contacts') {
    await sendClientContacts(chatId);
    return;
  }
  if (t === '🤝 Стать агентом' || t === '💼 Кабинет агента' || t === '/agent') {
    await sendAgentProgramInfo(chatId);
    return;
  }

  // Если пользователь просто прислал номер заказа MP-...
  if (/^MP-\d+/i.test(t)) {
    await handleClientOrderTrack(chatId, t);
    return;
  }

  // Подсказка по умолчанию
  const agent = await getAgentByChatId(chatId);
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: 'Выберите нужный раздел в меню ниже 👇 Или отправьте номер заказа (например <code>MP-141059</code>), чтобы проверить статус.',
    parse_mode: 'HTML',
    reply_markup: getClientKeyboard(agent?.status === 'approved')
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
    // 1. Клиентские и агентские коллбэки (доступны обычным пользователям)
    if (data === 'cl:contacts') {
      await sendClientContacts(chatId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (
      data === 'ag:info' ||
      data === 'ag:terms' ||
      data === 'ag:apply' ||
      data === 'ag:cabinet' ||
      data === 'ag:cabinet_refresh' ||
      data === 'ag:lead' ||
      data.startsWith('ag:leads:')
    ) {
      if (data === 'ag:info') {
        await sendAgentProgramInfo(chatId, false);
      } else if (data === 'ag:terms') {
        await sendAgentProgramInfo(chatId, true);
      } else if (data === 'ag:apply') {
        await startAgentApplyFlow(chatId);
      } else if (data === 'ag:cabinet') {
        await sendAgentCabinet(chatId, cb.message?.photo ? null : msgId);
      } else if (data === 'ag:cabinet_refresh') {
        await sendAgentCabinet(chatId, msgId);
      } else if (data === 'ag:lead') {
        await startAgentLeadFlow(chatId);
      } else if (data.startsWith('ag:leads:')) {
        const page = Number(data.split(':')[2]) || 0;
        await sendAgentLeads(chatId, page, cb.message?.photo ? null : msgId);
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

    if (data.startsWith('ag:approve:') || data.startsWith('ag:reject:')) {
      const isApprove = data.startsWith('ag:approve:');
      const targetChatId = data.split(':')[2];
      const updatedAgent = await Agent.findOneAndUpdate(
        { chatId: targetChatId },
        { status: isApprove ? 'approved' : 'rejected', ...(isApprove ? { approvedAt: new Date() } : {}) },
        { new: true }
      ).lean();

      if (!updatedAgent) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Агент не найден' });
        return;
      }

      const statusBadge = isApprove ? '✅ <b>ОДОБРЕН</b>' : '❌ <b>ОТКЛОНЁН</b>';
      await tgApiRequest('editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text:
          `🤝 <b>Заявка агента</b> — ${statusBadge}\n\n` +
          `👤 ${escapeHtml(updatedAgent.fullName)} · ${escapeHtml(updatedAgent.city)}\n` +
          `📞 <code>${escapeHtml(updatedAgent.phone)}</code>`,
        parse_mode: 'HTML'
      });

      if (isApprove) {
        await tgApiRequest('sendMessage', {
          chat_id: targetChatId,
          text:
            `🎉 <b>Поздравляем, ${escapeHtml(updatedAgent.fullName)}!</b>\n\n` +
            `Ваша заявка одобрена — теперь вы официальный торговый агент <b>Memory Print</b>.\n` +
            `Нажмите <b>«💼 Кабинет агента»</b> в меню ниже, чтобы передавать заявки клиентов и следить за своей ставкой (12%–20%).`,
          parse_mode: 'HTML',
          reply_markup: getClientKeyboard(true)
        }).catch(() => {});
      } else {
        await tgApiRequest('sendMessage', {
          chat_id: targetChatId,
          text: `Спасибо за интерес к партнёрской программе Memory Print. К сожалению, сейчас мы не смогли одобрить заявку — вы можете связаться с менеджером для уточнения.`,
          parse_mode: 'HTML',
          reply_markup: getClientKeyboard(false)
        }).catch(() => {});
      }

      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: isApprove ? 'Агент одобрен!' : 'Заявка отклонена'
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
      if (nextStatus === 'completed' && updated.agentChatId) {
        await tgApiRequest('sendMessage', {
          chat_id: updated.agentChatId,
          text:
            `🎉 <b>Ваш заказ <code>${escapeHtml(updated.orderNumber)}</code> выполнен!</b>\n` +
            `Он засчитан в вашу статистику месяца в <b>💼 Кабинете агента</b>.`,
          parse_mode: 'HTML'
        }).catch(() => {});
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
      { command: 'track', description: 'Проверить статус заказа' },
      { command: 'agent', description: 'Стать агентом / Кабинет агента' },
      { command: 'contacts', description: 'Написать менеджеру' }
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
