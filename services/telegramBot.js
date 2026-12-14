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
    [{ text: '📊 Статистика' }, { text: '🔍 Поиск заказа' }],
    [{ text: '🤝 Агенты' }, { text: '📢 Объявление агентам' }]
  ],
  resize_keyboard: true,
  is_persistent: true
};

function getClientKeyboard(isApprovedAgent = false) {
  return {
    keyboard: [
      [{ text: '✨ Сделать заказ' }, { text: '🌐 Открыть сайт' }],
      [{ text: '📦 Статус заказа' }, { text: '💬 Написать менеджеру' }],
      [{ text: isApprovedAgent ? '💼 Кабинет агента' : '🤝 Стать агентом' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

// Состояния диалогов
const awaitingSearch = new Set(); // админ ждёт поисковый запрос
const adminInClientMode = new Set(); // если админ хочет посмотреть режим клиента (/client -> /admin)
const adminSessions = new Map(); // chatId -> { step: 'agent_custom_rate' | 'agent_note', targetChatId }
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
  const badge = isCustom ? '🎨 <b>СВОЙ ДИЗАЙН</b>' : '🛍 <b>ЗАКАЗ</b>';
  const timeStr = fmtTime(order.createdAt);

  const lines = [
    `${badge} <code>${escapeHtml(order.orderNumber)}</code>  ·  ${st.icon} <b>${st.label}</b>`,
    timeStr ? `🕒 <i>${escapeHtml(timeStr)}</i>` : '',
    ''
  ].filter((l, i) => !(i === 1 && !l));

  const clientLines = [
    `👤 <b>${escapeHtml(order.customerName)}</b>`,
    `📞 <code>${escapeHtml(order.phone)}</code>`
  ];
  if (order.telegram) {
    const handle = String(order.telegram).trim().replace(/^@/, '');
    if (handle) clientLines[1] += `  ·  @${escapeHtml(handle)}`;
  }
  const cityLine = [
    escapeHtml(order.city || 'г. Бухара'),
    order.deliveryMethod && order.deliveryMethod !== '—' && order.deliveryMethod !== 'По Бухаре'
      ? escapeHtml(order.deliveryMethod)
      : ''
  ]
    .filter(Boolean)
    .join(' · ');
  clientLines.push(`📍 ${cityLine}`);
  if (order.agentName) {
    clientLines.push(`🤝 Агент: ${escapeHtml(order.agentName)}`);
  }
  lines.push(`<blockquote>${clientLines.join('\n')}</blockquote>`);

  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length > 0) {
    lines.push('', '📦 <b>Товары:</b>');
    items.forEach((it, idx) => {
      const prod = productMap.get(String(it.productId || ''));
      const titleSafe = escapeHtml(it.title);
      const titleHtml =
        SITE_URL && prod
          ? `<a href="${SITE_URL}/product/${encodeURIComponent(String(prod._id))}"><b>${titleSafe}</b></a>`
          : `<b>${titleSafe}</b>`;
      const variant = it.variant ? ` <i>(${escapeHtml(it.variant)})</i>` : '';
      const qty = Number(it.qty) || 1;
      const unitPrice = Number(it.price) || 0;
      const sumPart = unitPrice > 0 ? ` — <b>${fmtSum(unitPrice * qty)}</b>` : ` — <i>по запросу</i>`;
      lines.push(`${idx + 1}. ${titleHtml}${variant} × ${qty} шт.${sumPart}`);
    });
  }

  const cbUsed = Math.max(0, Math.round(Number(order.cashbackUsed) || 0));
  const totalPay = Math.max(0, Math.round(Number(order.totalAmount) || 0));
  const subtotal = Math.max(totalPay + cbUsed, Math.round(Number(order.subtotalAmount) || 0));

  const payLines = [];
  if (cbUsed > 0) {
    payLines.push(`Сумма товаров: <b>${fmtSum(subtotal)}</b>`);
    payLines.push(`Списано кешбеком: <b>−${fmtSum(cbUsed)}</b>`);
    payLines.push(
      totalPay === 0
        ? `К оплате: <b>0 сум ✅ (полностью за кешбек)</b>`
        : `К оплате: <b>${fmtSum(totalPay)}</b>`
    );
  } else if (totalPay > 0) {
    payLines.push(`К оплате: <b>${fmtSum(totalPay)}</b>`);
  } else {
    payLines.push(`Цена: <i>не указана</i>`);
  }
  if (order.cashbackAwarded && Number(order.cashbackEarned) > 0) {
    payLines.push(`✨ Начислен кешбек клиенту: <b>+${fmtSum(order.cashbackEarned)}</b>`);
  }
  lines.push('', `💳 <b>Оплата:</b>\n<blockquote>${payLines.join('\n')}</blockquote>`);

  if (order.customDetails) {
    lines.push('', `💬 <b>Комментарий клиента:</b>\n<blockquote>${escapeHtml(order.customDetails)}</blockquote>`);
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
    const hasPrice = Number(order.totalAmount) > 0 || Number(order.cashbackUsed) > 0;
    rows.push([
      {
        text: hasPrice ? '💰 Изменить цену' : '💰 Указать цену',
        callback_data: `ordprice:${oid}`
      }
    ]);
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
      if (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(String(imgUrl || ''))) continue;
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
  return SITE_URL || 'https://memoryprint.uz';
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

async function touchAgentProfile(chatId, from) {
  if (!chatId || !from) return;
  const update = { lastActiveAt: new Date() };
  if (from.username) update.username = `@${from.username}`;
  if (from.first_name) update.telegramFirstName = String(from.first_name).trim();
  await Agent.updateOne({ chatId: String(chatId) }, { $set: update }).catch(() => {});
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

  if (isApproved) {
    const rateNote =
      typeof agent.commissionRate === 'number' && agent.commissionRate > 0
        ? `⭐ Ваша ставка: <b>${agent.commissionRate}%</b>`
        : `📈 Ваша программа: <b>12%–20%</b>`;

    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text:
        `👋 <b>С возвращением, ${escapeHtml(agent.fullName)}!</b>\n\n` +
        `Вы автоматически авторизованы как торговый агент <b>Memory Print</b>.\n` +
        `${rateNote} · 📍 ${escapeHtml(agent.city || 'г. Бухара')}\n\n` +
        `Все важные объявления от студии будут приходить прямо в этот чат. Условия договора и ссылка на каталог — в <b>💼 Кабинете агента</b> 👇`,
      parse_mode: 'HTML',
      reply_markup: getClientKeyboard(true)
    });

    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '⚡️ <b>Быстрые действия агента:</b>',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💼 Открыть Кабинет агента', callback_data: 'ag:cabinet' }],
          [
            { text: '📄 Договор и условия', callback_data: 'ag:contract' },
            { text: '🔗 Ссылка клиенту', callback_data: 'ag:share_link' }
          ],
          [
            { text: '🌐 Открыть сайт', callback_data: 'cl:site_soon' },
            { text: '💬 Менеджер', url: `https://t.me/${contacts.tgUser}` }
          ]
        ]
      }
    });
    return;
  }

  const hi = firstName ? `Привет, <b>${escapeHtml(firstName)}</b>!` : 'Добро пожаловать!';
  const pendingNote =
    agent?.status === 'pending'
      ? `\n\n⏳ <i>Ваша заявка агента (${escapeHtml(agent.fullName)}) сохранена и находится на рассмотрении.</i>`
      : '';

  const text =
    `🌸 <b>Memory Print</b> — типография и студия фотоподарков\n\n` +
    `${hi}\n` +
    `• ✨ Быстро <b>оформить заказ</b> прямо в этом боте\n` +
    `• 🌐 Весь каталог и цены — на нашем сайте\n` +
    `• 📦 Проверить статус заказа по номеру <code>MP-...</code>\n` +
    `• 💬 Быстрая связь с менеджером\n` +
    `• 🤝 Партнёрская программа для агентов — <b>доход 12%–20%</b>` +
    `${pendingNote}\n\n` +
    `Выберите действие в меню ниже 👇`;

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: getClientKeyboard(false)
  });

  const inlineRows = [
    [{ text: '✨ Сделать заказ', callback_data: 'cl:order' }],
    [{ text: '🌐 Открыть сайт Memory Print', callback_data: 'cl:site_soon' }],
    [{ text: '💬 Написать менеджеру', url: `https://t.me/${contacts.tgUser}` }],
    [{ text: '🤝 Стать агентом (12%–20%)', callback_data: 'ag:info' }]
  ];

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text: '⚡️ <b>Быстрые ссылки:</b>',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: inlineRows }
  });
}

