/* ==========================================================================
   Memory Print v3.5 — Многостраничный роутинг, Маркетплейс-каталог со счётчиками
   в карточках и Редакционный Прайс-лист
   ========================================================================== */

const state = {
  currentPage: '/',
  settings: {},
  categories: [],
  banners: [],
  products: [],
  priceGroups: [],
  catalogGallerySheets: [],

  activeCategory: 'all',
  catalogQuickTag: 'all',
  homeOccasion: 'all',
  selectedDeliveryCity: 'г. Бухара',
  searchQuery: '',
  sortBy: 'popular',
  onlyFavorites: false,
  viewMode: 'grid', // 'grid' | 'list'

  bannerFilter: 'all',
  bannerSwiper: null,
  sheetsSwiper: null,

  activePriceTab: 'all',
  priceSearch: '',
  allPricesCollapsed: false,
  selectedVariants: {},

  uzumModalOpen: false,
  uzumExpandedCats: {},
  uzumSearchQuery: '',

  userToken: localStorage.getItem('mp_user_token') || '',
  user: null,
  userOrders: [],
  accountTab: 'orders',
  authTab: 'login',
  postAuthReturnRoute: '/',
  postAuthAction: null,

  favorites: [],
  cart: JSON.parse(localStorage.getItem('mp_cart_v1') || '[]'),
  useCashback: false,
  cashbackAmount: null
};

function formatNumSpaced(num) {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function getCashbackSettings() {
  const s = state.settings || {};
  const rawPct = typeof s.cashbackPercent === 'number' && Number.isFinite(s.cashbackPercent) ? s.cashbackPercent : 10;
  const rawMin = typeof s.cashbackMinRedeem === 'number' && Number.isFinite(s.cashbackMinRedeem) ? s.cashbackMinRedeem : 0;
  return {
    percent: Math.max(0, Math.min(100, rawPct)),
    minRedeem: Math.max(0, Math.round(rawMin))
  };
}

function formatUzPhoneLive(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('998')) digits = digits.slice(3);
  else if ((digits.startsWith('8') || digits.startsWith('0')) && digits.length > 9) digits = digits.slice(1);
  digits = digits.slice(0, 9);
  if (!digits.length) return '';
  let out = `+998 (${digits.slice(0, 2)}`;
  if (digits.length > 2) out += `) ${digits.slice(2, 5)}`;
  if (digits.length > 5) out += `-${digits.slice(5, 7)}`;
  if (digits.length > 7) out += `-${digits.slice(7, 9)}`;
  return out;
}

function bindUzPhoneInput(el) {
  if (!el || el.dataset.uzPhoneBound) return;
  el.dataset.uzPhoneBound = '1';
  el.setAttribute('maxlength', '19');
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Backspace') return;
    const pos = el.selectionStart;
    if (pos !== el.selectionEnd || pos == null || pos <= 0) return;
    const val = el.value;
    // Если курсор стоит сразу после скобки, дефиса или пробела — перепрыгиваем через них и удаляем предыдущую цифру
    if (/[\s()\-]/.test(val[pos - 1])) {
      e.preventDefault();
      let p = pos - 1;
      while (p > 0 && /[\s()\-]/.test(val[p - 1])) p--;
      const nextVal = p > 0 ? val.slice(0, p - 1) + val.slice(pos) : '';
      el.value = formatUzPhoneLive(nextVal);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  el.addEventListener('input', (e) => {
    e.target.value = formatUzPhoneLive(e.target.value);
  });
}

async function userApiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.userToken) headers.Authorization = `Bearer ${state.userToken}`;
  if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    clearUserSession(false);
    throw new Error(json.error || 'Войдите или зарегистрируйтесь');
  }
  if (!res.ok) throw new Error(json.error || 'Ошибка запроса');
  return json;
}

function clearUserSession(withToast = false) {
  state.userToken = '';
  state.user = null;
  state.userOrders = [];
  state.favorites = [];
  state.onlyFavorites = false;
  try {
    localStorage.removeItem('mp_user_token');
    sessionStorage.removeItem('mp_admin_token');
  } catch {}
  updateAuthUI();
  updateFavBadge();
  renderAllProductViews();
  if (withToast) showToast('Вы вышли из аккаунта');
}

function setUserSession(token, user) {
  state.userToken = token || state.userToken;
  state.user = user;
  state.favorites = Array.isArray(user?.favorites) ? [...user.favorites] : [];
  if (token) {
    try {
      localStorage.setItem('mp_user_token', token);
    } catch {}
  }
  updateAuthUI();
  updateFavBadge();
  renderAllProductViews();
}

function updateAuthUI() {
  const isLoggedIn = Boolean(state.user);
  const firstName = isLoggedIn ? String(state.user.fullName || 'Кабинет').trim().split(/\s+/)[0] : 'Войти';

  const hdrBtn = document.getElementById('headerAccountBtn');
  const hdrLbl = document.getElementById('headerAccountLabel');
  if (hdrBtn) hdrBtn.classList.toggle('is-logged-in', isLoggedIn);
  if (hdrLbl) hdrLbl.textContent = firstName;

  const mobLbl = document.getElementById('mobileTabAccountLabel');
  if (mobLbl) mobLbl.textContent = isLoggedIn ? 'Кабинет' : 'Войти';

  const drawerTxt = document.getElementById('mobileDrawerAccountText');
  if (drawerTxt) drawerTxt.textContent = isLoggedIn ? `Кабинет (${firstName})` : 'Войти / Регистрация';
}

function requireAuthOrRedirect(reasonMsg = 'Войдите или зарегистрируйтесь для продолжения', afterAction = null) {
  if (state.user && state.userToken) return true;
  state.postAuthReturnRoute =
    state.currentPage && state.currentPage !== '/auth' && state.currentPage !== '/account' ? state.currentPage : '/';
  state.postAuthAction = typeof afterAction === 'function' ? afterAction : null;
  if (reasonMsg) showToast(reasonMsg);
  switchAuthTab('login');
  navigateTo('/auth');
  return false;
}

function switchAuthTab(tab = 'login') {
  state.authTab = tab === 'register' ? 'register' : 'login';
  const loginForm = document.getElementById('userLoginForm');
  const regForm = document.getElementById('userRegisterForm');
  const heading = document.getElementById('authPageHeading');
  const subtitle = document.getElementById('authPageSubtitle');
  document.querySelectorAll('#authModeTabs [data-auth-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.authTab === state.authTab);
  });
  if (loginForm) loginForm.style.display = state.authTab === 'login' ? 'grid' : 'none';
  if (regForm) regForm.style.display = state.authTab === 'register' ? 'grid' : 'none';
  if (heading) heading.textContent = state.authTab === 'login' ? 'Добро пожаловать' : 'Создать аккаунт';
  if (subtitle) {
    subtitle.textContent =
      state.authTab === 'login'
        ? 'Войдите, чтобы оформлять заказы, сохранять избранное и отслеживать статус'
        : 'Регистрация займёт 20 секунд — ваши данные подставятся в заказы автоматически';
  }
  document.getElementById('authLoginError')?.classList.remove('show');
  document.getElementById('authRegError')?.classList.remove('show');
}

