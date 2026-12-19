const mongoose = require('mongoose');

const CategorySchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, default: '' },
    description: { type: String, default: '' },
    icon: { type: String, default: 'sparkles' },
    themeColor: { type: String, default: 'pink' },
    isPdf: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);
CategorySchema.index({ active: 1, order: 1 });

const VariantSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    price: { type: Number, required: true }
  },
  { _id: false }
);

const ProductSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    categorySlug: { type: String, required: true, trim: true },
    categoryName: { type: String, default: '' },
    badge: { type: String, default: '' },
    description: { type: String, default: '' },
    features: [{ type: String }],
    price: { type: Number, required: true, default: 0 },
    priceLabel: { type: String, required: true },
    unit: { type: String, default: 'шт' },
    minQty: { type: Number, default: 1 },
    image: { type: String, default: '' },
    images: [{ type: String }],
    catalogSheet: { type: String, default: '' },
    icon: { type: String, default: 'heart' },
    cardStyle: { type: String, enum: ['illustration', 'photo'], default: 'photo' },
    themeColor: { type: String, default: 'pink' },
    isPdf: { type: Boolean, default: false },
    isCustomOnly: { type: Boolean, default: false },
    customHint: { type: String, default: '' },
    customFields: [{ type: String }],
    variants: [VariantSchema],
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);
ProductSchema.index({ active: 1, order: 1 });
ProductSchema.index({ categorySlug: 1, active: 1 });

const BannerSchema = new mongoose.Schema(
  {
    title: { type: String, default: '', trim: true },
    subtitle: { type: String, default: '' },
    type: {
      type: String,
      enum: ['discount', 'vacancy', 'promo', 'news'],
      default: 'discount'
    },
    badgeText: { type: String, default: 'Акция' },
    discountTag: { type: String, default: '' },
    image: { type: String, default: '' },
    displayMode: {
      type: String,
      enum: ['split', 'full_photo', 'poster_only'],
      default: 'split'
    },
    bgTheme: { type: String, default: 'rose' },
    buttonText: { type: String, default: 'Подробнее' },
    buttonLink: { type: String, default: '#catalog' },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);
BannerSchema.index({ active: 1, order: 1 });

const PriceItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    details: { type: String, default: '' },
    priceLabel: { type: String, required: true },
    basePrice: { type: Number, default: 0 }
  },
  { _id: false }
);

const PriceGroupSchema = new mongoose.Schema(
  {
    categoryTitle: { type: String, required: true },
    icon: { type: String, default: 'tag' },
    note: { type: String, default: '' },
    catalogImage: { type: String, default: '' },
    items: [PriceItemSchema],
    order: { type: Number, default: 0 }
  },
  { timestamps: true }
);

const OrderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, default: '' },
    title: { type: String, required: true },
    variant: { type: String, default: '' },
    price: { type: Number, default: 0 },
    qty: { type: Number, default: 1 }
  },
  { _id: false }
);

const OrderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true },
    customerName: { type: String, required: true },
    phone: { type: String, required: true },
    telegram: { type: String, default: '' },
    city: { type: String, default: 'г. Бухара' },
    deliveryMethod: { type: String, default: 'По Бухаре' },
    isCustomDesign: { type: Boolean, default: false },
    customDetails: { type: String, default: '' },
    items: [OrderItemSchema],
    totalAmount: { type: Number, default: 0 },
    subtotalAmount: { type: Number, default: 0 },
    cashbackUsed: { type: Number, default: 0 },
    cashbackPercent: { type: Number, default: 10 },
    cashbackEarned: { type: Number, default: 0 },
    cashbackAwarded: { type: Boolean, default: false },
    cashbackRefunded: { type: Boolean, default: false },
    channel: { type: String, default: 'site' },
    userId: { type: String, default: '' },
    agentChatId: { type: String, default: '' },
    agentName: { type: String, default: '' },
    status: {
      type: String,
      enum: ['new', 'processing', 'shipped', 'completed', 'cancelled'],
      default: 'new'
    }
  },
  { timestamps: true }
);
OrderSchema.index({ agentChatId: 1, createdAt: -1 });
OrderSchema.index({ userId: 1, createdAt: -1 });

const CashbackHistorySchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true },
    type: { type: String, enum: ['earn', 'spend', 'refund', 'adjust'], required: true },
    orderNumber: { type: String, default: '' },
    orderId: { type: String, default: '' },
    note: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const UserSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    phoneDigits: { type: String, required: true, unique: true, trim: true },
    login: { type: String, default: '', trim: true, lowercase: true },
    telegram: { type: String, default: '', trim: true },
    city: { type: String, default: 'г. Бухара', trim: true },
    address: { type: String, default: '', trim: true },
    passwordHash: { type: String, required: true },
    favorites: [{ type: String }],
    cashbackBalance: { type: Number, default: 0 },
    cashbackHistory: [CashbackHistorySchema]
  },
  { timestamps: true }
);

