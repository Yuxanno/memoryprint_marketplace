const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Category, Product, PriceGroup, Settings } = require('../models/schemas');
const store = require('../models/db');

const INDEX_HTML_PATH = path.join(__dirname, '..', 'public', 'index.html');

const DEFAULT_VERIFICATION = '8dgKVx8TN8mo4IUyUj2HfcyuICHwiTUXT_C3L6wNNsQ';

const CATEGORY_ALIASES = {
  'vizitki-i-flaery': 'vizitki-i-poligrafiya',
  'polaroidy-i-fotomagnity': 'fotoproduktsiya',
  'podarochnye-korobki-i-otkrytki': 'podarochnye-boksy',
  'igry-i-obuchayushchie-materialy': 'razvivayushchie-igry'
};

const FALLBACK_CATEGORIES = [
  {
    slug: 'fotoproduktsiya',
    name: 'Фотопродукция и печать фото Polaroid',
    shortName: 'Фото и Polaroid',
    description: 'Печать фотографий 10×15, снимков в стиле Polaroid, фотоколлажей и фотомагнитов в Бухаре с доставкой по Узбекистану.'
  },
  {
    slug: 'fotoalbomy-i-fotoknigi',
    name: 'Фотоальбомы и фотокниги',
    shortName: 'Фотокниги',
    description: 'Изготовление фотокниг и фотоальбомов на кольцах, пружине и в твёрдой обложке от 1 штуки за 1 день.'
  },
  {
    slug: 'podarochnye-boksy',
    name: 'Подарочные боксы и наборы с фото',
    shortName: 'Боксы',
    description: 'Готовые и именные подарочные коробки с атласной лентой, фотографиями Polaroid, альбомами и сувенирами.'
  },
  {
    slug: 'otkrytki-i-priglasheniya',
    name: 'Открытки и приглашения на заказ',
    shortName: 'Открытки',
    description: 'Печать свадебных приглашений, именных открыток с конвертом и сургучной печатью от 1 штуки.'
  },
  {
    slug: 'vizitki-i-poligrafiya',
    name: 'Визитки, флаеры и деловая полиграфия',
    shortName: 'Полиграфия',
    description: 'Печать визиток, флаеров, буклетов, сертификатов, грамот, бейджей и меню для бизнеса в Бухаре.'
  },
  {
    slug: 'breloki-i-znachki',
    name: 'Брелоки и значки с фото и логотипом',
    shortName: 'Брелоки',
    description: 'Акриловые и парные брелоки с фото, мини-Polaroid и закатные значки с вашим дизайном.'
  },
  {
    slug: 'stikery-i-nakleyki',
    name: 'Стикеры, стикерпаки и наклейки',
    shortName: 'Стикеры',
    description: 'Печать глянцевых, матовых и прозрачных стикеров, этикеток для упаковки и брендирования.'
  },
  {
    slug: 'kalendari',
    name: 'Календари с фото и логотипом',
    shortName: 'Календари',
    description: 'Настольные календари-домики, перекидные, настенные A4/A3 и карманные календари с вашими фото.'
  },
  {
    slug: 'ezhednevniki-i-planery',
    name: 'Именные ежедневники и планеры',
    shortName: 'Ежедневники',
    description: 'Персональные ежедневники и планеры форматов A5, A6 и B5 на кольцах и пружине.'
  },
  {
    slug: 'razvivayushchie-igry',
    name: 'Развивающие игры на липучках и карточки',
    shortName: 'Развивашки',
    description: 'Детские игры на липучках и обучающие карточки на русском и узбекском языках для дома и детского сада.'
  },
  {
    slug: 'igralnye-karty',
    name: 'Игральные карты с вашими фотографиями',
    shortName: 'Карты с фото',
    description: 'Подарочные колоды на 36 и 54 карты с индивидуальными фото в фирменной коробочке.'
  },
  {
    slug: 'pdf-format',
    name: 'Электронные PDF-материалы и игры для печати',
    shortName: 'PDF-файлы',
    description: 'Готовые цифровые PDF-игры, трекеры, рабочие листы и планеры с мгновенной отправкой в Telegram за 5 минут.'
  }
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str) {
  return escapeHtml(str).replace(/'/g, '&apos;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function truncateText(str, maxLen = 160) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).replace(/[,\s.;:-]+$/, '')}…`;
}

function toAbsoluteUrl(rawUrl, canonicalOrigin) {
  const s = String(rawUrl || '').trim();
  if (!s) return `${canonicalOrigin}/photo_2026-11-28_20-19-20.jpg`;
  if (/^https?:\/\//i.test(s)) return s;
  const pathPart = s.startsWith('/') ? s : `/${s}`;
  return `${canonicalOrigin}${encodeURI(decodeURI(pathPart))}`;
}

function getProductPhotos(p) {
  if (!p) return [];
  const arr = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
  if (arr.length > 0) return arr;
  if (p.image) return [p.image];
  if (p.catalogSheet) return [p.catalogSheet];
  return [];
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(String(url || ''));
}

let cachedTemplate = null;
let cachedMtimeMs = 0;

function getIndexTemplate() {
  const stat = fs.statSync(INDEX_HTML_PATH);
  if (!cachedTemplate || stat.mtimeMs !== cachedMtimeMs) {
    cachedTemplate = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    cachedMtimeMs = stat.mtimeMs;
  }
  return cachedTemplate;
}

// Short-lived in-memory SEO cache (15s) to keep TTFB < 5ms for Googlebot
let seoDataCache = { ts: 0, data: null };

async function getSeoDataset() {
  const now = Date.now();
  if (seoDataCache.data && now - seoDataCache.ts < 15000) {
    return seoDataCache.data;
  }
  if (!store.getDbStatus().connected) {
    return {
      connected: false,
      settings: null,
      categories: FALLBACK_CATEGORIES,
      products: [],
      priceGroups: []
    };
  }
  try {
    const [settings, categories, products, priceGroups] = await Promise.all([
      Settings.findOne({ key: 'main' }).lean(),
      Category.find({ active: { $ne: false } }).sort({ order: 1, createdAt: 1 }).lean(),
      Product.find({ active: { $ne: false } }).sort({ order: 1, updatedAt: -1 }).lean(),
      PriceGroup.find().sort({ order: 1 }).lean()
    ]);
    const data = {
      connected: true,
      settings,
      categories: categories && categories.length > 0 ? categories : FALLBACK_CATEGORIES,
      products: products || [],
      priceGroups: priceGroups || []
    };
    seoDataCache = { ts: now, data };
    return data;
  } catch (err) {
    console.error('SEO dataset error:', err.message);
    return {
      connected: false,
      settings: null,
      categories: FALLBACK_CATEGORIES,
      products: [],
      priceGroups: []
    };
  }
}

async function findProductForSeo(idOrSlug) {
  if (!store.getDbStatus().connected) return null;
  const raw = String(idOrSlug || '').trim();
  if (!raw) return null;
  try {
    if (mongoose.Types.ObjectId.isValid(raw) && String(new mongoose.Types.ObjectId(raw)) === raw) {
      const byId = await Product.findOne({ _id: raw, active: { $ne: false } }).lean();
      if (byId) return { product: byId, matchedBySlug: false };
    }
    const bySlug = await Product.findOne({ slug: raw, active: { $ne: false } }).lean();
    if (bySlug) return { product: bySlug, matchedBySlug: true };
    return null;
  } catch {
    return null;
  }
}

function buildBaseGraph(canonicalOrigin, settings) {
  const phoneRaw = settings?.whatsapp ? `+${String(settings.whatsapp).replace(/\D/g, '')}` : '+998930005338';
  const tgHandle = String(settings?.telegram || 'memoryprint_uz').replace(/^@/, '');
  const igHandle = String(settings?.instagram || 'memoryprint_uz').replace(/^@/, '');
  const logoUrl = `${canonicalOrigin}/photo_2026-11-28_20-19-20.jpg`;

  return [
    {
      '@type': 'WebSite',
      '@id': `${canonicalOrigin}/#website`,
      url: `${canonicalOrigin}/`,
      name: 'Memory Print',
      alternateName: ['Memory Print Uzbekistan', 'Мемори Принт Бухара', 'memoryprint.uz'],
      description: 'Онлайн-типография и студия фотоподарков в Бухаре с доставкой по всему Узбекистану',
      inLanguage: 'ru',
      publisher: { '@id': `${canonicalOrigin}/#business` },
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: `${canonicalOrigin}/catalog?q={search_term_string}`
        },
        'query-input': 'required name=search_term_string'
      }
    },
    {
      '@type': ['PrintShop', 'LocalBusiness', 'Store'],
      '@id': `${canonicalOrigin}/#business`,
      name: 'Memory Print',
      alternateName: [
        'Memory Print Бухара',
        'Мемори Принт',
        'Memory Print Tipografiya Buxoro',
        '@memoryprint_uz'
      ],
      url: `${canonicalOrigin}/`,
      image: logoUrl,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl
      },
      telephone: phoneRaw,
      priceRange: '700 UZS - 350000 UZS',
      currenciesAccepted: 'UZS',
      paymentAccepted: 'Cash, Card, Click, Payme, Uzum',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Бухара',
        addressRegion: 'Бухарская область',
        addressCountry: 'UZ'
      },
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 39.7681,
        longitude: 64.4556
      },
      areaServed: [
        { '@type': 'City', name: 'Бухара' },
        { '@type': 'City', name: 'Ташкент' },
        { '@type': 'City', name: 'Самарканд' },
        { '@type': 'City', name: 'Навои' },
        { '@type': 'Country', name: 'Узбекистан' }
      ],
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '09:00',
          closes: '20:00'
        }
      ],
      knowsAbout: [
        'Печать фотокниг и фотоальбомов',
        'Печать фотографий Polaroid и 10x15',
        'Подарочные боксы с индивидуальным дизайном',
        'Печать визиток, флаеров, буклетов и сертификатов',
        'Стикеры, календари, брелоки и значки с фото',
        'Развивающие игры на липучках и электронные PDF-материалы'
      ],
      sameAs: [
        `https://t.me/${tgHandle}`,
        `https://instagram.com/${igHandle}`,
        `https://wa.me/${phoneRaw.replace(/\D/g, '')}`
      ]
    }
  ];
}

