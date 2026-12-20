const mongoose = require('mongoose');
const { Category, Product, Banner, PriceGroup, Order, User, Settings } = require('./schemas');
const { collectProductUploadUrls, cleanupUnusedUploadUrls } = require('../services/mediaService');

const defaultSettings = {
  key: 'main',
  brandName: 'Memory Print',
  tagline: 'Print Your Happiness',
  phoneDisplay: '+998 (93) 000-53-38',
  whatsapp: '998930005338',
  telegram: 'memoryprint_uz',
  instagram: 'memoryprint_uz',
  city: 'г. Бухара',
  workingHours: 'Ежедневно 09:00–20:00',
  cashbackPercent: 10,
  cashbackMinRedeem: 0
};

let isMongoConnected = false;
let mongoError = null;

function sanitizeImagePath(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // В MongoDB сохраняем только путь до папки (/uploads/..., /catalog/...) или URL — без base64
  if (/^data:/i.test(s)) return '';
  return s;
}

function assertMongo() {
  if (!isMongoConnected) {
    throw new Error(mongoError || 'Нет подключения к MongoDB. Проверьте MONGODB_URI в файле .env');
  }
}

async function initDatabase() {
  const uri = (process.env.MONGODB_URI || '').trim();

  if (!uri || uri.includes('<username>') || uri.includes('<password>')) {
    isMongoConnected = false;
    mongoError = 'Укажите рабочий MONGODB_URI в файле .env';
    console.error('❌ MONGODB_URI не задан в .env — база данных недоступна.');
    return;
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 6000
    });
    isMongoConnected = true;
    mongoError = null;
    console.log('✅ Успешное подключение к MongoDB!');
    const settingsDoc = await Settings.findOne({ key: 'main' }).lean();
    if (!settingsDoc) {
      await Settings.create(defaultSettings);
    }
  } catch (err) {
    isMongoConnected = false;
    mongoError = err.message;
    console.error(`❌ Ошибка подключения к MongoDB: ${err.message}`);
  }

  mongoose.connection.on('disconnected', () => {
    isMongoConnected = false;
  });
  mongoose.connection.on('connected', () => {
    isMongoConnected = true;
    mongoError = null;
  });
}

function getDbStatus() {
  return {
    mode: isMongoConnected ? 'mongodb' : 'disconnected',
    connected: isMongoConnected,
    error: mongoError
  };
}

// ==================== PUBLIC BUNDLE ====================
async function getPublicBootstrap() {
  assertMongo();
  const [settings, categories, banners, products, priceGroups] = await Promise.all([
    Settings.findOne({ key: 'main' }).lean(),
    Category.find({ active: true }).sort({ order: 1, createdAt: 1 }).lean(),
    Banner.find({ active: true }).sort({ order: 1, createdAt: -1 }).lean(),
    Product.find({ active: true }).sort({ order: 1, createdAt: -1 }).lean(),
    PriceGroup.find().sort({ order: 1 }).lean()
  ]);

  return {
    settings: settings || defaultSettings,
    categories,
    banners,
    products,
    priceGroups,
    catalogGallerySheets: []
  };
}

async function listAdminUsers() {
  assertMongo();
  const [users, orderStats] = await Promise.all([
    User.find().select('-passwordHash').sort({ createdAt: -1 }).limit(500).lean(),
    Order.aggregate([
      { $match: { userId: { $exists: true, $ne: '' } } },
      {
        $group: {
          _id: '$userId',
          ordersCount: { $sum: 1 },
          totalSpent: { $sum: { $ifNull: ['$totalAmount', 0] } }
        }
      }
    ])
  ]);
  const statsMap = new Map(orderStats.map((s) => [String(s._id), s]));
  return users.map((u) => {
    const st = statsMap.get(String(u._id));
    return {
      ...u,
      ordersCount: st ? Number(st.ordersCount) || 0 : 0,
      totalSpent: st ? Number(st.totalSpent) || 0 : 0
    };
  });
}