const AgentSchema = new mongoose.Schema(
  {
    chatId: { type: String, required: true, unique: true, trim: true },
    username: { type: String, default: '' },
    telegramFirstName: { type: String, default: '' },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    city: { type: String, default: 'г. Бухара', trim: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'blocked'],
      default: 'pending'
    },
    commissionRate: { type: Number, default: null },
    adminNote: { type: String, default: '' },
    approvedAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

const HeroMetricSchema = new mongoose.Schema(
  {
    value: { type: String, default: '' },
    label: { type: String, default: '' }
  },
  { _id: false }
);

const SettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    brandName: { type: String, default: 'Memory Print' },
    instagram: { type: String, default: 'memoryprint_uz' },
    telegram: { type: String, default: 'memoryprint_uz' },
    whatsapp: { type: String, default: '998930005338' },
    phoneDisplay: { type: String, default: '+998 93 000 53 38' },
    city: { type: String, default: 'г. Бухара' },
    topBarLeft: { type: String, default: 'г. Бухара · Доставка по всему Узбекистану' },
    topBarMiddle: { type: String, default: 'Индивидуальный дизайн за 1 день' },
    rotatingSlogans: {
      type: [String],
      default: [
        'Индивидуальный дизайн за 1 день',
        'Печать от 1 штуки с любовью',
        'Бережная доставка по всему Узбекистану'
      ]
    },
    promoRibbonActive: { type: Boolean, default: false },
    promoRibbonText: {
      type: String,
      default: 'Подарочная упаковка с лентой к каждому боксу и фотокниге!'
    },
    heroBadge: { type: String, default: 'Маленькая деталь с большим смыслом' },
    heroTitleStart: { type: String, default: 'Memory Print —' },
    heroTitleAccent: { type: String, default: 'Воплощаем ваши идеи' },
    heroTitleEnd: { type: String, default: 'в жизнь!' },
    heroAccentTheme: { type: String, default: 'rose' },
    heroSubtitle: {
      type: String,
      default:
        'Современная типография и студия душевных фотоподарков в Узбекистане. Печатаем стильные визитки, фотокниги, полароиды, подарочные боксы, а также создаём готовые развивающие и рабочие PDF-материалы.'
    },
    heroPrimaryBtn: { type: String, default: 'Каталог' },
    heroSecondaryBtn: { type: String, default: 'Свой дизайн в TG' },
    heroStampText: { type: String, default: 'С любовью' },
    heroQuoteText: { type: String, default: 'Идеи, которые сохраняют ваши воспоминания' },
    heroMetrics: {
      type: [HeroMetricSchema],
      default: [
        { value: 'от 1 шт.', label: 'Печать без ограничений' },
        { value: '24 часа', label: 'Подготовка макета' },
        { value: '12 регионов', label: 'Доставка по всему РУз' },
        { value: 'Премиум', label: 'Подарочная упаковка' }
      ]
    },
    catalogEyebrow: { type: String, default: 'НАША ПРОДУКЦИЯ' },
    catalogTitle: { type: String, default: 'Каталог полиграфии и душевных фотоподарков' },
    catalogSubtitle: {
      type: String,
      default: 'Выберите готовое решение или закажите индивидуальный дизайн в нашем Telegram'
    },
    workingHours: { type: String, default: 'Ежедневно с 09:00 до 20:00' },
    addressText: {
      type: String,
      default: 'г. Бухара · Быстрая доставка курьером и почтой по всем регионам Узбекистана'
    },
    cashbackPercent: { type: Number, default: 10 },
    cashbackMinRedeem: { type: Number, default: 0 },
    seasonTheme: { type: String, default: 'off' },
    seasonParticlesOff: { type: Boolean, default: false }
  },
  { timestamps: true }
);

module.exports = {
  Category: mongoose.models.Category || mongoose.model('Category', CategorySchema),
  Product: mongoose.models.Product || mongoose.model('Product', ProductSchema),
  Banner: mongoose.models.Banner || mongoose.model('Banner', BannerSchema),
  PriceGroup: mongoose.models.PriceGroup || mongoose.model('PriceGroup', PriceGroupSchema),
  Order: mongoose.models.Order || mongoose.model('Order', OrderSchema),
  User: mongoose.models.User || mongoose.model('User', UserSchema),
  Agent: mongoose.models.Agent || mongoose.model('Agent', AgentSchema),
  Settings: mongoose.models.Settings || mongoose.model('Settings', SettingsSchema)
};