function buildBreadcrumbSchema(canonicalOrigin, crumbs) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      item: c.url.startsWith('http') ? c.url : `${canonicalOrigin}${c.url}`
    }))
  };
}

function buildFaqSchema() {
  return {
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Можно ли заказать печать в Memory Print от 1 штуки?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Да! Типография и фотостудия Memory Print в Бухаре выполняет заказы от 1 штуки: фотокниги, наборы Polaroid, подарочные боксы, открытки, брелоки, календари и полиграфию с индивидуальным дизайном.'
        }
      },
      {
        '@type': 'Question',
        name: 'За сколько времени изготавливается заказ и есть ли доставка по Узбекистану?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Подготовка и согласование макета занимают до 24 часов. По городу Бухара работает быстрая курьерская доставка и самовывоз, а в Ташкент, Самарканд, Навои и все 12 регионов Узбекистана отправляем бережной почтовой и курьерской службой. Электронные PDF-материалы отправляются за 5 минут.'
        }
      },
      {
        '@type': 'Question',
        name: 'Как отправить свои фотографии для фотокниги, Polaroid или подарочного бокса?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Оформите заказ на сайте memoryprint.uz или напишите в наш Telegram @memoryprint_uz — пришлите фотографии файлом без потери качества, и дизайнер бесплатно покажет превью макета перед печатью.'
        }
      }
    ]
  };
}