async function adjustUserCashback(userId, payload = {}) {
  assertMongo();
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new Error('Некорректный ID пользователя');
  }
  const mode = ['set', 'add', 'sub'].includes(payload.mode) ? payload.mode : 'set';
  const rawAmount = Number(payload.amount);
  if (!Number.isFinite(rawAmount) || rawAmount < 0) {
    throw new Error('Укажите корректную сумму (0 или больше)');
  }
  const cleanAmount = Math.round(rawAmount);
  const cleanNote = String(payload.note || '').trim().slice(0, 140);

  const user = await User.findById(userId).select('-passwordHash').lean();
  if (!user) throw new Error('Аккаунт не найден');

  const prev = Math.max(0, Math.round(Number(user.cashbackBalance) || 0));
  let next = prev;
  if (mode === 'set') next = cleanAmount;
  else if (mode === 'add') next = prev + cleanAmount;
  else if (mode === 'sub') next = Math.max(0, prev - cleanAmount);

  const delta = next - prev;
  const update = { $set: { cashbackBalance: next } };
  if (delta !== 0) {
    const entry = {
      amount: delta,
      type: 'adjust',
      note: cleanNote || (delta > 0 ? 'Начисление администратором' : 'Списание администратором'),
      createdAt: new Date()
    };
    update.$push = { cashbackHistory: { $each: [entry], $slice: -80 } };
  }

  const updated = await User.findByIdAndUpdate(userId, update, { new: true })
    .select('-passwordHash')
    .lean();
  return updated;
}

// ==================== ADMIN FULL DATA ====================
async function getAdminBootstrap() {
  assertMongo();
  const [settings, categories, banners, products, priceGroups, orders, users] = await Promise.all([
    Settings.findOne({ key: 'main' }).lean(),
    Category.find().sort({ order: 1, createdAt: 1 }).lean(),
    Banner.find().sort({ order: 1, createdAt: -1 }).lean(),
    Product.find().sort({ order: 1, createdAt: -1 }).lean(),
    PriceGroup.find().sort({ order: 1 }).lean(),
    Order.find().sort({ createdAt: -1 }).limit(200).lean(),
    listAdminUsers()
  ]);

  return {
    dbStatus: getDbStatus(),
    settings: settings || defaultSettings,
    categories,
    banners,
    products,
    priceGroups,
    orders,
    users,
    catalogGallerySheets: []
  };
}

// ==================== CRUD HELPERS ====================
function slugify(text) {
  const ruMap = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
  };
  return (
    String(text || '')
      .toLowerCase()
      .split('')
      .map((ch) => (ruMap[ch] !== undefined ? ruMap[ch] : ch))
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `item-${Date.now()}`
  );
}