async function restoreUserSession() {
  if (!state.userToken) {
    updateAuthUI();
    return;
  }
  try {
    const res = await userApiFetch('/api/auth/me');
    if (res.adminToken) {
      try {
        sessionStorage.setItem('mp_admin_token', res.adminToken);
      } catch {}
    }
    if (res.user) {
      setUserSession(state.userToken, res.user);
    }
  } catch {
    clearUserSession(false);
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPrice(num) {
  return `${Number(num || 0).toLocaleString('ru-RU')} сум`;
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function fireConfetti() {
  if (typeof window.confetti === 'function') {
    window.confetti({
      particleCount: 70,
      spread: 65,
      origin: { y: 0.65 },
      colors: ['#e5487b', '#ff8fb8', '#fbbf24', '#ffffff']
    });
  }
}

function showToast(msg) {
  const el = document.getElementById('toastBox');
  const txt = document.getElementById('toastText');
  if (!el) return;
  if (txt) txt.textContent = msg;
  else el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2300);
}

// ==================== MULTI-PAGE ROUTER & CLIENT SEO SYNC ====================
const SEO_ORIGIN = 'https://memoryprint.uz';

const CATEGORY_SLUG_ALIASES = {
  'vizitki-i-flaery': 'vizitki-i-poligrafiya',
  'vizitki-i-poligrafiya': 'vizitki-i-flaery',
  'polaroidy-i-fotomagnity': 'fotoproduktsiya',
  fotoproduktsiya: 'polaroidy-i-fotomagnity',
  'podarochnye-korobki-i-otkrytki': 'podarochnye-boksy',
  'podarochnye-boksy': 'podarochnye-korobki-i-otkrytki',
  'igry-i-obuchayushchie-materialy': 'razvivayushchie-igry',
  'razvivayushchie-igry': 'igry-i-obuchayushchie-materialy'
};

function resolveCategorySlug(rawSlug) {
  const s = String(rawSlug || '').trim();
  if (!s || s === 'all') return 'all';
  if (!Array.isArray(state.categories) || state.categories.length === 0) return s;
  if (state.categories.some((c) => c.slug === s)) return s;
  const alt = CATEGORY_SLUG_ALIASES[s];
  if (alt && state.categories.some((c) => c.slug === alt)) return alt;
  return s;
}

function isKnownAppRoute(pathname) {
  const p = String(pathname || '/').replace(/\/+$/, '') || '/';
  if (
    p === '/' ||
    p === '/catalog' ||
    p === '/pdf' ||
    p === '/prices' ||
    p === '/delivery' ||
    p === '/contacts' ||
    p === '/auth' ||
    p === '/login' ||
    p === '/register' ||
    p === '/account'
  ) {
    return true;
  }
  if (/^\/catalog\/[^/]+$/i.test(p)) return true;
  if (/^\/product\/[^/]+$/i.test(p)) return true;
  return false;
}

function normalizeRoute(pathname) {
  const p = String(pathname || '/').replace(/\/+$/, '') || '/';
  if (/^\/product\/[^/]+$/i.test(p)) return p;
  if (p === '/pdf') return '/catalog/pdf-format';
  const catMatch = /^\/catalog\/([^/]+)$/i.exec(p);
  if (catMatch) {
    const resolved = resolveCategorySlug(decodeURIComponent(catMatch[1]));
    return resolved === 'all' ? '/catalog' : `/catalog/${encodeURIComponent(resolved)}`;
  }
  if (p === '/catalog') return '/catalog';
  if (p === '/prices') return '/prices';
  if (p === '/delivery' || p === '/contacts') return '/delivery';
  if (p === '/auth' || p === '/login' || p === '/register') return '/auth';
  if (p === '/account') return '/account';
  return '/';
}

function setMetaContent(selector, attrName, value) {
  const el = document.querySelector(selector);
  if (el && value) el.setAttribute(attrName, value);
}

function syncPageSeoMeta(route = state.currentPage) {
  const clean = String(route || '/');
  const defaultImg = `${SEO_ORIGIN}/photo_2026-11-28_20-19-20.jpg`;
  let title = 'Memory Print — Типография и студия фотоподарков в Бухаре | Печать от 1 шт.';
  let desc =
    'Memory Print (г. Бухара) — современная онлайн-типография и студия фотоподарков с доставкой по всему Узбекистану. Печать фотокниг, фото Polaroid, визиток, подарочных боксов, стикеров, календарей и PDF-игр за 1 день.';
  let robots = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  let canonical = `${SEO_ORIGIN}/`;
  let ogImg = defaultImg;

  const catMatch = /^\/catalog\/([^/]+)$/i.exec(clean);
  const prodMatch = /^\/product\/([^/]+)$/i.exec(clean);

  const catH1 = document.getElementById('catalogPageH1');
  if (catH1) {
    if (catMatch) {
      const slug = resolveCategorySlug(decodeURIComponent(catMatch[1]));
      const catObj = state.categories.find((c) => c.slug === slug);
      catH1.textContent = catObj ? catObj.name : 'Каталог полиграфии и фотоподарков';
    } else {
      catH1.textContent = 'Каталог полиграфии и фотоподарков';
    }
  }

  if (clean === '/catalog') {
    canonical = `${SEO_ORIGIN}/catalog`;
    title = 'Каталог фотоподарков и полиграфии — заказать в Бухаре | Memory Print';
    desc =
      'Полный каталог студии Memory Print: фотокниги, фото Polaroid, подарочные боксы с лентой, визитки, флаеры, стикеры, календари, развивающие игры и PDF-файлы. Доставка по Бухаре и Узбекистану.';
  } else if (catMatch) {
    const slug = resolveCategorySlug(decodeURIComponent(catMatch[1]));
    const catObj = state.categories.find((c) => c.slug === slug);
    canonical = `${SEO_ORIGIN}/catalog/${encodeURIComponent(slug)}`;
    if (catObj) {
      title = `${catObj.name} в Бухаре — заказать с доставкой по Узбекистану | Memory Print`;
      desc = catObj.description
        ? `${catObj.name}: ${catObj.description}. Индивидуальный макет за 1 день от студии Memory Print (Бухара).`
        : `${catObj.name} на заказ от 1 штуки в студии Memory Print (г. Бухара) с доставкой по Узбекистану.`;
    }
  } else if (clean === '/prices') {
    canonical = `${SEO_ORIGIN}/prices`;
    title = 'Прайс-лист и цены на печать фото, фотокниг и полиграфии в Бухаре | Memory Print';
    desc =
      'Актуальные цены типографии Memory Print в Бухаре: печать фото 10×15 и Polaroid от 4 000 сум, визитки от 700 сум, фотокниги от 60 000 сум, подарочные боксы, стикеры, календари и PDF-материалы.';
  } else if (clean === '/delivery') {
    canonical = `${SEO_ORIGIN}/delivery`;
    title = 'Контакты и доставка по Бухаре и Узбекистану — студия Memory Print (@memoryprint_uz)';
    desc =
      'Свяжитесь со студией Memory Print в Бухаре: Telegram @memoryprint_uz, телефон и WhatsApp +998 93 000 53 38. Ежедневно с 09:00 до 20:00. Быстрая доставка по всем регионам РУз.';
  } else if (prodMatch) {
    const idOrSlug = decodeURIComponent(prodMatch[1]);
    const p = state.products.find(
      (x) => String(x._id) === String(idOrSlug) || String(x.slug) === String(idOrSlug)
    );
    if (p) {
      const pid = String(p._id);
      const priceText = p.priceLabel || (Number(p.price) > 0 ? formatPrice(p.price) : 'по запросу');
      const photos = getProductPhotos(p).filter((u) => !isVideoUrl(u));
      canonical = `${SEO_ORIGIN}/product/${encodeURIComponent(pid)}`;
      title = `${p.title} — купить в Бухаре (${priceText}) | Memory Print`;
      desc = `${p.title} (${priceText}). ${p.description || 'Индивидуальный дизайн за 1 день.'} Заказать в студии Memory Print в Бухаре с доставкой по Узбекистану.`;
      if (photos[0]) {
        ogImg = /^https?:\/\//i.test(photos[0]) ? photos[0] : `${SEO_ORIGIN}${photos[0].startsWith('/') ? '' : '/'}${photos[0]}`;
      }
    } else if (state.products.length > 0) {
      robots = 'noindex, nofollow';
      title = 'Товар не найден — Memory Print';
    }
  } else if (clean === '/auth' || clean === '/account') {
    robots = 'noindex, nofollow';
    canonical = `${SEO_ORIGIN}${clean}`;
    title = clean === '/account' ? 'Личный кабинет — Memory Print' : 'Вход и регистрация — Memory Print';
  }

  document.title = title;
  setMetaContent('meta[name="description"]', 'content', desc);
  setMetaContent('meta[name="robots"]', 'content', robots);
  setMetaContent('link[rel="canonical"]', 'href', canonical);
  setMetaContent('meta[property="og:title"]', 'content', title);
  setMetaContent('meta[property="og:description"]', 'content', desc);
  setMetaContent('meta[property="og:url"]', 'content', canonical);
  setMetaContent('meta[property="og:image"]', 'content', ogImg);
  setMetaContent('meta[name="twitter:title"]', 'content', title);
  setMetaContent('meta[name="twitter:description"]', 'content', desc);
  setMetaContent('meta[name="twitter:image"]', 'content', ogImg);
}

function openUzumCatalogModal() {
  state.uzumModalOpen = true;
  const modal = document.getElementById('uzumCatalogModal');
  if (modal) {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }
  syncMobileTabbarHighlight();
}

function closeUzumCatalogModal() {
  state.uzumModalOpen = false;
  const modal = document.getElementById('uzumCatalogModal');
  if (modal) {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }
  syncMobileTabbarHighlight();
}

function toggleUzumCatalogModal() {
  if (state.uzumModalOpen) {
    closeUzumCatalogModal();
  } else {
    openUzumCatalogModal();
  }
}

function syncMobileTabbarHighlight() {
  const cleanRoute = state.currentPage;
  const isCatalogRoute = cleanRoute === '/catalog' || /^\/catalog\/[^/]+$/i.test(cleanRoute);
  document.querySelectorAll('[data-route]').forEach((link) => {
    const linkMatches =
      link.dataset.route === cleanRoute || (link.dataset.route === '/catalog' && isCatalogRoute);
    const isMatch = linkMatches && !state.uzumModalOpen;
    if (link.classList.contains('nav-link')) {
      link.classList.toggle('active', linkMatches);
    } else if (link.classList.contains('tabbar-item') || link.classList.contains('mobile-nav-item')) {
      link.classList.toggle('active', isMatch);
    }
  });
  const catTabBtn = document.getElementById('mobileTabCatalogBtn');
  if (catTabBtn) {
    catTabBtn.classList.toggle('active', state.uzumModalOpen || isCatalogRoute);
  }
}

function navigateTo(path, options = {}) {
  const rawPath = String(path || '/').replace(/\/+$/, '') || '/';
  if (rawPath === '/pdf') {
    state.activeCategory = resolveCategorySlug('pdf-format');
    state.onlyFavorites = false;
  }
  const catRouteMatch = /^\/catalog\/([^/]+)$/i.exec(rawPath);
  if (catRouteMatch) {
    state.activeCategory = resolveCategorySlug(decodeURIComponent(catRouteMatch[1]));
    state.onlyFavorites = false;
  }
  const cleanRoute = normalizeRoute(path);
  if (rawPath === '/register') switchAuthTab('register');
  else if (rawPath === '/login') switchAuthTab('login');

  // Если гость открыл /account -> запоминаем откуда пришёл и переводим на /auth
  if (cleanRoute === '/account' && !state.user) {
    if (state.currentPage && state.currentPage !== '/auth' && state.currentPage !== '/account') {
      state.postAuthReturnRoute = state.currentPage;
    }
    return navigateTo('/auth', options);
  }
  if (cleanRoute === '/auth' && !state.user) {
    if (state.currentPage && state.currentPage !== '/auth' && state.currentPage !== '/account') {
      state.postAuthReturnRoute = state.currentPage;
    }
  }
  if (cleanRoute === '/auth' && state.user) {
    return navigateTo('/account', options);
  }

  state.currentPage = cleanRoute;

  if (!options.keepUzumModal) {
    closeUzumCatalogModal();
  }

  if (!options.skipPush && window.location.pathname !== cleanRoute) {
    window.history.pushState({}, '', cleanRoute);
  }

  const prodMatch = /^\/product\/([^/]+)$/i.exec(cleanRoute);
  const isCatSubroute = /^\/catalog\/([^/]+)$/i.exec(cleanRoute);
  const pageMap = {
    '/': 'page-home',
    '/catalog': 'page-catalog',
    '/prices': 'page-prices',
    '/delivery': 'page-delivery',
    '/auth': 'page-auth',
    '/account': 'page-account'
  };
  const targetId = prodMatch
    ? 'page-product'
    : isCatSubroute
      ? 'page-catalog'
      : pageMap[cleanRoute] || 'page-home';

  document.querySelectorAll('.page-view').forEach((v) => {
    v.classList.toggle('active', v.id === targetId);
  });
  document.body.classList.toggle('is-product-detail', Boolean(prodMatch));

  if (prodMatch) {
    renderProductDetailPage(decodeURIComponent(prodMatch[1]));
  } else if (isCatSubroute || cleanRoute === '/catalog') {
    renderCategories();
    renderProducts();
  } else if (cleanRoute === '/account') {
    loadAndRenderAccountPage();
  }

  syncMobileTabbarHighlight();
  syncPageSeoMeta(cleanRoute);

  if (!options.keepScroll) {
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  // Обновляем свайперы при возврате на главную
  if (cleanRoute === '/') {
    setTimeout(() => {
      state.bannerSwiper?.update?.();
      state.sheetsSwiper?.update?.();
    }, 30);
  }
}

// ==================== INITIALIZATION ====================
async function initApp() {
  // Проверяем URL и query-параметры ?cat=... и ?q=... (для SearchAction Google)
  const urlParams = new URLSearchParams(window.location.search);
  const initialCat = urlParams.get('cat');
  const initialSearch = urlParams.get('q');
  if (initialCat) {
    state.activeCategory = resolveCategorySlug(initialCat);
  }
  if (initialSearch) {
    state.searchQuery = initialSearch;
    const catSearchInp = document.getElementById('catalogSearchInput');
    if (catSearchInp) catSearchInp.value = initialSearch;
  }

  bindStaticEvents();
  bindAuthEvents();
  initGiftBuilder();
  await restoreUserSession();
  updateCartBadges();
  updateFavBadge();
  if (isKnownAppRoute(window.location.pathname)) {
    navigateTo(window.location.pathname, {
      skipPush: true,
      keepScroll: true,
      mobileStep: initialCat ? 'products' : 'directory'
    });
  }

  window.addEventListener('popstate', () => {
    navigateTo(window.location.pathname, { skipPush: true });
  });

function applyBootstrapPayload(data) {
  if (!data) return;
  state.settings = data.settings || {};
  state.categories = data.categories || [];
  state.banners = data.banners || [];
  state.products = data.products || [];
  state.priceGroups = data.priceGroups || [];
  state.catalogGallerySheets = data.catalogGallerySheets || [];

  if (state.activeCategory && state.activeCategory !== 'all') {
    state.activeCategory = resolveCategorySlug(state.activeCategory);
  }
  applySiteSettings();
  renderAllProductViews();
  renderBannersSwiper();
  renderSheetsSwiper();
  renderPriceList();
  const pm = /^\/product\/([^/]+)$/i.exec(state.currentPage || '');
  if (pm) renderProductDetailPage(decodeURIComponent(pm[1]));
  if (isKnownAppRoute(window.location.pathname)) {
    syncPageSeoMeta(state.currentPage);
  }
  refreshIcons();
}

  // 1) Мгновенная отрисовка за 0 мс из локального кэша (чтобы данные никогда не грузились медленно!)
  try {
    const cachedRaw = localStorage.getItem('mp_bootstrap_cache_v3');
    if (cachedRaw) {
      const cachedData = JSON.parse(cachedRaw);
      if (cachedData && Array.isArray(cachedData.products) && cachedData.products.length > 0) {
        applyBootstrapPayload(cachedData);
      }
    }
  } catch {
    // ignore cache parse errors
  }

  // 2) Фоновое обновление свежих данных с сервера
  try {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    localStorage.setItem('mp_bootstrap_cache_v3', JSON.stringify(data));
    applyBootstrapPayload(data);
  } catch (err) {
    console.error('Ошибка загрузки магазина:', err);
  }
}

function renderAllProductViews() {
  renderCategories();
  renderHomeFeatured();
  renderProducts();
  renderPdfPage();
}

// ==================== SETTINGS & CONTACTS ====================
function applySiteSettings() {
  const s = state.settings;
  const tgUser = (s.telegram || 'memoryprint_uz').replace(/^@/, '');
  const waPhone = (s.whatsapp || '998930005338').replace(/[^\d]/g, '');
  const igUser = (s.instagram || 'memoryprint_uz').replace(/^@/, '');
  const tgUrl = `https://t.me/${tgUser}`;
  const waUrl = `https://wa.me/${waPhone}`;
  const igUrl = `https://instagram.com/${igUser}`;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.textContent = val;
  };
  const setHref = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.href = val;
  };

  setText('brandNameDisplay', s.brandName || 'Memory Print');
  setText('brandHandleDisplay', `@${tgUser}`);
  setText('topbarLeftText', s.topBarLeft);
  setText('topbarMiddleText', s.topBarMiddle);
  setText('topPhoneDisplay', s.phoneDisplay);
  setText('topTelegramDisplay', `@${tgUser}`);
  setText('heroBadgeText', s.heroBadge);
  setText('heroTitleStart', s.heroTitleStart);
  setText('heroTitleAccent', s.heroTitleAccent);
  setText('heroTitleEnd', s.heroTitleEnd);
  setText('heroSubtitleText', s.heroSubtitle);
  setText('heroPrimaryBtnText', s.heroPrimaryBtn);
  setText('heroSecondaryBtnText', s.heroSecondaryBtn);
  setText('heroStampText', s.heroStampText);
  setText('heroQuoteTextDisplay', s.heroQuoteText);
  setText('catalogEyebrowText', s.catalogEyebrow);
  if (s.catalogTitle) setText('catalogTitleText', s.catalogTitle);
  setText('catalogSubtitleText', s.catalogSubtitle);

  const accentEl = document.getElementById('heroTitleAccent');
  if (accentEl) {
    accentEl.className = `hero-title-script accent-${s.heroAccentTheme || 'rose'}`;
  }

  const ribbonEl = document.getElementById('seasonalRibbon');
  if (ribbonEl) {
    if (s.promoRibbonActive && s.promoRibbonText) {
      setText('seasonalRibbonText', s.promoRibbonText);
      ribbonEl.style.display = '';
    } else {
      ribbonEl.style.display = 'none';
    }
  }

  const slogans = Array.isArray(s.rotatingSlogans)
    ? s.rotatingSlogans.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  clearInterval(state._sloganTimer);
  if (slogans.length > 1) {
    let sIdx = 0;
    setText('topbarMiddleText', slogans[0]);
    state._sloganTimer = setInterval(() => {
      sIdx = (sIdx + 1) % slogans.length;
      setText('topbarMiddleText', slogans[sIdx]);
    }, 4200);
  }

  if (Array.isArray(s.heroMetrics) && s.heroMetrics.length > 0) {
    const mBox = document.getElementById('heroMetricsContainer');
    if (mBox) {
      mBox.innerHTML = s.heroMetrics
        .filter((m) => m && (m.value || m.label))
        .map((m) => `<div class="metric-item"><strong>${escapeHtml(m.value)}</strong><span>${escapeHtml(m.label)}</span></div>`)
        .join('');
    }
  }

  setText('contactPhoneText', s.phoneDisplay);
  setText('contactTgText', `t.me/${tgUser}`);
  setText('contactIgText', `@${igUser}`);
  setText('contactCityText', s.city || 'г. Бухара');
  setText('contactHoursText', s.workingHours || 'Ежедневно 09:00–20:00');
  setText('catalogTgInlineLink', `@${tgUser}`);

  ['topWhatsappLink', 'mobileWaDirect', 'contactCardWa', 'contactsDirectWaBtn', 'footerWa', 'floatWaBtn'].forEach((id) =>
    setHref(id, waUrl)
  );
  ['topTelegramLink', 'catalogTgInlineLink', 'contactCardTg', 'footerTg', 'floatTgBtn'].forEach((id) =>
    setHref(id, tgUrl)
  );
  ['contactCardIg', 'footerIg'].forEach((id) => setHref(id, igUrl));
}

// ==================== SWIPER PHOTO BANNERS ====================
function getBannerTypeIcon(type) {
  if (type === 'vacancy') return 'briefcase';
  if (type === 'promo') return 'gift';
  if (type === 'news') return 'sparkles';
  return 'percent';
}

function getFilteredBanners() {
  if (state.bannerFilter === 'all') return state.banners;
  if (state.bannerFilter === 'discount') {
    return state.banners.filter((b) => b.type === 'discount' || b.type === 'promo' || b.type === 'news');
  }
  return state.banners.filter((b) => b.type === state.bannerFilter);
}

function renderBannersSwiper() {
  const wrapper = document.getElementById('bannerSwiperWrapper');
  const section = document.getElementById('banners');
  if (!wrapper || !section) return;

  if (!state.banners || state.banners.length === 0) {
    section.style.display = 'none';
    return;
  }
  section.style.display = '';

  const list = getFilteredBanners();
  if (state.bannerSwiper) {
    state.bannerSwiper.destroy(true, true);
    state.bannerSwiper = null;
  }

  if (list.length === 0) {
    wrapper.innerHTML = `
      <div class="swiper-slide">
        <div class="banner-card" style="background:#fff; display:grid; place-items:center; padding:26px; text-align:center; color:var(--ink-600); font-size:14px;">
          В этой рубрике сейчас нет активных объявлений — переключитесь на «Все актуальные».
        </div>
      </div>`;
    return;
  }

  wrapper.innerHTML = list
    .map((b) => {
      const mode =
        b.displayMode === 'poster_only' && b.image
          ? 'poster_only'
          : b.displayMode === 'full_photo' && b.image
            ? 'full_photo'
            : 'split';
      const theme = escapeHtml(b.bgTheme || 'rose');
      const imgSrc = escapeHtml(b.image || '/catalog/photo_1_2026-11-28_20-20-26.jpg');
      const rawLink = b.buttonLink || '/catalog';
      const mappedLink = rawLink === '#catalog' ? '/catalog' : rawLink === '#pricelist' ? '/prices' : rawLink;
      const isExt = /^https?:\/\//i.test(mappedLink);
      const linkAttrs = isExt
        ? `href="${escapeHtml(mappedLink)}" target="_blank" rel="noopener"`
        : mappedLink.startsWith('/')
          ? `href="${escapeHtml(mappedLink)}" data-route="${escapeHtml(mappedLink)}"`
          : `href="${escapeHtml(mappedLink)}"`;
      const iconName = getBannerTypeIcon(b.type);

      if (mode === 'poster_only') {
        return `
          <div class="swiper-slide">
            <article class="banner-card mode-poster_only">
              <a ${linkAttrs} class="banner-poster-stage">
                <img class="stage-blur-bg" src="${imgSrc}" alt="" aria-hidden="true" />
                <img class="poster-pure-img" src="${imgSrc}" alt="${escapeHtml(b.title || 'Баннер')}" loading="lazy" />
              </a>
              <div class="poster-floating-cta">
                ${
                  b.buttonText
                    ? `<a ${linkAttrs} class="btn-primary" style="padding:9px 16px;font-size:12px;">
                        ${escapeHtml(b.buttonText)}
                      </a>`
                    : ''
                }
                <button type="button" class="circle-nav-btn" data-lightbox-src="${imgSrc}" data-lightbox-title="${escapeHtml(b.title || '')}" title="Увеличить">
                  <i data-lucide="zoom-in"></i>
                </button>
              </div>
            </article>
          </div>
        `;
      }

      if (mode === 'full_photo') {
        return `
          <div class="swiper-slide">
            <article class="banner-card mode-full_photo">
              <img class="full-bg" src="${imgSrc}" alt="${escapeHtml(b.title)}" loading="lazy" />
              <div class="banner-full-caption">
                <div class="banner-pills-row">
                  <span class="banner-pill-light"><i data-lucide="${iconName}"></i> ${escapeHtml(b.badgeText || 'Объявление')}</span>
                  ${b.discountTag ? `<span class="banner-pill-dark">${escapeHtml(b.discountTag)}</span>` : ''}
                </div>
                <h3 class="banner-heading">${escapeHtml(b.title)}</h3>
                ${b.subtitle ? `<p class="banner-text">${escapeHtml(b.subtitle)}</p>` : ''}
                <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:2px;">
                  <a ${linkAttrs} class="btn-primary">
                    ${escapeHtml(b.buttonText || 'Подробнее')}
                  </a>
                  <button type="button" class="btn-soft-tg hide-btn-mobile" style="background:rgba(255,255,255,0.92);" data-lightbox-src="${imgSrc}" data-lightbox-title="${escapeHtml(b.title)}">
                    <i data-lucide="zoom-in"></i> Фото
                  </button>
                </div>
              </div>
            </article>
          </div>
        `;
      }

      return `
        <div class="swiper-slide">
          <article class="banner-card mode-split theme-${theme}">
            <div class="banner-copy">
              <div class="banner-pills-row">
                <span class="banner-pill-light"><i data-lucide="${iconName}"></i> ${escapeHtml(b.badgeText || 'Спецпредложение')}</span>
                ${b.discountTag ? `<span class="banner-pill-dark">${escapeHtml(b.discountTag)}</span>` : ''}
              </div>
              <h3 class="banner-heading">${escapeHtml(b.title)}</h3>
              <p class="banner-text">${escapeHtml(b.subtitle)}</p>
              <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:2px;">
                <a ${linkAttrs} class="btn-primary">
                  ${escapeHtml(b.buttonText || 'Подробнее')}
                </a>
                <button type="button" class="btn-soft-tg hide-btn-mobile" data-lightbox-src="${imgSrc}" data-lightbox-title="${escapeHtml(b.title)}">
                  <i data-lucide="maximize-2"></i> Открыть афишу
                </button>
              </div>
            </div>
            <div class="banner-media">
              <div class="polaroid-frame" data-lightbox-src="${imgSrc}" data-lightbox-title="${escapeHtml(b.title)}">
                <div class="polaroid-stage">
                  <img class="stage-blur-bg" src="${imgSrc}" alt="" aria-hidden="true" />
                  <img class="stage-main-img" src="${imgSrc}" alt="${escapeHtml(b.title)}" loading="lazy" />
                </div>
                <span class="zoom-chip"><i data-lucide="zoom-in"></i> Фото</span>
              </div>
            </div>
          </article>
        </div>
      `;
    })
    .join('');

  refreshIcons();

  if (window.Swiper && list.length > 0) {
    state.bannerSwiper = new window.Swiper('#bannerSwiper', {
      slidesPerView: 1,
      spaceBetween: 14,
      loop: list.length > 1,
      autoplay: list.length > 1 ? { delay: 6000, disableOnInteraction: false } : false,
      pagination: { el: '#bannerPagination', clickable: true },
      navigation: { prevEl: '#bannerPrevBtn', nextEl: '#bannerNextBtn' }
    });
  }
}

// ==================== PRODUCT CARD TEMPLATE WITH LIVE QUANTITY STEPPER ====================
function getProductCartQty(productId, variantLabel) {
  const key = `${productId}::${variantLabel}`;
  const found = state.cart.find((c) => c.key === key);
  return found ? Number(found.qty) || 0 : 0;
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(String(url || ''));
}

function isCustomProduct(p) {
  if (!p) return false;
  return Boolean(p.isCustomOnly) || (!(Number(p.price) > 0) && (!Array.isArray(p.variants) || p.variants.length === 0));
}

function getProductPhotos(p) {
  if (!p) return [];
  const arr = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
  if (arr.length > 0) return arr;
  if (p.image) return [p.image];
  if (p.catalogSheet) return [p.catalogSheet];
  return [];
}

function buildProductCardHtml(p, contextPrefix = 'cat') {
  const pid = escapeHtml(p._id);
  const selectId = `${contextPrefix}_var_${pid}`;
  const priceDomId = `${contextPrefix}_price_${pid}`;
  const isFav = state.favorites.includes(String(p._id));
  const photos = getProductPhotos(p);
  const mainPhoto = photos[0] || '';
  const hasPhoto = Boolean(mainPhoto);
  const theme = escapeHtml(p.themeColor || 'pink');
  const catLabel = escapeHtml(
    p.categoryName || (state.categories.find((c) => c.slug === p.categorySlug)?.shortName ?? 'Каталог')
  );
  const isCustom = isCustomProduct(p);
  const variants = !isCustom && Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : null;
  const chosenVarIdx = variants
    ? Math.max(0, Math.min(Number(state.selectedVariants[String(p._id)] || 0), variants.length - 1))
    : 0;
  const activeVariantLabel = variants ? variants[chosenVarIdx].label : '';
  const shownPriceText = isCustom
    ? 'По запросу'
    : variants && chosenVarIdx > 0 && Number(variants[chosenVarIdx].price) > 0
      ? formatPrice(variants[chosenVarIdx].price)
      : p.priceLabel;
  const currentInCart = isCustom ? 0 : getProductCartQty(String(p._id), activeVariantLabel);

  return `
    <article class="product-card" data-product-id="${pid}" data-card-ctx="${contextPrefix}">
      <div class="product-visual theme-${theme} ${hasPhoto ? 'has-photo' : ''}" data-open-qv="${pid}">
        ${p.badge ? `<span class="product-badge">${escapeHtml(p.badge)}</span>` : ''}
        ${
          photos.length > 1
            ? `<span style="position:absolute;bottom:8px;right:8px;z-index:2;background:rgba(34,10,21,0.78);color:#fff;font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;display:inline-flex;align-items:center;gap:3px;">
                <i data-lucide="images" style="width:11px;height:11px;"></i> ${photos.length}
              </span>`
            : ''
        }

        <div class="card-floating-tools">
          <button
            type="button"
            class="card-tool-btn ${isFav ? 'fav-active' : ''}"
            data-toggle-fav="${pid}"
            title="В избранное"
          >
            <i data-lucide="heart"></i>
          </button>
          <button
            type="button"
            class="card-tool-btn"
            data-open-qv="${pid}"
            title="Подробнее о товаре"
          >
            <i data-lucide="eye"></i>
          </button>
        </div>

        ${
          hasPhoto
            ? isVideoUrl(mainPhoto)
              ? `<video src="${escapeHtml(mainPhoto)}" muted loop autoplay playsinline preload="metadata"></video>
                 <span class="product-video-badge"><i data-lucide="play"></i> Видео</span>`
              : `<img src="${escapeHtml(mainPhoto)}" alt="${escapeHtml(p.title)}" loading="lazy" />`
            : `
              <div class="product-illust-icon">
                <i data-lucide="${escapeHtml(p.icon || 'heart')}"></i>
              </div>
              <span class="product-cat-chip">${catLabel}</span>
            `
        }
      </div>

      <div class="product-body">
        <h3 class="product-title"><a href="/product/${encodeURIComponent(String(p._id))}" data-open-qv="${pid}" style="color:inherit;text-decoration:none;">${escapeHtml(p.title)}</a></h3>
        <p class="product-desc">${escapeHtml(p.description)}</p>

        ${
          variants
            ? `<div class="mp-var-select" id="${selectId}" data-variant-for="${pid}" data-value="${chosenVarIdx}">
                <button type="button" class="mp-var-trigger" data-var-toggle="${selectId}" aria-expanded="false">
                  <span class="mp-var-label">${escapeHtml(variants[chosenVarIdx].label)}</span>
                  <i data-lucide="chevron-down" class="mp-var-chev"></i>
                </button>
              </div>`
            : ''
        }

        <div class="product-footer">
          <span class="product-price ${isCustom ? 'is-custom-price' : ''}" id="${priceDomId}">${escapeHtml(shownPriceText)}</span>
          <div class="product-actions">
            ${
              isCustom
                ? `<button type="button" class="btn-card-add btn-card-custom-req" data-open-custom-product="${pid}">
                    <i data-lucide="sparkles"></i> Заказать
                  </button>`
                : `<button
                    type="button"
                    class="btn-card-tg"
                    title="Заказать индивидуально в Telegram"
                    data-open-custom="${escapeHtml(p.title)}"
                  >
                    <i data-lucide="send"></i>
                  </button>

                  ${
                    currentInCart > 0
                      ? `<div class="inline-card-stepper">
                          <button type="button" class="step-inline-btn" data-card-step-dec="${pid}" data-sel-id="${selectId}">−</button>
                          <span class="step-inline-qty">${currentInCart}</span>
                          <button type="button" class="step-inline-btn" data-card-step-inc="${pid}" data-sel-id="${selectId}">+</button>
                        </div>`
                      : `<button type="button" class="btn-card-add" data-add-cart="${pid}" data-sel-id="${selectId}">
                          <i data-lucide="plus"></i> В заказ
                        </button>`
                  }`
            }
          </div>
        </div>
      </div>
    </article>
  `;
}

// ==================== HOME FEATURED, OCCASION TABS & HORIZONTAL SCROLL SHELVES ====================
function filterProductsByOccasion(products, occasion) {
  if (!occasion || occasion === 'all') return products.slice(0, 8);
  return products
    .filter((p) => {
      const slug = p.categorySlug || '';
      const text = `${p.title || ''} ${p.description || ''} ${p.badge || ''}`.toLowerCase();
      if (occasion === 'gifts') {
        return (
          slug === 'fotoalbomy-i-fotoknigi' ||
          slug === 'polaroidy-i-fotomagnity' ||
          slug === 'podarochnye-korobki-i-otkrytki' ||
          /подар|бокс|альбом|полароид/i.test(text)
        );
      }
      if (occasion === 'business') {
        return (
          slug === 'vizitki-i-flaery' ||
          slug === 'nakleyki-kalendari-i-priglasheniya' ||
          /бизнес|визитк|флаер|сертификат|логотип/i.test(text)
        );
      }
      if (occasion === 'kids') {
        return slug === 'igry-i-obuchayushchie-materialy' || /дет|игр|обуч|трекер|расписан/i.test(text);
      }
      if (occasion === 'pdf') {
        return Boolean(p.isPdf || slug === 'pdf-format' || /pdf/i.test(text));
      }
      return true;
    })
    .slice(0, 8);
}

// ==================== БЕСКОНЕЧНАЯ ПРОКРУТКА (ленивая подгрузка карточек) ====================
const feed = { homeCat: 'all', homeKey: '', homeLimit: 8, catKey: '', catLimit: 12 };

function paintFeed({ grid, list, limit, ctx, sentinelId, onMore }) {
  const shown = list.slice(0, limit);
  const prev = Number(grid.dataset.painted || 0);
  grid.innerHTML = shown.map((p) => buildProductCardHtml(p, ctx)).join('');
  grid.dataset.painted = String(shown.length);

  if (prev > 0 && shown.length > prev) {
    grid.querySelectorAll('.product-card').forEach((card, i) => {
      if (i >= prev) {
        card.classList.add('card-enter');
        card.style.animationDelay = `${((i - prev) % 12) * 40}ms`;
      }
    });
  }

  const sentinel = document.getElementById(sentinelId);
  if (!sentinel) return;
  if (sentinel._io) {
    sentinel._io.disconnect();
    sentinel._io = null;
  }
  const hasMore = list.length > shown.length;
  sentinel.style.display = hasMore ? 'flex' : 'none';
  if (!hasMore) return;

  if ('IntersectionObserver' in window) {
    let triggered = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !triggered) {
          triggered = true;
          io.disconnect();
          setTimeout(() => {
            onMore();
          }, 220);
        }
      },
      { rootMargin: '60px 0px' }
    );
    io.observe(sentinel);
    sentinel._io = io;
  } else {
    onMore();
  }
}

function renderHomeCatChips() {
  const box = document.getElementById('homeCatChips');
  if (!box) return;
  const chip = (slug, label) =>
    `<button type="button" class="cat-chip ${feed.homeCat === slug ? 'active' : ''}" data-home-cat="${escapeHtml(slug)}">${escapeHtml(label)}</button>`;
  const topCats = state.categories
    .filter((c) => state.products.some((p) => p.categorySlug === c.slug))
    .slice(0, 4);
  const moreBtn =
    state.categories.length > topCats.length
      ? `<a href="/catalog" data-route="/catalog" class="cat-chip cat-chip-more">Все разделы →</a>`
      : '';
  box.innerHTML =
    chip('all', 'Все') +
    topCats.map((c) => chip(c.slug, c.shortName || c.name)).join('') +
    moreBtn;
}