async function sendClientSiteLink(chatId) {
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `🚀 <b>Сайт Memory Print — скоро будет!</b>\n\n` +
      `Мы готовим наш сайт к запуску. А оформить заказ вы можете уже сейчас прямо здесь в боте 👇`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '✨ Сделать заказ', callback_data: 'cl:order' }]]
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
      { text: '🌐 Открыть сайт', callback_data: 'cl:site_soon' }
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
    (Number(order.totalAmount) > 0
      ? `\n💰 <b>Сумма:</b> ${fmtSum(order.totalAmount)}`
      : `\n💰 <b>Сумма:</b> <i>не указана (уточняется)</i>`);

  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: replyKb
  });
}

function getEffectiveAgentRate(agent, completedMonthCount) {
  if (agent && typeof agent.commissionRate === 'number' && !Number.isNaN(agent.commissionRate) && agent.commissionRate > 0) {
    return {
      percent: agent.commissionRate,
      isCustom: true,
      icon: '⭐',
      title: 'Персональная ставка',
      nextTarget: null,
      nextPercent: null
    };
  }
  const autoTier = calcAgentTier(completedMonthCount);
  return { ...autoTier, isCustom: false };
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

  if (!forceTermsOnly && agent?.status === 'blocked') {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: `🚫 <b>Доступ к кабинету агента временно приостановлен.</b>\nСвяжитесь с менеджером для уточнения деталей.`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '💬 Написать менеджеру', url: `https://t.me/${contacts.tgUser}` }]]
      }
    });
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
  const [agent, contacts] = await Promise.all([
    getAgentByChatId(chatId),
    getStudioContacts()
  ]);
  if (!agent || agent.status !== 'approved') {
    await sendAgentProgramInfo(chatId);
    return;
  }

  const hasCustomRate = typeof agent.commissionRate === 'number' && !Number.isNaN(agent.commissionRate) && agent.commissionRate > 0;
  const rateText = hasCustomRate
    ? `⭐ <b>${agent.commissionRate}%</b> (персональная ставка)`
    : `<b>12% – 20%</b> (по условиям договора)`;
  const sinceStr = agent.approvedAt
    ? new Date(agent.approvedAt).toLocaleDateString('ru-RU')
    : new Date(agent.createdAt || Date.now()).toLocaleDateString('ru-RU');

  const text =
    `💼 <b>Кабинет торгового агента Memory Print</b>\n\n` +
    `<blockquote>` +
    `👤 <b>Агент:</b> ${escapeHtml(agent.fullName)}\n` +
    `📍 <b>Город:</b> ${escapeHtml(agent.city || 'г. Бухара')}\n` +
    `📞 <b>Телефон:</b> <code>${escapeHtml(agent.phone)}</code>\n` +
    `✅ <b>Статус:</b> Активен (с ${escapeHtml(sinceStr)})\n` +
    `💰 <b>Ваша ставка:</b> ${rateText}` +
    `</blockquote>\n\n` +
    `📢 Все важные новости, акции и объявления для агентов автоматически приходят в этот чат.\n` +
    `Нажмите <b>«🔗 Ссылка для клиента»</b>, чтобы получить готовое сообщение с каталогом для пересылки.`;

  const kb = {
    inline_keyboard: [
      [{ text: '📄 Договор и условия работы', callback_data: 'ag:contract' }],
      [{ text: '🔗 Ссылка на каталог для клиента', callback_data: 'ag:share_link' }],
      [
        { text: '💬 Написать менеджеру', url: `https://t.me/${contacts.tgUser}` },
        { text: '🔄 Обновить', callback_data: 'ag:cabinet_refresh' }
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

async function sendAgentContract(chatId, editMessageId = null) {
  const [agent, contacts] = await Promise.all([
    getAgentByChatId(chatId),
    getStudioContacts()
  ]);
  if (!agent || agent.status !== 'approved') {
    await sendAgentProgramInfo(chatId);
    return;
  }

  const hasCustomRate = typeof agent.commissionRate === 'number' && !Number.isNaN(agent.commissionRate) && agent.commissionRate > 0;
  const rateLine = hasCustomRate
    ? `• <b>Ваша персональная ставка:</b> <b>${agent.commissionRate}%</b> с каждого оплаченного заказа`
    : `• 🥉 <b>12%</b> — Начинающий агент (с 1-го заказа)\n` +
      `• 🥈 <b>15%</b> — Активный агент (от 15 заказов в месяц)\n` +
      `• 🥇 <b>20%</b> — Топ-агент VIP (от 30 заказов в месяц)`;

  const text =
    `📄 <b>Договор и условия сотрудничества — Memory Print</b>\n\n` +
    `<b>1. Стороны и статус</b>\n` +
    `Агент <b>${escapeHtml(agent.fullName)}</b> (${escapeHtml(agent.city || 'г. Бухара')}) является официальным партнёром студии <b>Memory Print</b>.\n\n` +
    `<b>2. Комиссионное вознаграждение</b>\n` +
    `${rateLine}\n` +
    `• 🏆 <b>Ежемесячный приз</b> лучшему агенту по итогам месяца.\n\n` +
    `<b>3. Порядок работы</b>\n` +
    `• Агент самостоятельно привлекает клиентов и передаёт заказ менеджеру студии.\n` +
    `• Цены фиксируются по актуальному прайс-листу на сайте Memory Print.\n` +
    `• Выплата комиссии производится после оплаты и подтверждения заказа.\n\n` +
    `<b>4. Куратор агентов</b>\n` +
    `✈️ @${escapeHtml(contacts.tgUser)}  ·  📞 <code>${escapeHtml(contacts.phoneDisp)}</code>`;

  const kb = {
    inline_keyboard: [
      [{ text: '💬 Задать вопрос менеджеру', url: `https://t.me/${contacts.tgUser}` }],
      [{ text: '↩️ Вернуться в Кабинет агента', callback_data: 'ag:cabinet' }]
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

async function sendAgentShareLink(chatId) {
  const siteUrl = getPublicSiteUrl();
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `🌸 <b>Memory Print — типография и студия фотоподарков</b>\n\n` +
      `Фотокниги, полароиды, подарочные боксы, визитки, календари и индивидуальная печать от 1 штуки.\n\n` +
      `👇 Смотрите каталог и цены на сайте:\n` +
      `${siteUrl}`,
    parse_mode: 'HTML',
    disable_web_page_preview: false
  });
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

async function startClientOrderFlow(chatId) {
  clientSessions.set(chatId, { step: 'order_details' });
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `✨ <b>Оформление заказа в Memory Print</b>\n\n` +
      `Шаг 1 из 3: напишите, <b>что вы хотите заказать</b> (товар, размер, количество, надпись или пожелания).\n` +
      `📷 Вы также можете <b>прикрепить фото</b> примера или макета с подписью!`,
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '❌ Отмена' }]],
      resize_keyboard: true
    }
  });
}