async function saveProduct(payload, id = null) {
  assertMongo();
  let autoOrder = Number(payload.order);
  if (!Number.isFinite(autoOrder) || autoOrder <= 0) {
    autoOrder = id
      ? (await Product.findById(id).select('order').lean())?.order || 1
      : (await Product.countDocuments()) + 1;
  }

  const isCustomOnly = Boolean(payload.isCustomOnly);
  const numericPrice = isCustomOnly ? 0 : Number(payload.price) || 0;
  const autoPriceLabel = isCustomOnly
    ? 'По запросу'
    : String(payload.priceLabel || '').trim() ||
      (numericPrice > 0 ? `от ${numericPrice.toLocaleString('ru-RU')} сум/шт` : 'По запросу');

  const cleanCustomFields = Array.isArray(payload.customFields)
    ? payload.customFields.map((s) => String(s || '').trim()).filter(Boolean)
    : String(payload.customFields || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

  const RANDOM_THEMES = ['pink', 'amber', 'purple', 'peach', 'mint', 'sky', 'rose'];
  const pickRandomTheme = () => RANDOM_THEMES[Math.floor(Math.random() * RANDOM_THEMES.length)];

  const rawImages = Array.isArray(payload.images)
    ? payload.images.map(sanitizeImagePath).filter(Boolean)
    : [];
  const primaryImage = sanitizeImagePath(payload.image) || rawImages[0] || '';
  const normalizedImages = primaryImage
    ? [primaryImage, ...rawImages.filter((u) => u !== primaryImage)]
    : rawImages;

  const clean = {
    title: String(payload.title || '').trim(),
    slug: slugify(payload.title),
    categorySlug: payload.categorySlug,
    categoryName: payload.categoryName || '',
    badge: String(payload.badge || '').trim(),
    description: payload.description || '',
    features: Array.isArray(payload.features)
      ? payload.features.filter(Boolean)
      : String(payload.features || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
    price: numericPrice,
    priceLabel: autoPriceLabel,
    unit: payload.unit || 'шт',
    minQty: Number(payload.minQty) || 1,
    image: primaryImage,
    images: normalizedImages,
    catalogSheet: sanitizeImagePath(payload.catalogSheet),
    icon: payload.icon || 'heart',
    cardStyle: 'photo',
    themeColor: payload.themeColor || pickRandomTheme(),
    isPdf: Boolean(payload.isPdf || payload.categorySlug === 'pdf-format'),
    isCustomOnly,
    customHint: String(payload.customHint || '').trim(),
    customFields: cleanCustomFields,
    variants: isCustomOnly ? [] : Array.isArray(payload.variants) ? payload.variants : [],
    order: autoOrder,
    active: payload.active !== false
  };

  if (id) {
    const prevDoc = await Product.findById(id).lean();
    const updated = await Product.findByIdAndUpdate(id, clean, { new: true }).lean();
    if (prevDoc) {
      const prevUrls = collectProductUploadUrls(prevDoc);
      const nextSet = new Set(collectProductUploadUrls(updated));
      const removedUrls = prevUrls.filter((u) => !nextSet.has(u));
      if (removedUrls.length) {
        await cleanupUnusedUploadUrls(removedUrls, { Product, Banner, PriceGroup });
      }
    }
    return updated;
  }
  const created = await Product.create(clean);
  return created.toObject();
}

async function deleteProduct(id) {
  assertMongo();
  const existing = await Product.findById(id).lean();
  await Product.findByIdAndDelete(id);
  if (existing) {
    const urls = collectProductUploadUrls(existing);
    if (urls.length) {
      await cleanupUnusedUploadUrls(urls, { Product, Banner, PriceGroup });
    }
  }
  return true;
}

async function saveCategory(payload, id = null) {
  assertMongo();
  const nameTrimmed = String(payload.name || '').trim();

  if (id) {
    const existing = await Category.findById(id).lean();
    const preservedSlug = existing?.slug || slugify(nameTrimmed);
    const preservedOrder = Number(payload.order) > 0 ? Number(payload.order) : existing?.order || 1;
    const updated = await Category.findByIdAndUpdate(
      id,
      {
        slug: preservedSlug,
        name: nameTrimmed,
        shortName: payload.shortName || nameTrimmed,
        description: payload.description || '',
        icon: payload.icon || 'sparkles',
        themeColor: payload.themeColor || 'pink',
        isPdf: Boolean(payload.isPdf || preservedSlug === 'pdf-format'),
        order: preservedOrder,
        active: payload.active !== false
      },
      { new: true }
    ).lean();
    if (existing && existing.name !== nameTrimmed) {
      await Product.updateMany({ categorySlug: preservedSlug }, { categoryName: nameTrimmed });
    }
    return updated;
  }

  let baseSlug = slugify(nameTrimmed);
  const conflict = await Category.findOne({ slug: baseSlug }).lean();
  if (conflict) {
    baseSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
  }
  const count = await Category.countDocuments();
  const created = await Category.create({
    slug: baseSlug,
    name: nameTrimmed,
    shortName: payload.shortName || nameTrimmed,
    description: payload.description || '',
    icon: payload.icon || 'sparkles',
    themeColor: payload.themeColor || 'pink',
    isPdf: Boolean(payload.isPdf),
    order: Number(payload.order) > 0 ? Number(payload.order) : count + 1,
    active: payload.active !== false
  });
  return created.toObject();
}

async function deleteCategory(id) {
  assertMongo();
  await Category.findByIdAndDelete(id);
  return true;
}

async function saveBanner(payload, id = null) {
  assertMongo();
  const validModes = ['split', 'full_photo', 'poster_only'];
  const mode = validModes.includes(payload.displayMode) ? payload.displayMode : 'split';
  const clean = {
    title: String(payload.title || '').trim() || 'Спецпредложение Memory Print',
    subtitle: payload.subtitle || '',
    type: ['discount', 'vacancy', 'promo', 'news'].includes(payload.type) ? payload.type : 'discount',
    badgeText: String(payload.badgeText ?? '').trim(),
    discountTag: String(payload.discountTag ?? '').trim(),
    image: sanitizeImagePath(payload.image),
    displayMode: mode,
    bgTheme: payload.bgTheme || 'rose',
    buttonText: payload.buttonText || 'Подробнее',
    buttonLink: payload.buttonLink || '#catalog',
    order: Number(payload.order) || 1,
    active: payload.active !== false
  };

  if (id) {
    return await Banner.findByIdAndUpdate(id, clean, { new: true }).lean();
  }
  const created = await Banner.create(clean);
  return created.toObject();
}

async function deleteBanner(id) {
  assertMongo();
  await Banner.findByIdAndDelete(id);
  return true;
}

async function savePriceGroup(payload, id = null) {
  assertMongo();
  const clean = {
    categoryTitle: payload.categoryTitle,
    icon: payload.icon || 'tag',
    note: payload.note || '',
    catalogImage: sanitizeImagePath(payload.catalogImage),
    items: Array.isArray(payload.items) ? payload.items : [],
    order: Number(payload.order) || 0
  };

  if (id) {
    return await PriceGroup.findByIdAndUpdate(id, clean, { new: true }).lean();
  }
  const created = await PriceGroup.create(clean);
  return created.toObject();
}

async function deletePriceGroup(id) {
  assertMongo();
  await PriceGroup.findByIdAndDelete(id);
  return true;
}

async function getCashbackConfig() {
  const s = await Settings.findOne({ key: 'main' }).select('cashbackPercent cashbackMinRedeem').lean();
  const rawPercent = s && typeof s.cashbackPercent === 'number' && Number.isFinite(s.cashbackPercent)
    ? s.cashbackPercent
    : 10;
  const rawMin = s && typeof s.cashbackMinRedeem === 'number' && Number.isFinite(s.cashbackMinRedeem)
    ? s.cashbackMinRedeem
    : 0;
  return {
    percent: Math.max(0, Math.min(100, Math.round(rawPercent * 100) / 100)),
    minRedeem: Math.max(0, Math.round(rawMin))
  };
}

async function applyOrderCashbackEffects(orderDoc) {
  if (!orderDoc || !orderDoc._id) return orderDoc;
  const userId = String(orderDoc.userId || '').trim();
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) return orderDoc;

  // 1) При выполнении заказа — начисляем кешбек на баланс клиента (однократно, с защитой от дублей)
  if (orderDoc.status === 'completed' && !orderDoc.cashbackAwarded) {
    const cfg = await getCashbackConfig();
    const percent =
      typeof orderDoc.cashbackPercent === 'number' && Number.isFinite(orderDoc.cashbackPercent)
        ? Math.max(0, Math.min(100, orderDoc.cashbackPercent))
        : cfg.percent;
    const paidBase = Math.max(0, Math.round(Number(orderDoc.totalAmount) || 0));
    const earned = Math.round((paidBase * percent) / 100);

    const claimed = await Order.findOneAndUpdate(
      { _id: orderDoc._id, cashbackAwarded: { $ne: true } },
      {
        $set: {
          cashbackAwarded: true,
          cashbackEarned: earned,
          cashbackPercent: percent
        }
      },
      { new: true }
    ).lean();

    if (claimed) {
      if (earned > 0) {
        await User.findByIdAndUpdate(userId, {
          $inc: { cashbackBalance: earned },
          $push: {
            cashbackHistory: {
              $each: [
                {
                  amount: earned,
                  type: 'earn',
                  orderNumber: claimed.orderNumber || '',
                  orderId: String(claimed._id),
                  note: `Кешбек ${percent}% за заказ ${claimed.orderNumber || ''}`.trim(),
                  createdAt: new Date()
                }
              ],
              $slice: -100
            }
          }
        });
      }
      return claimed;
    }
  }

  // 2) При отмене заказа, в котором был списан кешбек — возвращаем кешбек клиенту на счёт
  if (orderDoc.status === 'cancelled' && Number(orderDoc.cashbackUsed) > 0 && !orderDoc.cashbackRefunded) {
    const refundAmt = Math.max(0, Math.round(Number(orderDoc.cashbackUsed) || 0));
    const claimed = await Order.findOneAndUpdate(
      { _id: orderDoc._id, cashbackRefunded: { $ne: true } },
      { $set: { cashbackRefunded: true } },
      { new: true }
    ).lean();

    if (claimed && refundAmt > 0) {
      await User.findByIdAndUpdate(userId, {
        $inc: { cashbackBalance: refundAmt },
        $push: {
          cashbackHistory: {
            $each: [
              {
                amount: refundAmt,
                type: 'refund',
                orderNumber: claimed.orderNumber || '',
                orderId: String(claimed._id),
                note: `Возврат кешбека за отменённый заказ ${claimed.orderNumber || ''}`.trim(),
                createdAt: new Date()
              }
            ],
            $slice: -100
          }
        }
      });
      return claimed;
    }
  }

  return orderDoc;
}

async function createOrder(payload) {
  assertMongo();
  const orderNumber = 'MP-' + String(Date.now()).slice(-6);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const computedTotal = Math.max(
    0,
    Math.round(items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 1), 0))
  );
  const subtotalAmount = computedTotal > 0 ? computedTotal : Math.max(0, Math.round(Number(payload.totalAmount) || 0));
  const userId = String(payload.userId || '').trim();
  const cfg = await getCashbackConfig();

  let cashbackUsed = 0;
  let deductedFromUser = false;
  const wantsCashback = Boolean(payload.useCashback) || Number(payload.cashbackAmount) > 0;

  if (wantsCashback && subtotalAmount > 0 && userId && mongoose.Types.ObjectId.isValid(userId)) {
    const userDoc = await User.findById(userId).select('cashbackBalance').lean();
    const balance = Math.max(0, Math.floor(Number(userDoc?.cashbackBalance) || 0));
    if (balance < cfg.minRedeem) {
      const err = new Error(
        `Использовать кешбек можно от ${cfg.minRedeem.toLocaleString('ru-RU')} сум (у вас сейчас ${balance.toLocaleString('ru-RU')} сум)`
      );
      err.statusCode = 400;
      throw err;
    }
    const requested =
      Number(payload.cashbackAmount) > 0 ? Math.floor(Number(payload.cashbackAmount)) : balance;
    cashbackUsed = Math.max(0, Math.min(requested, balance, subtotalAmount));

    if (cashbackUsed > 0) {
      const debited = await User.findOneAndUpdate(
        { _id: userId, cashbackBalance: { $gte: Math.max(cashbackUsed, cfg.minRedeem) } },
        {
          $inc: { cashbackBalance: -cashbackUsed },
          $push: {
            cashbackHistory: {
              $each: [
                {
                  amount: -cashbackUsed,
                  type: 'spend',
                  orderNumber,
                  note:
                    cashbackUsed >= subtotalAmount
                      ? `Бесплатная оплата заказа ${orderNumber} кешбеком`
                      : `Скидка кешбеком на заказ ${orderNumber}`,
                  createdAt: new Date()
                }
              ],
              $slice: -100
            }
          }
        },
        { new: true }
      );
      if (!debited) {
        const err = new Error('Недостаточно кешбека на балансе — обновите страницу и попробуйте снова');
        err.statusCode = 400;
        throw err;
      }
      deductedFromUser = true;
    }
  }

  const finalTotal = Math.max(0, subtotalAmount - cashbackUsed);

  const clean = {
    orderNumber,
    customerName: String(payload.customerName || 'Клиент').trim(),
    phone: String(payload.phone || '').trim(),
    telegram: String(payload.telegram || '').trim(),
    city: String(payload.city || 'г. Бухара').trim(),
    deliveryMethod: String(payload.deliveryMethod || 'По Бухаре').trim(),
    isCustomDesign: Boolean(payload.isCustomDesign),
    customDetails: String(payload.customDetails || '').trim(),
    items,
    subtotalAmount,
    cashbackUsed,
    cashbackPercent: cfg.percent,
    cashbackEarned: 0,
    cashbackAwarded: false,
    cashbackRefunded: false,
    totalAmount: finalTotal,
    channel: payload.channel || 'site',
    userId,
    status: 'new'
  };

  try {
    const created = await Order.create(clean);
    return created.toObject();
  } catch (err) {
    if (deductedFromUser && cashbackUsed > 0 && userId) {
      await User.findByIdAndUpdate(userId, {
        $inc: { cashbackBalance: cashbackUsed }
      }).catch(() => {});
    }
    throw err;
  }
}