function renderHomeFeatured() {
  const grid = document.getElementById('homeFeaturedGrid');
  if (!grid) return;
  renderHomeCatChips();

  const list = state.products.filter((p) => feed.homeCat === 'all' || p.categorySlug === feed.homeCat);
  if (list.length === 0) {
    const isAll = feed.homeCat === 'all';
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#fff; border-radius:22px; padding:34px 20px; text-align:center; border:1.5px dashed var(--rose-200);">
        <h3 style="font-family:var(--font-display); margin:0 0 8px; font-size:17px;">По вашему запросу ничего не найдено</h3>
        <p style="color:var(--ink-600); margin:0 0 16px; font-size:13.5px;">Напишите нам в Telegram — подберём готовый вариант или изготовим заказ индивидуально!</p>
        ${
          isAll
            ? `<button type="button" class="btn-primary" data-open-custom="Индивидуальный заказ">Написать в Telegram</button>`
            : `<button type="button" class="btn-primary" data-home-cat="all">Показать все</button>`
        }
      </div>`;
    grid.dataset.painted = '0';
    const homeSentinel = document.getElementById('homeInfiniteSentinel');
    if (homeSentinel) homeSentinel.style.display = 'none';
    return;
  }

  const key = `${feed.homeCat}|${list.length}`;
  if (key !== feed.homeKey) {
    feed.homeKey = key;
    feed.homeLimit = 8;
    grid.dataset.painted = '0';
  }

  paintFeed({
    grid,
    list,
    limit: feed.homeLimit,
    ctx: 'home',
    sentinelId: 'homeInfiniteSentinel',
    onMore: () => {
      feed.homeLimit += 8;
      renderHomeFeatured();
      refreshIcons();
    }
  });
}

function renderPdfPage() {
  const spotBox = document.getElementById('pdfSpotlightList');
  const fullGrid = document.getElementById('pdfPageProductsGrid');
  const pdfItems = state.products.filter((p) => p.isPdf || p.categorySlug === 'pdf-format');

  if (spotBox) {
    spotBox.innerHTML = pdfItems
      .slice(0, 3)
      .map(
        (p) => `
        <div class="pdf-dark-item">
          <div style="display:flex; align-items:center; gap:12px; min-width:0;">
            <div class="tile-icon rose" style="flex-shrink:0;">
              <i data-lucide="${escapeHtml(p.icon || 'file-text')}"></i>
            </div>
            <div style="min-width:0;">
              <strong style="font-family:var(--font-display); font-size:14px; display:block;">${escapeHtml(p.title)}</strong>
              <span style="font-size:12.5px; color:var(--rose-600); font-weight:800;">${escapeHtml(p.priceLabel)}</span>
            </div>
          </div>
          <button type="button" class="btn-card-add" data-add-cart="${escapeHtml(p._id)}" style="flex-shrink:0;">
            <i data-lucide="plus"></i> Выбрать
          </button>
        </div>
      `
      )
      .join('');
  }

  if (fullGrid) {
    fullGrid.innerHTML = pdfItems.map((p) => buildProductCardHtml(p, 'pdf')).join('');
  }
}

// ==================== MARKETPLACE CATALOG (/catalog) & UZUM.UZ CATEGORY LIST ====================
const CATEGORY_TONES = ['amber', 'purple', 'pink', 'peach', 'mint', 'sky', 'rose'];

function getCategoryTone(c, idx = 0) {
  if (c && c.themeColor && CATEGORY_TONES.includes(c.themeColor)) return c.themeColor;
  return CATEGORY_TONES[idx % CATEGORY_TONES.length];
}

function isPdfCategory(c) {
  return Boolean(c && (c.isPdf || c.slug === 'pdf-format'));
}

function renderUzumMobileCatalog() {
  const featuredBox = document.getElementById('uzumFeaturedList');
  const catsBox = document.getElementById('uzumCategoriesList');
  if (!featuredBox || !catsBox) return;

  const totalCount = state.products.length;
  const q = (state.uzumSearchQuery || '').trim().toLowerCase();
  const pdfCat = state.categories.find(isPdfCategory);
  const pdfCount = pdfCat ? state.products.filter((p) => p.categorySlug === pdfCat.slug || p.isPdf).length : 0;

  if (!q) {
    featuredBox.style.display = '';
    featuredBox.innerHTML = `
      <div class="uzum-quick-pair">
        <button type="button" class="uzum-quick-tile" data-uzum-open-cat="all">
          <span class="uzum-quick-icon"><i data-lucide="layout-grid"></i></span>
          <div>
            <strong>Все товары</strong>
            <span>${totalCount} позиций</span>
          </div>
        </button>

        <button type="button" class="uzum-quick-tile" data-uzum-special="builder">
          <span class="uzum-quick-icon gift"><i data-lucide="gift"></i></span>
          <div>
            <strong>Собрать бокс</strong>
            <span>Скидка −10%</span>
          </div>
        </button>
      </div>

      ${
        pdfCat
          ? `<button type="button" class="uzum-pdf-card" data-uzum-open-cat="${escapeHtml(pdfCat.slug)}">
              <span class="uzum-pdf-icon"><i data-lucide="file-down"></i></span>
              <div class="uzum-pdf-copy">
                <div class="uzum-pdf-top">
                  <strong>${escapeHtml(pdfCat.name)}</strong>
                  <span class="uzum-pdf-badge"><i data-lucide="zap"></i> 5 мин в TG</span>
                </div>
                <span>Электронные файлы — мгновенная отправка в чат</span>
              </div>
              <span class="uzum-pdf-right">
                <span class="uzum-pdf-count">${pdfCount}</span>
                <i data-lucide="chevron-right"></i>
              </span>
            </button>`
          : ''
      }
    `;
  } else {
    const matchedProductsCount = state.products.filter(
      (p) =>
        (p.title || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
    ).length;
    featuredBox.style.display = '';
    featuredBox.innerHTML = `
      <button type="button" class="uzum-featured-row" data-uzum-run-search="${escapeHtml(q)}">
        <span class="uzum-featured-left">
          <span class="uzum-featured-title">Показать товары по запросу «${escapeHtml(state.uzumSearchQuery)}»</span>
        </span>
        <span class="uzum-row-right">
          <span class="uzum-count-pill">${matchedProductsCount}</span>
          <i data-lucide="chevron-right"></i>
        </span>
      </button>
    `;
  }

  const filteredCats = state.categories
    .filter((c) => q || !isPdfCategory(c))
    .map((c, idx) => {
      const catProducts = state.products.filter((p) => p.categorySlug === c.slug);
      const matchingProds = q
        ? catProducts.filter(
            (p) =>
              (p.title || '').toLowerCase().includes(q) ||
              (p.description || '').toLowerCase().includes(q) ||
              (c.name || '').toLowerCase().includes(q)
          )
        : catProducts;
      const catMatches = !q || (c.name || '').toLowerCase().includes(q) || matchingProds.length > 0;
      return { c, idx, catProducts, matchingProds, catMatches };
    })
    .filter((item) => item.catMatches);

  if (filteredCats.length === 0) {
    catsBox.innerHTML = `
      <div style="padding: 22px 16px; text-align: center; color: var(--ink-600); font-size: 13.5px;">
        Категорий не найдено — нажмите строку выше для поиска по всем карточкам.
      </div>
    `;
    return;
  }

  catsBox.innerHTML = filteredCats
    .map(({ c, idx, catProducts }) => {
      const tone = getCategoryTone(c, idx);
      const isPdf = isPdfCategory(c);

      return `
        <button
          type="button"
          class="uzum-featured-row ${isPdf ? 'is-pdf-row' : ''}"
          data-uzum-open-cat="${escapeHtml(c.slug)}"
          title="Открыть категорию «${escapeHtml(c.name)}»"
        >
          <span class="uzum-cat-left">
            <span class="uzum-cat-icon cat-tone-${tone}">
              <i data-lucide="${escapeHtml(c.icon || 'sparkles')}"></i>
            </span>
            <span class="uzum-cat-name">${escapeHtml(c.name)}</span>
          </span>
          <span class="uzum-row-right">
            ${isPdf ? `<span class="uzum-pdf-mini-tag">5 мин</span>` : ''}
            <span class="uzum-count-pill">${catProducts.length}</span>
            <i data-lucide="chevron-right"></i>
          </span>
        </button>
      `;
    })
    .join('');
}

function renderCategories() {
  const sideList = document.getElementById('catalogSidebarCats');
  const mobileStrip = document.getElementById('mobileCategoryPills');
  const activeTitleEl = document.getElementById('mobileActiveCatTitle');
  const totalCount = state.products.length;

  renderUzumMobileCatalog();

  if (activeTitleEl) {
    const activeCatObj = state.categories.find((c) => c.slug === state.activeCategory);
    activeTitleEl.textContent = activeCatObj ? activeCatObj.name : `Все товары (${totalCount})`;
  }

  if (sideList) {
    const allBtn = `
      <button type="button" class="side-cat-btn ${state.activeCategory === 'all' ? 'active' : ''}" data-cat="all">
        <span class="side-cat-btn-left">
          <span class="side-cat-icon-tile cat-tone-rose"><i data-lucide="layout-grid"></i></span>
          <span>Все товары</span>
        </span>
        <span class="side-cat-count">${totalCount}</span>
      </button>
    `;
    const items = state.categories
      .map((c, idx) => {
        const cnt = state.products.filter((p) => p.categorySlug === c.slug).length;
        const tone = getCategoryTone(c, idx);
        const isPdf = isPdfCategory(c);
        return `
          <button type="button" class="side-cat-btn ${isPdf ? 'is-pdf-cat' : ''} ${state.activeCategory === c.slug ? 'active' : ''}" data-cat="${escapeHtml(c.slug)}">
            <span class="side-cat-btn-left">
              <span class="side-cat-icon-tile cat-tone-${tone}">
                <i data-lucide="${escapeHtml(isPdf ? 'file-down' : c.icon || 'sparkles')}"></i>
              </span>
              <span>${escapeHtml(c.name)}</span>
            </span>
            ${isPdf ? `<span class="side-pdf-pill">5 мин</span>` : `<span class="side-cat-count">${cnt}</span>`}
          </button>
        `;
      })
      .join('');
    sideList.innerHTML = allBtn + items;
  }

  if (mobileStrip) {
    const allChip = `
      <button type="button" class="m-cat-chip ${state.activeCategory === 'all' ? 'active' : ''}" data-cat="all">
        <i data-lucide="layout-grid"></i>
        <span>Все (${totalCount})</span>
      </button>
    `;
    const chips = state.categories
      .map((c) => {
        const cnt = state.products.filter((p) => p.categorySlug === c.slug).length;
        const shortTitle = c.shortName || c.name.split(' ')[0];
        const isPdf = isPdfCategory(c);
        return `
          <button type="button" class="m-cat-chip ${isPdf ? 'is-pdf-cat' : ''} ${state.activeCategory === c.slug ? 'active' : ''}" data-cat="${escapeHtml(c.slug)}">
            <i data-lucide="${escapeHtml(isPdf ? 'file-down' : c.icon || 'sparkles')}"></i>
            <span>${escapeHtml(shortTitle)} (${cnt})</span>
          </button>
        `;
      })
      .join('');
    mobileStrip.innerHTML = allChip + chips;
  }
}

function renderProducts() {
  const grid = document.getElementById('productsGrid');
  const statusEl = document.getElementById('catalogStatusLine');
  if (!grid) return;

  grid.classList.toggle('list-mode', state.viewMode === 'list');

  const q = state.searchQuery.trim().toLowerCase();
  const qtag = state.catalogQuickTag || 'all';
  let filtered = state.products.filter((p) => {
    const matchCat = state.activeCategory === 'all' || p.categorySlug === state.activeCategory;
    const matchFav = !state.onlyFavorites || state.favorites.includes(String(p._id));
    const matchQuery =
      !q ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.categoryName || '').toLowerCase().includes(q);

    let matchTag = true;
    if (qtag === 'hits') {
      matchTag = Boolean(p.badge && /хит|популяр|новинк|премиум/i.test(p.badge));
    } else if (qtag === 'budget') {
      matchTag = (Number(p.price) || 0) <= 35000;
    } else if (qtag === 'gift') {
      matchTag =
        ['fotoalbomy-i-fotoknigi', 'polaroidy-i-fotomagnity', 'podarochnye-korobki-i-otkrytki'].includes(
          p.categorySlug
        ) || /подар|бокс/i.test(`${p.title} ${p.badge}`);
    } else if (qtag === 'business') {
      matchTag =
        ['vizitki-i-flaery', 'nakleyki-kalendari-i-priglasheniya'].includes(p.categorySlug) ||
        /бизнес|визитк|флаер/i.test(`${p.title} ${p.badge}`);
    }

    return matchCat && matchFav && matchQuery && matchTag;
  });

  if (state.sortBy === 'price_asc') {
    filtered = [...filtered].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  } else if (state.sortBy === 'price_desc') {
    filtered = [...filtered].sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  }

  const pdfCatBanner = document.getElementById('catalogPdfBanner');
  if (pdfCatBanner) {
    pdfCatBanner.style.display = state.activeCategory === 'pdf-format' ? 'flex' : 'none';
  }

  if (statusEl) {
    const catName =
      state.activeCategory === 'all'
        ? 'Все разделы'
        : state.categories.find((c) => c.slug === state.activeCategory)?.name || 'Каталог';
    const hasFilter = state.activeCategory !== 'all' || state.onlyFavorites || Boolean(q);
    statusEl.innerHTML = `
      <span>${escapeHtml(catName)} · Найдено: <strong>${filtered.length}</strong></span>
      ${
        hasFilter
          ? `<button type="button" id="inlineResetCatBtn" style="border:none;background:transparent;color:var(--rose-600);font-weight:800;cursor:pointer;font-size:12.5px;">Сбросить фильтры</button>`
          : ''
      }
    `;
    document.getElementById('inlineResetCatBtn')?.addEventListener('click', resetCatalogFilters);
  }

  if (filtered.length === 0) {
    const isEmptyStore = state.products.length === 0;
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#fff; border-radius:24px; padding:38px 20px; text-align:center; border:1.5px dashed var(--rose-200);">
        <h3 style="font-family:var(--font-display); margin:0 0 8px;">По выбранным фильтрам ничего не найдено</h3>
        <p style="color:var(--ink-600); margin:0 0 16px; font-size:14px;">Сбросьте фильтр или напишите нам в Telegram — изготовим ваш заказ индивидуально!</p>
        ${
          isEmptyStore
            ? `<button type="button" class="btn-primary" data-open-custom="Индивидуальный заказ">Написать в Telegram</button>`
            : `<button type="button" class="btn-primary" id="emptyResetCatBtn">Показать все товары</button>`
        }
      </div>`;
    document.getElementById('emptyResetCatBtn')?.addEventListener('click', resetCatalogFilters);
    grid.dataset.painted = '0';
    const catSentinel = document.getElementById('catInfiniteSentinel');
    if (catSentinel) catSentinel.style.display = 'none';
    return;
  }

  const key = [state.activeCategory, q, qtag, state.sortBy, state.onlyFavorites, state.viewMode, filtered.length].join('|');
  if (key !== feed.catKey) {
    feed.catKey = key;
    feed.catLimit = 12;
    grid.dataset.painted = '0';
  }

  paintFeed({
    grid,
    list: filtered,
    limit: feed.catLimit,
    ctx: 'cat',
    sentinelId: 'catInfiniteSentinel',
    onMore: () => {
      feed.catLimit += 12;
      renderProducts();
      refreshIcons();
    }
  });
  refreshIcons();
}

function resetCatalogFilters() {
  state.activeCategory = 'all';
  state.catalogQuickTag = 'all';
  state.searchQuery = '';
  state.onlyFavorites = false;
  const sInp = document.getElementById('catalogSearchInput');
  if (sInp) sInp.value = '';
  document.getElementById('toggleFavFilterBtn')?.classList.remove('active');
  document.querySelectorAll('[data-qtag]').forEach((b) => b.classList.toggle('active', b.dataset.qtag === 'all'));
  if (/^\/catalog\/[^/]+$/i.test(state.currentPage)) {
    navigateTo('/catalog', { keepScroll: true });
    return;
  }
  renderCategories();
  renderProducts();
  refreshIcons();
}

// ==================== MOBILE-FIRST PRICE LIST & CALCULATOR (/prices) ====================
function getShortPriceTabTitle(title = '') {
  const t = String(title).trim();
  if (/визитк/i.test(t)) return 'Визитки и флаеры';
  if (/фотокниг|альбом/i.test(t)) return 'Фотокниги';
  if (/полароид|магнит/i.test(t)) return 'Полароиды и сувениры';
  if (/бокс|коробк/i.test(t)) return 'Боксы и открытки';
  if (/игр|обучен/i.test(t)) return 'Игры и календари';
  if (/pdf/i.test(t)) return 'PDF материалы';
  return t.split(',')[0].slice(0, 22);
}

function changePriceServiceStep(itemName, basePrice, delta) {
  const pid = `price:${itemName}`;
  const variant = 'По прайс-листу';
  const key = `${pid}::${variant}`;
  const idx = state.cart.findIndex((c) => c.key === key);

  if (idx < 0 && delta > 0) {
    pushCartItem(pid, itemName, variant, Number(basePrice) || 0, 1, false);
    return;
  }
  if (idx >= 0) {
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) {
      state.cart.splice(idx, 1);
    }
    saveCart();
  }
}

function updatePriceCalculatorDock() {
  const dock = document.getElementById('priceCalculatorDock');
  const totalEl = document.getElementById('priceCalcTotalText');
  const countEl = document.getElementById('priceCalcCountText');
  if (!dock || !totalEl || !countEl) return;

  const totalCount = state.cart.reduce((sum, i) => sum + (Number(i.qty) || 1), 0);
  const totalSum = state.cart.reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);

  dock.classList.toggle('is-empty', totalCount === 0);
  totalEl.textContent = formatPrice(totalSum);
  countEl.textContent = totalCount === 0 ? 'Ничего не выбрано' : `В заказе: ${totalCount}`;
}