async function startAgentApplyFlow(chatId) {
  const existing = await getAgentByChatId(chatId);
  if (existing?.status === 'approved') {
    await sendAgentCabinet(chatId);
    return;
  }
  if (existing?.status === 'pending') {
    await sendAgentProgramInfo(chatId, false);
    return;
  }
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

  // Автоматически обновляем Telegram-профиль и время активности запомненного агента
  touchAgentProfile(chatId, msg.from).catch(() => {});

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

    if (sess.step === 'order_details') {
      const photos = Array.isArray(msg.photo) ? msg.photo : [];
      const photoFileId = photos.length ? photos[photos.length - 1].file_id : '';
      if (!t && !photoFileId) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Напишите текстом, что хотите заказать, или отправьте фото с подписью.'
        });
        return;
      }
      sess.details = t || 'Фото-пример прикреплено клиентом';
      sess.photoFileId = photoFileId;
      sess.step = 'order_city';
      clientSessions.set(chatId, sess);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '📍 Шаг 2 из 3: укажите ваш <b>город</b> (выберите кнопкой ниже или напишите вручную):',
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [
            [{ text: 'г. Бухара' }, { text: 'г. Ташкент' }],
            [{ text: 'г. Самарканд' }, { text: 'г. Навои' }],
            [{ text: '❌ Отмена' }]
          ],
          resize_keyboard: true
        }
      });
      return;
    }

    if (sess.step === 'order_city') {
      if (!t || t.length < 2) {
        await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Пожалуйста, укажите ваш город.' });
        return;
      }
      sess.city = t;
      sess.step = 'order_phone';
      clientSessions.set(chatId, sess);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '📞 Шаг 3 из 3: отправьте ваш <b>номер телефона</b> (нажмите кнопку ниже или введите вручную):',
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

    if (sess.step === 'order_phone') {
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
      const customerName =
        [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || 'Клиент (Telegram)';
      const orderNumber = `MP-${String(Date.now()).slice(-6)}`;

      const created = await Order.create({
        orderNumber,
        customerName,
        phone,
        telegram: username,
        city: sess.city || 'г. Бухара',
        deliveryMethod: '',
        isCustomDesign: true,
        customDetails: sess.details || '',
        items: [{ title: 'Заказ из Telegram-бота', variant: 'Индивидуальный', price: 0, qty: 1 }],
        totalAmount: 0,
        channel: 'telegram_bot',
        status: 'new'
      });

      const attachedPhotoId = sess.photoFileId || '';
      clientSessions.delete(chatId);
      const agent = await getAgentByChatId(chatId);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `✅ <b>Заказ <code>${orderNumber}</code> принят!</b>\n\n` +
          `Наш менеджер уже получил вашу заявку и скоро свяжется с вами для уточнения деталей.\n` +
          `Проверить статус заказа можно в любой момент по кнопке <b>«📦 Статус заказа»</b>.`,
        parse_mode: 'HTML',
        reply_markup: getClientKeyboard(agent?.status === 'approved')
      });

      notifyOrder(created.toObject()).catch(() => {});
      if (attachedPhotoId && CHAT_IDS.length) {
        Promise.allSettled(
          CHAT_IDS.map((cid) =>
            tgApiRequest('sendPhoto', {
              chat_id: cid,
              photo: attachedPhotoId,
              caption: `📷 Фото к заказу <code>${orderNumber}</code> (${escapeHtml(customerName)})`,
              parse_mode: 'HTML'
            })
          )
        ).catch(() => {});
      }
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
          telegramFirstName: String(msg.from?.first_name || '').trim(),
          fullName: sess.fullName,
          city: sess.city || 'г. Бухара',
          phone,
          status: 'pending',
          lastActiveAt: new Date()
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
  if (t === '✨ Сделать заказ' || t === '/order') {
    await startClientOrderFlow(chatId);
    return;
  }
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
      const sumShort = Number(o.totalAmount) > 0 ? fmtSum(o.totalAmount) : 'не указана';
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

// ==========================================================================
// АДМИН-УПРАВЛЕНИЕ ТОРГОВЫМИ АГЕНТАМИ (СПИСОК, ЗАЯВКИ, СТАВКИ, ЗАМЕТКИ)
// ==========================================================================
const AGENT_STATUS_META = {
  pending: { icon: '⏳', label: 'На рассмотрении' },
  approved: { icon: '✅', label: 'Активен' },
  blocked: { icon: '🚫', label: 'Заблокирован' },
  rejected: { icon: '❌', label: 'Отклонён' }
};

async function renderAdminAgentsList(chatId, filter = 'approved', page = 0, editMessageId = null) {
  const PAGE_SIZE = 8;
  const query = {};
  let title = '🤝 Торговые агенты';

  if (filter === 'approved') {
    query.status = 'approved';
    title = '🤝 Активные торговые агенты';
  } else if (filter === 'pending') {
    query.status = 'pending';
    title = '📝 Заявки на становление агентом';
  } else {
    title = '📋 Все агенты и заявки';
  }

  const [total, approvedCnt, pendingCnt, allCnt] = await Promise.all([
    Agent.countDocuments(query),
    Agent.countDocuments({ status: 'approved' }),
    Agent.countDocuments({ status: 'pending' }),
    Agent.countDocuments({})
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const agents = await Agent.find(query)
    .sort({ createdAt: -1 })
    .skip(safePage * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const lines = [
    `<b>${title}</b>`,
    `Показано: <b>${total}</b>  ·  Стр. ${safePage + 1}/${totalPages}`,
    ''
  ];

  const kbRows = [
    [
      { text: `${filter === 'approved' ? '• ' : ''}✅ Активные (${approvedCnt})`, callback_data: 'agl:approved:0' },
      { text: `${filter === 'pending' ? '• ' : ''}⏳ Заявки (${pendingCnt})`, callback_data: 'agl:pending:0' },
      { text: `${filter === 'all' ? '• ' : ''}📋 Все (${allCnt})`, callback_data: 'agl:all:0' }
    ]
  ];

  if (agents.length === 0) {
    lines.push(
      filter === 'pending'
        ? '<i>Новых заявок на агента сейчас нет.</i>'
        : '<i>В этом списке пока нет агентов.</i>'
    );
  } else {
    lines.push('<i>Нажмите на агента, чтобы открыть карточку, статистику и изменить % ставку:</i>');
    agents.forEach((a) => {
      const st = AGENT_STATUS_META[a.status] || AGENT_STATUS_META.pending;
      const rateBadge =
        typeof a.commissionRate === 'number' && a.commissionRate > 0 ? `${a.commissionRate}%⭐` : 'Авто';
      const shortName = String(a.fullName || 'Агент').slice(0, 18);
      const shortCity = String(a.city || '').slice(0, 12);
      kbRows.push([
        {
          text: `${st.icon} ${shortName} · ${rateBadge}${shortCity ? ` · ${shortCity}` : ''}`,
          callback_data: `agv:${a.chatId}`
        }
      ]);
    });
  }

  const navRow = [];
  if (safePage > 0) navRow.push({ text: '⬅️ Назад', callback_data: `agl:${filter}:${safePage - 1}` });
  navRow.push({ text: '🔄 Обновить', callback_data: `agl:${filter}:${safePage}` });
  if (safePage < totalPages - 1) navRow.push({ text: 'Вперёд ➡️', callback_data: `agl:${filter}:${safePage + 1}` });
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

async function renderAdminAgentCard(chatId, targetChatId, editMessageId = null) {
  const agent = await Agent.findOne({ chatId: String(targetChatId) }).lean();
  if (!agent) {
    await tgApiRequest('sendMessage', { chat_id: chatId, text: 'Агент не найден.' });
    return;
  }

  const st = AGENT_STATUS_META[agent.status] || AGENT_STATUS_META.pending;
  const hasCustomRate = typeof agent.commissionRate === 'number' && !Number.isNaN(agent.commissionRate) && agent.commissionRate > 0;
  const rateDesc = hasCustomRate
    ? `<b>${agent.commissionRate}%</b> (⭐ персональная ставка)`
    : `<b>12%–20%</b> (авто по договору)`;
  const sinceStr = agent.approvedAt
    ? new Date(agent.approvedAt).toLocaleDateString('ru-RU')
    : '';

  const tgHandle = String(agent.username || '').trim().replace(/^@/, '');
  const infoLines = [
    `👤 <b>Имя:</b> ${escapeHtml(agent.fullName)}`,
    `📍 <b>Город:</b> ${escapeHtml(agent.city || 'г. Бухара')}`,
    `📞 <b>Телефон:</b> <code>${escapeHtml(agent.phone)}</code>`
  ];
  if (tgHandle) infoLines.push(`✈️ <b>Telegram:</b> @${escapeHtml(tgHandle)}`);
  infoLines.push(`${st.icon} <b>Статус:</b> ${st.label}${sinceStr ? ` (с ${escapeHtml(sinceStr)})` : ''}`);
  infoLines.push(`💰 <b>Ставка:</b> ${rateDesc}`);
  if (agent.lastActiveAt) infoLines.push(`🕒 <b>Был в сети:</b> ${escapeHtml(fmtTime(agent.lastActiveAt))}`);
  if (agent.adminNote) infoLines.push(`📝 <b>Заметка:</b> ${escapeHtml(agent.adminNote)}`);

  const text =
    `🤝 <b>Карточка торгового агента</b>\n\n` +
    `<blockquote>${infoLines.join('\n')}</blockquote>`;

  const kbRows = [];

  if (agent.status === 'pending') {
    kbRows.push([
      { text: '✅ Одобрить агента', callback_data: `agst:${agent.chatId}:approved` },
      { text: '❌ Отклонить', callback_data: `agst:${agent.chatId}:rejected` }
    ]);
  }

  const isAuto = !hasCustomRate;
  const rateBtn = (val, label) => {
    const active = val === 'auto' ? isAuto : !isAuto && agent.commissionRate === val;
    return {
      text: active ? `• ${label} •` : label,
      callback_data: `agrate:${agent.chatId}:${val}`
    };
  };

  kbRows.push([
    rateBtn('auto', 'Авто'),
    rateBtn(12, '12%'),
    rateBtn(15, '15%'),
    rateBtn(20, '20%')
  ]);
  kbRows.push([
    { text: '✏️ Свой %', callback_data: `agrate_custom:${agent.chatId}` },
    { text: '📝 Заметка', callback_data: `agnote:${agent.chatId}` }
  ]);

  if (agent.status === 'approved') {
    kbRows.push([{ text: '🚫 Заблокировать агента', callback_data: `agst:${agent.chatId}:blocked` }]);
  } else if (agent.status === 'blocked' || agent.status === 'rejected') {
    kbRows.push([{ text: '✅ Активировать агента', callback_data: `agst:${agent.chatId}:approved` }]);
  }

  const contactRow = [];
  const digits = String(agent.phone || '').replace(/\D/g, '');
  if (digits.length >= 9) {
    const waNum = digits.startsWith('998') ? digits : `998${digits.slice(-9)}`;
    contactRow.push({ text: '💬 WhatsApp', url: `https://wa.me/${waNum}` });
  }
  if (tgHandle) {
    contactRow.push({ text: '✈️ Telegram', url: `https://t.me/${tgHandle}` });
  }
  if (contactRow.length) kbRows.push(contactRow);

  const backFilter = agent.status === 'pending' ? 'pending' : agent.status === 'approved' ? 'approved' : 'all';
  kbRows.push([{ text: '↩️ К списку агентов', callback_data: `agl:${backFilter}:0` }]);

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

async function startAgentBroadcast(chatId) {
  const activeCount = await Agent.countDocuments({ status: 'approved' });
  if (activeCount === 0) {
    await tgApiRequest('sendMessage', {
      chat_id: chatId,
      text: '📢 Пока нет активных одобренных агентов для рассылки.',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }
  adminSessions.set(chatId, { step: 'agent_broadcast_compose' });
  await tgApiRequest('sendMessage', {
    chat_id: chatId,
    text:
      `📢 <b>Новое объявление для всех агентов (${activeCount} чел.)</b>\n\n` +
      `Отправьте <b>текст объявления</b> или <b>фото с подписью</b>.\n` +
      `После этого вы сможете проверить предпросмотр перед отправкой.`,
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '❌ Отмена' }]],
      resize_keyboard: true
    }
  });
}

function buildAgentBroadcastPayload(draft, contacts) {
  const dateStr = fmtTime(Date.now());
  const tgHandle = contacts?.tgUser || 'memoryprint_uz';
  const lines = [
    `✨ <b>MEMORY PRINT  ·  ДЛЯ АГЕНТОВ</b>`,
    `📢 <b>Официальное объявление</b>  ·  <i>${escapeHtml(dateStr)}</i>`
  ];
  if (draft.text) {
    lines.push('', `<blockquote>${escapeHtml(draft.text)}</blockquote>`);
  }
  lines.push('', `🌸 <i>Команда Memory Print · @${escapeHtml(tgHandle)}</i>`);

  const reply_markup = {
    inline_keyboard: [
      [
        { text: '💬 Ответить менеджеру', url: `https://t.me/${tgHandle}` },
        { text: '💼 Кабинет агента', callback_data: 'ag:cabinet' }
      ]
    ]
  };

  return { html: lines.join('\n'), reply_markup };
}

async function executeAgentBroadcast(adminChatId, draft, confirmMsgId = null) {
  const [agents, contacts] = await Promise.all([
    Agent.find({ status: 'approved' }).select('chatId').lean(),
    getStudioContacts()
  ]);
  if (!agents.length) {
    await tgApiRequest('sendMessage', {
      chat_id: adminChatId,
      text: 'Нет активных агентов для рассылки.',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  if (confirmMsgId) {
    await tgApiRequest('editMessageText', {
      chat_id: adminChatId,
      message_id: confirmMsgId,
      text: `⏳ Рассылка объявления (${agents.length} агентам)...`
    }).catch(() => {});
  }

  let sent = 0;
  let failed = 0;
  const { html: fullHtml, reply_markup } = buildAgentBroadcastPayload(draft, contacts);

  for (const ag of agents) {
    try {
      let res;
      if (draft.photoFileId) {
        res = await tgApiRequest('sendPhoto', {
          chat_id: ag.chatId,
          photo: draft.photoFileId,
          caption: fullHtml.slice(0, 1020),
          parse_mode: 'HTML',
          reply_markup
        });
      } else {
        res = await tgApiRequest('sendMessage', {
          chat_id: ag.chatId,
          text: fullHtml,
          parse_mode: 'HTML',
          reply_markup
        });
      }
      if (res && res.ok) sent += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  await tgApiRequest('sendMessage', {
    chat_id: adminChatId,
    text:
      `✅ <b>Рассылка завершена!</b>\n\n` +
      `• 📬 Доставлено: <b>${sent}</b> из <b>${agents.length}</b>` +
      (failed > 0 ? `\n• ⚠️ Не доставлено: <b>${failed}</b>` : ''),
    parse_mode: 'HTML',
    reply_markup: ADMIN_REPLY_KEYBOARD
  });
}

async function renderAdminAgentOrders(chatId, targetChatId, page = 0, editMessageId = null) {
  const PAGE_SIZE = 8;
  const [agent, total] = await Promise.all([
    Agent.findOne({ chatId: String(targetChatId) }).lean(),
    Order.countDocuments({ agentChatId: String(targetChatId) })
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const orders = await Order.find({ agentChatId: String(targetChatId) })
    .sort({ createdAt: -1 })
    .skip(safePage * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .lean();

  const lines = [
    `📦 <b>Заказы агента: ${escapeHtml(agent?.fullName || targetChatId)}</b>`,
    `Всего: <b>${total}</b>  ·  Стр. ${safePage + 1}/${totalPages}`,
    ''
  ];

  const kbRows = [];
  if (orders.length === 0) {
    lines.push('<i>Этот агент ещё не передавал заказов.</i>');
  } else {
    lines.push('<i>Нажмите на заказ, чтобы открыть карточку и сменить статус:</i>');
    orders.forEach((o) => {
      const st = STATUS_META[o.status] || STATUS_META.new;
      const shortName = String(o.customerName || 'Клиент').slice(0, 16);
      const sumShort = Number(o.totalAmount) > 0 ? fmtSum(o.totalAmount) : 'не указана';
      kbRows.push([
        {
          text: `${st.icon} ${o.orderNumber} · ${shortName} · ${sumShort}`,
          callback_data: `ord:${String(o._id)}`
        }
      ]);
    });
  }

  const navRow = [];
  if (safePage > 0) navRow.push({ text: '⬅️ Назад', callback_data: `agord:${targetChatId}:${safePage - 1}` });
  if (safePage < totalPages - 1) navRow.push({ text: 'Вперёд ➡️', callback_data: `agord:${targetChatId}:${safePage + 1}` });
  if (navRow.length) kbRows.push(navRow);

  kbRows.push([{ text: '↩️ К карточке агента', callback_data: `agv:${targetChatId}` }]);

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

  const [orders, prodCount, catCount, bannerCount, priceCount, activeAgents, pendingAgents] = await Promise.all([
    Order.find({}).select('status isCustomDesign totalAmount createdAt').lean(),
    Product.countDocuments({}),
    Category.countDocuments({}),
    Banner.countDocuments({}),
    PriceGroup.countDocuments({}),
    Agent.countDocuments({ status: 'approved' }),
    Agent.countDocuments({ status: 'pending' })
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
    `🗂 <b>Каталог:</b> ${prodCount} тов. · ${catCount} разд. · ${priceCount} прайс. · ${bannerCount} банн.`,
    `🤝 <b>Агенты:</b> ${activeAgents} активных · ${pendingAgents} заявок`
  ].join('\n');

  const kb = {
    inline_keyboard: [
      [
        { text: '🎨 Свой дизайн', callback_data: 'lst:custom:0' },
        { text: '📦 Обычные', callback_data: 'lst:regular:0' }
      ],
      [
        { text: '🆕 Новые', callback_data: 'lst:new:0' },
        { text: '✅ Выполненные', callback_data: 'lst:completed:0' }
      ],
      [
        { text: `🤝 Агенты (${activeAgents})`, callback_data: 'agl:approved:0' },
        { text: `📝 Заявки (${pendingAgents})`, callback_data: 'agl:pending:0' },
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
        text: `${st.icon}${typeIco} ${o.orderNumber} · ${String(o.customerName || '').slice(0, 16)} · ${Number(o.totalAmount) > 0 ? fmtSum(o.totalAmount) : 'не указана'}`,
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

async function handleAdminMessage(chatId, text, rawMsg = null) {
  const t = String(text || '').trim();

  if (t === '/client') {
    adminSessions.delete(chatId);
    adminInClientMode.add(chatId);
    await sendClientWelcome(chatId, 'Админ (режим клиента · /admin чтобы вернуться)');
    return;
  }

  if (t === '/start' || t === '/menu' || t === '/admin' || t === '❌ Отмена') {
    awaitingSearch.delete(chatId);
    adminSessions.delete(chatId);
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
        `• 🔍 <b>Поиск заказа</b> — ищет по всем заказам\n` +
        `• 🤝 <b>Агенты</b> — список, заявки и % ставки\n` +
        `• 📢 <b>Объявление агентам</b> — рассылка всем активным агентам\n\n` +
        `<i>Команда /client — посмотреть бот глазами клиента.</i>`,
      parse_mode: 'HTML',
      reply_markup: ADMIN_REPLY_KEYBOARD
    });
    return;
  }

  // Обработка ввода админа (свой % или заметка для агента)
  const aSess = adminSessions.get(chatId);
  if (aSess && !t.startsWith('/') && !['🎨 Свой дизайн', '📦 Обычные заказы', '🆕 Новые заявки', '✅ Выполненные', '📊 Статистика', '🔍 Поиск заказа', '🤝 Агенты', '📢 Объявление агентам'].includes(t)) {
    if (aSess.step === 'order_set_price') {
      const cleaned = t.replace(/\s+/g, '').replace(/сум$/i, '').trim();
      const amount = Number(cleaned);
      if (!Number.isFinite(amount) || amount < 0 || amount > 1000000000) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: '⚠️ Введите сумму числом в сумах (например: <code>150000</code>, или <code>0</code> чтобы сбросить цену):',
          parse_mode: 'HTML'
        });
        return;
      }
      const rounded = Math.round(amount);
      const existing = await Order.findById(aSess.orderId);
      if (!existing) {
        adminSessions.delete(chatId);
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Заказ не найден.',
          reply_markup: ADMIN_REPLY_KEYBOARD
        });
        return;
      }
      existing.totalAmount = rounded;
      if (Array.isArray(existing.items) && existing.items.length === 1) {
        const q = Math.max(1, Number(existing.items[0].qty) || 1);
        existing.items[0].price = Math.round(rounded / q);
      }
      await existing.save();
      adminSessions.delete(chatId);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          rounded > 0
            ? `✅ Цена для заказа <code>${escapeHtml(existing.orderNumber)}</code> установлена: <b>${fmtSum(rounded)}</b>`
            : `✅ Цена для заказа <code>${escapeHtml(existing.orderNumber)}</code> сброшена («не указана»).`,
        parse_mode: 'HTML',
        reply_markup: ADMIN_REPLY_KEYBOARD
      });
      await sendOrderToChat(chatId, existing.toObject());
      return;
    }

    if (aSess.step === 'agent_custom_rate') {
      const cleaned = t.replace(',', '.').replace(/%/g, '').trim();
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num < 1 || num > 50) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: '⚠️ Введите число от <b>1</b> до <b>50</b> (например <code>17</code> или <code>22</code>), либо нажмите «❌ Отмена»:',
          parse_mode: 'HTML'
        });
        return;
      }
      const rounded = Math.round(num * 10) / 10;
      const updated = await Agent.findOneAndUpdate(
        { chatId: aSess.targetChatId },
        { commissionRate: rounded },
        { new: true }
      ).lean();
      adminSessions.delete(chatId);

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: `✅ Установлена персональная ставка <b>${rounded}%</b> для агента <b>${escapeHtml(updated?.fullName || '')}</b>.`,
        parse_mode: 'HTML',
        reply_markup: ADMIN_REPLY_KEYBOARD
      });
      if (updated?.status === 'approved') {
        await tgApiRequest('sendMessage', {
          chat_id: updated.chatId,
          text: `⭐ <b>Ваша персональная комиссия обновлена: ${rounded}%</b>\nПодробности — в <b>💼 Кабинете агента</b>.`,
          parse_mode: 'HTML'
        }).catch(() => {});
      }
      await renderAdminAgentCard(chatId, aSess.targetChatId);
      return;
    }

    if (aSess.step === 'agent_broadcast_compose') {
      const photos = Array.isArray(rawMsg?.photo) ? rawMsg.photo : [];
      const photoFileId = photos.length ? photos[photos.length - 1].file_id : '';
      if (!t && !photoFileId) {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: 'Отправьте текст объявления или фото с подписью (либо нажмите «❌ Отмена»).'
        });
        return;
      }
      const [activeCount, contacts] = await Promise.all([
        Agent.countDocuments({ status: 'approved' }),
        getStudioContacts()
      ]);
      const draft = { text: t, photoFileId };
      adminSessions.set(chatId, {
        step: 'agent_broadcast_ready',
        draft
      });

      const { html: styledHtml } = buildAgentBroadcastPayload(draft, contacts);
      if (photoFileId) {
        await tgApiRequest('sendPhoto', {
          chat_id: chatId,
          photo: photoFileId,
          caption: styledHtml.slice(0, 1020),
          parse_mode: 'HTML'
        }).catch(() => {});
      } else {
        await tgApiRequest('sendMessage', {
          chat_id: chatId,
          text: styledHtml,
          parse_mode: 'HTML'
        });
      }

      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: `👆 Так объявление увидят <b>${activeCount}</b> активных агентов.\nОтправить сейчас?`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `✅ Отправить всем (${activeCount})`, callback_data: 'agbc:confirm' }],
            [{ text: '❌ Отмена', callback_data: 'agbc:cancel' }]
          ]
        }
      });
      return;
    }

    if (aSess.step === 'agent_note') {
      const noteVal = t === '-' ? '' : t.slice(0, 200);
      await Agent.findOneAndUpdate({ chatId: aSess.targetChatId }, { adminNote: noteVal });
      adminSessions.delete(chatId);
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: noteVal ? '✅ Заметка сохранена.' : '✅ Заметка очищена.',
        reply_markup: ADMIN_REPLY_KEYBOARD
      });
      await renderAdminAgentCard(chatId, aSess.targetChatId);
      return;
    }
  }
  adminSessions.delete(chatId);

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

  if (t === '🤝 Агенты' || t === '/agents') {
    awaitingSearch.delete(chatId);
    await renderAdminAgentsList(chatId, 'approved', 0);
    return;
  }

  if (t === '📝 Заявки агентов' || t === '/agent_requests') {
    awaitingSearch.delete(chatId);
    await renderAdminAgentsList(chatId, 'pending', 0);
    return;
  }

  if (t === '/broadcast' || t === '📢 Объявление агентам') {
    awaitingSearch.delete(chatId);
    await startAgentBroadcast(chatId);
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
    if (data === 'cl:order') {
      await startClientOrderFlow(chatId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data === 'cl:site_soon') {
      await sendClientSiteLink(chatId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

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
      data === 'ag:contract' ||
      data === 'ag:share_link' ||
      data === 'ag:lead' ||
      data.startsWith('ag:leads:')
    ) {
      touchAgentProfile(chatId, cb.from).catch(() => {});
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
      } else if (data === 'ag:contract') {
        await sendAgentContract(chatId, cb.message?.photo ? null : msgId);
      } else if (data === 'ag:share_link') {
        await sendAgentShareLink(chatId);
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

    if (data === 'agbc:start') {
      await startAgentBroadcast(chatId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data === 'agbc:cancel') {
      adminSessions.delete(chatId);
      await tgApiRequest('editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: '❌ Рассылка отменена.'
      }).catch(() => {});
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: 'Возврат в главное меню.',
        reply_markup: ADMIN_REPLY_KEYBOARD
      });
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data === 'agbc:confirm') {
      const aSess = adminSessions.get(chatId);
      if (!aSess || aSess.step !== 'agent_broadcast_ready' || !aSess.draft) {
        await tgApiRequest('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'Черновик объявления устарел, начните заново',
          show_alert: true
        });
        return;
      }
      const draft = aSess.draft;
      adminSessions.delete(chatId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Отправляю...' });
      await executeAgentBroadcast(chatId, draft, msgId);
      return;
    }

    if (data.startsWith('agl:')) {
      const [, filter, pageStr] = data.split(':');
      await renderAdminAgentsList(chatId, filter || 'approved', Number(pageStr) || 0, msgId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data.startsWith('agv:')) {
      const targetChatId = data.slice(4);
      await renderAdminAgentCard(chatId, targetChatId, msgId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data.startsWith('agord:')) {
      const [, targetChatId, pageStr] = data.split(':');
      await renderAdminAgentOrders(chatId, targetChatId, Number(pageStr) || 0, msgId);
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data.startsWith('agrate:')) {
      const [, targetChatId, val] = data.split(':');
      const nextRate = val === 'auto' ? null : Number(val);
      const updated = await Agent.findOneAndUpdate(
        { chatId: targetChatId },
        { commissionRate: nextRate },
        { new: true }
      ).lean();
      if (!updated) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Агент не найден' });
        return;
      }
      await renderAdminAgentCard(chatId, targetChatId, msgId);
      if (updated.status === 'approved') {
        const msgText =
          nextRate === null
            ? `🔄 <b>Ваша ставка переведена в автоматический режим (12%–20%)</b> по количеству заказов в месяц.`
            : `⭐ <b>Ваша персональная ставка обновлена: ${nextRate}%</b>\nПодробности — в <b>💼 Кабинете агента</b>.`;
        await tgApiRequest('sendMessage', { chat_id: targetChatId, text: msgText, parse_mode: 'HTML' }).catch(() => {});
      }
      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: nextRate === null ? 'Ставка: Авто (12%–20%)' : `Ставка: ${nextRate}%`
      });
      return;
    }

    if (data.startsWith('agrate_custom:')) {
      const targetChatId = data.slice(14);
      adminSessions.set(chatId, { step: 'agent_custom_rate', targetChatId });
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '✏️ Введите персональную процентную ставку от <b>1</b> до <b>50</b> (например: <code>18</code>):',
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [[{ text: '❌ Отмена' }]],
          resize_keyboard: true
        }
      });
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data.startsWith('agnote:')) {
      const targetChatId = data.slice(7);
      adminSessions.set(chatId, { step: 'agent_note', targetChatId });
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text: '📝 Напишите короткую заметку об агенте (или отправьте <code>-</code>, чтобы очистить):',
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [[{ text: '❌ Отмена' }]],
          resize_keyboard: true
        }
      });
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
      return;
    }

    if (data.startsWith('agst:')) {
      const [, targetChatId, nextStatus] = data.split(':');
      if (!AGENT_STATUS_META[nextStatus]) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Неверный статус' });
        return;
      }
      const updated = await Agent.findOneAndUpdate(
        { chatId: targetChatId },
        { status: nextStatus, ...(nextStatus === 'approved' ? { approvedAt: new Date() } : {}) },
        { new: true }
      ).lean();
      if (!updated) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Агент не найден' });
        return;
      }
      await renderAdminAgentCard(chatId, targetChatId, msgId);
      if (nextStatus === 'approved') {
        await tgApiRequest('sendMessage', {
          chat_id: targetChatId,
          text:
            `🎉 <b>Ваш Кабинет торгового агента активен!</b>\n\n` +
            `Нажмите <b>«💼 Кабинет агента»</b> в меню ниже, чтобы передавать заявки клиентов.`,
          parse_mode: 'HTML',
          reply_markup: getClientKeyboard(true)
        }).catch(() => {});
      } else if (nextStatus === 'blocked') {
        await tgApiRequest('sendMessage', {
          chat_id: targetChatId,
          text: '🚫 Ваш доступ к Кабинету агента приостановлен администратором.',
          reply_markup: getClientKeyboard(false)
        }).catch(() => {});
      } else if (nextStatus === 'rejected') {
        await tgApiRequest('sendMessage', {
          chat_id: targetChatId,
          text: 'Спасибо за интерес к партнёрской программе Memory Print. К сожалению, сейчас мы не смогли одобрить заявку.',
          reply_markup: getClientKeyboard(false)
        }).catch(() => {});
      }
      await tgApiRequest('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: `Статус: ${AGENT_STATUS_META[nextStatus].label}`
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

    if (data.startsWith('ordprice:')) {
      const oid = data.slice(9);
      if (!mongoose.Types.ObjectId.isValid(oid)) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Неверный ID заказа' });
        return;
      }
      const ord = await Order.findById(oid).select('orderNumber totalAmount').lean();
      if (!ord) {
        await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id, text: 'Заказ не найден', show_alert: true });
        return;
      }
      adminSessions.set(chatId, { step: 'order_set_price', orderId: oid });
      const curStr = Number(ord.totalAmount) > 0 ? `\nТекущая цена: <b>${fmtSum(ord.totalAmount)}</b>` : '';
      await tgApiRequest('sendMessage', {
        chat_id: chatId,
        text:
          `💰 <b>Укажите цену для заказа <code>${escapeHtml(ord.orderNumber)}</code></b>${curStr}\n\n` +
          `Введите сумму в сумах (например: <code>150000</code>) или <code>0</code>, чтобы сделать «не указана»:`,
        parse_mode: 'HTML',
        reply_markup: {
          keyboard: [[{ text: '❌ Отмена' }]],
          resize_keyboard: true
        }
      });
      await tgApiRequest('answerCallbackQuery', { callback_query_id: cb.id });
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
      const store = require('../models/db');
      const updated = await store.updateOrder(oid, { status: nextStatus });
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
      { command: 'order', description: 'Сделать заказ' },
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
            if (txt || (Array.isArray(msg.photo) && msg.photo.length)) {
              await handleAdminMessage(cid, txt, msg);
            }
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