async function updateOrderStatus(id, status) {
  assertMongo();
  return await updateOrder(id, { status });
}

async function updateOrder(id, payload = {}) {
  assertMongo();
  const order = await Order.findById(id);
  if (!order) return null;

  if (payload.status && ['new', 'processing', 'shipped', 'completed', 'cancelled'].includes(payload.status)) {
    order.status = payload.status;
  }
  if (payload.totalAmount !== undefined) {
    const amt = Math.max(0, Math.round(Number(payload.totalAmount) || 0));
    order.totalAmount = amt;
    if (Array.isArray(order.items) && order.items.length === 1) {
      const q = Math.max(1, Number(order.items[0].qty) || 1);
      order.items[0].price = Math.round(amt / q);
    }
  }
  await order.save();
  const finalDoc = await applyOrderCashbackEffects(order.toObject());
  return finalDoc;
}

async function deleteOrder(id) {
  assertMongo();
  await Order.findByIdAndDelete(id);
  return true;
}

async function saveSettings(payload) {
  assertMongo();
  const clean = { ...payload, key: 'main' };
  delete clean._id;
  if (clean.cashbackPercent !== undefined) {
    const num = Number(clean.cashbackPercent);
    clean.cashbackPercent = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num * 100) / 100)) : 10;
  }
  if (clean.cashbackMinRedeem !== undefined) {
    const num = Number(clean.cashbackMinRedeem);
    clean.cashbackMinRedeem = Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
  }
  if (clean.seasonTheme !== undefined) {
    clean.seasonTheme = ['off', 'winter', 'spring', 'summer', 'autumn', 'auto'].includes(clean.seasonTheme)
      ? clean.seasonTheme
      : 'off';
  }
  return await Settings.findOneAndUpdate({ key: 'main' }, clean, { upsert: true, new: true }).lean();
}

module.exports = {
  initDatabase,
  getDbStatus,
  getPublicBootstrap,
  getAdminBootstrap,
  saveProduct,
  deleteProduct,
  saveCategory,
  deleteCategory,
  saveBanner,
  deleteBanner,
  savePriceGroup,
  deletePriceGroup,
  createOrder,
  updateOrderStatus,
  updateOrder,
  deleteOrder,
  listAdminUsers,
  adjustUserCashback,
  saveSettings
};