function renderPriceList() {
  const nav = document.getElementById('priceTabsBar');
  const stack = document.getElementById('priceListGrid');
  if (!nav || !stack) return;

  updatePriceCalculatorDock();

  const groups = state.priceGroups || [];
  const pq = state.priceSearch.trim().toLowerCase();
  const totalServices = groups.reduce((acc, g) => acc + (g.items || []).length, 0);

  const navBtn = (key, icon, label, count) => `
    <button type="button" class="pr-nav-btn ${state.activePriceTab === key ? 'active' : ''}" data-ptab="${key}">
      <i data-lucide="${escapeHtml(icon)}"></i>
      <span class="n">${escapeHtml(label)}</span>
      <em>${count}</em>
    </button>`;

  nav.innerHTML =
    navBtn('all', 'layers', 'Все услуги', totalServices) +
    groups.map((g, idx) => navBtn(String(idx), g.icon || 'tag', getShortPriceTabTitle(g.categoryTitle), (g.items || []).length)).join('');

  const visible = groups
    .map((g, idx) => ({ g, idx }))
    .filter(({ idx }) => state.activePriceTab === 'all' || String(idx) === state.activePriceTab)
    .map(({ g, idx }) => ({
      ...g,
      _idx: idx,
      items: (g.items || []).filter(
        (it) =>
          !pq ||
          (it.name || '').toLowerCase().includes(pq) ||
          (it.details || '').toLowerCase().includes(pq) ||
          (g.categoryTitle || '').toLowerCase().includes(pq)
      )
    }))
    .filter((g) => g.items.length > 0);

  if (visible.length === 0) {
    stack.innerHTML = `<div class="pr-empty">Ничего не найдено. Попробуйте другое слово или напишите нам в Telegram.</div>`;
    refreshIcons();
    return;
  }

  stack.innerHTML = visible
    .map((g) => {
      const tone = CATEGORY_TONES[g._idx % CATEGORY_TONES.length];
      return `
      <section class="pr-group">
        <header class="pr-group-head">
          <span class="side-cat-icon-tile cat-tone-${tone}" style="width:40px;height:40px;border-radius:12px;flex-shrink:0;">
            <i data-lucide="${escapeHtml(g.icon || 'tag')}"></i>
          </span>
          <div class="pr-group-title">
            <h2>${escapeHtml(g.categoryTitle)}</h2>
            ${g.note ? `<p>${escapeHtml(g.note)}</p>` : ''}
          </div>
          ${
            g.catalogImage
              ? `<button type="button" class="pr-poster" title="Фото-лист" data-lightbox-src="${escapeHtml(g.catalogImage)}" data-lightbox-title="${escapeHtml(g.categoryTitle)}">
                  <img src="${escapeHtml(g.catalogImage)}" alt="" loading="lazy" />
                </button>`
              : ''
          }
        </header>
        <div class="pr-rows">
          ${g.items
            .map((item) => {
              const pid = `price:${item.name}`;
              const qty = getProductCartQty(pid, 'По прайс-листу');
              const val = Number(item.basePrice || 0);
              return `
              <div class="pr-row ${qty > 0 ? 'is-in' : ''}">
                <div class="pr-row-info">
                  <div class="pr-row-name">${escapeHtml(item.name)}</div>
                  ${item.details ? `<div class="pr-row-spec">${escapeHtml(item.details)}</div>` : ''}
                </div>
                <div class="pr-row-price">${escapeHtml(item.priceLabel)}</div>
                <div class="pr-row-ctl">
                  ${
                    qty > 0
                      ? `<div class="inline-card-stepper">
                          <button type="button" class="step-inline-btn" data-price-step-dec="${escapeHtml(item.name)}" data-price-val="${val}">−</button>
                          <span class="step-inline-qty">${qty}</span>
                          <button type="button" class="step-inline-btn" data-price-step-inc="${escapeHtml(item.name)}" data-price-val="${val}">+</button>
                        </div>`
                      : `<button type="button" class="pr-add" title="Добавить в заказ" aria-label="Добавить" data-quick-price-item="${escapeHtml(item.name)}" data-quick-price-val="${val}">
                          <i data-lucide="plus"></i>
                        </button>`
                  }
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </section>`;
    })
    .join('');

  refreshIcons();
}

// ==================== SHEETS SWIPER GALLERY ====================
function renderSheetsSwiper() {
  const wrapper = document.getElementById('sheetsSwiperWrapper');
  if (!wrapper) return;

  const sheets = state.catalogGallerySheets || [];
  wrapper.innerHTML = sheets
    .map(
      (s) => `
      <div class="swiper-slide">
        <div class="sheet-slide-card" data-lightbox-src="${escapeHtml(s.image)}" data-lightbox-title="${escapeHtml(s.title)}">
          <img src="${escapeHtml(s.image)}" alt="${escapeHtml(s.title)}" loading="lazy" />
          <span>${escapeHtml(s.title)}</span>
        </div>
      </div>
    `
    )
    .join('');

  if (state.sheetsSwiper) state.sheetsSwiper.destroy(true, true);
  if (window.Swiper && sheets.length > 0) {
    state.sheetsSwiper = new window.Swiper('#sheetsSwiper', {
      slidesPerView: 2.15,
      spaceBetween: 10,
      loop: sheets.length > 4,
      speed: 650,
      autoplay: {
        delay: 2600,
        disableOnInteraction: false,
        pauseOnMouseEnter: true
      },
      pagination: { el: '#sheetsPagination', clickable: true },
      navigation: { prevEl: '#sheetsPrevBtn', nextEl: '#sheetsNextBtn' },
      breakpoints: {
        640: { slidesPerView: 3.3, spaceBetween: 14 },
        960: { slidesPerView: 4.5, spaceBetween: 16 },
        1200: { slidesPerView: 5.5, spaceBetween: 18 }
      }
    });
  }
}

// ==================== PRODUCT QUICK-VIEW MODAL ====================
// ==================== PRODUCT DETAIL PAGE (/product/:id) В СТИЛЕ UZUM MARKET ====================
function openQuickView(productId) {
  const p = state.products.find((x) => String(x._id) === String(productId) || String(x.slug) === String(productId));
  if (!p) return;
  navigateTo(`/product/${encodeURIComponent(String(p._id))}`);
}

function renderProductDetailPage(idOrSlug) {
  const root = document.getElementById('productDetailRoot');
  if (!root) return;

  if (!state.products || state.products.length === 0) {
    root.innerHTML = `<div class="pd-loading">Загрузка товара…</div>`;
    return;
  }

  const p = state.products.find(
    (x) => String(x._id) === String(idOrSlug) || String(x.slug) === String(idOrSlug)
  );
  if (!p) {
    root.innerHTML = `
      <div class="pd-not-found">
        <h2>Товар не найден</h2>
        <p>Возможно, он был снят с публикации или ссылка устарела.</p>
        <button type="button" class="btn-primary" data-route="/catalog">Перейти в каталог</button>
      </div>`;
    refreshIcons();
    return;
  }

  const pid = String(p._id);
  const isCustom = isCustomProduct(p);
  const photos = getProductPhotos(p);
  const variants = !isCustom && Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : null;
  let activePhotoIdx = Number(state.pdPhotoIdx?.[pid] || 0);
  if (activePhotoIdx >= photos.length) activePhotoIdx = 0;

  let chosenVarIdx = Number(state.selectedVariants[pid] || 0);
  if (!variants || chosenVarIdx >= variants.length) chosenVarIdx = 0;

  const chosenVar = variants ? variants[chosenVarIdx] : null;
  const activePrice = isCustom ? 0 : chosenVar ? Number(chosenVar.price) || 0 : Number(p.price) || 0;
  const activePriceLabel = isCustom
    ? 'Индивидуальный расчёт'
    : chosenVar
      ? formatPrice(activePrice)
      : p.priceLabel || formatPrice(activePrice);
  const activeVariantLabel = chosenVar ? chosenVar.label : '';
  const inCartQty = isCustom ? 0 : getProductCartQty(pid, activeVariantLabel);
  const isFav = state.favorites.includes(pid);
  const catObj = state.categories.find((c) => c.slug === p.categorySlug);
  const catName = p.categoryName || catObj?.name || 'Каталог';
  const theme = escapeHtml(p.themeColor || 'pink');

  const related = state.products
    .filter((x) => String(x._id) !== pid)
    .sort((a, b) => Number(b.categorySlug === p.categorySlug) - Number(a.categorySlug === p.categorySlug))
    .slice(0, 4);

  const mainPhotoUrl = photos[activePhotoIdx] || '';

  root.innerHTML = `
    <div class="pd-topbar">
      <button type="button" class="pd-back-btn" id="pdBackBtn">
        <i data-lucide="arrow-left"></i> <span>Назад</span>
      </button>

      <div class="pd-top-actions">
        <button type="button" class="pd-act-pill" id="pdShareBtn" title="Скопировать ссылку" aria-label="Поделиться">
          <i data-lucide="share-2"></i>
        </button>
        <button type="button" class="pd-act-pill ${isFav ? 'active' : ''}" data-toggle-fav="${escapeHtml(pid)}" title="В избранное" aria-label="В избранное">
          <i data-lucide="heart"></i>
        </button>
      </div>
    </div>

    <div class="pd-shell">
      <div class="pd-main-grid">
        <!-- ГАЛЕРЕЯ ФОТО -->
        <div class="pd-gallery ${photos.length > 1 ? 'has-thumbs' : ''}">
          ${
            photos.length > 1
              ? `<div class="pd-thumbs" id="pdThumbs">
                  ${photos
                    .map(
                      (url, idx) => `
                    <button type="button" class="pd-thumb ${idx === activePhotoIdx ? 'active' : ''}" data-pd-photo="${idx}">
                      ${
                        isVideoUrl(url)
                          ? `<video src="${escapeHtml(url)}#t=0.1" muted playsinline preload="metadata"></video>
                             <span class="pd-thumb-play"><i data-lucide="play"></i></span>`
                          : `<img src="${escapeHtml(url)}" alt="Фото ${idx + 1}" loading="lazy" />`
                      }
                    </button>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          <div class="pd-stage theme-${theme} ${photos.length ? 'has-photo' : ''}" id="pdPhotoStage">
            ${p.badge ? `<span class="pd-badge">${escapeHtml(p.badge)}</span>` : ''}
            ${
              photos.length > 1
                ? `<span class="pd-counter">${activePhotoIdx + 1} / ${photos.length}</span>`
                : ''
            }
            ${
              mainPhotoUrl
                ? isVideoUrl(mainPhotoUrl)
                  ? `<video src="${escapeHtml(mainPhotoUrl)}" class="pd-main-video" id="pdMainVideo" controls playsinline preload="metadata" autoplay muted loop></video>`
                  : `<img src="${escapeHtml(mainPhotoUrl)}" alt="${escapeHtml(p.title)}" class="pd-main-img" id="pdMainImg" />
                     <button type="button" class="pd-zoom-btn" data-lightbox-src="${escapeHtml(mainPhotoUrl)}" data-lightbox-title="${escapeHtml(p.title)}" title="Увеличить">
                       <i data-lucide="zoom-in"></i>
                     </button>`
                : `<div class="pd-placeholder-ico"><i data-lucide="${escapeHtml(p.icon || 'camera')}"></i></div>`
            }
            ${
              photos.length > 1
                ? `<button type="button" class="pd-nav-arr prev" id="pdPrevPhoto" aria-label="Предыдущее фото"><i data-lucide="chevron-left"></i></button>
                   <button type="button" class="pd-nav-arr next" id="pdNextPhoto" aria-label="Следующее фото"><i data-lucide="chevron-right"></i></button>`
                : ''
            }
          </div>
        </div>

        <!-- ИНФОРМАЦИЯ И ДЕЙСТВИЯ -->
        <div class="pd-side">
          <div class="pd-head-block">
            <span class="pd-cat-label">${escapeHtml(catName)}</span>
            <h1 class="pd-title">${escapeHtml(p.title)}</h1>
            <div class="pd-price-val" id="pdPriceVal">${escapeHtml(activePriceLabel)}</div>
          </div>

          ${
            variants
              ? `<div class="pd-variants-block">
                  <span class="pd-block-label">Вариант</span>
                  <div class="pd-variants-chips" id="pdVariantsChips">
                    ${variants
                      .map(
                        (v, idx) => `
                      <button type="button" class="pd-var-chip ${idx === chosenVarIdx ? 'active' : ''}" data-pd-var="${idx}">
                        <strong>${escapeHtml(v.label)}</strong>
                        <span>${formatPrice(v.price)}</span>
                      </button>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }

          ${
            p.description || (Array.isArray(p.features) && p.features.length)
              ? `<div class="pd-desc-inline">
                  ${p.description ? `<p class="pd-desc-text">${escapeHtml(p.description)}</p>` : ''}
                  ${
                    Array.isArray(p.features) && p.features.length
                      ? `<ul class="pd-features-list">
                          ${p.features.map((f) => `<li><i data-lucide="check"></i> <span>${escapeHtml(f)}</span></li>`).join('')}
                        </ul>`
                      : ''
                  }
                </div>`
              : ''
          }

          <div class="pd-cta-stack">
            ${
              isCustom
                ? `${
                    p.customHint
                      ? `<div class="pd-custom-hint-box"><i data-lucide="info"></i><span>${escapeHtml(p.customHint)}</span></div>`
                      : ''
                  }
                  <button type="button" class="btn-primary pd-add-main-btn" data-open-custom-product="${escapeHtml(pid)}">
                    <i data-lucide="sparkles"></i> Заполнить заявку на этот товар
                  </button>`
                : `${
                    inCartQty > 0
                      ? `<div class="pd-in-cart-row">
                          <div class="pd-stepper">
                            <button type="button" class="pd-step-btn" id="pdStepDec" aria-label="Уменьшить">−</button>
                            <span class="pd-step-qty">${inCartQty} шт.</span>
                            <button type="button" class="pd-step-btn" id="pdStepInc" aria-label="Увеличить">+</button>
                          </div>
                          <button type="button" class="btn-primary pd-checkout-btn" id="pdOpenCartBtn">
                            <i data-lucide="shopping-bag"></i> Оформить
                          </button>
                        </div>`
                      : `<button type="button" class="btn-primary pd-add-main-btn" id="pdAddToCartBtn">
                          <i data-lucide="shopping-bag"></i> Добавить в заказ
                        </button>`
                  }
                  <button type="button" class="btn-tg-solid pd-custom-btn" data-open-custom="${escapeHtml(p.title)}">
                    <i data-lucide="sparkles"></i> Свой дизайн
                  </button>`
            }
          </div>
        </div>
      </div>
    </div>

    ${
      related.length > 0
        ? `<div class="pd-related">
            <div class="pd-related-head">
              <h2>Похожие товары</h2>
            </div>
            <div class="products-grid">${related.map((item) => buildProductCardHtml(item, 'pd')).join('')}</div>
          </div>`
        : ''
    }

    <!-- МОБИЛЬНАЯ ПАНЕЛЬ ПОКУПКИ ВНИЗУ (ЧИСТАЯ, БЕЗ ЛИШНЕГО ТАББАРА) -->
    <div class="pd-mobile-dock">
      <div class="pd-dock-price">
        <span>${isCustom ? 'Стоимость' : 'Цена'}</span>
        <strong>${escapeHtml(isCustom ? 'По запросу' : activePriceLabel)}</strong>
      </div>
      ${
        isCustom
          ? `<button type="button" class="btn-primary pd-dock-add" data-open-custom-product="${escapeHtml(pid)}">
              <i data-lucide="sparkles"></i> Заказать
            </button>`
          : inCartQty > 0
            ? `<div class="pd-dock-in">
                <div class="pd-stepper compact">
                  <button type="button" class="pd-step-btn" id="pdMobDec">−</button>
                  <span class="pd-step-qty">${inCartQty}</span>
                  <button type="button" class="pd-step-btn" id="pdMobInc">+</button>
                </div>
                <button type="button" class="btn-primary pd-dock-go" id="pdMobCart">Оформить</button>
              </div>`
            : `<button type="button" class="btn-primary pd-dock-add" id="pdMobAdd">
                <i data-lucide="shopping-bag"></i> В заказ
              </button>`
      }
    </div>
  `;

  // Обработчики страницы товара
  const setPhoto = (idx) => {
    if (!photos.length) return;
    const next = (idx + photos.length) % photos.length;
    state.pdPhotoIdx = state.pdPhotoIdx || {};
    state.pdPhotoIdx[pid] = next;
    renderProductDetailPage(pid);
  };

  root.querySelector('#pdBackBtn')?.addEventListener('click', () => {
    if (window.history.length > 1) window.history.back();
    else navigateTo('/catalog');
  });

  root.querySelector('#pdShareBtn')?.addEventListener('click', () => {
    const url = window.location.href;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => showToast('Ссылка на товар скопирована')).catch(() => {});
    }
  });

  root.querySelectorAll('[data-pd-cat]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      state.activeCategory = link.dataset.pdCat || 'all';
      state.onlyFavorites = false;
      renderCategories();
      renderProducts();
      navigateTo('/catalog');
    });
  });

  root.querySelectorAll('[data-pd-photo]').forEach((btn) => {
    btn.addEventListener('click', () => setPhoto(Number(btn.dataset.pdPhoto)));
  });
  root.querySelector('#pdPrevPhoto')?.addEventListener('click', () => setPhoto(activePhotoIdx - 1));
  root.querySelector('#pdNextPhoto')?.addEventListener('click', () => setPhoto(activePhotoIdx + 1));

  // Свайп фото пальцем на телефоне
  const stageEl = root.querySelector('#pdPhotoStage');
  if (stageEl && photos.length > 1) {
    let touchX = 0;
    stageEl.addEventListener('touchstart', (e) => {
      touchX = e.changedTouches?.[0]?.clientX || 0;
    }, { passive: true });
    stageEl.addEventListener('touchend', (e) => {
      const dx = (e.changedTouches?.[0]?.clientX || 0) - touchX;
      if (Math.abs(dx) > 42) setPhoto(dx < 0 ? activePhotoIdx + 1 : activePhotoIdx - 1);
    }, { passive: true });
  }

  root.querySelectorAll('[data-pd-var]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedVariants[pid] = Number(btn.dataset.pdVar) || 0;
      renderProductDetailPage(pid);
    });
  });

  const addOne = () => {
    pushCartItem(pid, p.title, activeVariantLabel, activePrice, 1, Boolean(p.isCustomOnly), Boolean(p.isPdf));
    renderProductDetailPage(pid);
  };
  const stepQty = (delta) => {
    const key = `${pid}::${activeVariantLabel}`;
    const idx = state.cart.findIndex((c) => c.key === key);
    if (idx < 0 && delta > 0) {
      addOne();
      return;
    }
    if (idx >= 0) {
      state.cart[idx].qty += delta;
      if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
      saveCart();
      renderProductDetailPage(pid);
    }
  };

  root.querySelector('#pdAddToCartBtn')?.addEventListener('click', addOne);
  root.querySelector('#pdMobAdd')?.addEventListener('click', addOne);
  root.querySelector('#pdStepInc')?.addEventListener('click', () => stepQty(1));
  root.querySelector('#pdStepDec')?.addEventListener('click', () => stepQty(-1));
  root.querySelector('#pdMobInc')?.addEventListener('click', () => stepQty(1));
  root.querySelector('#pdMobDec')?.addEventListener('click', () => stepQty(-1));
  root.querySelector('#pdOpenCartBtn')?.addEventListener('click', () => openCartModal());
  root.querySelector('#pdMobCart')?.addEventListener('click', () => openCartModal());

  refreshIcons();
}

function _legacyQuickViewRemoved(productId) {
  const p = state.products.find((x) => String(x._id) === String(productId));
  if (!p) return;

  const modal = document.getElementById('quickViewModal');
  const titleEl = document.getElementById('qvTitle');
  const bodyEl = document.getElementById('qvBody');
  if (!modal || !bodyEl) return;

  titleEl.textContent = p.title;
  const variants = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : null;
  const photos = getProductPhotos(p);
  let activePhotoIdx = 0;
  let chosenIdx = 0;
  let qty = Number(p.minQty) > 1 ? Number(p.minQty) : 1;

  const getActivePrice = () => (variants ? Number(variants[chosenIdx]?.price || p.price) : Number(p.price || 0));

  const renderQvContent = () => {
    const unitPrice = getActivePrice();
    const sheetOrPhoto = photos[activePhotoIdx] || photos[0] || '';

    bodyEl.innerHTML = `
      <div class="qv-grid">
        <div>
          <div class="product-visual theme-${escapeHtml(p.themeColor || 'pink')} ${sheetOrPhoto ? 'has-photo' : ''}" style="height:250px; margin-bottom:10px;" ${sheetOrPhoto ? `data-lightbox-src="${escapeHtml(sheetOrPhoto)}" data-lightbox-title="${escapeHtml(p.title)}"` : ''}>
            ${
              sheetOrPhoto
                ? `<img src="${escapeHtml(sheetOrPhoto)}" alt="${escapeHtml(p.title)}" style="width:100%;height:100%;object-fit:cover;border-radius:16px;" />`
                : `<div class="product-illust-icon"><i data-lucide="${escapeHtml(p.icon || 'heart')}"></i></div>`
            }
          </div>
          ${
            photos.length > 1
              ? `<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin-bottom:8px;">
                  ${photos
                    .map(
                      (url, pIdx) => `
                      <button
                        type="button"
                        data-qv-photo="${pIdx}"
                        style="width:54px;height:54px;border-radius:11px;overflow:hidden;border:2px solid ${
                          pIdx === activePhotoIdx ? 'var(--rose-500)' : '#edd2de'
                        };padding:0;background:#fff;cursor:pointer;flex-shrink:0;"
                      >
                        <img src="${escapeHtml(url)}" alt="" style="width:100%;height:100%;object-fit:cover;" />
                      </button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
          ${
            sheetOrPhoto
              ? `<button type="button" class="btn-soft-tg" style="width:100%; padding:10px; font-size:12.5px;" data-lightbox-src="${escapeHtml(sheetOrPhoto)}" data-lightbox-title="${escapeHtml(p.title)}">
                  <i data-lucide="zoom-in"></i> Открыть фото крупно
                </button>`
              : ''
          }
        </div>

        <div>
          ${p.badge ? `<span class="eyebrow" style="margin-bottom:8px;">${escapeHtml(p.badge)}</span>` : ''}
          <p style="margin:0 0 12px; font-size:13.5px; color:var(--ink-600);">${escapeHtml(p.description)}</p>

          ${
            Array.isArray(p.features) && p.features.length > 0
              ? `<div style="display:grid; gap:6px; margin-bottom:14px; font-size:13px;">
                  ${p.features
                    .map(
                      (f) => `
                    <div style="display:flex;align-items:center;gap:8px;">
                      <i data-lucide="check-circle-2" style="width:15px;height:15px;color:var(--rose-500);flex-shrink:0;"></i>
                      <span>${escapeHtml(f)}</span>
                    </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          ${
            variants
              ? `<div style="font-size:12px; font-weight:800; color:var(--ink-600); margin-bottom:6px;">Выберите вариант:</div>
                 <div class="qv-variant-chips">
                   ${variants
                     .map(
                       (v, i) => `
                       <button type="button" class="qv-chip ${i === chosenIdx ? 'active' : ''}" data-qv-var="${i}">
                         <span>${escapeHtml(v.label)}</span>
                         <strong>${formatPrice(v.price)}</strong>
                       </button>
                     `
                     )
                     .join('')}
                 </div>`
              : ''
          }

          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:11px 14px; background:var(--rose-50); border-radius:14px; margin-bottom:14px;">
            <div class="qty-controls">
              <button type="button" class="qty-btn" id="qvDecBtn"><i data-lucide="minus" style="width:13px;height:13px;"></i></button>
              <strong style="min-width:30px; text-align:center;">${qty}</strong>
              <button type="button" class="qty-btn" id="qvIncBtn"><i data-lucide="plus" style="width:13px;height:13px;"></i></button>
            </div>
            <strong style="font-family:var(--font-display); font-size:17.5px; color:var(--rose-600);">
              ${formatPrice(unitPrice * qty)}
            </strong>
          </div>

          <div style="display:grid; gap:8px;">
            <button type="button" class="btn-primary" id="qvAddCartBtn" style="width:100%;">
              <i data-lucide="shopping-bag"></i> Добавить в заказ
            </button>
            <button type="button" class="btn-tg-solid" id="qvCustomTgBtn" style="width:100%;">
              <i data-lucide="send"></i> Заказать индивидуально в Telegram
            </button>
          </div>
        </div>
      </div>
    `;

    refreshIcons();

    bodyEl.querySelectorAll('[data-qv-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePhotoIdx = Number(btn.dataset.qvPhoto) || 0;
        renderQvContent();
      });
    });

    bodyEl.querySelectorAll('[data-qv-var]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenIdx = Number(btn.dataset.qvVar) || 0;
        renderQvContent();
      });
    });

    document.getElementById('qvDecBtn')?.addEventListener('click', () => {
      qty = Math.max(1, qty - 1);
      renderQvContent();
    });
    document.getElementById('qvIncBtn')?.addEventListener('click', () => {
      qty += 1;
      renderQvContent();
    });

    document.getElementById('qvAddCartBtn')?.addEventListener('click', () => {
      const vLabel = variants ? variants[chosenIdx]?.label || '' : '';
      pushCartItem(String(p._id), p.title, vLabel, getActivePrice(), qty, Boolean(p.isCustomOnly));
      modal.classList.remove('open');
    });

    document.getElementById('qvCustomTgBtn')?.addEventListener('click', () => {
      const vLabel = variants ? variants[chosenIdx]?.label || '' : '';
      pushCartItem(String(p._id), p.title, vLabel, getActivePrice(), qty, true);
      modal.classList.remove('open');
      openCartModal(`${p.title}${vLabel ? ` (${vLabel})` : ''}`);
    });
  };

  renderQvContent();
  modal.classList.add('open');
}

// ==================== GIFT BOX BUILDER ====================
function initGiftBuilder() {
  const wrap = document.getElementById('giftBuilderOptions');
  if (!wrap) return;

  const recalc = () => {
    const inputs = Array.from(wrap.querySelectorAll('input[type="checkbox"]'));
    inputs.forEach((inp) => inp.closest('.builder-item')?.classList.toggle('checked', inp.checked));

    const chosen = inputs
      .filter((i) => i.checked)
      .map((i) => ({ name: i.dataset.bname, price: Number(i.value) || 0 }));

    const rawSum = chosen.reduce((s, x) => s + x.price, 0);
    const hasDiscount = chosen.length >= 3;
    const finalSum = hasDiscount ? Math.round(rawSum * 0.9) : rawSum;

    const totalEl = document.getElementById('builderTotalDisplay');
    const hintWrap = document.getElementById('builderDiscountHint');
    const hintText = document.getElementById('builderDiscountText');
    const listEl = document.getElementById('builderSelectedList');

    if (totalEl) totalEl.textContent = formatPrice(finalSum);
    if (hintText && hintWrap) {
      hintText.textContent = hasDiscount
        ? `Скидка −10% за комбо из ${chosen.length} позиций применена!`
        : 'Добавьте от 3 позиций для скидки −10%';
      hintWrap.style.color = hasDiscount ? '#6ee7b7' : '#fbcfe8';
    }
    if (listEl) {
      listEl.innerHTML = chosen.length
        ? chosen
            .map(
              (c) => `
            <div style="display:flex;align-items:center;gap:7px;">
              <i data-lucide="check" style="width:14px;height:14px;color:#ff8fb8;flex-shrink:0;"></i>
              <span>${escapeHtml(c.name)}</span>
            </div>`
            )
            .join('')
        : '<div>Выберите хотя бы один элемент набора</div>';
      refreshIcons();
    }

    return { chosen, finalSum, hasDiscount };
  };

  wrap.addEventListener('change', recalc);
  recalc();

  const handleBundleAction = (openTg) => {
    const { chosen, finalSum, hasDiscount } = recalc();
    if (!chosen.length) {
      showToast('Выберите хотя бы 1 позицию для набора');
      return;
    }
    const details = chosen.map((c) => c.name).join(' + ') + (hasDiscount ? ' [Скидка -10%]' : '');
    pushCartItem('gift-builder', 'Собранный подарочный бокс Memory Print', details, finalSum, 1, true);
    if (openTg) {
      openCartModal(`Собранный бокс: ${details}`);
    }
  };

  document.getElementById('addBuilderBundleBtn')?.addEventListener('click', () => handleBundleAction(false));
  document.getElementById('tgBuilderBundleBtn')?.addEventListener('click', () => handleBundleAction(true));
}

// ==================== FAVORITES & CART ====================
function refreshActiveProductDetail() {
  const path = state.currentPage || window.location.pathname || '';
  const pm = /^\/product\/([^/]+)$/i.exec(path);
  if (pm && document.getElementById('page-product')?.classList.contains('active')) {
    renderProductDetailPage(decodeURIComponent(pm[1]));
  }
}

function toggleFavorite(productId) {
  if (!requireAuthOrRedirect('Войдите или зарегистрируйтесь, чтобы пользоваться избранным', () => toggleFavorite(productId))) {
    return;
  }
  const id = String(productId);
  const idx = state.favorites.indexOf(id);
  if (idx >= 0) {
    state.favorites.splice(idx, 1);
    showToast('Убрано из избранного');
  } else {
    state.favorites.push(id);
    showToast('Добавлено в избранное');
  }
  if (state.user) state.user.favorites = [...state.favorites];
  userApiFetch('/api/account/favorites', {
    method: 'PUT',
    body: JSON.stringify({ favorites: state.favorites })
  }).catch(() => {});
  updateFavBadge();
  renderAllProductViews();
  refreshActiveProductDetail();
  if (state.currentPage === '/account' && state.accountTab === 'favorites') {
    renderAccountPage();
  }
  refreshIcons();
}

function updateFavBadge() {
  const el = document.getElementById('favCountBadge');
  if (!el) return;
  const n = state.favorites.length;
  el.textContent = String(n);
  el.style.display = n > 0 ? 'grid' : 'none';
}

function saveCart() {
  localStorage.setItem('mp_cart_v1', JSON.stringify(state.cart));
  updateCartBadges();
  renderHomeFeatured();
  renderProducts();
  renderPdfPage();
  renderPriceList();
  refreshActiveProductDetail();
  refreshIcons();
}

function updateCartBadges() {
  const count = state.cart.reduce((sum, i) => sum + (Number(i.qty) || 1), 0);
  const b1 = document.getElementById('cartCountBadge');
  const b2 = document.getElementById('mobileTabCartCount');
  if (b1) b1.textContent = String(count);
  if (b2) b2.textContent = String(count);
}

function pushCartItem(productId, title, variant, price, qty = 1, isCustomOnly = false) {
  if (!requireAuthOrRedirect('Войдите или зарегистрируйтесь, чтобы добавлять товары в заказ', () => pushCartItem(productId, title, variant, price, qty, isCustomOnly))) {
    return;
  }
  const key = `${productId}::${variant}`;
  const existing = state.cart.find((c) => c.key === key);
  if (existing) {
    existing.qty += qty;
  } else {
    state.cart.push({ key, productId, title, variant, price: Number(price) || 0, qty, isCustomOnly });
  }
  saveCart();
  showToast(`«${title}» добавлен в заказ`);
}

function resolveCardVariant(productId, selId = '') {
  const product = state.products.find((p) => String(p._id) === String(productId));
  if (!product) return null;
  let variantLabel = '';
  let unitPrice = Number(product.price) || 0;
  const selectEl = selId ? document.getElementById(selId) : document.querySelector(`[data-variant-for="${productId}"]`);
  const rawIdx = selectEl
    ? Number(selectEl.dataset.value ?? selectEl.value ?? 0)
    : Number(state.selectedVariants[String(productId)] || 0);
  if (Array.isArray(product.variants) && product.variants[rawIdx]) {
    const chosen = product.variants[rawIdx];
    variantLabel = chosen.label;
    unitPrice = Number(chosen.price) || unitPrice;
  } else if (Array.isArray(product.variants) && product.variants[0]) {
    variantLabel = product.variants[0].label;
    unitPrice = Number(product.variants[0].price) || unitPrice;
  }
  return { product, variantLabel, unitPrice };
}

function addProductCardToCart(productId, selId = '') {
  const resolved = resolveCardVariant(productId, selId);
  if (!resolved) return;
  const { product, variantLabel, unitPrice } = resolved;
  const startQty = Number(product.minQty) > 1 ? Number(product.minQty) : 1;
  pushCartItem(String(product._id), product.title, variantLabel, unitPrice, startQty, Boolean(product.isCustomOnly));
}

function changeProductCardStep(productId, selId, delta) {
  const resolved = resolveCardVariant(productId, selId);
  if (!resolved) return;
  const { product, variantLabel } = resolved;
  const key = `${product._id}::${variantLabel}`;
  const idx = state.cart.findIndex((c) => c.key === key);
  if (idx < 0) return;
  state.cart[idx].qty += delta;
  if (state.cart[idx].qty <= 0) {
    state.cart.splice(idx, 1);
  }
  saveCart();
}

function isCartItemPdf(item) {
  if (!item) return false;
  if (item.isPdf) return true;
  if (/pdf/i.test(String(item.title || '')) || /pdf/i.test(String(item.variant || ''))) return true;
  const prod = state.products.find((p) => String(p._id) === String(item.productId));
  return Boolean(prod && (prod.isPdf || prod.categorySlug === 'pdf-format'));
}

function getCartPdfState() {
  if (!state.cart.length) return { hasPdf: false, allPdf: false };
  const pdfFlags = state.cart.map(isCartItemPdf);
  return {
    hasPdf: pdfFlags.some(Boolean),
    allPdf: pdfFlags.every(Boolean)
  };
}

function syncOrderModeUI(isCustom) {
  const customCheck = document.getElementById('orderIsCustom');
  if (customCheck) customCheck.checked = Boolean(isCustom);

  const { hasPdf, allPdf } = getCartPdfState();
  const pdfCh = state.pdfChannel || 'telegram';

  const pdfPanel = document.getElementById('pdfCheckoutPanel');
  const pdfDesc = document.getElementById('pdfCheckoutDesc');
  const tgHandleWrap = document.getElementById('pdfTgUsernameWrap');
  const physFields = document.getElementById('physicalDeliveryFields');
  const cityWrap = document.getElementById('orderCityFieldWrap');
  const delivWrap = document.getElementById('orderDeliveryFieldWrap');
  const designToggleWrap = document.getElementById('coDesignToggleWrap');
  const citySel = document.getElementById('orderCity');
  const delivSel = document.getElementById('orderDelivery');
  const step2Label = document.getElementById('checkoutStep2Label');

  if (pdfPanel) {
    pdfPanel.style.display = hasPdf ? 'block' : 'none';
    if (pdfDesc) {
      pdfDesc.textContent = allPdf
        ? 'Отправим готовые PDF-файлы сразу в ваш мессенджер.'
        : 'В заказе есть PDF — файлы отправим сразу в чат.';
    }
  }
  if (tgHandleWrap) {
    tgHandleWrap.style.display = pdfCh === 'telegram' ? '' : 'none';
  }
  document.querySelectorAll('[data-pdf-ch]').forEach((b) => {
    b.classList.toggle('active', b.dataset.pdfCh === pdfCh);
  });

  if (allPdf) {
    if (citySel) citySel.value = 'Только онлайн (PDF формат)';
    if (delivSel) delivSel.value = 'Онлайн в Telegram / WhatsApp (для PDF)';
    if (physFields) physFields.style.display = 'none';
    if (cityWrap) cityWrap.style.display = 'none';
    if (delivWrap) delivWrap.style.display = 'none';
    if (designToggleWrap) designToggleWrap.style.display = 'none';
    if (step2Label) step2Label.textContent = 'Куда отправить PDF';
  } else {
    if (physFields) physFields.style.display = '';
    if (cityWrap) cityWrap.style.display = '';
    if (delivWrap) delivWrap.style.display = '';
    if (designToggleWrap) designToggleWrap.style.display = '';
    if (step2Label) step2Label.textContent = 'Детали заказа';
    if (citySel && citySel.value === 'Только онлайн (PDF формат)') {
      citySel.value = 'г. Бухара';
    }
    if (delivSel && delivSel.value === 'Онлайн в Telegram / WhatsApp (для PDF)') {
      delivSel.value = 'Курьер / Яндекс по Бухаре';
    }
  }

  const primaryBtn = document.getElementById('checkoutPrimarySubmitBtn');
  const submitTxt = document.getElementById('checkoutPrimarySubmitText');
  const tgSecondaryBtn = document.getElementById('submitViaTelegramBtn');
  if (submitTxt) {
    if (allPdf) {
      submitTxt.textContent = pdfCh === 'whatsapp' ? 'Получить PDF в WhatsApp' : 'Получить PDF в Telegram';
    } else if (isCustom) {
      submitTxt.textContent = 'Отправить заказ в ТГ-бот';
    } else {
      submitTxt.textContent = 'Подтвердить заказ';
    }
  }
  if (primaryBtn) {
    primaryBtn.classList.toggle('tg-active-submit', Boolean(allPdf ? pdfCh === 'telegram' : isCustom));
    primaryBtn.classList.toggle('wa-active-submit', Boolean(allPdf && pdfCh === 'whatsapp'));
  }
  if (tgSecondaryBtn) {
    tgSecondaryBtn.style.display = allPdf || isCustom ? 'none' : 'inline-flex';
  }
}

function normalizeTelegramHandle(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@+/, '').replace(/\s+/g, '');
  if (!s) return '';
  return `@${s}`;
}

function isValidTelegramHandle(raw) {
  const clean = normalizeTelegramHandle(raw).replace(/^@/, '');
  return clean.length >= 3;
}

function syncCheckoutSubmitState() {
  const primaryBtn = document.getElementById('checkoutPrimarySubmitBtn');
  const tgBtn = document.getElementById('submitViaTelegramBtn');
  const nameVal = (document.getElementById('orderName')?.value || '').trim();
  const phoneDigits = String(document.getElementById('orderPhone')?.value || '').replace(/\D/g, '');
  const tgVal = document.getElementById('orderTelegramHandle')?.value || '';
  const canSubmit = state.cart.length > 0 && nameVal.length > 0 && phoneDigits.length >= 12 && isValidTelegramHandle(tgVal);

  if (primaryBtn) primaryBtn.disabled = !canSubmit;
  if (tgBtn) tgBtn.disabled = !canSubmit;
}

function renderCartModal() {
  const listEl = document.getElementById('cartItemsContainer');
  const sumEl = document.getElementById('cartTotalSum');
  const countPill = document.getElementById('checkoutItemsCountPill');
  const clearBtn = document.getElementById('clearCartAllBtn');
  const customCheck = document.getElementById('orderIsCustom');
  if (!listEl || !sumEl) return;

  const totalCount = state.cart.reduce((s, i) => s + (Number(i.qty) || 1), 0);
  if (countPill) countPill.textContent = `${totalCount} поз.`;
  if (clearBtn) clearBtn.style.display = state.cart.length > 0 ? 'inline-flex' : 'none';

  if (state.cart.length === 0) {
    listEl.innerHTML = `
      <div style="padding:12px 14px; border-radius:13px; background:var(--rose-50); border:1px dashed var(--rose-200); text-align:center; color:var(--ink-600); font-size:12.5px;">
        Корзина пуста — добавьте товары из каталога или прайс-листа, чтобы оформить заказ.
      </div>`;
    const cbBox = document.getElementById('checkoutCashbackBox');
    if (cbBox) {
      cbBox.style.display = 'none';
      cbBox.innerHTML = '';
    }
    state.useCashback = false;
    sumEl.textContent = '0 сум';
    syncCheckoutSubmitState();
    return;
  }

  let total = 0;
  let hasCustom = false;

  listEl.innerHTML = state.cart
    .map((item, idx) => {
      const line = (Number(item.price) || 0) * (Number(item.qty) || 1);
      total += line;
      if (item.isCustomOnly) hasCustom = true;

      return `
        <div class="cart-item-card">
          <div class="cart-item-top">
            <div class="cart-item-title-wrap">
              <strong class="cart-item-title">${escapeHtml(item.title)}</strong>
              ${item.variant ? `<span class="cart-item-variant">${escapeHtml(item.variant)}</span>` : ''}
            </div>
            <button type="button" class="cart-item-del-btn" data-cart-del="${idx}" title="Убрать из заказа" aria-label="Удалить">
              <i data-lucide="x"></i>
            </button>
          </div>

          <div class="cart-item-bottom">
            <span class="cart-item-price">${formatPrice(line)}</span>
            <div class="qty-controls">
              <button type="button" class="qty-btn" data-cart-dec="${idx}" aria-label="Меньше">
                <i data-lucide="minus" style="width:12px;height:12px;"></i>
              </button>
              <span style="font-weight:800; min-width:20px; text-align:center; font-size:12.5px;">${item.qty}</span>
              <button type="button" class="qty-btn" data-cart-inc="${idx}" aria-label="Больше">
                <i data-lucide="plus" style="width:12px;height:12px;"></i>
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const cbCfg = getCashbackSettings();
  const userBalance = Math.max(0, Math.round(Number(state.user?.cashbackBalance) || 0));
  const maxAllowedCb = Math.min(userBalance, total);
  const canRedeem = Boolean(state.user) && total > 0 && userBalance > 0 && userBalance >= cbCfg.minRedeem;
  if (!canRedeem) {
    state.useCashback = false;
    state.cashbackAmount = null;
  }

  let cashbackApplied = 0;
  if (canRedeem && state.useCashback) {
    if (state.cashbackAmount === null || state.cashbackAmount === undefined) {
      state.cashbackAmount = maxAllowedCb;
    }
    cashbackApplied = Math.max(0, Math.min(Math.floor(Number(state.cashbackAmount) || 0), maxAllowedCb));
    state.cashbackAmount = cashbackApplied;
  }

  const updateCheckoutTotalsUI = (applied) => {
    const safeApplied = Math.max(0, Math.min(Math.floor(Number(applied) || 0), maxAllowedCb));
    const finalSum = Math.max(0, total - safeApplied);
    const earnSum = cbCfg.percent > 0 && finalSum > 0 ? Math.round((finalSum * cbCfg.percent) / 100) : 0;
    const remBal = Math.max(0, userBalance - safeApplied);

    if (safeApplied > 0) {
      sumEl.innerHTML =
        finalSum === 0
          ? `<span style="text-decoration:line-through;opacity:0.48;font-size:13px;margin-right:6px;">${escapeHtml(formatPrice(total))}</span><span style="color:#059669;">0 сум · Бесплатно!</span>`
          : `<span style="text-decoration:line-through;opacity:0.48;font-size:13px;margin-right:6px;">${escapeHtml(formatPrice(total))}</span>${escapeHtml(formatPrice(finalSum))}`;
    } else {
      sumEl.textContent = formatPrice(total);
    }

    const hintEl = document.getElementById('coCbDynamicHint');
    if (hintEl) {
      if (state.useCashback && safeApplied > 0) {
        hintEl.innerHTML =
          finalSum === 0
            ? `<b style="color:#059669;">Товар бесплатно за счёт кешбека!</b> Останется на счёте: <b>${escapeHtml(formatPrice(remBal))}</b>`
            : `Скидка <b>−${escapeHtml(formatPrice(safeApplied))}</b> · Останется на счёте: <b>${escapeHtml(formatPrice(remBal))}</b>${
                earnSum > 0 ? ` · Начислим <b>+${escapeHtml(formatPrice(earnSum))}</b>` : ''
              }`;
      } else {
        hintEl.innerHTML =
          earnSum > 0
            ? `✨ После выполнения заказа начислим <b>+${escapeHtml(formatPrice(earnSum))}</b> (${cbCfg.percent}%)`
            : '';
      }
    }
  };

  const cbBox = document.getElementById('checkoutCashbackBox');
  if (cbBox) {
    if (state.user && total > 0) {
      cbBox.style.display = 'block';
      if (canRedeem) {
        cbBox.innerHTML = `
          <div class="co-cb-card ${state.useCashback ? 'is-active' : ''}">
            <label class="co-cb-toggle ${state.useCashback ? 'is-active' : ''}">
              <input type="checkbox" id="useCashbackToggle" ${state.useCashback ? 'checked' : ''} />
              <div class="co-cb-head-l">
                <span class="co-cb-ico"><i data-lucide="gift"></i></span>
                <div class="co-cb-info">
                  <div class="co-cb-title-row">
                    <strong>Использовать кешбек</strong>
                    <span class="co-cb-bal-pill">${escapeHtml(formatPrice(userBalance))}</span>
                  </div>
                  <span>Доступно для этого заказа: до <b>${escapeHtml(formatPrice(maxAllowedCb))}</b></span>
                </div>
              </div>
              <span class="co-switch" aria-hidden="true"></span>
            </label>
            ${
              state.useCashback
                ? `<div class="co-cb-expand">
                    <div class="co-cb-amt-head">
                      <label for="cashbackAmountInp" class="co-cb-amt-lbl">Сумма списания</label>
                      <div class="co-cb-quick-pills">
                        <button type="button" class="co-cb-quick-btn" id="cbQuarterBtn">25%</button>
                        <button type="button" class="co-cb-quick-btn" id="cbHalfBtn">50%</button>
                        <button type="button" class="co-cb-quick-btn is-max" id="cbMaxBtn">Макс</button>
                      </div>
                    </div>
                    <div class="co-cb-inp-wrap">
                      <input
                        type="text"
                        inputmode="numeric"
                        id="cashbackAmountInp"
                        class="co-cb-amt-inp"
                        value="${escapeHtml(formatNumSpaced(cashbackApplied))}"
                        placeholder="0"
                        autocomplete="off"
                      />
                      <span class="co-cb-inp-unit">сум</span>
                    </div>
                  </div>`
                : ''
            }
            <div class="co-cb-foot-hint" id="coCbDynamicHint"></div>
          </div>
        `;
        document.getElementById('useCashbackToggle')?.addEventListener('change', (ev) => {
          state.useCashback = Boolean(ev.target.checked);
          state.cashbackAmount = state.useCashback ? maxAllowedCb : null;
          renderCartModal();
        });
        const amtInp = document.getElementById('cashbackAmountInp');
        const setChosenCb = (val) => {
          const clamped = Math.max(0, Math.min(Math.floor(Number(val) || 0), maxAllowedCb));
          state.cashbackAmount = clamped;
          if (amtInp) amtInp.value = formatNumSpaced(clamped);
          updateCheckoutTotalsUI(clamped);
        };
        if (amtInp) {
          amtInp.addEventListener('input', (ev) => {
            const digitsOnly = String(ev.target.value || '').replace(/\D/g, '');
            const rawNum = digitsOnly ? parseInt(digitsOnly, 10) : 0;
            const clamped = Math.max(0, Math.min(rawNum, maxAllowedCb));
            state.cashbackAmount = clamped;
            const formatted = digitsOnly ? formatNumSpaced(clamped) : '';
            if (ev.target.value !== formatted) {
              ev.target.value = formatted;
            }
            updateCheckoutTotalsUI(clamped);
          });
          amtInp.addEventListener('blur', () => {
            setChosenCb(state.cashbackAmount);
          });
        }
        document.getElementById('cbQuarterBtn')?.addEventListener('click', () => setChosenCb(Math.floor(maxAllowedCb * 0.25)));
        document.getElementById('cbHalfBtn')?.addEventListener('click', () => setChosenCb(Math.floor(maxAllowedCb * 0.5)));
        document.getElementById('cbMaxBtn')?.addEventListener('click', () => setChosenCb(maxAllowedCb));
      } else {
        const expectedEarn = cbCfg.percent > 0 ? Math.round((total * cbCfg.percent) / 100) : 0;
        const hasThreshold = cbCfg.minRedeem > 0;
        const pct = hasThreshold ? Math.min(100, Math.round((userBalance / cbCfg.minRedeem) * 100)) : 0;
        const left = hasThreshold ? Math.max(0, cbCfg.minRedeem - userBalance) : 0;
        cbBox.innerHTML = `
          <div class="co-cb-progress-card">
            <div class="co-cb-prog-top">
              <span><i data-lucide="gift"></i> Ваш кешбек: <b>${escapeHtml(formatPrice(userBalance))}</b></span>
              ${hasThreshold ? `<em>порог ${escapeHtml(formatPrice(cbCfg.minRedeem))}</em>` : `<em>${cbCfg.percent}% с заказа</em>`}
            </div>
            ${hasThreshold ? `<div class="co-cb-bar"><span style="width:${pct}%"></span></div>` : ''}
            <div class="co-cb-prog-foot">
              ${
                expectedEarn > 0
                  ? `После выполнения заказа начислим <b>+${escapeHtml(formatPrice(expectedEarn))}</b> (${cbCfg.percent}%). `
                  : ''
              }${
                hasThreshold
                  ? `До списания осталось <b>${escapeHtml(formatPrice(left))}</b>.`
                  : 'Накопленный кешбек можно использовать при следующем заказе на любую сумму.'
              }
            </div>
          </div>
        `;
      }
    } else {
      cbBox.style.display = 'none';
      cbBox.innerHTML = '';
    }
  }

  updateCheckoutTotalsUI(cashbackApplied);
  const { hasPdf } = getCartPdfState();
  if (hasPdf) {
    // Если в корзине есть PDF формат — сразу автоматически выбирается Telegram!
    syncOrderModeUI(true);
  } else if (hasCustom && customCheck && !customCheck.dataset.touched) {
    syncOrderModeUI(true);
  } else if (customCheck) {
    syncOrderModeUI(customCheck.checked);
  }
  syncCheckoutSubmitState();
  refreshIcons();
}

function openCustomProductModal(productId) {
  if (!requireAuthOrRedirect('Войдите или зарегистрируйтесь, чтобы оформить индивидуальный заказ', () => openCustomProductModal(productId))) {
    return;
  }
  const p = state.products.find((x) => String(x._id) === String(productId));
  if (!p) return;

  let modal = document.getElementById('customProductModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'customProductModal';
    modal.className = 'modal-backdrop';
    document.body.appendChild(modal);
  }

  const photos = getProductPhotos(p);
  const thumb = photos[0] || '';
  const fields = Array.isArray(p.customFields) ? p.customFields.filter(Boolean) : [];
  const hint =
    String(p.customHint || '').trim() ||
    'Укажите параметры вашего заказа — мы рассчитаем точную стоимость и свяжемся с вами.';

  modal.innerHTML = `
    <div class="modal-card custom-prod-modal-card" role="dialog" aria-modal="true">
      <div class="custom-prod-modal-head">
        <div class="custom-prod-modal-prod">
          ${
            thumb
              ? isVideoUrl(thumb)
                ? `<video src="${escapeHtml(thumb)}#t=0.1" muted playsinline preload="metadata" class="custom-prod-modal-thumb"></video>`
                : `<img src="${escapeHtml(thumb)}" alt="" class="custom-prod-modal-thumb" />`
              : ''
          }
          <div style="min-width:0;">
            <span class="custom-prod-eyebrow"><i data-lucide="sparkles"></i> Индивидуальный заказ</span>
            <h3>${escapeHtml(p.title)}</h3>
          </div>
        </div>
        <button type="button" class="icon-action-btn" id="closeCustomProdModalBtn" aria-label="Закрыть">
          <i data-lucide="x"></i>
        </button>
      </div>

      <p class="custom-prod-hint">${escapeHtml(hint)}</p>

      <form id="customProductOrderForm" class="custom-prod-form">
        ${
          fields.length > 0
            ? fields
                .map(
                  (lbl, idx) => `
                  <div class="cp-field">
                    <label for="cpDyn_${idx}">${escapeHtml(lbl)} *</label>
                    <input type="text" id="cpDyn_${idx}" data-cp-label="${escapeHtml(lbl)}" required placeholder="Введите: ${escapeHtml(lbl).toLowerCase()}" />
                  </div>`
                )
                .join('')
            : `<div class="cp-field">
                <label for="cpDefaultDetails">Опишите ваш заказ (размер, количество, пожелания) *</label>
                <textarea id="cpDefaultDetails" rows="3" required placeholder="Например: формат, количество, надпись или желаемый бюджет..."></textarea>
              </div>`
        }

        ${
          fields.length > 0
            ? `<div class="cp-field">
                <label for="cpExtraNotes">Дополнительные пожелания (необязательно)</label>
                <textarea id="cpExtraNotes" rows="2" placeholder="Сроки, цвета, детали оформления..."></textarea>
              </div>`
            : ''
        }

        <div class="cp-divider"></div>

        <div class="cp-grid-2">
          <div class="cp-field">
            <label for="cpName">Ваше имя *</label>
            <input type="text" id="cpName" required value="${escapeHtml(state.user?.fullName || '')}" placeholder="Например: Азиза" />
          </div>
          <div class="cp-field">
            <label for="cpPhone">Телефон *</label>
            <input type="tel" id="cpPhone" required value="${escapeHtml(state.user?.phone || '')}" placeholder="+998 (90) 123-45-67" />
          </div>
        </div>

        <div class="cp-grid-2">
          <div class="cp-field">
            <label for="cpTelegram">Telegram @username *</label>
            <input type="text" id="cpTelegram" required value="${escapeHtml(state.user?.telegram || '')}" placeholder="@username" autocapitalize="none" spellcheck="false" />
          </div>
          <div class="cp-field">
            <label for="cpCity">Город</label>
            <input type="text" id="cpCity" value="${escapeHtml(state.user?.city || 'г. Бухара')}" placeholder="г. Бухара" />
          </div>
        </div>

        <div class="cp-actions">
          <button type="submit" class="btn-primary cp-submit-btn" id="cpSubmitBtn">
            <i data-lucide="send"></i> Отправить заявку на расчёт
          </button>
        </div>
      </form>
    </div>
  `;

  modal.classList.add('open');
  refreshIcons();

  const closeModal = () => modal.classList.remove('open');
  modal.querySelector('#closeCustomProdModalBtn')?.addEventListener('click', closeModal);

  const phoneInp = modal.querySelector('#cpPhone');
  bindUzPhoneInput(phoneInp);

  modal.querySelector('#customProductOrderForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = modal.querySelector('#cpName')?.value.trim() || '';
    const phone = modal.querySelector('#cpPhone')?.value.trim() || '';
    const tgRaw = modal.querySelector('#cpTelegram')?.value.trim() || '';
    const tg = normalizeTelegramHandle(tgRaw);
    const city = modal.querySelector('#cpCity')?.value.trim() || 'г. Бухара';
    const phoneDigits = phone.replace(/\D/g, '');

    if (!name || phoneDigits.length < 12) {
      showToast('Укажите имя и полный номер телефона (+998 ...)');
      return;
    }
    if (!isValidTelegramHandle(tg)) {
      showToast('Укажите ваш Telegram (@username) для связи');
      modal.querySelector('#cpTelegram')?.focus();
      return;
    }

    const detailLines = [];
    modal.querySelectorAll('[data-cp-label]').forEach((inp) => {
      const val = String(inp.value || '').trim();
      if (val) detailLines.push(`${inp.dataset.cpLabel}: ${val}`);
    });
    const defNotes = modal.querySelector('#cpDefaultDetails')?.value.trim();
    if (defNotes) detailLines.push(defNotes);
    const extraNotes = modal.querySelector('#cpExtraNotes')?.value.trim();
    if (extraNotes) detailLines.push(`Пожелания: ${extraNotes}`);

    const submitBtn = modal.querySelector('#cpSubmitBtn');
    if (submitBtn) submitBtn.disabled = true;

    const payload = {
      customerName: name,
      phone,
      telegram: tg,
      city,
      deliveryMethod: 'Индивидуальный расчёт',
      isCustomDesign: true,
      customDetails: detailLines.join('\n'),
      items: [
        {
          productId: String(p._id),
          title: p.title,
          variant: 'Индивидуальный заказ',
          price: 0,
          qty: 1
        }
      ],
      totalAmount: 0,
      channel: 'site'
    };

    try {
      const result = await userApiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      const orderNum = result.order?.orderNumber || 'MP-NEW';
      closeModal();
      fireConfetti();
      showToast(`Заявка ${orderNum} принята! Мы скоро свяжемся с вами`);
    } catch (err) {
      showToast(err.message || 'Ошибка отправки заявки');
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function openCartModal(prefillTopic = '') {
  if (!requireAuthOrRedirect('Войдите или зарегистрируйтесь, чтобы оформить заказ', () => openCartModal(prefillTopic))) {
    return;
  }
  const modal = document.getElementById('cartModal');
  const customCheck = document.getElementById('orderIsCustom');
  const notesEl = document.getElementById('orderNotes');

  // Автоподстановка данных профиля в форму заказа
  if (state.user) {
    const nameEl = document.getElementById('orderName');
    const phoneEl = document.getElementById('orderPhone');
    const tgEl = document.getElementById('orderTelegramHandle');
    const cityEl = document.getElementById('orderCity');
    const cityLbl = document.getElementById('orderCityLabel');
    if (nameEl && !nameEl.value) nameEl.value = state.user.fullName || '';
    if (phoneEl && !phoneEl.value) phoneEl.value = state.user.phone || '';
    if (tgEl && !tgEl.value) tgEl.value = state.user.telegram || '';
    if (cityEl && state.user.city) {
      cityEl.value = state.user.city;
      if (cityLbl) cityLbl.textContent = state.user.city;
    }
  }

  if (prefillTopic) {
    if (customCheck) {
      customCheck.checked = true;
      customCheck.dataset.touched = '1';
    }
    syncOrderModeUI(true);
    if (notesEl && !notesEl.value.includes(prefillTopic)) {
      notesEl.value = `${prefillTopic}`;
    }
  } else if (customCheck) {
    syncOrderModeUI(customCheck.checked);
  }

  renderCartModal();
  modal.classList.add('open');
  refreshIcons();
}

function buildTelegramOrderLink(orderData, orderNumber) {
  const tgUser = (state.settings.telegram || 'memoryprint_uz').replace(/^@/, '');
  const lines = [
    `Здравствуйте, Memory Print! Заказ ${orderNumber}:`,
    `• Имя: ${orderData.customerName}`,
    `• Телефон: ${orderData.phone}`,
    `• Город: ${orderData.city}${orderData.deliveryMethod ? ` (${orderData.deliveryMethod})` : ''}`
  ];

  if (orderData.items && orderData.items.length > 0) {
    lines.push('\nВыбранные позиции:');
    orderData.items.forEach((it, idx) => {
      lines.push(
        `${idx + 1}) ${it.title}${it.variant ? ` [${it.variant}]` : ''} x ${it.qty} — ${formatPrice(it.price * it.qty)}`
      );
    });
    if (Number(orderData.cashbackUsed) > 0) {
      lines.push(`Оплачено кешбеком: −${formatPrice(orderData.cashbackUsed)}`);
      lines.push(
        Number(orderData.totalAmount) === 0
          ? 'Итого к оплате: 0 сум (бесплатно за счёт кешбека!)'
          : `Итого к оплате: ${formatPrice(orderData.totalAmount)}`
      );
    } else {
      lines.push(`Итого: ${formatPrice(orderData.totalAmount)}`);
    }
  }

  if (orderData.isCustomDesign) {
    const { hasPdf, allPdf } = getCartPdfState();
    if (allPdf) {
      lines.push('\nФормат заказа: Электронные PDF-файлы (отправить готовые PDF в этот чат Telegram)');
    } else if (hasPdf) {
      lines.push('\nФормат заказа: В заказе есть электронные PDF-файлы + печатная продукция');
    } else {
      lines.push('\nИндивидуальный дизайн: Да (пришлю фото / макет в этом чате)');
    }
  }
  if (orderData.customDetails) {
    lines.push(`Пожелания: ${orderData.customDetails}`);
  }

  return `https://t.me/${tgUser}?text=${encodeURIComponent(lines.join('\n'))}`;
}

async function submitOrder(forceTelegram = false) {
  const name = document.getElementById('orderName').value.trim();
  const phone = document.getElementById('orderPhone').value.trim();
  const city = document.getElementById('orderCity')?.value || 'г. Бухара';
  const deliveryMethod = document.getElementById('orderDelivery')?.value || '';
  const { hasPdf, allPdf } = getCartPdfState();
  const pdfCh = state.pdfChannel || 'telegram';
  const tgHandle = normalizeTelegramHandle(document.getElementById('orderTelegramHandle')?.value || '');
  const isCustomDesign = forceTelegram || allPdf || document.getElementById('orderIsCustom').checked;
  const rawNotes = document.getElementById('orderNotes').value.trim();
  const customDetails = [
    hasPdf ? `PDF отправка: ${pdfCh === 'whatsapp' ? 'WhatsApp' : 'Telegram'}${tgHandle ? ` (${tgHandle})` : ''}` : '',
    rawNotes
  ]
    .filter(Boolean)
    .join(' · ');

  if (state.cart.length === 0) {
    showToast('Добавьте хотя бы один товар в корзину');
    return;
  }

  const phoneDigits = String(phone || '').replace(/\D/g, '');
  if (!name || phoneDigits.length < 12) {
    showToast('Пожалуйста, укажите имя и полный номер телефона (+998 ...)');
    return;
  }
  if (!isValidTelegramHandle(tgHandle)) {
    showToast('Пожалуйста, укажите ваш Telegram (@username)');
    document.getElementById('orderTelegramHandle')?.focus();
    return;
  }

  const totalAmount = state.cart.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
  const chosenCbAmt =
    state.useCashback && Number(state.cashbackAmount) > 0
      ? Math.max(0, Math.min(Math.floor(Number(state.cashbackAmount)), totalAmount, Math.floor(Number(state.user?.cashbackBalance) || 0)))
      : 0;
  const payload = {
    customerName: name,
    phone,
    telegram: tgHandle,
    city,
    deliveryMethod: allPdf ? `Онлайн (${pdfCh === 'whatsapp' ? 'WhatsApp' : 'Telegram'} · PDF)` : deliveryMethod,
    isCustomDesign,
    customDetails,
    items: state.cart.map((c) => ({
      productId: c.productId,
      title: c.title,
      variant: c.variant,
      price: c.price,
      qty: c.qty
    })),
    totalAmount,
    useCashback: chosenCbAmt > 0,
    cashbackAmount: chosenCbAmt,
    channel: allPdf ? pdfCh : isCustomDesign ? 'telegram' : 'site'
  };

  try {
    const result = await userApiFetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    if (result.user) {
      state.user = result.user;
    }

    const orderNum = result.order?.orderNumber || 'MP-NEW';
    const orderForLink = {
      ...payload,
      cashbackUsed: result.order?.cashbackUsed || 0,
      totalAmount: result.order?.totalAmount ?? payload.totalAmount
    };
    const tgLink = buildTelegramOrderLink(orderForLink, orderNum);
    const waPhone = (state.settings.whatsapp || '998930005338').replace(/[^\d]/g, '');
    const waText = decodeURIComponent(tgLink.split('?text=')[1] || '');
    const waLink = `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`;

    state.cart = [];
    state.useCashback = false;
    state.cashbackAmount = null;
    saveCart();
    document.getElementById('checkoutForm').reset();
    document.getElementById('cartModal').classList.remove('open');
    fireConfetti();

    if (forceTelegram) {
      showToast(`Заявка ${orderNum} сохранена! Открываем Telegram`);
      window.open(tgLink, '_blank', 'noopener');
    } else if (allPdf && pdfCh === 'whatsapp') {
      showToast(`PDF-заявка ${orderNum} принята и отправлена в ТГ-бот!`);
    } else if (isCustomDesign) {
      showToast(`Заказ ${orderNum} принят и отправлен в ТГ-бот!`);
    } else {
      showToast(`Спасибо! Заказ ${orderNum} принят`);
    }
  } catch (err) {
    showToast(err.message || 'Не удалось отправить заказ');
  }
}

// ==================== LIGHTBOX ====================
function openLightbox(src, title = '') {
  const modal = document.getElementById('lightboxModal');
  const img = document.getElementById('lightboxImg');
  const cap = document.getElementById('lightboxCaption');
  if (!modal || !img) return;
  img.src = src;
  if (cap) cap.textContent = title;
  modal.classList.add('open');
}

// ==================== EVENT LISTENERS ====================
function bindStaticEvents() {
  const mobileDrawer = document.getElementById('mobileDrawer');
  const mobileBackdrop = document.getElementById('mobileBackdrop');
  const closeMobile = () => {
    mobileDrawer?.classList.remove('open');
    mobileBackdrop?.classList.remove('open');
  };

  document.getElementById('openMobileMenuBtn')?.addEventListener('click', () => {
    mobileDrawer?.classList.add('open');
    mobileBackdrop?.classList.add('open');
  });
  document.getElementById('closeMobileMenuBtn')?.addEventListener('click', closeMobile);
  mobileBackdrop?.addEventListener('click', closeMobile);

  document.getElementById('mobileCustomOrderBtn')?.addEventListener('click', () => {
    closeMobile();
    openCartModal('Индивидуальный дизайн');
  });

  document.getElementById('toggleMobileHeroBtn')?.addEventListener('click', () => {
    const shell = document.getElementById('heroShellBox');
    const txt = document.getElementById('toggleMobileHeroText');
    if (!shell) return;
    const expanded = shell.classList.toggle('mobile-expanded');
    if (txt) txt.textContent = expanded ? 'Свернуть описание' : 'Подробнее о студии';
  });

  document.getElementById('openCartBtn')?.addEventListener('click', () => openCartModal());
  document.getElementById('mobileTabCartBtn')?.addEventListener('click', () => openCartModal());
  document.getElementById('heroCustomTgBtn')?.addEventListener('click', () => openCartModal('Индивидуальный дизайн'));
  document.getElementById('contactsOpenCustomModalBtn')?.addEventListener('click', () => openCartModal('Индивидуальный макет с фото / логотипом'));

  document.getElementById('orderIsCustom')?.addEventListener('change', (e) => {
    e.target.dataset.touched = '1';
    syncOrderModeUI(e.target.checked);
  });

  document.getElementById('orderModeSwitcher')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-order-mode]');
    if (!card) return;
    const isCustom = card.dataset.orderMode === 'custom_tg';
    const customCheck = document.getElementById('orderIsCustom');
    if (customCheck) customCheck.dataset.touched = '1';
    syncOrderModeUI(isCustom);
  });

  document.getElementById('pdfChannelSwitch')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pdf-ch]');
    if (!btn) return;
    state.pdfChannel = btn.dataset.pdfCh;
    syncOrderModeUI(document.getElementById('orderIsCustom')?.checked || false);
  });

  document.getElementById('clearCartAllBtn')?.addEventListener('click', () => {
    state.cart = [];
    saveCart();
    renderCartModal();
    showToast('Корзина очищена');
  });

  document.getElementById('checkoutForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitOrder(false);
  });
  document.getElementById('checkoutForm')?.addEventListener('input', syncCheckoutSubmitState);
  document.getElementById('checkoutForm')?.addEventListener('change', syncCheckoutSubmitState);
  document.getElementById('submitViaTelegramBtn')?.addEventListener('click', () => submitOrder(true));

  const orderPhoneEl = document.getElementById('orderPhone');
  bindUzPhoneInput(orderPhoneEl);
  orderPhoneEl?.addEventListener('focus', (e) => {
    if (!e.target.value.trim()) {
      e.target.value = '+998 (';
    }
  });

  // Search, Sort, View Mode & Favorites in Catalog
  document.getElementById('catalogSearchInput')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    renderProducts();
  });

  // Поиск в полноэкранном модальном окне категорий Uzum.uz
  const uzumSearchInp = document.getElementById('uzumMobileSearchInput');
  uzumSearchInp?.addEventListener('input', (e) => {
    state.uzumSearchQuery = e.target.value || '';
    renderUzumMobileCatalog();
    refreshIcons();
  });
  uzumSearchInp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      state.activeCategory = 'all';
      state.searchQuery = state.uzumSearchQuery;
      const catSearch = document.getElementById('catalogSearchInput');
      if (catSearch) catSearch.value = state.searchQuery;
      closeUzumCatalogModal();
      renderCategories();
      renderProducts();
      navigateTo('/catalog');
      refreshIcons();
    }
  });

  // Кнопка «Каталог» в нижнем меню открывает и повторным нажатием закрывает модальное окно категорий!
  document.getElementById('mobileTabCatalogBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeMobile();
    toggleUzumCatalogModal();
  });

  document.getElementById('closeUzumModalBtn')?.addEventListener('click', () => {
    closeUzumCatalogModal();
  });

  document.getElementById('openUzumCatsBtn')?.addEventListener('click', () => {
    openUzumCatalogModal();
  });
  document.getElementById('openUzumCatsBtnRight')?.addEventListener('click', () => {
    openUzumCatalogModal();
  });

  const sortDrop = document.getElementById('catalogSortDropdown');
  const sortTrig = document.getElementById('catalogSortTrigger');
  const sortLbl = document.getElementById('catalogSortLabel');
  sortTrig?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = sortDrop.classList.toggle('open');
    sortTrig.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  sortDrop?.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-sort-val]');
    if (!opt) return;
    state.sortBy = opt.dataset.sortVal || 'popular';
    if (sortLbl) sortLbl.textContent = opt.querySelector('.mp-opt-l')?.textContent?.trim() || 'Популярные';
    sortDrop.querySelectorAll('[data-sort-val]').forEach((b) => b.classList.toggle('active', b === opt));
    sortDrop.classList.remove('open');
    sortTrig?.setAttribute('aria-expanded', 'false');
    renderProducts();
  });
  document.addEventListener('click', (e) => {
    if (sortDrop && !e.target.closest('#catalogSortDropdown')) {
      sortDrop.classList.remove('open');
      sortTrig?.setAttribute('aria-expanded', 'false');
    }
    const cityDrop = document.getElementById('orderCityDropdown');
    if (cityDrop && !e.target.closest('#orderCityDropdown')) {
      cityDrop.classList.remove('open');
      document.getElementById('orderCityTrigger')?.setAttribute('aria-expanded', 'false');
    }
  });

  // Кастомный выбор города в корзине (вместо системного select)
  const cityDrop = document.getElementById('orderCityDropdown');
  const cityTrigger = document.getElementById('orderCityTrigger');
  cityTrigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = cityDrop?.classList.toggle('open');
    cityTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  document.getElementById('orderCityMenu')?.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-city-val]');
    if (!opt) return;
    const val = opt.dataset.cityVal;
    const hiddenInp = document.getElementById('orderCity');
    const lbl = document.getElementById('orderCityLabel');
    if (hiddenInp) hiddenInp.value = val;
    if (lbl) lbl.textContent = opt.textContent.trim();
    cityDrop?.querySelectorAll('[data-city-val]').forEach((b) => b.classList.toggle('active', b === opt));
    cityDrop?.classList.remove('open');
    cityTrigger?.setAttribute('aria-expanded', 'false');
  });

  document.getElementById('catalogViewSwitch')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-vmode]');
    if (!btn) return;
    state.viewMode = btn.dataset.vmode;
    document.querySelectorAll('[data-vmode]').forEach((b) => b.classList.toggle('active', b === btn));
    renderProducts();
  });

  const toggleFavMode = () => {
    if (!requireAuthOrRedirect('Войдите или зарегистрируйтесь, чтобы открыть избранное', () => toggleFavMode())) {
      return;
    }
    closeUzumCatalogModal();
    if (state.currentPage !== '/catalog') {
      state.onlyFavorites = true;
      navigateTo('/catalog');
    } else {
      state.onlyFavorites = !state.onlyFavorites;
    }
    document.getElementById('toggleFavFilterBtn')?.classList.toggle('active', state.onlyFavorites);
    renderProducts();
  };
  document.getElementById('toggleFavFilterBtn')?.addEventListener('click', toggleFavMode);
  document.getElementById('headerFavBtn')?.addEventListener('click', toggleFavMode);

  // Price search, collapse toggle, calculator dock & tabs
  document.getElementById('priceSearchInput')?.addEventListener('input', (e) => {
    state.priceSearch = e.target.value || '';
    renderPriceList();
  });

  document.getElementById('priceCalcOpenCartBtn')?.addEventListener('click', () => openCartModal());
  document.getElementById('priceCalcSendTgBtn')?.addEventListener('click', () =>
    openCartModal('Расчёт заказа по прайс-листу')
  );

  document.getElementById('priceTabsBar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ptab]');
    if (!btn) return;
    state.activePriceTab = btn.dataset.ptab;
    renderPriceList();
  });

  // Banner tabs
  document.getElementById('bannerFilterTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-btype]');
    if (!btn) return;
    document.querySelectorAll('.banner-tab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.bannerFilter = btn.dataset.btype;
    renderBannersSwiper();
  });

  // Фильтр разделов на Главной (товары подгружаются при прокрутке)
  document.getElementById('homeCatChips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-home-cat]');
    if (!btn) return;
    feed.homeCat = btn.dataset.homeCat;
    renderHomeFeatured();
    refreshIcons();
  });

  // Табы подбора по поводу на Главной
  document.getElementById('homeOccasionTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-occasion]');
    if (!btn) return;
    state.homeOccasion = btn.dataset.occasion;
    document.querySelectorAll('[data-occasion]').forEach((b) => b.classList.toggle('active', b === btn));
    renderHomeFeatured();
    refreshIcons();
  });

  // Быстрые маркетинговые теги в Каталоге
  document.getElementById('catalogQuickTagsBar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qtag]');
    if (!btn) return;
    state.catalogQuickTag = btn.dataset.qtag;
    document.querySelectorAll('[data-qtag]').forEach((b) => b.classList.toggle('active', b === btn));
    renderProducts();
  });

  // Интерактивный выбор города доставки на странице /delivery
  document.getElementById('deliveryCityPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dcity]');
    if (!btn) return;
    document.querySelectorAll('[data-dcity]').forEach((b) => b.classList.toggle('active', b === btn));
    state.selectedDeliveryCity = btn.dataset.dcity;
    const tEl = document.getElementById('dCityTimeText');
    const sEl = document.getElementById('dCityServiceText');
    if (tEl) tEl.textContent = btn.dataset.dtime || '';
    if (sEl) sEl.textContent = btn.dataset.dservice || '';
  });

  document.getElementById('orderToSelectedCityBtn')?.addEventListener('click', () => {
    const citySel = document.getElementById('orderCity');
    if (citySel && state.selectedDeliveryCity) {
      citySel.value = state.selectedDeliveryCity;
    }
    openCartModal();
  });

  // Лёгкий 60fps индикатор прогресса прокрутки и IntersectionObserver для плавного появления секций
  const progressBar = document.getElementById('scrollProgressBar');
  if (progressBar) {
    let ticking = false;
    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          window.requestAnimationFrame(() => {
            const docEl = document.documentElement;
            const maxScroll = docEl.scrollHeight - docEl.clientHeight;
            const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
            progressBar.style.transform = `scaleX(${ratio})`;
            ticking = false;
          });
          ticking = true;
        }
      },
      { passive: true }
    );
  }

  if ('IntersectionObserver' in window) {
    const revealObs = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -20px 0px' }
    );
    document.querySelectorAll('.scroll-reveal').forEach((el) => revealObs.observe(el));
  } else {
    document.querySelectorAll('.scroll-reveal').forEach((el) => el.classList.add('is-visible'));
  }

  // Global delegated clicks
  document.addEventListener('click', (e) => {
    // Multi-page route links
    const routeEl = e.target.closest('[data-route]');
    if (routeEl) {
      e.preventDefault();
      closeMobile();
      closeUzumCatalogModal();
      navigateTo(routeEl.dataset.route);
      return;
    }

    // Uzum.uz fullscreen modal interactions:
    // 1. Клик по названию категории («Визитки и флаеры» и др.) сразу закрывает модалку и открывает товары категории!
    const uzumOpenCat = e.target.closest('[data-uzum-open-cat]');
    if (uzumOpenCat) {
      e.preventDefault();
      e.stopPropagation();
      const target = uzumOpenCat.dataset.uzumOpenCat;
      const resolvedCat = target === 'popular_hits' || target === 'all' ? 'all' : resolveCategorySlug(target);
      state.activeCategory = resolvedCat;
      state.onlyFavorites = false;
      state.searchQuery = '';
      const catSearch = document.getElementById('catalogSearchInput');
      if (catSearch) catSearch.value = '';
      document.getElementById('toggleFavFilterBtn')?.classList.remove('active');
      closeUzumCatalogModal();
      navigateTo(resolvedCat === 'all' ? '/catalog' : `/catalog/${encodeURIComponent(resolvedCat)}`);
      refreshIcons();
      return;
    }

    // 2. Клик по стрелке ⌄ справа раскрывает внутренние позиции прямо в модальном окне!
    const uzumToggleCat = e.target.closest('[data-uzum-toggle-cat]');
    if (uzumToggleCat) {
      e.preventDefault();
      e.stopPropagation();
      const slug = uzumToggleCat.dataset.uzumToggleCat;
      state.uzumExpandedCats[slug] = !state.uzumExpandedCats[slug];
      renderUzumMobileCatalog();
      refreshIcons();
      return;
    }

    const uzumOpenProd = e.target.closest('[data-uzum-open-product]');
    if (uzumOpenProd) {
      e.preventDefault();
      const pid = uzumOpenProd.dataset.uzumOpenProduct;
      const catSlug = uzumOpenProd.dataset.uzumProdCat || 'all';
      state.activeCategory = catSlug;
      closeUzumCatalogModal();
      renderCategories();
      renderProducts();
      navigateTo('/catalog');
      refreshIcons();
      openQuickView(pid);
      return;
    }

    const uzumRunSearch = e.target.closest('[data-uzum-run-search]');
    if (uzumRunSearch) {
      e.preventDefault();
      state.activeCategory = 'all';
      state.searchQuery = uzumRunSearch.dataset.uzumRunSearch || '';
      const catSearch = document.getElementById('catalogSearchInput');
      if (catSearch) catSearch.value = state.searchQuery;
      closeUzumCatalogModal();
      renderCategories();
      renderProducts();
      navigateTo('/catalog');
      refreshIcons();
      return;
    }

    const uzumSpecial = e.target.closest('[data-uzum-special]');
    if (uzumSpecial) {
      e.preventDefault();
      closeUzumCatalogModal();
      const kind = uzumSpecial.dataset.uzumSpecial;
      if (kind === 'pdf') {
        state.activeCategory = 'pdf-format';
        state.onlyFavorites = false;
        renderCategories();
        renderProducts();
        refreshIcons();
        navigateTo('/catalog');
      } else if (kind === 'builder') {
        navigateTo('/');
        setTimeout(() => {
          document.getElementById('gift-builder')?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      }
      return;
    }

    // Category selection in /catalog
    const catBtn = e.target.closest('[data-cat]');
    if (catBtn) {
      const nextSlug = resolveCategorySlug(catBtn.dataset.cat);
      state.activeCategory = nextSlug;
      closeUzumCatalogModal();
      navigateTo(nextSlug === 'all' ? '/catalog' : `/catalog/${encodeURIComponent(nextSlug)}`, {
        keepScroll: true
      });
      refreshIcons();
      return;
    }

    // Jump to category from Home Hero tiles/chips
    const jumpCat = e.target.closest('[data-jump-cat]');
    if (jumpCat) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      closeUzumCatalogModal();
      const targetSlug = resolveCategorySlug(jumpCat.dataset.jumpCat);
      state.activeCategory = targetSlug;
      state.onlyFavorites = false;
      document.getElementById('toggleFavFilterBtn')?.classList.remove('active');
      navigateTo(targetSlug === 'all' ? '/catalog' : `/catalog/${encodeURIComponent(targetSlug)}`);
      refreshIcons();
      return;
    }

    const favBtn = e.target.closest('[data-toggle-fav]');
    if (favBtn) {
      e.stopPropagation();
      toggleFavorite(favBtn.dataset.toggleFav);
      return;
    }

    const qvBtn = e.target.closest('[data-open-qv]');
    if (qvBtn) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      openQuickView(qvBtn.dataset.openQv);
      return;
    }

    const addBtn = e.target.closest('[data-add-cart]');
    if (addBtn) {
      e.stopPropagation();
      addProductCardToCart(addBtn.dataset.addCart, addBtn.dataset.selId || '');
      return;
    }

    const stepInc = e.target.closest('[data-card-step-inc]');
    if (stepInc) {
      e.stopPropagation();
      changeProductCardStep(stepInc.dataset.cardStepInc, stepInc.dataset.selId || '', 1);
      return;
    }
    const stepDec = e.target.closest('[data-card-step-dec]');
    if (stepDec) {
      e.stopPropagation();
      changeProductCardStep(stepDec.dataset.cardStepDec, stepDec.dataset.selId || '', -1);
      return;
    }

    const quickPriceBtn = e.target.closest('[data-quick-price-item]');
    if (quickPriceBtn) {
      e.preventDefault();
      e.stopPropagation();
      changePriceServiceStep(
        quickPriceBtn.dataset.quickPriceItem,
        Number(quickPriceBtn.dataset.quickPriceVal) || 0,
        1
      );
      return;
    }

    const priceStepInc = e.target.closest('[data-price-step-inc]');
    if (priceStepInc) {
      e.preventDefault();
      e.stopPropagation();
      changePriceServiceStep(
        priceStepInc.dataset.priceStepInc,
        Number(priceStepInc.dataset.priceVal) || 0,
        1
      );
      return;
    }

    const priceStepDec = e.target.closest('[data-price-step-dec]');
    if (priceStepDec) {
      e.preventDefault();
      e.stopPropagation();
      changePriceServiceStep(
        priceStepDec.dataset.priceStepDec,
        Number(priceStepDec.dataset.priceVal) || 0,
        -1
      );
      return;
    }

    const customProdBtn = e.target.closest('[data-open-custom-product]');
    if (customProdBtn) {
      e.stopPropagation();
      openCustomProductModal(customProdBtn.dataset.openCustomProduct);
      return;
    }

    const customBtn = e.target.closest('[data-open-custom]');
    if (customBtn) {
      e.stopPropagation();
      openCartModal(customBtn.dataset.openCustom);
      return;
    }

    const lbTrigger = e.target.closest('[data-lightbox-src]');
    if (lbTrigger) {
      e.preventDefault();
      e.stopPropagation();
      openLightbox(lbTrigger.dataset.lightboxSrc, lbTrigger.dataset.lightboxTitle || '');
      return;
    }

    const inc = e.target.closest('[data-cart-inc]');
    if (inc) {
      const idx = Number(inc.dataset.cartInc);
      if (state.cart[idx]) {
        state.cart[idx].qty += 1;
        saveCart();
        renderCartModal();
      }
      return;
    }
    const dec = e.target.closest('[data-cart-dec]');
    if (dec) {
      const idx = Number(dec.dataset.cartDec);
      if (state.cart[idx]) {
        state.cart[idx].qty -= 1;
        if (state.cart[idx].qty <= 0) {
          state.cart.splice(idx, 1);
        }
        saveCart();
        renderCartModal();
      }
      return;
    }
    const del = e.target.closest('[data-cart-del]');
    if (del) {
      state.cart.splice(Number(del.dataset.cartDel), 1);
      saveCart();
      renderCartModal();
      return;
    }

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      document.getElementById(closeBtn.dataset.closeModal)?.classList.remove('open');
      return;
    }
    if (e.target.closest('#copyStudioPhoneBtn')) {
      const phone = document.getElementById('contactPhoneText')?.textContent?.trim() || state.settings?.phoneDisplay || '';
      if (phone && navigator.clipboard) {
        navigator.clipboard.writeText(phone).then(() => showToast('Номер телефона скопирован')).catch(() => {});
      }
      return;
    }
    if (e.target.classList.contains('modal-backdrop')) {
      e.target.classList.remove('open');
    }
  });

  // Кастомный плавающий список вариантов для карточек товаров (никогда не перекрывается карточками)
  let floatingVarMenu = document.getElementById('mpFloatingVarMenu');
  if (!floatingVarMenu) {
    floatingVarMenu = document.createElement('div');
    floatingVarMenu.id = 'mpFloatingVarMenu';
    floatingVarMenu.className = 'mp-var-floating-menu';
    document.body.appendChild(floatingVarMenu);
  }
  let activeVarSelectEl = null;

  const closeFloatingVarMenu = () => {
    floatingVarMenu.classList.remove('open');
    floatingVarMenu.innerHTML = '';
    if (activeVarSelectEl) {
      activeVarSelectEl.classList.remove('open');
      activeVarSelectEl.querySelector('.mp-var-trigger')?.setAttribute('aria-expanded', 'false');
      activeVarSelectEl = null;
    }
  };

  const openFloatingVarMenu = (selectWrap) => {
    const pid = selectWrap.dataset.variantFor;
    const product = state.products.find((p) => String(p._id) === String(pid));
    if (!product || !Array.isArray(product.variants) || !product.variants.length) return;

    if (activeVarSelectEl === selectWrap && floatingVarMenu.classList.contains('open')) {
      closeFloatingVarMenu();
      return;
    }
    closeFloatingVarMenu();

    activeVarSelectEl = selectWrap;
    selectWrap.classList.add('open');
    const trigger = selectWrap.querySelector('.mp-var-trigger');
    trigger?.setAttribute('aria-expanded', 'true');

    const chosenIdx = Number(selectWrap.dataset.value || 0);
    floatingVarMenu.innerHTML = product.variants
      .map(
        (v, idx) => `
          <button type="button" class="mp-var-opt ${idx === chosenIdx ? 'active' : ''}" data-pick-var-pid="${escapeHtml(pid)}" data-pick-var-idx="${idx}">
            <span class="mp-var-opt-name">${escapeHtml(v.label)}</span>
            <span class="mp-var-opt-price">${escapeHtml(formatPrice(v.price))}</span>
          </button>`
      )
      .join('');

    floatingVarMenu.classList.add('open');

    const rect = (trigger || selectWrap).getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = Math.min(Math.max(rect.width, 230), vw - 16);
    floatingVarMenu.style.width = `${menuWidth}px`;

    let left = rect.left;
    if (left + menuWidth > vw - 8) left = Math.max(8, vw - menuWidth - 8);
    floatingVarMenu.style.left = `${left}px`;

    const menuHeight = Math.min(floatingVarMenu.scrollHeight || 220, 270);
    const spaceBelow = vh - rect.bottom - 10;
    const top = spaceBelow >= Math.min(menuHeight, 150) ? rect.bottom + 6 : Math.max(8, rect.top - menuHeight - 6);
    floatingVarMenu.style.top = `${top}px`;
  };

  document.addEventListener('click', (e) => {
    const optBtn = e.target.closest('[data-pick-var-idx]');
    if (optBtn) {
      e.stopPropagation();
      const pid = optBtn.dataset.pickVarPid;
      const idx = Number(optBtn.dataset.pickVarIdx) || 0;
      state.selectedVariants[pid] = idx;
      closeFloatingVarMenu();
      renderHomeFeatured();
      renderProducts();
      renderPdfPage();
      refreshIcons();
      return;
    }

    const toggleBtn = e.target.closest('[data-var-toggle]');
    if (toggleBtn) {
      e.preventDefault();
      e.stopPropagation();
      const wrap = toggleBtn.closest('.mp-var-select');
      if (wrap) openFloatingVarMenu(wrap);
      return;
    }

    if (activeVarSelectEl && !e.target.closest('#mpFloatingVarMenu')) {
      closeFloatingVarMenu();
    }
  });

  window.addEventListener('scroll', () => {
    if (activeVarSelectEl) closeFloatingVarMenu();
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (activeVarSelectEl) closeFloatingVarMenu();
  }, { passive: true });

  document.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-variant-for]');
    if (!sel) return;
    state.selectedVariants[sel.dataset.variantFor] = Number(sel.value) || 0;
    renderHomeFeatured();
    renderProducts();
    renderPdfPage();
    refreshIcons();
  });

  // Плавное скрытие нижнего мобильного меню, когда пользователь доскроллил до самого низа (футера)
  let tabbarRaf = 0;
  const syncMobileTabbarAtBottom = () => {
    tabbarRaf = 0;
    const bar = document.querySelector('.mobile-tabbar');
    if (!bar) return;
    const docH = document.documentElement.scrollHeight;
    const winH = window.innerHeight;
    const scrollable = docH - winH;
    const atBottom = scrollable > 140 && window.scrollY + winH >= docH - 96;
    bar.classList.toggle('is-at-bottom', atBottom);
  };
  const onScrollCheckBottom = () => {
    if (!tabbarRaf) tabbarRaf = requestAnimationFrame(syncMobileTabbarAtBottom);
  };
  window.addEventListener('scroll', onScrollCheckBottom, { passive: true });
  window.addEventListener('resize', onScrollCheckBottom, { passive: true });
  syncMobileTabbarAtBottom();

  // Автоматическая блокировка скролла фона, пока открыто любое модальное окно
  const syncStoreModalLock = () => {
    const anyOpen = Boolean(document.querySelector('.modal-backdrop.open, .uzum-fullscreen-modal.open'));
    document.documentElement.classList.toggle('modal-open', anyOpen);
    document.body.classList.toggle('modal-open', anyOpen);
  };
  const modalObserver = new MutationObserver(syncStoreModalLock);
  document.querySelectorAll('.modal-backdrop, .uzum-fullscreen-modal').forEach((el) => {
    modalObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  syncStoreModalLock();
}

document.addEventListener('DOMContentLoaded', initApp);


// ==================== AUTH & USER ACCOUNT DASHBOARD ====================
function bindAuthEvents() {
  document.getElementById('headerAccountBtn')?.addEventListener('click', () => {
    if (!state.user && state.currentPage && state.currentPage !== '/auth' && state.currentPage !== '/account') {
      state.postAuthReturnRoute = state.currentPage;
    }
    navigateTo(state.user ? '/account' : '/auth');
  });

  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchAuthTab(btn.dataset.authTab);
    });
  });

  document.querySelectorAll('[data-toggle-pwd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById(btn.dataset.togglePwd);
      if (!inp) return;
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      btn.innerHTML = `<i data-lucide="${isPwd ? 'eye-off' : 'eye'}"></i>`;
      refreshIcons();
    });
  });

  const regLoginInp = document.getElementById('authRegLogin');
  const regLoginStatus = document.getElementById('authRegLoginStatus');
  const regPhoneInp = document.getElementById('authRegPhone');
  const regPhoneStatus = document.getElementById('authRegPhoneStatus');

  let loginCheckTimer = null;
  let phoneCheckTimer = null;
  let regChecks = { loginOk: false, phoneOk: false };

  const setCheckStatus = (el, kind, text) => {
    if (!el) return;
    el.className = `auth-check-status${kind ? ` ${kind}` : ''}`;
    el.textContent = text || '';
  };

  regLoginInp?.addEventListener('input', (e) => {
    const cleaned = e.target.value.replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    if (cleaned !== e.target.value) e.target.value = cleaned;
    clearTimeout(loginCheckTimer);
    regChecks.loginOk = false;

    if (!cleaned) {
      setCheckStatus(regLoginStatus, '', '');
      return;
    }
    if (cleaned.length < 3) {
      setCheckStatus(regLoginStatus, 'err', 'Минимум 3 символа (латиница, цифры, _ . -)');
      return;
    }

    setCheckStatus(regLoginStatus, 'pending', 'Проверяем логин...');
    loginCheckTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check?login=${encodeURIComponent(cleaned)}`);
        const json = await res.json().catch(() => ({}));
        if (regLoginInp.value !== cleaned) return;
        regChecks.loginOk = Boolean(json.loginAvailable);
        setCheckStatus(
          regLoginStatus,
          json.loginAvailable ? 'ok' : 'err',
          json.loginAvailable ? `✓ ${json.loginMessage || 'Логин свободен'}` : `✕ ${json.loginMessage || 'Логин занят'}`
        );
      } catch {
        setCheckStatus(regLoginStatus, '', '');
      }
    }, 280);
  });

  bindUzPhoneInput(regPhoneInp);
  regPhoneInp?.addEventListener('input', (e) => {
    const val = e.target.value;
    const digits = val.replace(/\D/g, '');
    clearTimeout(phoneCheckTimer);
    regChecks.phoneOk = false;

    if (!digits) {
      setCheckStatus(regPhoneStatus, '', '');
      return;
    }
    if (digits.length < 12) {
      setCheckStatus(regPhoneStatus, 'pending', 'Введите номер полностью...');
      return;
    }

    setCheckStatus(regPhoneStatus, 'pending', 'Проверяем номер...');
    phoneCheckTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check?phone=${encodeURIComponent(val)}`);
        const json = await res.json().catch(() => ({}));
        if (regPhoneInp.value !== val) return;
        regChecks.phoneOk = Boolean(json.phoneAvailable);
        setCheckStatus(
          regPhoneStatus,
          json.phoneAvailable ? 'ok' : 'err',
          json.phoneAvailable
            ? `✓ ${json.phoneMessage || 'Номер свободен'}`
            : `✕ ${json.phoneMessage || 'Этот номер уже зарегистрирован'}`
        );
      } catch {
        setCheckStatus(regPhoneStatus, '', '');
      }
    }, 280);
  });

  // Вход (поддерживает и обычных пользователей, и вход в админ-панель через admin / пароль)
  document.getElementById('userLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idVal = document.getElementById('authLoginId')?.value.trim() || '';
    const pwdVal = document.getElementById('authLoginPwd')?.value || '';
    const errBox = document.getElementById('authLoginError');
    const submitBtn = document.getElementById('authLoginSubmitBtn');
    if (errBox) {
      errBox.classList.remove('show');
      errBox.textContent = '';
    }
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: idVal, password: pwdVal })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Неверный логин или пароль');

      if (json.adminToken) {
        try {
          sessionStorage.setItem('mp_admin_token', json.adminToken);
        } catch {}
      }

      if (json.token && json.user) {
        setUserSession(json.token, json.user);
      }
      document.getElementById('userLoginForm')?.reset();
      showToast(
        json.user?.isAdmin
          ? 'Вы вошли как администратор · Админ-панель доступна в профиле'
          : `С возвращением, ${json.user?.fullName || 'друг'}!`
      );

      const pendingAction = state.postAuthAction;
      const returnRoute =
        pendingAction && state.postAuthReturnRoute && state.postAuthReturnRoute !== '/auth'
          ? state.postAuthReturnRoute
          : '/account';
      state.postAuthAction = null;
      state.postAuthReturnRoute = '/';

      navigateTo(returnRoute);
      if (typeof pendingAction === 'function') {
        setTimeout(() => pendingAction(), 80);
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || 'Ошибка входа';
        errBox.classList.add('show');
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Регистрация нового пользователя
  document.getElementById('userRegisterForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = document.getElementById('authRegName')?.value.trim() || '';
    const login = document.getElementById('authRegLogin')?.value.trim().toLowerCase() || '';
    const phone = document.getElementById('authRegPhone')?.value.trim() || '';
    const telegram = document.getElementById('authRegTg')?.value.trim() || '';
    const city = document.getElementById('authRegCity')?.value.trim() || 'г. Бухара';
    const password = document.getElementById('authRegPwd')?.value || '';
    const errBox = document.getElementById('authRegError');
    const submitBtn = document.getElementById('authRegSubmitBtn');
    if (errBox) {
      errBox.classList.remove('show');
      errBox.textContent = '';
    }
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, login, phone, telegram, city, password })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Не удалось создать аккаунт');

      setUserSession(json.token, json.user);
      document.getElementById('userRegisterForm')?.reset();
      setCheckStatus(regLoginStatus, '', '');
      setCheckStatus(regPhoneStatus, '', '');
      fireConfetti();
      showToast(`Добро пожаловать, ${json.user?.fullName || ''}!`);

      const pendingAction = state.postAuthAction;
      const returnRoute =
        pendingAction && state.postAuthReturnRoute && state.postAuthReturnRoute !== '/auth'
          ? state.postAuthReturnRoute
          : '/account';
      state.postAuthAction = null;
      state.postAuthReturnRoute = '/';

      navigateTo(returnRoute);
      if (typeof pendingAction === 'function') {
        setTimeout(() => pendingAction(), 80);
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || 'Ошибка регистрации';
        errBox.classList.add('show');
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

async function loadAndRenderAccountPage() {
  if (!state.user) {
    navigateTo('/auth', { skipPush: true });
    return;
  }
  renderAccountPage(true);
  try {
    const res = await userApiFetch('/api/account/orders');
    state.userOrders = Array.isArray(res.orders) ? res.orders : [];
    if (res.user) state.user = res.user;
  } catch {
    state.userOrders = [];
  }
  renderAccountPage(false);
}

function renderAccountPage(isLoadingOrders = false) {
  const root = document.getElementById('accountPageRoot');
  if (!root || !state.user) return;

  const u = state.user;
  const initials = String(u.fullName || 'MP')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'MP';

  const orders = state.userOrders || [];
  const favProducts = (state.products || []).filter((p) => state.favorites.includes(String(p._id)));

  const statusMeta = {
    new: { label: 'Новый', cls: 'st-new' },
    processing: { label: 'В работе', cls: 'st-processing' },
    shipped: { label: 'Отправлен', cls: 'st-shipped' },
    completed: { label: 'Выполнен', cls: 'st-completed' },
    cancelled: { label: 'Отменён', cls: 'st-cancelled' }
  };

  const cbCfg = getCashbackSettings();
  const cbBalance = Math.max(0, Math.round(Number(u.cashbackBalance) || 0));
  const cbHistory = Array.isArray(u.cashbackHistory) ? u.cashbackHistory : [];
  const cbHasMin = cbCfg.minRedeem > 0;
  const cbUnlocked = cbBalance > 0 && cbBalance >= cbCfg.minRedeem;
  const cbPct = cbHasMin ? Math.min(100, Math.round((cbBalance / cbCfg.minRedeem) * 100)) : cbBalance > 0 ? 100 : 0;
  const cbLeft = cbHasMin ? Math.max(0, cbCfg.minRedeem - cbBalance) : 0;

  const tgUser = (state.settings.telegram || 'memoryprint_uz').replace(/^@/, '');
  const tabTitles = {
    orders: 'Мои заказы',
    cashback: 'Мой кешбек',
    favorites: 'Избранное',
    profile: 'Личные данные',
    security: 'Безопасность'
  };

  let bodyHtml = '';

  if (state.accountTab === 'orders') {
    if (isLoadingOrders) {
      bodyHtml = `<div class="acc-empty-box"><i data-lucide="loader-2"></i><strong>Загружаем заказы...</strong></div>`;
    } else if (orders.length === 0) {
      bodyHtml = `
        <div class="acc-empty-box">
          <i data-lucide="shopping-bag"></i>
          <strong>Заказов пока нет</strong>
          <span>Оформленные заказы и индивидуальные заявки появятся здесь.</span>
          <button type="button" class="btn-primary" data-route="/catalog" style="margin-top:6px;">Открыть каталог</button>
        </div>`;
    } else {
      bodyHtml = `
        <div class="acc-orders-list">
          ${orders
            .map((ord) => {
              const st = statusMeta[ord.status] || statusMeta.new;
              const dateStr = ord.createdAt
                ? new Date(ord.createdAt).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : '';
              const items = Array.isArray(ord.items) ? ord.items : [];
              const canCancel = ord.status === 'new';
              const canRepeat = items.some((it) => Number(it.price) > 0 && it.productId);
              const tgOrderUrl = `https://t.me/${tgUser}?text=${encodeURIComponent(
                `Здравствуйте! Вопрос по заказу ${ord.orderNumber}`
              )}`;

              return `
                <article class="acc-order-card">
                  <div class="acc-order-top">
                    <div class="acc-order-id-wrap">
                      <span class="acc-order-num">Заказ #${escapeHtml(ord.orderNumber)}</span>
                      <span class="acc-order-date">${escapeHtml(dateStr)}${ord.city ? ` · ${escapeHtml(ord.city)}` : ''}</span>
                    </div>
                    <span class="acc-status-badge ${st.cls}">
                      <span class="acc-status-dot"></span>
                      ${st.label}
                    </span>
                  </div>

                  ${
                    items.length
                      ? `<div class="acc-order-items">
                          ${items
                            .map((it) => {
                              const matchedProd = (state.products || []).find(
                                (p) => String(p._id) === String(it.productId) || p.title === it.title
                              );
                              const thumb = matchedProd ? getProductPhotos(matchedProd)[0] || '' : '';
                              const lineTotal = Number(it.price) * (Number(it.qty) || 1);
                              return `
                              <div class="acc-order-item-row">
                                ${
                                  thumb && !isVideoUrl(thumb)
                                    ? `<img src="${escapeHtml(thumb)}" alt="" class="acc-order-thumb" loading="lazy" />`
                                    : `<div class="acc-order-thumb acc-order-thumb-ico"><i data-lucide="package"></i></div>`
                                }
                                <div class="acc-order-item-info">
                                  <strong class="acc-order-item-title">${escapeHtml(it.title)}</strong>
                                  <span class="acc-order-item-meta">${
                                    it.variant ? `${escapeHtml(it.variant)} · ` : ''
                                  }${Number(it.qty) || 1} шт.</span>
                                </div>
                                <strong class="acc-order-item-price">${
                                  lineTotal > 0 ? escapeHtml(formatPrice(lineTotal)) : 'По запросу'
                                }</strong>
                              </div>`;
                            })
                            .join('')}
                        </div>`
                      : ''
                  }

                  ${
                    ord.customDetails
                      ? `<div class="acc-order-notes">
                          <i data-lucide="message-square"></i>
                          <span>${escapeHtml(ord.customDetails)}</span>
                        </div>`
                      : ''
                  }

                  <div class="acc-order-total-row">
                    <span class="acc-order-total-lbl">Итого</span>
                    <div style="text-align:right;">
                      ${
                        Number(ord.cashbackUsed) > 0 && Number(ord.totalAmount) === 0
                          ? `<strong class="acc-order-total" style="color:#059669;">0 сум · Бесплатно за кешбек</strong>`
                          : `<strong class="acc-order-total">${
                              Number(ord.totalAmount) > 0 ? escapeHtml(formatPrice(ord.totalAmount)) : 'Индивидуальный расчёт'
                            }</strong>`
                      }
                      ${
                        Number(ord.cashbackUsed) > 0
                          ? `<div style="font-size:11.5px;color:#be185d;font-weight:700;">🎁 Оплачено кешбеком: −${escapeHtml(formatPrice(ord.cashbackUsed))}</div>`
                          : ''
                      }
                      ${
                        ord.cashbackAwarded && Number(ord.cashbackEarned) > 0
                          ? `<div style="font-size:11.5px;color:#059669;font-weight:700;">✨ Начислен кешбек: +${escapeHtml(formatPrice(ord.cashbackEarned))}</div>`
                          : ord.status !== 'cancelled' && ord.status !== 'completed' && Number(ord.totalAmount) > 0 && cbCfg.percent > 0
                            ? `<div style="font-size:11.5px;color:var(--ink-600);">После выполнения: +${escapeHtml(formatPrice(Math.round((Number(ord.totalAmount) * (ord.cashbackPercent ?? cbCfg.percent)) / 100)))} кешбеком</div>`
                            : ''
                      }
                    </div>
                  </div>

                  <div class="acc-order-actions">
                    ${
                      canRepeat
                        ? `<button type="button" class="acc-btn-soft" data-acc-repeat="${escapeHtml(ord._id)}">
                            <i data-lucide="rotate-ccw"></i> Повторить
                          </button>`
                        : ''
                    }
                    <a href="${escapeHtml(tgOrderUrl)}" target="_blank" rel="noopener" class="acc-btn-soft acc-btn-tg">
                      <i data-lucide="send"></i> Telegram
                    </a>
                    ${
                      canCancel
                        ? `<button type="button" class="acc-btn-cancel" data-acc-cancel="${escapeHtml(ord._id)}">
                            <i data-lucide="x"></i> Отменить
                          </button>`
                        : ''
                    }
                  </div>
                </article>`;
            })
            .join('')}
        </div>`;
    }
  } else if (state.accountTab === 'cashback') {
    bodyHtml = `
      <div class="acc-cb-hero ${cbUnlocked ? 'is-unlocked' : ''}">
        <div class="acc-cb-hero-top">
          <div>
            <span class="acc-cb-eyebrow"><i data-lucide="gift"></i> Накопительный кешбек ${cbCfg.percent}%</span>
            <div class="acc-cb-balance">${escapeHtml(formatPrice(cbBalance))}</div>
          </div>
          <span class="acc-cb-status-pill">
            ${
              cbUnlocked
                ? '✨ Доступно к списанию'
                : cbHasMin
                  ? `До порога: ${escapeHtml(formatPrice(cbLeft))}`
                  : 'Начисляем с заказов'
            }
          </span>
        </div>

        ${
          cbHasMin
            ? `<div class="acc-cb-progress-wrap">
                <div class="acc-cb-progress-bar"><span style="width:${cbPct}%"></span></div>
                <div class="acc-cb-progress-meta">
                  <span>Накоплено ${cbPct}%</span>
                  <span>Порог списания: ${escapeHtml(formatPrice(cbCfg.minRedeem))}</span>
                </div>
              </div>`
            : ''
        }

        <p class="acc-cb-desc">
          ${
            cbUnlocked
              ? 'Вы можете списать любую сумму из вашего кешбека при следующем заказе — как скидку или оплатить товар полностью бесплатно. Остаток сохранится на счёте.'
              : cbHasMin
                ? `После каждого выполненного заказа начисляется <b>${cbCfg.percent}%</b>. Кешбек суммируется и никогда не сгорает — накопите <b>${escapeHtml(formatPrice(cbCfg.minRedeem))}</b>, чтобы оплатить заказ со скидкой или забрать товар бесплатно!`
                : `После каждого выполненного заказа на ваш аккаунт автоматически начисляется <b>${cbCfg.percent}%</b>. Кешбек суммируется, никогда не сгорает и доступен для скидки или бесплатного товара на любую сумму!`
          }
        </p>

        ${
          cbUnlocked
            ? `<button type="button" class="btn-primary" data-route="/catalog" style="margin-top:10px;">
                <i data-lucide="shopping-bag"></i> Выбрать товар за кешбек
              </button>`
            : ''
        }
      </div>

      <div class="acc-cb-history-wrap">
        <h3 class="acc-cb-history-title">История операций</h3>
        ${
          cbHistory.length === 0
            ? `<div class="acc-empty-box" style="padding:26px 18px;">
                <i data-lucide="sparkles"></i>
                <strong>Операций пока нет</strong>
                <span>Оформите заказ — как только он будет выполнен, кешбек ${cbCfg.percent}% появится здесь.</span>
              </div>`
            : `<div class="acc-cb-history-list">
                ${cbHistory
                  .map((h) => {
                    const isPlus = Number(h.amount) > 0;
                    const dt = h.createdAt
                      ? new Date(h.createdAt).toLocaleString('ru-RU', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })
                      : '';
                    return `
                      <div class="acc-cb-hist-row">
                        <div class="acc-cb-hist-ico ${isPlus ? 'plus' : 'minus'}">
                          <i data-lucide="${h.type === 'refund' ? 'rotate-ccw' : isPlus ? 'arrow-down-left' : 'arrow-up-right'}"></i>
                        </div>
                        <div class="acc-cb-hist-copy">
                          <strong>${escapeHtml(h.note || (isPlus ? 'Начисление кешбека' : 'Списание кешбека'))}</strong>
                          <span>${escapeHtml(dt)}</span>
                        </div>
                        <strong class="acc-cb-hist-amt ${isPlus ? 'plus' : 'minus'}">
                          ${isPlus ? '+' : '−'}${escapeHtml(formatPrice(Math.abs(Number(h.amount) || 0)))}
                        </strong>
                      </div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>`;
  } else if (state.accountTab === 'favorites') {
    if (favProducts.length === 0) {
      bodyHtml = `
        <div class="acc-empty-box">
          <i data-lucide="heart"></i>
          <strong>Избранное пусто</strong>
          <span>Сохраняйте понравившиеся товары сердечком в каталоге.</span>
          <button type="button" class="btn-primary" data-route="/catalog" style="margin-top:6px;">Перейти в каталог</button>
        </div>`;
    } else {
      bodyHtml = `<div class="products-grid">${favProducts.map((p) => buildProductCardHtml(p, 'acc')).join('')}</div>`;
    }
  } else if (state.accountTab === 'security') {
    bodyHtml = `
      <form id="accPasswordForm" class="acc-clean-form">
        <div class="auth-field">
          <label for="accCurPwd">Текущий пароль</label>
          <div class="auth-input-wrap">
            <i data-lucide="lock"></i>
            <input type="password" id="accCurPwd" required placeholder="Введите текущий пароль" />
          </div>
        </div>
        <div class="auth-field">
          <label for="accNewPwd">Новый пароль (мин. 6 символов)</label>
          <div class="auth-input-wrap">
            <i data-lucide="key-round"></i>
            <input type="password" id="accNewPwd" required minlength="6" placeholder="Придумайте новый пароль" />
          </div>
        </div>
        <button type="submit" class="btn-primary acc-save-btn">
          <i data-lucide="check"></i> Обновить пароль
        </button>
      </form>`;
  } else {
    bodyHtml = `
      <form id="accProfileForm" class="acc-clean-form">
        <div class="auth-grid-2">
          <div class="auth-field">
            <label for="accProfName">Имя</label>
            <div class="auth-input-wrap">
              <i data-lucide="user"></i>
              <input type="text" id="accProfName" required value="${escapeHtml(u.fullName)}" />
            </div>
          </div>
          <div class="auth-field">
            <label for="accProfLogin">Логин</label>
            <div class="auth-input-wrap">
              <i data-lucide="at-sign"></i>
              <input type="text" id="accProfLogin" value="${escapeHtml(u.login || '')}" placeholder="ваш_логин" ${u.isAdmin ? 'readonly' : ''} autocapitalize="none" spellcheck="false" />
            </div>
          </div>
        </div>
        <div class="auth-grid-2">
          <div class="auth-field">
            <label for="accProfPhone">Телефон</label>
            <div class="auth-input-wrap">
              <i data-lucide="phone"></i>
              <input type="tel" id="accProfPhone" required value="${escapeHtml(u.phone)}" />
            </div>
          </div>
          <div class="auth-field">
            <label for="accProfTg">Telegram</label>
            <div class="auth-input-wrap">
              <i data-lucide="send"></i>
              <input type="text" id="accProfTg" value="${escapeHtml(u.telegram || '')}" placeholder="@username" />
            </div>
          </div>
        </div>
        <div class="auth-grid-2">
          <div class="auth-field">
            <label for="accProfCity">Город</label>
            <div class="auth-input-wrap">
              <i data-lucide="map-pin"></i>
              <input type="text" id="accProfCity" value="${escapeHtml(u.city || 'г. Бухара')}" />
            </div>
          </div>
          <div class="auth-field">
            <label for="accProfAddress">Адрес доставки</label>
            <div class="auth-input-wrap">
              <i data-lucide="home"></i>
              <input type="text" id="accProfAddress" value="${escapeHtml(u.address || '')}" placeholder="Улица, дом, ориентир" />
            </div>
          </div>
        </div>
        <button type="submit" class="btn-primary acc-save-btn">
          <i data-lucide="save"></i> Сохранить изменения
        </button>
      </form>`;
  }

  root.innerHTML = `
    <div class="acc-shell">
      <aside class="acc-sidebar">
        <div class="acc-profile-mini">
          <div class="acc-avatar">${escapeHtml(initials)}</div>
          <div class="acc-profile-copy">
            <h1>${escapeHtml(u.fullName)}</h1>
            <span>${escapeHtml(u.phone)}</span>
          </div>
        </div>

        <div class="acc-kpi-row">
          <div class="acc-kpi-box">
            <strong>${orders.length}</strong>
            <span>Заказов</span>
          </div>
          <div class="acc-kpi-box">
            <strong>${favProducts.length}</strong>
            <span>Избранное</span>
          </div>
        </div>

        <button type="button" class="acc-cb-sidebar-card ${cbUnlocked ? 'is-unlocked' : ''}" data-acc-tab="cashback">
          <div class="acc-cb-sb-top">
            <span><i data-lucide="gift"></i> Кешбек (${cbCfg.percent}%)</span>
            <strong>${escapeHtml(formatPrice(cbBalance))}</strong>
          </div>
          ${cbHasMin ? `<div class="acc-cb-sb-bar"><span style="width:${cbPct}%"></span></div>` : ''}
          <small>${
            cbUnlocked
              ? 'Можно списать любую сумму при заказе!'
              : cbHasMin
                ? `Ещё ${escapeHtml(formatPrice(cbLeft))} до списания`
                : `Начисляем ${cbCfg.percent}% после выполнения заказа`
          }</small>
        </button>

        ${
          u.isAdmin
            ? `<a href="/admin" class="acc-admin-cta">
                <span class="acc-admin-cta-l">
                  <i data-lucide="layout-dashboard"></i>
                  <span>Админ-панель</span>
                </span>
                <i data-lucide="arrow-up-right"></i>
              </a>`
            : ''
        }

        <nav class="acc-nav">
          <button type="button" class="acc-nav-item ${state.accountTab === 'orders' ? 'active' : ''}" data-acc-tab="orders">
            <i data-lucide="package"></i>
            <span>Мои заказы</span>
            ${orders.length ? `<em class="acc-nav-cnt">${orders.length}</em>` : ''}
          </button>
          <button type="button" class="acc-nav-item ${state.accountTab === 'cashback' ? 'active' : ''}" data-acc-tab="cashback">
            <i data-lucide="gift"></i>
            <span>Мой кешбек</span>
            <em class="acc-nav-cnt">${escapeHtml(cbBalance.toLocaleString('ru-RU'))}</em>
          </button>
          <button type="button" class="acc-nav-item ${state.accountTab === 'favorites' ? 'active' : ''}" data-acc-tab="favorites">
            <i data-lucide="heart"></i>
            <span>Избранное</span>
            ${favProducts.length ? `<em class="acc-nav-cnt">${favProducts.length}</em>` : ''}
          </button>
          <button type="button" class="acc-nav-item ${state.accountTab === 'profile' ? 'active' : ''}" data-acc-tab="profile">
            <i data-lucide="user-pen"></i>
            <span>Личные данные</span>
          </button>
          <button type="button" class="acc-nav-item ${state.accountTab === 'security' ? 'active' : ''}" data-acc-tab="security">
            <i data-lucide="shield-check"></i>
            <span>Безопасность</span>
          </button>
        </nav>

        <button type="button" class="acc-signout-link" id="accLogoutBtn">
          <i data-lucide="log-out"></i>
          <span>Выйти из аккаунта</span>
        </button>
      </aside>

      <div class="acc-content">
        <div class="acc-content-head">
          <h2>${escapeHtml(tabTitles[state.accountTab] || 'Мои заказы')}</h2>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;

  refreshIcons();

  root.querySelectorAll('[data-acc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.accountTab = btn.dataset.accTab;
      renderAccountPage(false);
    });
  });

  root.querySelector('#accLogoutBtn')?.addEventListener('click', () => {
    clearUserSession(true);
    navigateTo('/');
  });

  root.querySelectorAll('[data-acc-cancel]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.dataset.accCancel;
      if (!window.confirm('Отменить этот заказ?')) return;
      btn.disabled = true;
      try {
        const res = await userApiFetch(`/api/account/orders/${orderId}/cancel`, { method: 'POST' });
        const idx = state.userOrders.findIndex((o) => String(o._id) === String(orderId));
        if (idx >= 0 && res.order) state.userOrders[idx] = res.order;
        if (res.user) state.user = res.user;
        showToast(res.order?.cashbackRefunded ? 'Заказ отменён — кешбек возвращён на счёт' : 'Заказ отменён');
        renderAccountPage(false);
      } catch (err) {
        showToast(err.message || 'Не удалось отменить заказ');
        btn.disabled = false;
      }
    });
  });

  root.querySelectorAll('[data-acc-repeat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ord = state.userOrders.find((o) => String(o._id) === String(btn.dataset.accRepeat));
      if (!ord || !Array.isArray(ord.items)) return;
      let added = 0;
      ord.items.forEach((it) => {
        if (Number(it.price) > 0 && it.productId) {
          pushCartItem(String(it.productId), it.title, it.variant || '', Number(it.price), Number(it.qty) || 1, false);
          added++;
        }
      });
      if (added > 0) {
        showToast('Товары из заказа добавлены в корзину');
        openCartModal();
      }
    });
  });

  const profPhone = root.querySelector('#accProfPhone');
  bindUzPhoneInput(profPhone);

  root.querySelector('#accProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await userApiFetch('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: root.querySelector('#accProfName')?.value.trim(),
          login: root.querySelector('#accProfLogin')?.value.trim().toLowerCase(),
          phone: root.querySelector('#accProfPhone')?.value.trim(),
          telegram: root.querySelector('#accProfTg')?.value.trim(),
          city: root.querySelector('#accProfCity')?.value.trim(),
          address: root.querySelector('#accProfAddress')?.value.trim()
        })
      });
      if (res.user) {
        setUserSession(state.userToken, res.user);
        showToast('Данные профиля обновлены');
        renderAccountPage(false);
      }
    } catch (err) {
      showToast(err.message || 'Ошибка сохранения профиля');
    }
  });

  root.querySelector('#accPasswordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await userApiFetch('/api/account/password', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: root.querySelector('#accCurPwd')?.value || '',
          newPassword: root.querySelector('#accNewPwd')?.value || ''
        })
      });
      root.querySelector('#accPasswordForm')?.reset();
      showToast('Пароль успешно изменён');
    } catch (err) {
      showToast(err.message || 'Не удалось сменить пароль');
    }
  });
}