function buildProductSchema(canonicalOrigin, product, categoryName) {
  const pid = String(product._id);
  const productUrl = `${canonicalOrigin}/product/${encodeURIComponent(pid)}`;
  const photos = getProductPhotos(product)
    .filter((u) => !isVideoUrl(u))
    .map((u) => toAbsoluteUrl(u, canonicalOrigin));
  const images = photos.length > 0 ? photos : [`${canonicalOrigin}/photo_2026-11-28_20-19-20.jpg`];

  const variants = Array.isArray(product.variants)
    ? product.variants.filter((v) => Number(v.price) > 0)
    : [];
  const basePrice = Number(product.price) || 0;

  let offers;
  if (variants.length > 1) {
    const prices = variants.map((v) => Number(v.price)).filter((n) => n > 0);
    const lowPrice = Math.min(...prices);
    const highPrice = Math.max(...prices);
    offers = {
      '@type': 'AggregateOffer',
      url: productUrl,
      priceCurrency: 'UZS',
      lowPrice,
      highPrice,
      offerCount: variants.length,
      availability: 'https://schema.org/InStock',
      seller: { '@id': `${canonicalOrigin}/#business` }
    };
  } else {
    const singlePrice = variants.length === 1 ? Number(variants[0].price) : basePrice;
    offers = {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'UZS',
      price: singlePrice > 0 ? singlePrice : 10000,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${canonicalOrigin}/#business` }
    };
  }

  return {
    '@type': 'Product',
    '@id': `${productUrl}#product`,
    sku: pid,
    name: product.title,
    description:
      product.description ||
      `${product.title} — печать и изготовление на заказ в студии Memory Print (г. Бухара, доставка по всему Узбекистану).`,
    image: images,
    category: categoryName || product.categoryName || 'Фотоподарки и полиграфия',
    brand: {
      '@type': 'Brand',
      name: 'Memory Print'
    },
    offers
  };
}

function buildSsrCardsHtml(products, limit = 12) {
  if (!Array.isArray(products) || products.length === 0) return '';
  return products
    .slice(0, limit)
    .map((p) => {
      const pid = escapeHtml(String(p._id));
      const photos = getProductPhotos(p).filter((u) => !isVideoUrl(u));
      const img = photos[0] || '';
      const priceText = p.priceLabel || (Number(p.price) > 0 ? `${Number(p.price).toLocaleString('ru-RU')} сум` : 'По запросу');
      return `
        <article class="product-card" data-product-id="${pid}">
          <div class="product-visual ${img ? 'has-photo' : ''}">
            ${p.badge ? `<span class="product-badge">${escapeHtml(p.badge)}</span>` : ''}
            ${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(p.title)} — Memory Print Бухара" loading="lazy" />` : ''}
          </div>
          <div class="product-body">
            <h3 class="product-title">
              <a href="/product/${encodeURIComponent(String(p._id))}" data-open-qv="${pid}" style="color:inherit;text-decoration:none;">${escapeHtml(p.title)}</a>
            </h3>
            <p class="product-desc">${escapeHtml(p.description || '')}</p>
            <div class="product-footer">
              <span class="product-price">${escapeHtml(priceText)}</span>
            </div>
          </div>
        </article>`;
    })
    .join('');
}

function buildSsrProductDetailHtml(product, categoryName) {
  const photos = getProductPhotos(product).filter((u) => !isVideoUrl(u));
  const mainImg = photos[0] || '/photo_2026-11-28_20-19-20.jpg';
  const priceText =
    product.priceLabel ||
    (Number(product.price) > 0 ? `${Number(product.price).toLocaleString('ru-RU')} сум` : 'Индивидуальный расчёт');
  const features = Array.isArray(product.features) ? product.features.filter(Boolean) : [];
  const catSlug = product.categorySlug || '';

  return `
    <article class="ssr-product-preview">
      <nav aria-label="Хлебные крошки" style="font-size:13px;margin-bottom:14px;color:var(--ink-600);">
        <a href="/">Главная</a> ·
        <a href="/catalog">Каталог</a>
        ${catSlug ? ` · <a href="/catalog/${escapeHtml(catSlug)}">${escapeHtml(categoryName || 'Раздел')}</a>` : ''}
      </nav>
      <div style="display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));align-items:start;">
        <div>
          <img src="${escapeHtml(mainImg)}" alt="${escapeHtml(product.title)} — заказать в Memory Print (Бухара)" style="width:100%;max-width:460px;border-radius:20px;" />
        </div>
        <div>
          <h1 style="font-family:var(--font-display);margin:0 0 10px;">${escapeHtml(product.title)}</h1>
          <p style="font-size:20px;font-weight:800;color:var(--rose-600);margin:0 0 12px;">${escapeHtml(priceText)}</p>
          <p style="line-height:1.6;margin:0 0 14px;">${escapeHtml(product.description || `${product.title} с индивидуальным дизайном от студии Memory Print в Бухаре.`)}</p>
          ${
            features.length > 0
              ? `<ul style="margin:0 0 16px;padding-left:18px;line-height:1.6;">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`
              : ''
          }
          <a href="/catalog" class="btn-primary" style="display:inline-flex;">Смотреть весь каталог</a>
        </div>
      </div>
    </article>`;
}

function buildSsrPricesHtml(priceGroups) {
  if (!Array.isArray(priceGroups) || priceGroups.length === 0) return '';
  return priceGroups
    .map(
      (g) => `
      <section style="margin-bottom:20px;">
        <h2 style="font-size:18px;margin:0 0 8px;">${escapeHtml(g.categoryTitle)}</h2>
        ${g.note ? `<p style="font-size:13px;color:var(--ink-600);margin:0 0 8px;">${escapeHtml(g.note)}</p>` : ''}
        <ul>
          ${(g.items || [])
            .map(
              (it) =>
                `<li><strong>${escapeHtml(it.name)}</strong>${it.details ? ` (${escapeHtml(it.details)})` : ''} — ${escapeHtml(it.priceLabel)}</li>`
            )
            .join('')}
        </ul>
      </section>`
    )
    .join('');
}

function activatePageViewInHtml(html, activeViewId) {
  let out = html.replace(
    /<main class="page-view active" id="page-home">/,
    '<main class="page-view" id="page-home">'
  );
  const targetPattern = new RegExp(`<main class="page-view" id="${activeViewId}">`);
  if (targetPattern.test(out)) {
    out = out.replace(targetPattern, `<main class="page-view active" id="${activeViewId}">`);
  }
  return out;
}

function injectHeadAndContent(template, meta) {
  const verificationToken = String(process.env.GOOGLE_SITE_VERIFICATION || DEFAULT_VERIFICATION).trim();
  const headBlock = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `  <meta name="description" content="${escapeHtml(meta.description)}" />`,
    `  <meta name="keywords" content="${escapeHtml(meta.keywords)}" />`,
    `  <meta name="robots" content="${escapeHtml(meta.robots)}" />`,
    verificationToken ? `  <meta name="google-site-verification" content="${escapeHtml(verificationToken)}" />` : '',
    `  <meta name="theme-color" content="#d81b60" />`,
    `  <meta name="geo.region" content="UZ-BU" />`,
    `  <meta name="geo.placename" content="Бухара, Узбекистан" />`,
    `  <link rel="canonical" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `  <link rel="alternate" hreflang="ru-UZ" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `  <link rel="alternate" hreflang="ru" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `  <link rel="alternate" hreflang="x-default" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `  <meta property="og:type" content="${escapeHtml(meta.ogType || 'website')}" />`,
    `  <meta property="og:locale" content="ru_RU" />`,
    `  <meta property="og:site_name" content="Memory Print" />`,
    `  <meta property="og:title" content="${escapeHtml(meta.ogTitle || meta.title)}" />`,
    `  <meta property="og:description" content="${escapeHtml(meta.ogDescription || meta.description)}" />`,
    `  <meta property="og:url" content="${escapeHtml(meta.canonicalUrl)}" />`,
    `  <meta property="og:image" content="${escapeHtml(meta.ogImage)}" />`,
    `  <meta name="twitter:card" content="summary_large_image" />`,
    `  <meta name="twitter:title" content="${escapeHtml(meta.ogTitle || meta.title)}" />`,
    `  <meta name="twitter:description" content="${escapeHtml(meta.ogDescription || meta.description)}" />`,
    `  <meta name="twitter:image" content="${escapeHtml(meta.ogImage)}" />`,
    `  <script id="seoJsonLd" type="application/ld+json">${safeJsonLd({
      '@context': 'https://schema.org',
      '@graph': meta.graph
    })}</script>`
  ]
    .filter(Boolean)
    .join('\n');

  let html = template.replace(/<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/, headBlock);

  if (meta.activeViewId) {
    html = activatePageViewInHtml(html, meta.activeViewId);
  }

  if (meta.catalogH1) {
    html = html.replace(
      /<h1 class="page-h1 catalog-h1"[^>]*>[\s\S]*?<\/h1>/,
      `<h1 class="page-h1 catalog-h1" id="catalogPageH1">${escapeHtml(meta.catalogH1)}</h1>`
    );
  }

  if (meta.homeFeaturedHtml) {
    html = html.replace(
      '<div class="products-grid" id="homeFeaturedGrid"></div>',
      `<div class="products-grid" id="homeFeaturedGrid">${meta.homeFeaturedHtml}</div>`
    );
  }

  if (meta.catalogGridHtml) {
    html = html.replace(
      '<div class="products-grid catalog-grid-3" id="productsGrid"></div>',
      `<div class="products-grid catalog-grid-3" id="productsGrid">${meta.catalogGridHtml}</div>`
    );
  }

  if (meta.priceListHtml) {
    html = html.replace(
      '<div class="pr-main" id="priceListGrid"></div>',
      `<div class="pr-main" id="priceListGrid">${meta.priceListHtml}</div>`
    );
  }

  if (meta.productDetailHtml) {
    html = html.replace(
      '<div id="productDetailRoot"></div>',
      `<div id="productDetailRoot">${meta.productDetailHtml}</div>`
    );
  }

  if (meta.crawlableCategoryNavHtml) {
    html = html.replace(
      '<!-- SSR_FOOTER_CATEGORIES -->',
      meta.crawlableCategoryNavHtml
    );
  }

  return html;
}

function buildFooterCategoryLinks(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return '';
  return categories
    .slice(0, 8)
    .map(
      (c) =>
        `<a href="/catalog/${escapeHtml(c.slug)}" data-jump-cat="${escapeHtml(c.slug)}">${escapeHtml(c.shortName || c.name)}</a>`
    )
    .join('\n            ');
}

async function renderPage(req, res, canonicalOrigin, pageType, params = {}) {
  const dataset = await getSeoDataset();
  const template = getIndexTemplate();
  const baseGraph = buildBaseGraph(canonicalOrigin, dataset.settings);
  const defaultOgImg = `${canonicalOrigin}/photo_2026-11-28_20-19-20.jpg`;
  const footerCatLinks = buildFooterCategoryLinks(dataset.categories);
  const defaultKeywords =
    'Memory Print, memoryprint.uz, мемори принт, типография Бухара, фотоподарки Бухара, печать фото Бухара, фотокниги Узбекистан, полароид печать, подарочные боксы Бухара, печать визиток Бухара, развивающие игры на липучках, PDF материалы, tipografiya Buxoro, fotokitob, polaroid rasm chiqarish';

  let statusCode = 200;
  let meta = {
    title: 'Memory Print — Типография и студия фотоподарков в Бухаре | Печать от 1 шт.',
    description:
      'Memory Print (г. Бухара) — современная онлайн-типография и студия фотоподарков с доставкой по всему Узбекистану. Печать фотокниг, фото Polaroid, визиток, подарочных боксов, стикеров, календарей и PDF-игр за 1 день.',
    keywords: defaultKeywords,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonicalUrl: `${canonicalOrigin}/`,
    ogType: 'website',
    ogImage: defaultOgImg,
    activeViewId: 'page-home',
    graph: [...baseGraph],
    crawlableCategoryNavHtml: footerCatLinks
  };

  if (pageType === 'home') {
    meta.homeFeaturedHtml = buildSsrCardsHtml(dataset.products, 8);
    meta.graph.push(buildFaqSchema());
    if (dataset.products.length > 0) {
      meta.graph.push({
        '@type': 'ItemList',
        name: 'Популярные фотоподарки и полиграфия Memory Print',
        itemListElement: dataset.products.slice(0, 12).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${canonicalOrigin}/product/${encodeURIComponent(String(p._id))}`,
          name: p.title
        }))
      });
    }
  } else if (pageType === 'catalog') {
    meta.activeViewId = 'page-catalog';
    meta.canonicalUrl = `${canonicalOrigin}/catalog`;
    meta.title = 'Каталог фотоподарков и полиграфии — заказать в Бухаре | Memory Print';
    meta.description =
      'Полный каталог студии Memory Print: фотокниги, фото Polaroid, подарочные боксы с лентой, визитки, флаеры, стикеры, календари, развивающие игры и PDF-файлы. Доставка по Бухаре и Узбекистану.';
    meta.catalogH1 = 'Каталог полиграфии и фотоподарков';
    meta.catalogGridHtml = buildSsrCardsHtml(dataset.products, 18);
    meta.graph.push(
      buildBreadcrumbSchema(canonicalOrigin, [
        { name: 'Главная', url: '/' },
        { name: 'Каталог продукции', url: '/catalog' }
      ])
    );
    if (dataset.products.length > 0) {
      meta.graph.push({
        '@type': 'CollectionPage',
        '@id': `${canonicalOrigin}/catalog#collection`,
        url: `${canonicalOrigin}/catalog`,
        name: meta.title,
        description: meta.description
      });
    }
  } else if (pageType === 'category') {
    const rawSlug = String(params.categorySlug || '').trim().toLowerCase();
    const directCat = dataset.categories.find((c) => c.slug === rawSlug);
    if (!directCat) {
      const aliasTarget = CATEGORY_ALIASES[rawSlug];
      const aliasedCat = aliasTarget ? dataset.categories.find((c) => c.slug === aliasTarget) : null;
      if (aliasedCat) {
        return res.redirect(301, `/catalog/${encodeURIComponent(aliasedCat.slug)}`);
      }
      // Unknown category -> real 404
      pageType = 'not_found';
    } else {
      const catProducts = dataset.products.filter((p) => p.categorySlug === directCat.slug);
      meta.activeViewId = 'page-catalog';
      meta.canonicalUrl = `${canonicalOrigin}/catalog/${encodeURIComponent(directCat.slug)}`;
      meta.title = `${directCat.name} в Бухаре — заказать с доставкой по Узбекистану | Memory Print`;
      meta.description = truncateText(
        directCat.description
          ? `${directCat.name}: ${directCat.description}. Индивидуальный макет за 1 день от студии Memory Print (Бухара).`
          : `${directCat.name} на заказ от 1 штуки в студии Memory Print (г. Бухара). Индивидуальный дизайн за 1 день и доставка по всему Узбекистану.`,
        165
      );
      meta.keywords = `${directCat.name}, ${directCat.shortName || ''}, заказать в Бухаре, Memory Print, печать Бухара, доставка Узбекистан`;
      meta.catalogH1 = directCat.name;
      meta.catalogGridHtml = buildSsrCardsHtml(catProducts, 18);
      meta.graph.push(
        buildBreadcrumbSchema(canonicalOrigin, [
          { name: 'Главная', url: '/' },
          { name: 'Каталог продукции', url: '/catalog' },
          { name: directCat.name, url: `/catalog/${encodeURIComponent(directCat.slug)}` }
        ])
      );
    }
  } else if (pageType === 'prices') {
    meta.activeViewId = 'page-prices';
    meta.canonicalUrl = `${canonicalOrigin}/prices`;
    meta.title = 'Прайс-лист и цены на печать фото, фотокниг и полиграфии в Бухаре | Memory Print';
    meta.description =
      'Актуальные цены типографии Memory Print в Бухаре: печать фото 10×15 и Polaroid от 4 000 сум, визитки от 700 сум, фотокниги от 60 000 сум, подарочные боксы, стикеры, календари и PDF-материалы.';
    meta.priceListHtml = buildSsrPricesHtml(dataset.priceGroups);
    meta.graph.push(
      buildBreadcrumbSchema(canonicalOrigin, [
        { name: 'Главная', url: '/' },
        { name: 'Прайс-лист', url: '/prices' }
      ])
    );
  } else if (pageType === 'delivery') {
    meta.activeViewId = 'page-delivery';
    meta.canonicalUrl = `${canonicalOrigin}/delivery`;
    meta.title = 'Контакты и доставка по Бухаре и Узбекистану — студия Memory Print (@memoryprint_uz)';
    meta.description =
      'Свяжитесь со студией Memory Print в Бухаре: Telegram @memoryprint_uz, телефон и WhatsApp +998 93 000 53 38. Ежедневно с 09:00 до 20:00. Быстрая доставка в Ташкент, Самарканд и все регионы РУз.';
    meta.graph.push(
      buildBreadcrumbSchema(canonicalOrigin, [
        { name: 'Главная', url: '/' },
        { name: 'Контакты и доставка', url: '/delivery' }
      ])
    );
  } else if (pageType === 'product') {
    const found = await findProductForSeo(params.productId);
    if (found && found.matchedBySlug) {
      return res.redirect(301, `/product/${encodeURIComponent(String(found.product._id))}`);
    }
    if (!found && dataset.connected) {
      pageType = 'not_found';
    } else if (found) {
      const p = found.product;
      const pid = String(p._id);
      const catObj = dataset.categories.find((c) => c.slug === p.categorySlug);
      const catName = p.categoryName || catObj?.name || 'Каталог';
      const photos = getProductPhotos(p).filter((u) => !isVideoUrl(u));
      const mainImgAbs = photos.length > 0 ? toAbsoluteUrl(photos[0], canonicalOrigin) : defaultOgImg;
      const priceText =
        p.priceLabel || (Number(p.price) > 0 ? `${Number(p.price).toLocaleString('ru-RU')} сум` : 'по запросу');

      meta.activeViewId = 'page-product';
      meta.ogType = 'product';
      meta.ogImage = mainImgAbs;
      meta.canonicalUrl = `${canonicalOrigin}/product/${encodeURIComponent(pid)}`;
      meta.title = `${p.title} — купить в Бухаре (${priceText}) | Memory Print`;
      meta.description = truncateText(
        `${p.title} (${priceText}). ${p.description || 'Индивидуальный дизайн за 1 день.'} Заказать в студии Memory Print в Бухаре с доставкой по всему Узбекистану.`,
        165
      );
      meta.keywords = `${p.title}, ${catName}, купить Бухара, заказать Узбекистан, Memory Print`;
      meta.productDetailHtml = buildSsrProductDetailHtml(p, catName);
      meta.graph.push(
        buildBreadcrumbSchema(canonicalOrigin, [
          { name: 'Главная', url: '/' },
          { name: 'Каталог', url: '/catalog' },
          ...(catObj ? [{ name: catObj.name, url: `/catalog/${encodeURIComponent(catObj.slug)}` }] : []),
          { name: p.title, url: `/product/${encodeURIComponent(pid)}` }
        ]),
        buildProductSchema(canonicalOrigin, p, catName)
      );
    } else {
      // DB offline fallback for dev preview
      meta.activeViewId = 'page-product';
      meta.canonicalUrl = `${canonicalOrigin}/product/${encodeURIComponent(String(params.productId || ''))}`;
    }
  } else if (pageType === 'auth' || pageType === 'account') {
    meta.activeViewId = pageType === 'account' ? 'page-account' : 'page-auth';
    meta.canonicalUrl = `${canonicalOrigin}/${pageType}`;
    meta.robots = 'noindex, nofollow';
    meta.title = pageType === 'account' ? 'Личный кабинет — Memory Print' : 'Вход и регистрация — Memory Print';
    meta.description = 'Личный кабинет клиента студии фотоподарков и полиграфии Memory Print.';
  }

  if (pageType === 'not_found') {
    statusCode = 404;
    meta.activeViewId = 'page-product';
    meta.robots = 'noindex, nofollow';
    meta.canonicalUrl = `${canonicalOrigin}/`;
    meta.title = 'Страница не найдена (404) — Memory Print';
    meta.description = 'Запрошенная страница не найдена. Перейдите в каталог фотоподарков и полиграфии Memory Print.';
    meta.productDetailHtml = `
      <div class="pd-not-found" style="text-align:center;padding:48px 20px;">
        <h1 style="font-family:var(--font-display);margin:0 0 10px;">Страница не найдена (404)</h1>
        <p style="color:var(--ink-600);margin:0 0 20px;">Возможно, ссылка устарела или адрес был введён с ошибкой.</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <a href="/" data-route="/" class="btn-primary">На главную</a>
          <a href="/catalog" data-route="/catalog" class="btn-soft-tg" style="text-decoration:none;">Открыть каталог</a>
        </div>
      </div>`;
  }

  const finalHtml = injectHeadAndContent(template, meta);
  res.setHeader('Cache-Control', 'no-cache');
  return res.status(statusCode).type('text/html; charset=utf-8').send(finalHtml);
}

async function renderSitemapXml(res, canonicalOrigin) {
  const dataset = await getSeoDataset();
  const today = new Date().toISOString().split('T')[0];

  const staticUrls = [
    { loc: `${canonicalOrigin}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
    { loc: `${canonicalOrigin}/catalog`, lastmod: today, changefreq: 'daily', priority: '0.95' },
    { loc: `${canonicalOrigin}/prices`, lastmod: today, changefreq: 'weekly', priority: '0.9' },
    { loc: `${canonicalOrigin}/delivery`, lastmod: today, changefreq: 'monthly', priority: '0.8' }
  ];

  const categoryUrls = (dataset.categories || []).map((c) => {
    const dt = c.updatedAt || c.createdAt || today;
    return {
      loc: `${canonicalOrigin}/catalog/${encodeURIComponent(String(c.slug))}`,
      lastmod: new Date(dt).toISOString().split('T')[0],
      changefreq: 'weekly',
      priority: '0.85'
    };
  });

  const productUrls = (dataset.products || []).map((p) => {
    const dt = p.updatedAt || p.createdAt || today;
    const photos = getProductPhotos(p)
      .filter((u) => !isVideoUrl(u))
      .slice(0, 5)
      .map((u) => ({
        loc: toAbsoluteUrl(u, canonicalOrigin),
        title: `${p.title} — Memory Print Бухара`
      }));
    return {
      loc: `${canonicalOrigin}/product/${encodeURIComponent(String(p._id))}`,
      lastmod: new Date(dt).toISOString().split('T')[0],
      changefreq: 'weekly',
      priority: '0.8',
      images: photos
    };
  });

  const xmlItems = [...staticUrls, ...categoryUrls, ...productUrls]
    .map((u) => {
      const imgXml = Array.isArray(u.images)
        ? u.images
            .map(
              (img) =>
                `    <image:image>\n` +
                `      <image:loc>${escapeXml(img.loc)}</image:loc>\n` +
                `      <image:title>${escapeXml(img.title)}</image:title>\n` +
                `    </image:image>`
            )
            .join('\n')
        : '';
      return [
        '  <url>',
        `    <loc>${escapeXml(u.loc)}</loc>`,
        `    <lastmod>${escapeXml(u.lastmod)}</lastmod>`,
        `    <changefreq>${escapeXml(u.changefreq)}</changefreq>`,
        `    <priority>${escapeXml(u.priority)}</priority>`,
        imgXml,
        '  </url>'
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    `${xmlItems}\n` +
    `</urlset>\n`;

  res.type('application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  return res.send(xml);
}

function invalidateSeoCache() {
  seoDataCache = { ts: 0, data: null };
}

module.exports = {
  DEFAULT_VERIFICATION,
  CATEGORY_ALIASES,
  renderPage,
  renderSitemapXml,
  invalidateSeoCache
};
