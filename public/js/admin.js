/* ==========================================================================
   Memory Print v3.0 — Визуальная Админ-студия с живым предпросмотром карточек
   ========================================================================== */

const STUDIO_ICONS = [
  'heart',
  'contact-round',
  'book-open',
  'camera',
  'gift',
  'calendar-days',
  'sparkles',
  'puzzle',
  'graduation-cap',
  'file-text',
  'award',
  'key-round'
];

const COLOR_THEMES = [
  { id: 'pink', label: 'Нежно-розовый' },
  { id: 'amber', label: 'Тёплый персик' },
  { id: 'purple', label: 'Лавандовый' },
  { id: 'peach', label: 'Пудровый' },
  { id: 'mint', label: 'Мятный' },
  { id: 'sky', label: 'Небесный' },
  { id: 'rose', label: 'Яркая роза' }
];

const HERO_MOOD_PRESETS = {
  classic: {
    heroBadge: 'Маленькая деталь с большим смыслом',
    heroTitleStart: 'Memory Print —',
    heroTitleAccent: 'Воплощаем ваши идеи',
    heroTitleEnd: 'в жизнь!',
    heroAccentTheme: 'rose',
    heroSubtitle:
      'Современная типография и студия душевных фотоподарков в Узбекистане. Печатаем стильные визитки, фотокниги, полароиды, подарочные боксы и готовые PDF-материалы.',
    heroStampText: 'С любовью',
    heroQuoteText: 'Идеи, которые сохраняют ваши воспоминания',
    promoRibbonActive: false
  },
  holidays: {
    heroBadge: 'Время дарить тёплые эмоции близким',
    heroTitleStart: 'Подарки, которые',
    heroTitleAccent: 'трогают до глубины',
    heroTitleEnd: 'сердца!',
    heroAccentTheme: 'sunset',
    heroSubtitle:
      'Готовые подарочные боксы с атласной лентой, фотокниги, снимки Polaroid, именные открытки и брелоки с доставкой по всему Узбекистану.',
    heroStampText: 'Праздничная серия',
    heroQuoteText: 'Каждый бокс упакован вручную и готов к вручению',
    promoRibbonActive: true,
    promoRibbonText: 'Праздничная упаковка с лентой и именная открытка к подарочным наборам!'
  },
  wedding: {
    heroBadge: 'Для самых важных семейных событий',
    heroTitleStart: 'Сохраните вашу',
    heroTitleAccent: 'особенную историю',
    heroTitleEnd: 'навсегда!',
    heroAccentTheme: 'violet',
    heroSubtitle:
      'Премиальные свадебные и семейные фотокниги в твёрдой обложке, пригласительные в конвертах с печатью и нежные фотоальбомы.',
    heroStampText: 'Особый день',
    heroQuoteText: 'Семейные альбомы, которые передают из поколения в поколение',
    promoRibbonActive: true,
    promoRibbonText: 'Индивидуальная вёрстка разворотов фотокниги включена в заказ!'
  },
  kids: {
    heroBadge: 'Учёба и развитие с удовольствием',
    heroTitleStart: 'Яркие игры и',
    heroTitleAccent: 'обучающие наборы',
    heroTitleEnd: 'для детей!',
    heroAccentTheme: 'rose',
    heroSubtitle:
      'Развивающие игры на липучках, двуязычные карточки (узбекский + русский), детские фотоальбомы и мгновенные цифровые PDF-материалы.',
    heroStampText: 'Детям 1–7 лет',
    heroQuoteText: 'Плотная безопасная ламинация и добрые иллюстрации',
    promoRibbonActive: true,
    promoRibbonText: 'Мгновенная отправка электронных PDF-наборов в Telegram за 5 минут!'
  },
  business: {
    heroBadge: 'Полиграфия, которая привлекает клиентов',
    heroTitleStart: 'Стильное лицо',
    heroTitleAccent: 'вашего бренда',
    heroTitleEnd: 'за 1 день!',
    heroAccentTheme: 'berry',
    heroSubtitle:
      'Визитки на плотном картоне 300 г/м², флаеры, сертификаты для курсов, меню, брендированные стикеры для селлеров и корпоративные наборы.',
    heroStampText: 'Для бизнеса',
    heroQuoteText: 'Разработаем макет с логотипом и QR-кодом под ключ',
    promoRibbonActive: true,
    promoRibbonText: 'При заказе тиража визиток и флаеров — бесплатная проверка макета!'
  }
};

const ADMIN_TABS = ['products', 'banners', 'categories', 'prices', 'orders', 'users', 'settings'];

function getAdminTabFromPath() {
  const m = String(window.location.pathname || '').match(/^\/admin\/([a-z-]+)\/?$/i);
  if (m && ADMIN_TABS.includes(m[1])) return m[1];
  return 'products';
}

// Удаляем старый постоянный токен из localStorage, чтобы после закрытия/выхода всегда требовался повторный вход
try {
  localStorage.removeItem('mp_admin_token');
} catch {}

const adminState = {
  token: sessionStorage.getItem('mp_admin_token') || '',
  prodQuery: '',
  prodCatFilter: 'all',
  orderFilter: 'all',
  orderSort: 'newest',
  orderQuery: '',
  orderPage: 0,
  userQuery: '',
  userFilter: 'all',
  pendingDeleteAction: null,
  editorDirty: false,
  mobilePreviewPinned: localStorage.getItem('mp_admin_mobile_preview_pinned') !== '0',
  activeTab: getAdminTabFromPath(),
  data: {
    dbStatus: {},
    settings: {},
    categories: [],
    banners: [],
    products: [],
    priceGroups: [],
    orders: [],
    users: [],
    catalogGallerySheets: [],
    uploadedImages: []
  }
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(String(url || ''));
}

function formatFileSizeShort(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} КБ`;
  return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
}

function fmtSum(n) {
  return `${Number(n || 0).toLocaleString('ru-RU')} сум`;
}

function formatNumberSpaced(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('ru-RU');
}

function parseSpacedNumber(val) {
  const digits = String(val ?? '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

function makeAutoProductPriceLabel(priceNum) {
  const n = Number(priceNum) || 0;
  return n > 0 ? `от ${n.toLocaleString('ru-RU')} сум/шт` : 'по запросу';
}

function formatUzPhoneMask(rawValue) {
  let digits = String(rawValue || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('998')) {
    digits = digits.slice(3);
  } else if ((digits.startsWith('8') || digits.startsWith('0')) && digits.length > 9) {
    digits = digits.slice(1);
  }
  digits = digits.slice(0, 9);
  if (!digits.length) return '';
  let out = `+998 (${digits.slice(0, 2)}`;
  if (digits.length > 2) out += `) ${digits.slice(2, 5)}`;
  if (digits.length > 5) out += `-${digits.slice(5, 7)}`;
  if (digits.length > 7) out += `-${digits.slice(7, 9)}`;
  return out;
}

function bindAdminUzPhoneInput(el) {
  if (!el || el.dataset.uzPhoneBound) return;
  el.dataset.uzPhoneBound = '1';
  el.setAttribute('maxlength', '19');
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Backspace') return;
    const pos = el.selectionStart;
    if (pos !== el.selectionEnd || pos == null || pos <= 0) return;
    const val = el.value;
    if (/[\s()\-]/.test(val[pos - 1])) {
      e.preventDefault();
      let p = pos - 1;
      while (p > 0 && /[\s()\-]/.test(val[p - 1])) p--;
      const nextVal = p > 0 ? val.slice(0, p - 1) + val.slice(pos) : '';
      el.value = formatUzPhoneMask(nextVal);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}

function refreshAdminIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function showAdminToast(msg) {
  const box = document.getElementById('adminToast');
  const txt = document.getElementById('adminToastText');
  if (!box) return;
  if (txt) txt.textContent = msg;
  box.classList.add('show');
  clearTimeout(box._t);
  box._t = setTimeout(() => box.classList.remove('show'), 2500);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (adminState.token) {
    headers.Authorization = `Bearer ${adminState.token}`;
  }
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    logoutAdmin();
    throw new Error('Сессия завершена — войдите снова');
  }
  if (res.status === 413) {
    throw new Error('Файл слишком большой для сервера (413). Увеличьте client_max_body_size в Nginx.');
  }
  if (!res.ok) {
    throw new Error(json.error || 'Ошибка запроса');
  }
  return json;
}

const UPLOAD_CHUNK_SIZE = 700 * 1024; // 700 КБ — проходит даже через стандартный лимит 1 МБ в Nginx

async function uploadSingleFileWithChunking(file, onProgress = null) {
  if (file.size <= UPLOAD_CHUNK_SIZE) {
    if (onProgress) onProgress(100, true);
    const fd = new FormData();
    fd.append('photos', file);
    return await apiFetch('/api/admin/upload', { method: 'POST', body: fd });
  }

  const totalChunks = Math.ceil(file.size / UPLOAD_CHUNK_SIZE);
  const uploadId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  let lastRes = null;

  for (let idx = 0; idx < totalChunks; idx++) {
    const start = idx * UPLOAD_CHUNK_SIZE;
    const end = Math.min(file.size, start + UPLOAD_CHUNK_SIZE);
    const blob = file.slice(start, end);
    const isLast = idx === totalChunks - 1;
    if (onProgress) {
      const pct = Math.round(((idx + 1) / totalChunks) * 100);
      onProgress(pct, isLast);
    }

    const fd = new FormData();
    fd.append('uploadId', uploadId);
    fd.append('chunkIndex', String(idx));
    fd.append('totalChunks', String(totalChunks));
    fd.append('originalName', file.name || 'upload.bin');
    fd.append('mimetype', file.type || 'application/octet-stream');
    fd.append('chunk', blob, `chunk_${idx}.part`);

    lastRes = await apiFetch('/api/admin/upload-chunk', { method: 'POST', body: fd });
  }
  return lastRes;
}

async function uploadPhotoFile(fileInput, onUploaded) {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    showAdminToast('Загрузка и сжатие...');
    const res = await uploadSingleFileWithChunking(file);
    if (res?.url) {
      onUploaded(res.url);
      const item = Array.isArray(res.items) ? res.items[0] : null;
      if (item && item.originalSize > item.savedSize) {
        showAdminToast(`Сжато: ${formatFileSizeShort(item.originalSize)} → ${formatFileSizeShort(item.savedSize)}`);
      } else {
        showAdminToast(isVideoUrl(res.url) ? 'Видео загружено' : 'Фотография загружена');
      }
    }
  } catch (err) {
    showAdminToast(err.message);
  } finally {
    fileInput.value = '';
  }
}

async function uploadMultiplePhotoFiles(fileInput, onUploadedUrls, triggerBtn = null) {
  const files = Array.from(fileInput.files || []);
  if (!files.length) return;
  const prevBtnHtml = triggerBtn ? triggerBtn.innerHTML : '';
  const uploadedUrls = [];
  let totalOrig = 0;
  let totalSaved = 0;
  let lastError = '';

  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.classList.add('is-uploading');
  }

  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const isVid = /^video\//i.test(f.type || '') || /\.(mp4|webm|mov|m4v|mkv|3gp)$/i.test(f.name || '');
      const prefix = files.length > 1 ? `[${i + 1}/${files.length}] ` : '';

      const updateBtn = (pct, isLast) => {
        if (!triggerBtn) return;
        const label = isLast
          ? `${prefix}${isVid ? 'Сжатие видео...' : 'Сжатие фото...'}`
          : `${prefix}Загрузка ${pct}%...`;
        triggerBtn.innerHTML = `<i data-lucide="loader-2"></i> <span>${label}</span>`;
        refreshAdminIcons();
      };

      updateBtn(0, f.size <= UPLOAD_CHUNK_SIZE);

      try {
        const res = await uploadSingleFileWithChunking(f, updateBtn);
        const urls = Array.isArray(res?.urls) && res.urls.length ? res.urls : res?.url ? [res.url] : [];
        if (urls.length) {
          uploadedUrls.push(...urls);
          const items = Array.isArray(res.items) ? res.items : [];
          totalOrig += items.reduce((s, it) => s + (Number(it.originalSize) || 0), 0);
          totalSaved += items.reduce((s, it) => s + (Number(it.savedSize) || 0), 0);
        }
      } catch (err) {
        lastError = err.message || 'Ошибка загрузки файла';
      }
    }

    if (uploadedUrls.length) {
      onUploadedUrls(uploadedUrls);
      if (totalOrig > 0 && totalSaved > 0 && totalSaved < totalOrig) {
        showAdminToast(
          `Загружено (${uploadedUrls.length}): ${formatFileSizeShort(totalOrig)} → ${formatFileSizeShort(totalSaved)}`
        );
      } else {
        showAdminToast(`Загружено файлов: ${uploadedUrls.length}`);
      }
    }
    if (lastError && uploadedUrls.length < files.length) {
      showAdminToast(lastError);
    }
  } finally {
    fileInput.value = '';
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.classList.remove('is-uploading');
      triggerBtn.innerHTML = prevBtnHtml;
      refreshAdminIcons();
    }
  }
}

function getRandomCardTheme() {
  const pool = COLOR_THEMES.map((t) => t.id);
  return pool[Math.floor(Math.random() * pool.length)] || 'pink';
}

function getRandomBannerTheme() {
  const pool = ['rose', 'amber', 'violet', 'emerald'];
  return pool[Math.floor(Math.random() * pool.length)] || 'rose';
}

function syncMobileBarsVisibility(loggedIn) {
  const mh = document.getElementById('mobileAdminHeader');
  const mt = document.getElementById('mobileAdminTabbar');
  if (mh) mh.style.display = loggedIn ? '' : 'none';
  if (mt) mt.style.display = loggedIn ? '' : 'none';
}

const SETTINGS_FIELD_SECTION = {
  brandName: 'Контакты, Telegram и адрес',
  phoneDisplay: 'Контакты, Telegram и адрес',
  telegram: 'Контакты, Telegram и адрес',
  instagram: 'Контакты, Telegram и адрес',
  city: 'Контакты, Telegram и адрес',
  workingHours: 'Контакты, Telegram и адрес',
  cashbackPercent: 'Кешбек-программа',
  cashbackMinRedeem: 'Кешбек-программа',
  seasonTheme: 'Сезонное настроение сайта',
  seasonParticlesOff: 'Сезонное настроение сайта',
  heroTitleStart: 'Оформление главного экрана',
  heroTitleAccent: 'Оформление главного экрана',
  heroTitleEnd: 'Оформление главного экрана',
  heroSubtitle: 'Оформление главного экрана'
};

function readSettingsSnapshot() {
  const form = document.getElementById('settingsForm');
  const snap = {};
  if (!form) return snap;
  Object.keys(SETTINGS_FIELD_SECTION).forEach((name) => {
    const el = form.elements[name];
    if (!el) return;
    if (el.type === 'checkbox') snap[name] = Boolean(el.checked);
    else if (name === 'cashbackMinRedeem' || name === 'phoneDisplay') snap[name] = String(el.value || '').replace(/\D/g, '');
    else snap[name] = String(el.value || '').trim();
  });
  return snap;
}

function getDirtySettingsSections() {
  if (!adminState.settingsBaseline) return [];
  const cur = readSettingsSnapshot();
  const changed = new Set();
  Object.keys(SETTINGS_FIELD_SECTION).forEach((name) => {
    if (String(cur[name] ?? '') !== String(adminState.settingsBaseline[name] ?? '')) {
      changed.add(SETTINGS_FIELD_SECTION[name]);
    }
  });
  return Array.from(changed);
}

function syncSettingsDirtyUI() {
  const dirty = getDirtySettingsSections();
  const bar = document.getElementById('settingsTopBar');
  const notice = document.getElementById('settingsDirtyNotice');
  const hasDirty = dirty.length > 0;
  if (bar) bar.classList.toggle('is-dirty', hasDirty);
  if (notice) {
    notice.textContent = hasDirty
      ? `Не сохранено: ${dirty.join(', ')}`
      : 'Все изменения применяются на сайте сразу после сохранения';
  }
  document.querySelectorAll('#settingsForm [data-settings-section]').forEach((card) => {
    card.classList.toggle('is-section-dirty', dirty.includes(card.dataset.settingsSection));
  });
}

function resetSettingsFormToSaved() {
  populateSettingsForm();
}

function logoutAdmin(force = false) {
  if (!force) {
    const dirty = getDirtySettingsSections();
    if (dirty.length > 0) {
      openDeleteConfirmation({
        title: 'Есть несохранённые изменения',
        desc: `Вы изменили разделы: ${dirty.join(', ')}. Выйти без сохранения?`,
        icon: 'alert-triangle',
        confirmLabel: 'Выйти без сохранения',
        cancelLabel: 'Остаться',
        onConfirm: () => {
          adminState.settingsBaseline = null;
          logoutAdmin(true);
        }
      });
      return;
    }
  }
  adminState.editorDirty = false;
  adminState.settingsBaseline = null;
  window.location.replace('/account');
}

function switchAdminTab(tabName, updateUrl = true, force = false) {
  const safeTab = ADMIN_TABS.includes(tabName) ? tabName : 'products';
  if (!force && adminState.activeTab === 'settings' && safeTab !== 'settings') {
    const dirty = getDirtySettingsSections();
    if (dirty.length > 0) {
      openDeleteConfirmation({
        title: 'Сохранить изменения?',
        desc: `Вы изменили разделы: ${dirty.join(', ')}. Если перейти сейчас, правки потеряются.`,
        icon: 'alert-triangle',
        confirmLabel: 'Уйти без сохранения',
        cancelLabel: 'Остаться',
        onConfirm: () => {
          resetSettingsFormToSaved();
          switchAdminTab(safeTab, updateUrl, true);
        }
      });
      return;
    }
  }
  adminState.activeTab = safeTab;
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === safeTab);
  });
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
  document.getElementById(`tab-${safeTab}`)?.classList.add('active');
  if (updateUrl) {
    const targetPath = `/admin/${safeTab}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ tab: safeTab }, '', targetPath);
    }
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function loadAdminData() {
  try {
    const data = await apiFetch('/api/admin/bootstrap');
    adminState.data = data;
    document.getElementById('adminApp').style.display = 'grid';
    syncMobileBarsVisibility(true);
    const initialTab = getAdminTabFromPath();
    switchAdminTab(initialTab, false);
    const targetPath = `/admin/${initialTab}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({ tab: initialTab }, '', targetPath);
    }
    renderDashboard();
  } catch {
    logoutAdmin();
  }
}

function renderStatusBadge(isActive, labelOn = 'Активен', labelOff = 'Скрыт') {
  return isActive
    ? `<span class="ui-badge green"><i data-lucide="check-circle-2"></i> ${esc(labelOn)}</span>`
    : `<span class="ui-badge muted"><i data-lucide="eye-off"></i> ${esc(labelOff)}</span>`;
}

function renderBannerTypeBadge(type) {
  const map = {
    discount: { cls: 'rose', icon: 'percent', label: 'Скидка / Акция' },
    promo: { cls: 'amber', icon: 'gift', label: 'Подарок / Комбо' },
    vacancy: { cls: 'violet', icon: 'briefcase', label: 'Вакансия' },
    news: { cls: 'blue', icon: 'sparkles', label: 'Новинка' }
  };
  const cfg = map[type] || map.discount;
  return `<span class="ui-badge ${cfg.cls}"><i data-lucide="${cfg.icon}"></i> ${cfg.label}</span>`;
}

function renderDashboard() {
  const d = adminState.data;
  const setCount = (id, n) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(n);
  };
  setCount('statProducts', (d.products || []).length);
  setCount('statCategories', (d.categories || []).length);
  setCount('statBanners', (d.banners || []).length);
  setCount('statPrices', (d.priceGroups || []).length);
  setCount('statOrders', (d.orders || []).length);
  setCount('statUsers', (d.users || []).length);

  const isOk = Boolean(d.dbStatus?.connected);
  ['mobileDbDot', 'desktopDbDot'].forEach((id) => {
    const dot = document.getElementById(id);
    if (dot) {
      dot.className = `db-dot-indicator ${isOk ? 'ok' : 'warn'}`;
      dot.title = isOk ? 'MongoDB подключена' : d.dbStatus?.error || 'Автономный режим';
    }
  });
  ['mobileDbText', 'desktopDbText'].forEach((id) => {
    const txt = document.getElementById(id);
    if (txt) txt.textContent = isOk ? 'MongoDB активна' : 'Локальная БД';
  });

  renderProductsTable();
  renderBannersTable();
  renderCategoriesTable();
  renderPricesList();
  renderOrdersTable();
  renderUsersTable();
  populateSettingsForm();
  refreshAdminIcons();
}

// ==================== 1. FAST PRODUCT CREATOR WITH VISUAL CARDS & LIVE PREVIEW ====================
function renderProductsTable() {
  const grid = document.getElementById('productsCardsGrid');
  const catPills = document.getElementById('adminProdCatPills');
  if (!grid) return;

  const allProds = adminState.data.products || [];
  const cats = adminState.data.categories || [];
  const q = adminState.prodQuery.trim().toLowerCase();

  if (catPills) {
    const activeCatObj = cats.find((c) => c.slug === adminState.prodCatFilter);
    const activeCount = activeCatObj
      ? allProds.filter((p) => p.categorySlug === activeCatObj.slug).length
      : allProds.length;

    const lblEl = document.getElementById('adminCatPickerLabel');
    const cntEl = document.getElementById('adminCatPickerCount');
    const resetBtn = document.getElementById('adminCatResetBtn');
    if (lblEl) lblEl.textContent = activeCatObj ? activeCatObj.name : 'Все разделы';
    if (cntEl) cntEl.textContent = String(activeCount);
    if (resetBtn) resetBtn.style.display = activeCatObj ? 'inline-flex' : 'none';

    const allRow = `
      <button type="button" class="admin-cat-opt ${adminState.prodCatFilter === 'all' ? 'active' : ''}" data-admin-pcat="all">
        <span class="admin-cat-opt-left">
          <span class="admin-cat-opt-ico"><i data-lucide="layout-grid"></i></span>
          <span class="admin-cat-opt-name">Все разделы</span>
        </span>
        <span class="admin-cat-opt-cnt">${allProds.length}</span>
      </button>
    `;
    const cRows = cats.length
      ? cats
          .map((c) => {
            const cnt = allProds.filter((p) => p.categorySlug === c.slug).length;
            return `
              <button type="button" class="admin-cat-opt ${adminState.prodCatFilter === c.slug ? 'active' : ''}" data-admin-pcat="${esc(c.slug)}">
                <span class="admin-cat-opt-left">
                  <span class="admin-cat-opt-ico"><i data-lucide="${esc(c.icon || 'sparkles')}"></i></span>
                  <span class="admin-cat-opt-name">${esc(c.name)}</span>
                </span>
                <span class="admin-cat-opt-cnt">${cnt}</span>
              </button>
            `;
          })
          .join('')
      : `<div style="grid-column:1/-1; padding:10px 12px; font-size:12px; color:var(--ink-500); text-align:center;">Категорий пока нет — создайте их во вкладке «Разделы».</div>`;
    catPills.innerHTML = allRow + cRows;
  }

  const list = allProds.filter((p) => {
    const matchCat = adminState.prodCatFilter === 'all' || p.categorySlug === adminState.prodCatFilter;
    const matchQ =
      !q ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.categoryName || '').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  if (list.length === 0) {
    const emptyMsg =
      allProds.length === 0
        ? 'Товаров пока нет — нажмите «Добавить товар».'
        : 'По вашему запросу товаров не найдено.';
    grid.innerHTML = `<div class="admin-empty-state">${emptyMsg}</div>`;
    refreshAdminIcons();
    return;
  }

  grid.innerHTML = list
    .map((p) => {
      const photos = Array.isArray(p.images) && p.images.length
        ? p.images.filter(Boolean)
        : p.image
        ? [p.image]
        : p.catalogSheet
        ? [p.catalogSheet]
        : [];
      const mainPhoto = photos[0] || '';
      const hasPhoto = Boolean(mainPhoto);
      const theme = esc(p.themeColor || 'pink');
      const isActive = p.active !== false;
      const catLabel = esc(
        p.categoryName || cats.find((c) => c.slug === p.categorySlug)?.shortName || 'Каталог'
      );

      return `
        <article class="admin-store-card ${isActive ? '' : 'is-hidden-prod'}">
          <div class="admin-card-visual live-prod-visual theme-${theme} ${hasPhoto ? 'has-photo' : ''}" data-edit-product="${esc(p._id)}" title="Нажмите для редактирования">
            ${p.badge ? `<span class="live-prod-badge">${esc(p.badge)}</span>` : ''}
            ${
              photos.length > 1
                ? `<span class="admin-photo-count-pill"><i data-lucide="images"></i> ${photos.length}</span>`
                : ''
            }
            <span
              class="admin-status-dot ${isActive ? 'is-on' : 'is-off'}"
              title="${isActive ? 'Показывается на витрине' : 'Скрыт с витрины'}"
            >
              <i data-lucide="${isActive ? 'check' : 'eye-off'}"></i>
            </span>

            ${
              hasPhoto
                ? isVideoUrl(mainPhoto)
                  ? `<video src="${esc(mainPhoto)}#t=0.1" muted playsinline preload="metadata"></video>
                     <span class="media-video-pill"><i data-lucide="play"></i> Видео</span>`
                  : `<img src="${esc(mainPhoto)}" alt="${esc(p.title)}" loading="lazy" />`
                : `
                  <div class="live-prod-icon">
                    <i data-lucide="${esc(p.icon || 'camera')}"></i>
                  </div>
                  <span class="admin-card-cat-chip">${catLabel}</span>
                `
            }
          </div>

          <div class="admin-card-body">
            <h3 class="admin-card-title" data-edit-product="${esc(p._id)}">${esc(p.title)}</h3>
            <p class="admin-card-desc">${esc(p.description || 'Без описания')}</p>

            <div class="admin-card-price-row">
              <span class="admin-card-price">${esc(p.priceLabel)}</span>
              <span class="admin-card-status-text ${isActive ? 'on' : 'off'}">
                ${isActive ? 'На витрине' : 'Скрыт'}
              </span>
            </div>

            <div class="admin-card-actions">
              <button type="button" class="btn btn-outline admin-card-edit-btn" data-edit-product="${esc(p._id)}">
                <i data-lucide="pencil"></i>
                <span>Изменить</span>
              </button>
              <button type="button" class="btn btn-danger admin-card-del-btn" data-del-product="${esc(p._id)}" title="Удалить товар">
                <i data-lucide="trash-2"></i>
                <span>Удалить</span>
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  refreshAdminIcons();
}

function openProductModal(item = null) {
  const cats = adminState.data.categories || [];
  const initialImages = Array.isArray(item?.images) && item.images.length
    ? item.images.filter(Boolean)
    : item?.image
    ? [item.image]
    : item?.catalogSheet
    ? [item.catalogSheet]
    : [];

  const chosenCatInit = cats.find((c) => c.slug === (item?.categorySlug || cats[0]?.slug));
  const initIsCustom = Boolean(item?.isCustomOnly);
  const initialPrice = initIsCustom ? 0 : Number(item?.price || 15000);

  const draft = {
    title: item?.title || '',
    categorySlug: item?.categorySlug || cats[0]?.slug || 'vizitki-i-flaery',
    badge: item ? String(item.badge || '').trim() : '',
    price: initialPrice,
    priceLabel: initIsCustom ? 'По запросу' : makeAutoProductPriceLabel(initialPrice),
    description: item?.description || '',
    images: [...initialImages],
    previewPhotoIdx: 0,
    cardStyle: 'photo',
    themeColor: item?.themeColor || getRandomCardTheme(),
    icon: item?.icon || chosenCatInit?.icon || 'camera',
    isCustomOnly: initIsCustom,
    customHint: String(item?.customHint || ''),
    customFields: Array.isArray(item?.customFields) ? item.customFields.filter(Boolean) : [],
    variants: Array.isArray(item?.variants) ? item.variants.map((v) => ({ ...v })) : []
  };

  const badgesPreset = ['', 'Хит продаж', 'Новинка', 'Подарок', 'Для бизнеса', 'Премиум', 'PDF набор'];
  const customFieldPresets = [
    'Формат / размер',
    'Количество (тираж)',
    'Имя / надпись',
    'Бюджет',
    'Дата / срок',
    'Пожелания по дизайну'
  ];

  const html = `
    <div class="studio-split">
      <!-- ЗАКРЕПЛЁННОЕ СВЕРХУ ЖИВОЕ ПРЕВЬЮ КАРТОЧКИ (1-В-1 КАК НА САЙТЕ) -->
      <div class="studio-preview-pane">
        <div class="preview-label-top">
          <span><i data-lucide="eye"></i> Так карточка выглядит на сайте</span>
          <span class="preview-live-hint">Живое превью</span>
        </div>
        <div id="liveProductCardPreview"></div>
      </div>

      <form id="productStudioForm" style="display:grid; gap:12px;">
        <div class="field">
          <label>Название товара или услуги *</label>
          <textarea id="pTitleInp" class="auto-wrap-input" rows="2" required placeholder="Например: Свадебная фотокнига A4">${esc(draft.title)}</textarea>
        </div>

        <div class="form-grid-admin">
          <div class="field">
            <label>Категория</label>
            <div class="mp-select admin-full-select" id="pCatDropdown">
              <button type="button" class="mp-select-trigger" id="pCatTrigger" aria-expanded="false">
                <span class="mp-select-left">
                  <i data-lucide="${esc(chosenCatInit?.icon || 'layers')}" id="pCatTriggerIco"></i>
                  <span id="pCatTriggerLabel">${esc(chosenCatInit?.name || (cats[0]?.name || 'Без категории'))}</span>
                </span>
                <i data-lucide="chevron-down" class="mp-select-chev"></i>
              </button>
              <div class="mp-select-menu" id="pCatMenu">
                ${
                  cats.length
                    ? cats
                        .map(
                          (c) => `
                          <button type="button" class="mp-select-opt ${draft.categorySlug === c.slug ? 'active' : ''}" data-pcat-val="${esc(c.slug)}" data-pcat-ico="${esc(c.icon || 'layers')}" data-pcat-name="${esc(c.name)}">
                            <span>${esc(c.name)}</span><i data-lucide="check"></i>
                          </button>`
                        )
                        .join('')
                    : `<div style="padding:8px 10px;font-size:12px;color:var(--ink-500);">Создайте раздел во вкладке «Разделы»</div>`
                }
              </div>
            </div>
          </div>

          <div class="field" id="pPriceFieldWrap" style="display:${draft.isCustomOnly ? 'none' : 'grid'};">
            <label>Цена (от сум/шт) *</label>
            <div class="price-input-with-suffix">
              <input
                type="text"
                inputmode="numeric"
                id="pPriceInp"
                value="${esc(formatNumberSpaced(draft.price))}"
                ${draft.isCustomOnly ? '' : 'required'}
                placeholder="15 000"
              />
              <span class="input-unit-suffix">сум/шт</span>
            </div>
          </div>
        </div>

        <!-- МИНИМАЛИСТИЧНЫЙ БЛОК: ИНДИВИДУАЛЬНЫЙ ТОВАР БЕЗ ЦЕНЫ -->
        <div class="cf-card ${draft.isCustomOnly ? 'is-on' : ''}" id="pCustomCardWrap">
          <label class="cf-toggle-row">
            <input type="checkbox" id="pCustomCheck" ${draft.isCustomOnly ? 'checked' : ''} />
            <span class="cf-toggle-copy">
              <strong>Индивидуальный товар (без цены)</strong>
              <small>Вместо корзины — заявка с полями под этот товар</small>
            </span>
            <span class="cf-switch" aria-hidden="true"></span>
          </label>

          <div id="pCustomConfigBox" class="cf-body" style="display:${draft.isCustomOnly ? 'grid' : 'none'};">
            <div class="cf-group">
              <span class="cf-mini-lbl">Подсказка клиенту</span>
              <input type="text" id="pCustomHintInp" class="cf-input" value="${esc(draft.customHint)}" placeholder="Например: Укажите размер и тираж — рассчитаем цену" />
            </div>

            <div class="cf-group">
              <span class="cf-mini-lbl">Что спросить у клиента</span>
              <div class="cf-presets" id="pCustomFieldPresetsRow">
                ${customFieldPresets
                  .map(
                    (pf) =>
                      `<button type="button" class="cf-chip ${draft.customFields.includes(pf) ? 'active' : ''}" data-add-cfield="${esc(pf)}">${esc(pf)}</button>`
                  )
                  .join('')}
              </div>
              <div class="cf-rows" id="pCustomFieldsList"></div>
              <button type="button" class="cf-add-btn" id="pAddCustomFieldBtn">
                <i data-lucide="plus"></i> Добавить своё поле
              </button>
            </div>
          </div>
        </div>

        <!-- НЕСКОЛЬКО ФОТО И ВИДЕО ТОВАРА -->
        <div class="field">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <label>Фото и видео товара (можно добавить несколько)</label>
            <span id="pPhotosCountBadge" style="font-size:11px;font-weight:800;color:var(--rose-600);"></span>
          </div>

          <div class="multi-photos-manager">
            <div class="multi-photos-grid" id="pPhotosThumbsGrid"></div>
            <button type="button" class="photo-add-tile-btn" id="pAddPhotosBtn">
              <i data-lucide="image-plus"></i>
              <span>+ Добавить фото или видео (сжатие автоматически)</span>
            </button>
          </div>
          <input type="file" id="pFileInput" accept="image/*,video/*" multiple style="display:none;" />
        </div>

        <div class="field">
          <label>Бейдж на карточку (по умолчанию — без бейджа)</label>
          <div class="chips-row" id="pBadgesRow">
            ${badgesPreset
              .map(
                (b) => `
                <button type="button" class="quick-pick-chip ${draft.badge === b ? 'active' : ''}" data-pbadge="${esc(b)}">
                  ${b ? esc(b) : 'Без бейджа'}
                </button>`
              )
              .join('')}
          </div>
        </div>

        <div class="field">
          <label>Короткое описание</label>
          <textarea id="pDescInp" rows="2" placeholder="Материалы, размеры, упаковка или сроки изготовления...">${esc(
            draft.description
          )}</textarea>
        </div>

        <!-- Дополнительные функции: варианты размера / цены -->
        <details class="compact-extra-details" id="pVariantsDetails" style="display:${draft.isCustomOnly ? 'none' : ''};" ${draft.variants.length > 0 ? 'open' : ''}>
          <summary>
            <span><i data-lucide="sliders-horizontal"></i> Варианты размера / тиража (${draft.variants.length})</span>
            <i data-lucide="chevron-down"></i>
          </summary>
          <div style="margin-top:10px; display:grid; gap:10px;">
            <div class="dyn-rows-list" id="pVariantsList"></div>
            <button type="button" class="btn btn-outline" id="pAddVariantBtn" style="justify-self:start;">
              <i data-lucide="plus"></i> Добавить вариант цены / формата
            </button>
          </div>
        </details>

        <button type="submit" class="btn btn-rose" style="padding:13px; font-size:13.5px;">
          <i data-lucide="check-circle-2"></i> ${item ? 'Сохранить изменения' : 'Опубликовать товар'}
        </button>
      </form>
    </div>
  `;

  showEditorModal(item ? 'Редактирование товара' : 'Новый товар', html);

  const renderPhotosGrid = () => {
    const gridEl = document.getElementById('pPhotosThumbsGrid');
    const countEl = document.getElementById('pPhotosCountBadge');
    if (countEl) {
      const videoCount = draft.images.filter(isVideoUrl).length;
      const photoCount = draft.images.length - videoCount;
      const parts = [];
      if (photoCount > 0) parts.push(`${photoCount} фото`);
      if (videoCount > 0) parts.push(`${videoCount} видео`);
      countEl.textContent = parts.length ? parts.join(' · ') : 'Пока без медиа';
    }
    if (!gridEl) return;

    if (draft.images.length === 0) {
      gridEl.style.display = 'none';
      gridEl.innerHTML = '';
      return;
    }

    gridEl.style.display = 'grid';
    if (draft.previewPhotoIdx >= draft.images.length) {
      draft.previewPhotoIdx = 0;
    }

    gridEl.innerHTML = draft.images
      .map(
        (url, idx) => `
        <div class="photo-thumb-item ${idx === draft.previewPhotoIdx ? 'is-active' : ''}" data-photo-select="${idx}">
          ${
            isVideoUrl(url)
              ? `<video src="${esc(url)}#t=0.1" muted playsinline preload="metadata"></video>
                 <span class="thumb-video-badge"><i data-lucide="play"></i></span>`
              : `<img src="${esc(url)}" alt="Фото ${idx + 1}" />`
          }
          ${
            idx === 0
              ? `<span class="photo-main-tag">Главное</span>`
              : `<button type="button" class="photo-make-main-btn" data-photo-main="${idx}" title="Сделать главным">В начало</button>`
          }
          <button type="button" class="photo-remove-btn" data-photo-del="${idx}" title="Удалить файл">
            <i data-lucide="x"></i>
          </button>
        </div>
      `
      )
      .join('');
    refreshAdminIcons();
  };

  const renderVariantsRows = () => {
    const wrap = document.getElementById('pVariantsList');
    if (!wrap) return;
    wrap.innerHTML = draft.variants
      .map(
        (v, idx) => `
        <div class="dyn-row">
          <input type="text" placeholder="Вариант (напр. Формат A4)" value="${esc(v.label)}" data-vlabel="${idx}" />
          <div class="price-input-with-suffix">
            <input type="text" inputmode="numeric" placeholder="15 000" value="${esc(formatNumberSpaced(v.price || 0))}" data-vprice="${idx}" />
            <span class="input-unit-suffix">сум</span>
          </div>
          <button type="button" class="btn btn-danger dyn-del-btn" data-vdel="${idx}" title="Удалить вариант"><i data-lucide="trash-2"></i></button>
        </div>`
      )
      .join('');
    refreshAdminIcons();
    autoSizeWrapInputs(wrap);
  };

  const renderLiveProductPreview = () => {
    const box = document.getElementById('liveProductCardPreview');
    if (!box) return;
    const catObj = cats.find((c) => c.slug === draft.categorySlug);
    const catName = catObj ? catObj.shortName || catObj.name : 'Каталог';
    const activePhoto = draft.images[draft.previewPhotoIdx] || draft.images[0] || '';
    const hasPhoto = Boolean(activePhoto);
    draft.priceLabel = makeAutoProductPriceLabel(draft.price);

    box.innerHTML = `
      <div class="live-prod-card live-prod-storefront-replica">
        <div class="live-prod-visual theme-${esc(draft.themeColor)} ${hasPhoto ? 'has-photo' : ''}">
          ${draft.badge ? `<span class="live-prod-badge">${esc(draft.badge)}</span>` : ''}
          <span class="live-prod-fav-circle"><i data-lucide="heart"></i></span>
          ${
            draft.images.length > 1
              ? `<span class="admin-photo-count-pill"><i data-lucide="images"></i> ${draft.previewPhotoIdx + 1}/${draft.images.length}</span>`
              : ''
          }
          ${
            hasPhoto
              ? isVideoUrl(activePhoto)
                ? `<video src="${esc(activePhoto)}" muted loop autoplay playsinline preload="metadata"></video>
                   <span class="media-video-pill"><i data-lucide="play"></i> Видео</span>`
                : `<img src="${esc(activePhoto)}" alt="" />`
              : `<div class="live-prod-icon"><i data-lucide="image-plus"></i></div>
                 <span style="background:rgba(255,255,255,0.92);padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;color:var(--ink-700);">${esc(catName)}</span>`
          }
        </div>
        ${
          draft.images.length > 1
            ? `<div class="preview-dots-row" style="justify-content:center;display:flex;margin:-4px 0 6px;">
                ${draft.images
                  .map(
                    (_, i) =>
                      `<button type="button" class="preview-photo-dot ${i === draft.previewPhotoIdx ? 'active' : ''}" data-preview-dot="${i}" aria-label="Фото ${i + 1}"></button>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        <strong class="live-prod-title">
          ${esc(draft.title || 'Название вашего товара')}
        </strong>
        <p class="live-prod-desc">
          ${esc(draft.description || 'Короткое описание материалов, формата или комплектации.')}
        </p>
        ${
          !draft.isCustomOnly && draft.variants.length > 0
            ? `<div style="width:100%;padding:5px 9px;border-radius:999px;border:1px solid #f0d5e0;background:#fff9fb;font-size:11px;font-weight:700;margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;gap:6px;color:var(--ink-800);">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(draft.variants[0].label || fmtSum(draft.variants[0].price))}</span>
                <i data-lucide="chevron-down" style="width:12px;height:12px;color:var(--rose-500);flex-shrink:0;"></i>
              </div>`
            : ''
        }
        <div class="live-prod-bottom">
          <strong class="live-prod-price-text">
            ${esc(draft.isCustomOnly ? 'По запросу' : draft.priceLabel)}
          </strong>
          <div style="display:flex;align-items:center;gap:5px;">
            ${
              draft.isCustomOnly
                ? `<span class="btn btn-rose" style="padding:6px 10px;font-size:11px;pointer-events:none;border-radius:9px;">
                     <i data-lucide="sparkles"></i> Заказать
                   </span>`
                : `<span class="live-prod-tg-mini"><i data-lucide="send"></i></span>
                   <span class="btn btn-rose" style="padding:6px 10px;font-size:11px;pointer-events:none;border-radius:9px;">
                     <i data-lucide="plus"></i> В заказ
                   </span>`
            }
          </div>
        </div>
      </div>
    `;
    refreshAdminIcons();
  };

  const syncPresetChips = () => {
    document.querySelectorAll('#pCustomFieldPresetsRow [data-add-cfield]').forEach((chip) => {
      chip.classList.toggle('active', draft.customFields.includes(chip.dataset.addCfield));
    });
  };

  const renderCustomFieldsRows = () => {
    const wrap = document.getElementById('pCustomFieldsList');
    syncPresetChips();
    if (!wrap) return;
    if (!draft.customFields.length) {
      wrap.innerHTML = `<div class="cf-empty">Если поля не выбраны — клиент увидит обычное поле «Пожелания».</div>`;
      return;
    }
    wrap.innerHTML = draft.customFields
      .map(
        (label, idx) => `
        <div class="cf-row">
          <input type="text" class="cf-input" placeholder="Название поля (напр. Возраст ребёнка)" value="${esc(label)}" data-cfield-idx="${idx}" />
          <button type="button" class="cf-del-btn" data-cfield-del="${idx}" title="Удалить поле" aria-label="Удалить поле"><i data-lucide="x"></i></button>
        </div>`
      )
      .join('');
    refreshAdminIcons();
  };

  renderPhotosGrid();
  renderVariantsRows();
  renderCustomFieldsRows();
  renderLiveProductPreview();

  // Live bindings
  document.getElementById('liveProductCardPreview')?.addEventListener('click', (e) => {
    const dot = e.target.closest('[data-preview-dot]');
    if (!dot) return;
    draft.previewPhotoIdx = Number(dot.dataset.previewDot) || 0;
    renderPhotosGrid();
    renderLiveProductPreview();
  });

  document.getElementById('pTitleInp')?.addEventListener('input', (e) => {
    draft.title = e.target.value;
    renderLiveProductPreview();
  });
  const pCatDrop = document.getElementById('pCatDropdown');
  document.getElementById('pCatTrigger')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = pCatDrop?.classList.toggle('open');
    document.getElementById('pCatTrigger')?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  document.getElementById('pCatMenu')?.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-pcat-val]');
    if (!opt) return;
    draft.categorySlug = opt.dataset.pcatVal;
    const foundCat = cats.find((c) => c.slug === draft.categorySlug);
    if (foundCat?.icon) draft.icon = foundCat.icon;
    const lbl = document.getElementById('pCatTriggerLabel');
    if (lbl) lbl.textContent = opt.dataset.pcatName || foundCat?.name || '';
    const ico = document.getElementById('pCatTriggerIco');
    if (ico && opt.dataset.pcatIco) ico.setAttribute('data-lucide', opt.dataset.pcatIco);
    pCatDrop?.querySelectorAll('[data-pcat-val]').forEach((b) => b.classList.toggle('active', b === opt));
    pCatDrop?.classList.remove('open');
    document.getElementById('pCatTrigger')?.setAttribute('aria-expanded', 'false');
    refreshAdminIcons();
    renderLiveProductPreview();
  });
  document.getElementById('editorModal')?.addEventListener('click', (e) => {
    if (pCatDrop && !e.target.closest('#pCatDropdown')) {
      pCatDrop.classList.remove('open');
      document.getElementById('pCatTrigger')?.setAttribute('aria-expanded', 'false');
    }
  });
  document.getElementById('pPriceInp')?.addEventListener('input', (e) => {
    const num = parseSpacedNumber(e.target.value);
    draft.price = num;
    draft.priceLabel = makeAutoProductPriceLabel(num);
    e.target.value = num > 0 ? formatNumberSpaced(num) : '';
    renderLiveProductPreview();
  });
  document.getElementById('pDescInp')?.addEventListener('input', (e) => {
    draft.description = e.target.value;
    renderLiveProductPreview();
  });

  document.getElementById('pBadgesRow')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-pbadge]');
    if (!chip) return;
    const val = chip.dataset.pbadge || '';
    draft.badge = draft.badge === val && val !== '' ? '' : val;
    document.querySelectorAll('[data-pbadge]').forEach((b) => b.classList.toggle('active', b.dataset.pbadge === draft.badge));
    renderLiveProductPreview();
  });

  const fileInp = document.getElementById('pFileInput');
  const addPhotosBtn = document.getElementById('pAddPhotosBtn');
  addPhotosBtn?.addEventListener('click', () => fileInp?.click());

  fileInp?.addEventListener('change', () => {
    uploadMultiplePhotoFiles(
      fileInp,
      (urls) => {
        draft.images.push(...urls);
        draft.previewPhotoIdx = draft.images.length - urls.length;
        renderPhotosGrid();
        renderLiveProductPreview();
      },
      addPhotosBtn
    );
  });

  document.getElementById('pPhotosThumbsGrid')?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-photo-del]');
    if (delBtn) {
      e.stopPropagation();
      const idx = Number(delBtn.dataset.photoDel);
      draft.images.splice(idx, 1);
      draft.previewPhotoIdx = Math.max(0, Math.min(draft.previewPhotoIdx, draft.images.length - 1));
      renderPhotosGrid();
      renderLiveProductPreview();
      return;
    }

    const mainBtn = e.target.closest('[data-photo-main]');
    if (mainBtn) {
      e.stopPropagation();
      const idx = Number(mainBtn.dataset.photoMain);
      if (idx > 0 && idx < draft.images.length) {
        const [picked] = draft.images.splice(idx, 1);
        draft.images.unshift(picked);
        draft.previewPhotoIdx = 0;
        renderPhotosGrid();
        renderLiveProductPreview();
      }
      return;
    }

    const thumb = e.target.closest('[data-photo-select]');
    if (thumb) {
      draft.previewPhotoIdx = Number(thumb.dataset.photoSelect) || 0;
      renderPhotosGrid();
      renderLiveProductPreview();
    }
  });

  document.getElementById('pAddVariantBtn')?.addEventListener('click', () => {
    draft.variants.push({ label: '', price: draft.price || 10000 });
    renderVariantsRows();
    renderLiveProductPreview();
  });

  document.getElementById('pVariantsList')?.addEventListener('input', (e) => {
    if (e.target.dataset.vlabel !== undefined) {
      draft.variants[Number(e.target.dataset.vlabel)].label = e.target.value;
    } else if (e.target.dataset.vprice !== undefined) {
      const idx = Number(e.target.dataset.vprice);
      const num = parseSpacedNumber(e.target.value);
      draft.variants[idx].price = num;
      e.target.value = num > 0 ? formatNumberSpaced(num) : '';
    }
    renderLiveProductPreview();
  });

  document.getElementById('pVariantsList')?.addEventListener('click', (e) => {
    const del = e.target.closest('[data-vdel]');
    if (!del) return;
    draft.variants.splice(Number(del.dataset.vdel), 1);
    renderVariantsRows();
    renderLiveProductPreview();
  });

  document.getElementById('pCustomCheck')?.addEventListener('change', (e) => {
    draft.isCustomOnly = Boolean(e.target.checked);
    const cardWrap = document.getElementById('pCustomCardWrap');
    const priceWrap = document.getElementById('pPriceFieldWrap');
    const priceInp = document.getElementById('pPriceInp');
    const customBox = document.getElementById('pCustomConfigBox');
    const varDetails = document.getElementById('pVariantsDetails');
    cardWrap?.classList.toggle('is-on', draft.isCustomOnly);
    if (priceWrap) priceWrap.style.display = draft.isCustomOnly ? 'none' : 'grid';
    if (priceInp) {
      if (draft.isCustomOnly) priceInp.removeAttribute('required');
      else priceInp.setAttribute('required', 'required');
    }
    if (customBox) customBox.style.display = draft.isCustomOnly ? 'grid' : 'none';
    if (varDetails) varDetails.style.display = draft.isCustomOnly ? 'none' : '';
    renderLiveProductPreview();
  });

  document.getElementById('pCustomHintInp')?.addEventListener('input', (e) => {
    draft.customHint = e.target.value;
  });

  document.getElementById('pCustomFieldPresetsRow')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-add-cfield]');
    if (!chip) return;
    const val = chip.dataset.addCfield;
    if (!val) return;
    const existingIdx = draft.customFields.indexOf(val);
    if (existingIdx >= 0) {
      draft.customFields.splice(existingIdx, 1);
    } else {
      draft.customFields.push(val);
    }
    renderCustomFieldsRows();
  });

  document.getElementById('pAddCustomFieldBtn')?.addEventListener('click', () => {
    draft.customFields.push('');
    renderCustomFieldsRows();
    const inputs = document.querySelectorAll('#pCustomFieldsList [data-cfield-idx]');
    inputs[inputs.length - 1]?.focus();
  });

  document.getElementById('pCustomFieldsList')?.addEventListener('input', (e) => {
    if (e.target.dataset.cfieldIdx !== undefined) {
      draft.customFields[Number(e.target.dataset.cfieldIdx)] = e.target.value;
      syncPresetChips();
    }
  });

  document.getElementById('pCustomFieldsList')?.addEventListener('click', (e) => {
    const del = e.target.closest('[data-cfield-del]');
    if (!del) return;
    draft.customFields.splice(Number(del.dataset.cfieldDel), 1);
    renderCustomFieldsRows();
  });

  document.getElementById('productStudioForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const chosenCat = cats.find((c) => c.slug === draft.categorySlug);
    const isCustom = Boolean(document.getElementById('pCustomCheck')?.checked);
    const cleanVariants = isCustom ? [] : draft.variants.filter((v) => String(v.label || '').trim());
    const cleanImages = draft.images.filter(Boolean);
    const cleanCustomFields = draft.customFields.map((s) => String(s || '').trim()).filter(Boolean);

    const payload = {
      title: draft.title.trim(),
      categorySlug: draft.categorySlug,
      categoryName: chosenCat ? chosenCat.name : '',
      badge: String(draft.badge || '').trim(),
      price: isCustom ? 0 : draft.price,
      priceLabel: isCustom ? 'По запросу' : makeAutoProductPriceLabel(draft.price),
      description: draft.description.trim(),
      image: cleanImages[0] || '',
      images: cleanImages,
      cardStyle: 'photo',
      themeColor: draft.themeColor || getRandomCardTheme(),
      icon: chosenCat?.icon || draft.icon || 'camera',
      catalogSheet: '',
      isPdf: draft.categorySlug === 'pdf-format',
      isCustomOnly: isCustom,
      customHint: isCustom ? String(draft.customHint || '').trim() : '',
      customFields: isCustom ? cleanCustomFields : [],
      active: true,
      variants: cleanVariants
    };

    try {
      if (item?._id) {
        await apiFetch(`/api/admin/products/${item._id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/products', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeEditorModal(true);
      showAdminToast('Товар сохранён');
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message);
    }
  });
}

// ==================== 2. UNUSUAL VISUAL BANNER STUDIO WITH LIVE PREVIEW ====================
function renderBannersTable() {
  const modeNames = {
    split: 'Текст + Фото',
    poster_only: 'Фото-плакат',
    full_photo: 'Фото-фон'
  };
  const grid = document.getElementById('bannersCardsGrid');
  if (!grid) return;

  const list = adminState.data.banners || [];
  if (list.length === 0) {
    grid.innerHTML = `<div class="admin-empty-state">Баннеров пока нет — нажмите «Новый баннер».</div>`;
    return;
  }

  grid.innerHTML = list
    .map(
      (b) => `
      <article class="admin-banner-card">
        <div class="admin-banner-top" data-edit-banner="${esc(b._id)}" style="cursor:pointer;">
          ${
            b.image
              ? `<img src="${esc(b.image)}" class="admin-banner-thumb" alt="" loading="lazy" />`
              : `<div class="thumb-mini" style="width:64px;height:64px;"><i data-lucide="image"></i></div>`
          }
          <div class="admin-banner-info">
            <strong>${esc(b.title || 'Фото-баннер')}</strong>
            <div class="admin-banner-tags">
              ${renderBannerTypeBadge(b.type)}
              <span class="ui-badge muted">${modeNames[b.displayMode] || 'Текст + Фото'}</span>
              ${
                b.active !== false
                  ? `<span class="ui-badge green">Виден</span>`
                  : `<span class="ui-badge muted">Скрыт</span>`
              }
            </div>
          </div>
        </div>

        <div class="admin-card-actions">
          <button type="button" class="btn btn-outline admin-card-edit-btn" data-edit-banner="${esc(b._id)}">
            <i data-lucide="pencil"></i> <span>Изменить</span>
          </button>
          <button type="button" class="btn btn-danger admin-card-del-btn" data-del-banner="${esc(b._id)}" title="Удалить баннер">
            <i data-lucide="trash-2"></i> <span>Удалить</span>
          </button>
        </div>
      </article>
    `
    )
    .join('');

  refreshAdminIcons();
}

function openBannerModal(item = null) {
  const s = adminState.data.settings || {};
  const tgUrl = `https://t.me/${(s.telegram || 'memoryprint_uz').replace(/^@/, '')}`;
  const waUrl = `https://wa.me/${(s.whatsapp || '998930005338').replace(/[^\d]/g, '')}`;

  const existingBadge = item ? String(item.badgeText ?? '').trim() : '';
  const pctMatch = existingBadge.match(/(\d+)\s*%/);
  const initDiscountPct = pctMatch ? Number(pctMatch[1]) : 15;
  const isDiscountBadgeInit = /^скидка/i.test(existingBadge);

  const draft = {
    type: item?.type || 'discount',
    displayMode: item?.displayMode || 'split',
    title: item?.title || 'Скидка -15% на фотокниги и подарочные боксы!',
    subtitle: item?.subtitle || 'Оформите заказ на этой неделе и получите праздничную упаковку с лентой в подарок.',
    badgeKind: isDiscountBadgeInit ? 'Скидка' : existingBadge,
    discountPct: initDiscountPct,
    badgeText: existingBadge,
    discountTag: '',
    image: item?.image || '/catalog/photo_10_2026-11-28_20-20-26.jpg',
    bgTheme: item?.bgTheme || getRandomBannerTheme(),
    buttonText: item?.buttonText || 'Выбрать со скидкой',
    buttonLink: item?.buttonLink || '#catalog'
  };

  const syncBannerBadgeText = () => {
    if (draft.badgeKind === 'Скидка') {
      const pct = Math.max(1, Math.min(99, Number(draft.discountPct) || 15));
      draft.badgeText = `Скидка -${pct}%`;
    } else {
      draft.badgeText = draft.badgeKind || '';
    }
  };
  syncBannerBadgeText();

  const scenarioPresets = {
    discount: {
      buttonText: 'Выбрать со скидкой',
      buttonLink: '#catalog',
      sampleTitle: 'Скидка -15% на фотокниги и подарочные боксы!'
    },
    vacancy: {
      buttonText: 'Откликнуться в Telegram',
      buttonLink: tgUrl,
      sampleTitle: 'Ищем аккуратного помощника / дизайнера в студию Memory Print!'
    },
    promo: {
      buttonText: 'Собрать набор',
      buttonLink: '#gift-builder',
      sampleTitle: 'Именная открытка в подарок к каждому подарочному боксу!'
    },
    news: {
      buttonText: 'Смотреть новинки',
      buttonLink: '#catalog',
      sampleTitle: 'Новинка: игральные карты и календари с вашими фотографиями!'
    }
  };

  const bannerBadgesPreset = ['', 'Акция', 'Скидка', 'Подарок', 'Новинка', 'Вакансия'];
  const discountQuickPcts = [10, 15, 20, 30, 50];

  const html = `
    <div class="studio-split">
      <!-- ЗАКРЕПЛЁННОЕ СВЕРХУ ЖИВОЕ ПРЕВЬЮ БАННЕРА -->
      <div class="studio-preview-pane">
        <div class="preview-label-top">
          <span><i data-lucide="eye"></i> Так баннер выглядит на сайте</span>
          <span class="preview-live-hint">Живое превью</span>
        </div>
        <div id="liveBannerPreview"></div>
      </div>

      <form id="bannerStudioForm" style="display:grid; gap:12px;">
        <!-- Компактный выбор темы в 1 строку -->
        <div class="field">
          <label>Тип баннера (автоматически настроит кнопку и переход)</label>
          <div class="chips-row" id="bScenarioGrid">
            <button type="button" class="quick-pick-chip ${draft.type === 'discount' ? 'active' : ''}" data-btype="discount">
              <i data-lucide="percent"></i> Скидка / Акция
            </button>
            <button type="button" class="quick-pick-chip ${draft.type === 'promo' ? 'active' : ''}" data-btype="promo">
              <i data-lucide="gift"></i> Подарок / Комбо
            </button>
            <button type="button" class="quick-pick-chip ${draft.type === 'news' ? 'active' : ''}" data-btype="news">
              <i data-lucide="sparkles"></i> Новинка
            </button>
            <button type="button" class="quick-pick-chip ${draft.type === 'vacancy' ? 'active' : ''}" data-btype="vacancy">
              <i data-lucide="briefcase"></i> Вакансия
            </button>
          </div>
        </div>

        <!-- Вид баннера -->
        <div class="field">
          <label>Формат отображения баннера</label>
          <div class="mode-cards-3" id="bModeGrid" style="margin-bottom:0;">
            <button type="button" class="mode-tile ${draft.displayMode === 'split' ? 'active' : ''}" data-bmode="split">
              <i data-lucide="columns-2"></i>
              <strong>Текст + Фото</strong>
            </button>
            <button type="button" class="mode-tile ${draft.displayMode === 'poster_only' ? 'active' : ''}" data-bmode="poster_only">
              <i data-lucide="image"></i>
              <strong>Готовый плакат</strong>
            </button>
            <button type="button" class="mode-tile ${draft.displayMode === 'full_photo' ? 'active' : ''}" data-bmode="full_photo">
              <i data-lucide="panel-bottom"></i>
              <strong>Фото-фон</strong>
            </button>
          </div>
        </div>

        <!-- Загрузка фото баннера -->
        <div class="field">
          <label>Картинка или готовый плакат баннера</label>
          <div class="photo-drop-card" id="bDropZone" style="padding:10px 12px;">
            <div style="display:flex;align-items:center;gap:10px;text-align:left;min-width:0;">
              <img id="bThumbMini" src="${esc(draft.image)}" style="width:46px;height:46px;border-radius:11px;object-fit:cover;flex-shrink:0;" alt="" />
              <div style="min-width:0;">
                <strong style="font-size:12px;display:block;">Нажмите, чтобы загрузить своё фото</strong>
                <span style="font-size:10.5px;color:var(--ink-500);">С телефона или ПК (JPG / PNG / WebP)</span>
              </div>
            </div>
            <span class="btn btn-outline" style="padding:6px 10px;font-size:11px;pointer-events:none;">
              <i data-lucide="upload"></i> Фото
            </span>
          </div>
          <input type="file" id="bFileInput" accept="image/*" style="display:none;" />
        </div>

        <!-- Тексты баннера (скрываются, если выбран режим "Готовый плакат") -->
        <div id="bTextFieldsWrap" style="display:grid; gap:10px;">
          <div class="field">
            <label>Заголовок баннера</label>
            <textarea id="bTitleInp" class="auto-wrap-input" rows="2" placeholder="Заголовок акции или новости">${esc(draft.title)}</textarea>
          </div>
          <div class="field">
            <label>Короткое описание (1–2 предложения)</label>
            <textarea id="bSubInp" rows="2" style="min-height:60px;">${esc(draft.subtitle)}</textarea>
          </div>

          <div class="field">
            <label>Бейдж сверху (по умолчанию — без бейджа)</label>
            <div class="chips-row" id="bBadgeChipsRow">
              ${bannerBadgesPreset
                .map(
                  (b) => `
                  <button type="button" class="quick-pick-chip ${draft.badgeKind === b ? 'active' : ''}" data-bbadge="${esc(b)}">
                    ${b === 'Скидка' ? `Скидка -${draft.discountPct}%` : b ? esc(b) : 'Без бейджа'}
                  </button>`
                )
                .join('')}
            </div>

            <!-- Редактируемый процент скидки, когда выбран бейдж «Скидка» -->
            <div id="bDiscountEditorBox" class="discount-pct-editor" style="display:${draft.badgeKind === 'Скидка' ? 'flex' : 'none'};">
              <span class="discount-pct-label">Размер скидки:</span>
              <div class="chips-row" id="bDiscountQuickPcts">
                ${discountQuickPcts
                  .map(
                    (p) =>
                      `<button type="button" class="quick-pick-chip ${Number(draft.discountPct) === p ? 'active' : ''}" data-dpct="${p}">-${p}%</button>`
                  )
                  .join('')}
              </div>
              <div class="price-input-with-suffix discount-custom-inp">
                <input type="number" id="bCustomPctInp" min="1" max="99" value="${draft.discountPct}" />
                <span class="input-unit-suffix">%</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Куда ведёт клик (готовые варианты или своя ссылка) -->
        <div class="field">
          <label>Куда перейдёт клиент при нажатии?</label>
          ${(() => {
            const presetLinks = ['#catalog', tgUrl, waUrl, '#gift-builder'];
            const isCustomLink = Boolean(draft.buttonLink) && !presetLinks.includes(draft.buttonLink);
            return `
          <div class="chips-row" id="bLinkTargets" style="margin-bottom:8px;">
            <button type="button" class="quick-pick-chip ${draft.buttonLink === '#catalog' ? 'active' : ''}" data-blink="#catalog" data-blabel="Перейти в каталог">
              В каталог
            </button>
            <button type="button" class="quick-pick-chip ${draft.buttonLink === tgUrl ? 'active' : ''}" data-blink="${esc(tgUrl)}" data-blabel="Написать в Telegram">
              В Telegram
            </button>
            <button type="button" class="quick-pick-chip ${draft.buttonLink === waUrl ? 'active' : ''}" data-blink="${esc(waUrl)}" data-blabel="Написать в WhatsApp">
              В WhatsApp
            </button>
            <button type="button" class="quick-pick-chip ${draft.buttonLink === '#gift-builder' ? 'active' : ''}" data-blink="#gift-builder" data-blabel="Собрать бокс">
              Конструктор бокса
            </button>
            <button type="button" class="quick-pick-chip ${isCustomLink ? 'active' : ''}" data-blink="__custom__">
              <i data-lucide="link"></i> Своё
            </button>
          </div>
          <div class="field" id="bCustomLinkWrap" style="display:${isCustomLink ? 'grid' : 'none'}; margin-bottom:8px;">
            <label>Своя ссылка (URL, Telegram, Instagram или раздел сайта)</label>
            <input type="text" id="bCustomLinkInp" value="${esc(draft.buttonLink)}" placeholder="https://t.me/... или https://instagram.com/... или /catalog" />
          </div>`;
          })()}
          <div class="field">
            <label>Текст на кнопке баннера</label>
            <input type="text" id="bBtnTextInp" value="${esc(draft.buttonText)}" placeholder="Подробнее" />
          </div>
        </div>

        <button type="submit" class="btn btn-rose" style="padding:13px; font-size:13.5px;">
          <i data-lucide="check-circle-2"></i> ${item ? 'Сохранить баннер' : 'Опубликовать баннер'}
        </button>
      </form>
    </div>
  `;

  showEditorModal(item ? 'Редактирование баннера' : 'Новый баннер', html);

  const updateDiscountChipLabel = () => {
    const discChip = document.querySelector('[data-bbadge="Скидка"]');
    if (discChip) {
      discChip.textContent = `Скидка -${draft.discountPct}%`;
    }
  };

  const renderLiveBanner = () => {
    syncBannerBadgeText();
    const isPosterOnly = draft.displayMode === 'poster_only';
    const textWrap = document.getElementById('bTextFieldsWrap');
    if (textWrap) textWrap.style.display = isPosterOnly ? 'none' : 'grid';

    const discBox = document.getElementById('bDiscountEditorBox');
    if (discBox) discBox.style.display = draft.badgeKind === 'Скидка' ? 'flex' : 'none';

    const box = document.getElementById('liveBannerPreview');
    if (!box) return;

    if (isPosterOnly) {
      box.innerHTML = `
        <div class="live-banner-box" style="position:relative;height:165px;border:1px solid rgba(229,72,123,0.18);padding:6px;overflow:hidden;background:#fdf2f6;display:flex;align-items:center;justify-content:center;">
          <img src="${esc(draft.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(16px);opacity:0.65;transform:scale(1.16);" />
          <img src="${esc(draft.image)}" alt="" style="position:relative;z-index:1;max-width:100%;max-height:100%;width:auto;height:100%;object-fit:contain;display:block;border-radius:10px;box-shadow:0 6px 16px rgba(48,12,27,0.16);" />
          ${
            draft.buttonText
              ? `<span class="btn btn-rose" style="position:absolute;right:10px;bottom:10px;z-index:2;padding:5px 11px;font-size:10.5px;pointer-events:none;">
                  ${esc(draft.buttonText)}
                </span>`
              : ''
          }
        </div>
      `;
      return;
    }

    const badgeHtml = draft.badgeText
      ? `<div style="display:flex;gap:5px;flex-wrap:wrap;">
          <span style="background:rgba(255,255,255,0.94);color:var(--rose-600);padding:2px 8px;border-radius:999px;font-size:9px;font-weight:800;text-transform:uppercase;">
            ${esc(draft.badgeText)}
          </span>
        </div>`
      : '';

    if (draft.displayMode === 'full_photo') {
      box.innerHTML = `
        <div class="live-banner-box" style="position:relative;height:165px;background:#220a15;overflow:hidden;">
          <img src="${esc(draft.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" />
          <div style="position:relative;z-index:1;height:100%;background:linear-gradient(90deg,rgba(26,7,16,0.92) 0%,rgba(26,7,16,0.78) 58%,rgba(26,7,16,0.32) 100%);padding:12px 14px;color:#fff;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:5px;">
            ${badgeHtml}
            <strong style="font-family:'Montserrat',sans-serif;font-size:13px;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(draft.title)}</strong>
            <span style="font-size:10.5px;opacity:0.9;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(draft.subtitle)}</span>
            <span class="btn btn-rose" style="padding:5px 10px;font-size:10px;pointer-events:none;margin-top:2px;">${esc(
              draft.buttonText || 'Подробнее'
            )}</span>
          </div>
        </div>
      `;
      return;
    }

    box.innerHTML = `
      <div class="live-banner-box theme-${esc(draft.bgTheme)}" style="padding:12px;height:165px;display:grid;grid-template-columns:1.15fr 0.85fr;gap:10px;align-items:center;">
        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0;">
          ${badgeHtml}
          <strong style="font-family:'Montserrat',sans-serif;font-size:12.5px;font-weight:900;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
            ${esc(draft.title || 'Заголовок баннера')}
          </strong>
          <p style="font-size:10.5px;color:var(--ink-700);margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
            ${esc(draft.subtitle)}
          </p>
          <span class="btn btn-rose" style="padding:5px 10px;font-size:10px;pointer-events:none;border-radius:9px;">
            ${esc(draft.buttonText || 'Подробнее')}
          </span>
        </div>
        <div style="background:#fff;padding:4px;border-radius:12px;height:138px;box-shadow:0 6px 14px rgba(48,12,27,0.1);position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;">
          <img src="${esc(draft.image)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(14px);opacity:0.5;transform:scale(1.15);" />
          <img src="${esc(draft.image)}" alt="" style="position:relative;z-index:1;max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;" />
        </div>
      </div>
    `;
  };

  renderLiveBanner();

  document.getElementById('bScenarioGrid')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-btype]');
    if (!card) return;
    const t = card.dataset.btype;
    draft.type = t;
    draft.bgTheme = getRandomBannerTheme();
    document.querySelectorAll('[data-btype]').forEach((c) => c.classList.toggle('active', c === card));
    const preset = scenarioPresets[t];
    if (preset) {
      draft.buttonLink = preset.buttonLink;
      document.querySelectorAll('[data-blink]').forEach((c) => c.classList.toggle('active', c.dataset.blink === draft.buttonLink));
      const customWrap = document.getElementById('bCustomLinkWrap');
      const customInp = document.getElementById('bCustomLinkInp');
      if (customWrap) customWrap.style.display = 'none';
      if (customInp) customInp.value = draft.buttonLink;
      if (!item) {
        draft.buttonText = preset.buttonText;
        draft.title = preset.sampleTitle;
        document.getElementById('bTitleInp').value = draft.title;
        document.getElementById('bBtnTextInp').value = draft.buttonText;
      }
    }
    renderLiveBanner();
  });

  document.getElementById('bBadgeChipsRow')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-bbadge]');
    if (!chip) return;
    const val = chip.dataset.bbadge || '';
    draft.badgeKind = draft.badgeKind === val && val !== '' ? '' : val;
    document.querySelectorAll('[data-bbadge]').forEach((b) => b.classList.toggle('active', b.dataset.bbadge === draft.badgeKind));
    renderLiveBanner();
  });

  document.getElementById('bDiscountQuickPcts')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dpct]');
    if (!btn) return;
    draft.discountPct = Number(btn.dataset.dpct) || 15;
    const inp = document.getElementById('bCustomPctInp');
    if (inp) inp.value = draft.discountPct;
    document.querySelectorAll('[data-dpct]').forEach((b) => b.classList.toggle('active', b === btn));
    updateDiscountChipLabel();
    renderLiveBanner();
  });

  document.getElementById('bCustomPctInp')?.addEventListener('input', (e) => {
    const val = Math.max(1, Math.min(99, Number(e.target.value) || 1));
    draft.discountPct = val;
    document.querySelectorAll('[data-dpct]').forEach((b) => b.classList.toggle('active', Number(b.dataset.dpct) === val));
    updateDiscountChipLabel();
    renderLiveBanner();
  });

  document.getElementById('bModeGrid')?.addEventListener('click', (e) => {
    const m = e.target.closest('[data-bmode]');
    if (!m) return;
    draft.displayMode = m.dataset.bmode;
    document.querySelectorAll('[data-bmode]').forEach((x) => x.classList.toggle('active', x === m));
    renderLiveBanner();
  });

  const bFile = document.getElementById('bFileInput');
  document.getElementById('bDropZone')?.addEventListener('click', () => bFile?.click());
  bFile?.addEventListener('change', () => {
    uploadPhotoFile(bFile, (url) => {
      draft.image = url;
      document.getElementById('bThumbMini').src = url;
      renderLiveBanner();
    });
  });

  ['bTitleInp:title', 'bSubInp:subtitle', 'bBtnTextInp:buttonText'].forEach(
    (pair) => {
      const [id, key] = pair.split(':');
      document.getElementById(id)?.addEventListener('input', (e) => {
        draft[key] = e.target.value;
        renderLiveBanner();
      });
    }
  );

  document.getElementById('bLinkTargets')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-blink]');
    if (!chip) return;
    const targetVal = chip.dataset.blink;
    const customWrap = document.getElementById('bCustomLinkWrap');
    const customInp = document.getElementById('bCustomLinkInp');
    document.querySelectorAll('[data-blink]').forEach((c) => c.classList.toggle('active', c === chip));

    if (targetVal === '__custom__') {
      if (customWrap) customWrap.style.display = 'grid';
      if (customInp) {
        customInp.value = draft.buttonLink || '';
        customInp.focus();
      }
      return;
    }

    if (customWrap) customWrap.style.display = 'none';
    draft.buttonLink = targetVal;
    if (customInp) customInp.value = targetVal;
    draft.buttonText = chip.dataset.blabel || draft.buttonText;
    document.getElementById('bBtnTextInp').value = draft.buttonText;
    renderLiveBanner();
  });

  document.getElementById('bCustomLinkInp')?.addEventListener('input', (e) => {
    draft.buttonLink = e.target.value.trim();
  });

  document.getElementById('bannerStudioForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    syncBannerBadgeText();
    let finalLink = String(draft.buttonLink || '').trim() || '#catalog';
    if (finalLink && !/^(#|\/|https?:\/\/|mailto:|tel:)/i.test(finalLink)) {
      finalLink = `https://${finalLink}`;
    }
    const payload = {
      type: draft.type,
      displayMode: draft.displayMode,
      title: draft.title.trim(),
      subtitle: draft.subtitle.trim(),
      badgeText: draft.badgeText,
      discountTag: '',
      image: draft.image,
      bgTheme: draft.bgTheme || getRandomBannerTheme(),
      buttonText: draft.buttonText.trim() || 'Подробнее',
      buttonLink: finalLink,
      active: true
    };
    try {
      if (item?._id) {
        await apiFetch(`/api/admin/banners/${item._id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/banners', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeEditorModal(true);
      showAdminToast('Баннер сохранён');
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message);
    }
  });
}

// ==================== 3. ZERO-SLUG CATEGORY CREATOR (COMPACT LIST VIEW) ====================
function renderCategoriesTable() {
  const grid = document.getElementById('categoriesCardsGrid');
  if (!grid) return;
  const prods = adminState.data.products || [];
  const cats = adminState.data.categories || [];

  if (cats.length === 0) {
    grid.innerHTML = `<div class="admin-empty-state">Категорий пока нет — нажмите «Новый раздел».</div>`;
    refreshAdminIcons();
    return;
  }

  grid.innerHTML = cats
    .map((c, idx) => {
      const count = prods.filter((p) => p.categorySlug === c.slug).length;
      const isActive = c.active !== false;
      return `
        <div class="admin-cat-row-item">
          <div class="admin-cat-row-left" data-edit-cat="${esc(c._id)}" title="Нажмите для редактирования">
            <span class="admin-cat-row-num">${idx + 1}</span>
            <div class="thumb-mini admin-cat-row-icon"><i data-lucide="${esc(c.icon || 'sparkles')}"></i></div>
            <div class="admin-cat-row-text">
              <strong>${esc(c.name)}</strong>
              <span>${count} товаров · ${isActive ? 'Показывается в каталоге' : 'Скрыт'}</span>
            </div>
          </div>

          <div class="admin-cat-row-actions">
            <button type="button" class="btn btn-outline admin-cat-row-edit" data-edit-cat="${esc(c._id)}">
              <i data-lucide="pencil"></i> <span>Изменить</span>
            </button>
            <button type="button" class="btn btn-danger admin-cat-row-del" data-del-cat="${esc(c._id)}" title="Удалить раздел">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  refreshAdminIcons();
}

function openCategoryModal(item = null) {
  const draft = {
    name: item?.name || '',
    description: item?.description || '',
    icon: item?.icon || 'sparkles',
    themeColor: item?.themeColor || getRandomCardTheme(),
    active: item?.active !== false
  };

  const html = `
    <div class="studio-split">
      <div class="studio-preview-pane">
        <div class="preview-label-top">
          <span><i data-lucide="eye"></i> Предпросмотр строки раздела</span>
          <span class="preview-live-hint">Живое превью</span>
        </div>
        <div id="liveCategoryPreview"></div>
      </div>

      <form id="catStudioForm" style="display:grid; gap:13px;">
        <div class="field">
          <label>Название раздела *</label>
          <textarea id="cNameInp" class="auto-wrap-input" rows="2" required placeholder="Например: Кружки и футболки с фото">${esc(draft.name)}</textarea>
        </div>

        <div class="field">
          <label>Короткое описание (необязательно)</label>
          <textarea id="cDescInp" rows="2" placeholder="Что входит в этот раздел...">${esc(draft.description)}</textarea>
        </div>

        <div class="field">
          <label>Иконка раздела в меню</label>
          <div class="icon-picker-grid" id="cIconGrid">
            ${STUDIO_ICONS.map(
              (ic) => `
              <button type="button" class="icon-pick-btn ${draft.icon === ic ? 'active' : ''}" data-cicon="${ic}">
                <i data-lucide="${ic}"></i>
              </button>`
            ).join('')}
          </div>
        </div>

        <button type="submit" class="btn btn-rose" style="padding:13px;">
          <i data-lucide="check-circle-2"></i> ${item ? 'Сохранить раздел' : 'Создать раздел'}
        </button>
      </form>
    </div>
  `;

  showEditorModal(item ? 'Редактирование раздела' : 'Новый раздел каталога', html);

  const renderLiveCat = () => {
    const box = document.getElementById('liveCategoryPreview');
    if (!box) return;
    const title = draft.name || 'Название раздела';
    box.innerHTML = `
      <div class="admin-cat-row-item" style="background:#fff; margin:0;">
        <div class="admin-cat-row-left" style="cursor:default;">
          <div class="thumb-mini admin-cat-row-icon"><i data-lucide="${esc(draft.icon)}"></i></div>
          <div class="admin-cat-row-text">
            <strong>${esc(title)}</strong>
            <span>${esc(draft.description || 'Раздел каталога на сайте')}</span>
          </div>
        </div>
        <span class="ui-badge rose">В каталоге</span>
      </div>
    `;
    refreshAdminIcons();
  };

  renderLiveCat();

  document.getElementById('cNameInp')?.addEventListener('input', (e) => {
    draft.name = e.target.value;
    renderLiveCat();
  });
  document.getElementById('cDescInp')?.addEventListener('input', (e) => {
    draft.description = e.target.value;
    renderLiveCat();
  });
  document.getElementById('cIconGrid')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cicon]');
    if (!b) return;
    draft.icon = b.dataset.cicon;
    document.querySelectorAll('[data-cicon]').forEach((x) => x.classList.toggle('active', x === b));
    renderLiveCat();
  });

  document.getElementById('catStudioForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      icon: draft.icon,
      themeColor: draft.themeColor || getRandomCardTheme(),
      active: true
    };
    try {
      if (item?._id) {
        await apiFetch(`/api/admin/categories/${item._id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/categories', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeEditorModal(true);
      showAdminToast('Раздел сохранён');
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message);
    }
  });
}

// ==================== 4. VISUAL PRICE LIST EDITOR WITH LIVE PREVIEW ====================
function renderPricesList() {
  const wrap = document.getElementById('pricesAdminList');
  if (!wrap) return;
  const groups = adminState.data.priceGroups || [];

  if (groups.length === 0) {
    wrap.innerHTML = `<div class="admin-empty-state">Разделов прайс-листа пока нет — нажмите «Раздел прайса».</div>`;
    refreshAdminIcons();
    return;
  }

  wrap.innerHTML = groups
    .map((g, idx) => {
      const items = g.items || [];
      const minPrice = items
        .map((it) => Number(it.basePrice) || 0)
        .filter((n) => n > 0)
        .sort((a, b) => a - b)[0];
      const priceHint = minPrice ? ` · от ${formatNumberSpaced(minPrice)} сум` : '';
      return `
      <div class="admin-cat-row-item admin-price-row-item">
        <div class="admin-cat-row-left" data-edit-price="${esc(g._id)}" title="Нажмите для редактирования">
          <span class="admin-cat-row-num">${idx + 1}</span>
          <div class="thumb-mini admin-cat-row-icon"><i data-lucide="${esc(g.icon || 'tag')}"></i></div>
          <div class="admin-cat-row-text">
            <strong>${esc(g.categoryTitle)}</strong>
            <span>${items.length} услуг${priceHint}</span>
          </div>
        </div>
        <div class="admin-cat-row-actions">
          <button type="button" class="btn btn-outline admin-cat-row-edit" data-edit-price="${esc(g._id)}">
            <i data-lucide="pencil"></i> <span>Изменить</span>
          </button>
          <button type="button" class="btn btn-danger admin-cat-row-del" data-del-price="${esc(g._id)}" title="Удалить раздел">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>
    `;
    })
    .join('');

  refreshAdminIcons();
}

function openPriceModal(item = null) {
  const parseNumericPrice = (str) => {
    const m = String(str || '').replace(/\s+/g, '').match(/\d+/);
    return m ? Number(m[0]) : 0;
  };

  const draft = {
    categoryTitle: item?.categoryTitle || '',
    note: item?.note || '',
    icon: item?.icon || 'tag',
    items:
      Array.isArray(item?.items) && item.items.length > 0
        ? item.items.map((r) => {
            const num = Number(r.basePrice) || parseNumericPrice(r.priceLabel);
            return {
              name: r.name || '',
              details: r.details || '',
              basePrice: num
            };
          })
        : [{ name: '', details: '', basePrice: 1000 }]
  };

  const html = `
    <form id="priceStudioForm" style="display:grid; gap:12px;">
      <div class="form-grid-admin">
        <div class="field">
          <label>Заголовок раздела прайса *</label>
          <textarea id="prTitleInp" class="auto-wrap-input" rows="1" required placeholder="Например: Визитки, флаеры и полиграфия">${esc(draft.categoryTitle)}</textarea>
        </div>
        <div class="field">
          <label>Короткая подпись (необязательно)</label>
          <textarea id="prNoteInp" class="auto-wrap-input" rows="1" placeholder="Плотная бумага 300 г/м², яркая печать">${esc(draft.note)}</textarea>
        </div>
      </div>

      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <label style="font-size:12px;font-weight:800;color:var(--ink-700);">
            Услуги и цены (вводите число — «сум/шт» подставится само):
          </label>
          <span id="prCountBadge" style="font-size:11px;font-weight:800;color:var(--rose-600);white-space:nowrap;"></span>
        </div>
        <div class="pr-edit-cols-head" aria-hidden="true">
          <span>#</span>
          <span>Название услуги</span>
          <span>Детали / формат</span>
          <span>Цена</span>
          <span></span>
        </div>
        <div class="dyn-rows-list pr-edit-list" id="prRowsWrap"></div>
        <button type="button" class="btn btn-outline" id="prAddRowBtn" style="width:100%;padding:10px;">
          <i data-lucide="plus"></i> Добавить строку услуги
        </button>
      </div>

      <button type="submit" class="btn btn-rose" style="padding:13px;font-size:13.5px;">
        <i data-lucide="check-circle-2"></i> Сохранить раздел прайса
      </button>
    </form>
  `;

  showEditorModal(item ? 'Редактор прайс-листа' : 'Новый раздел прайс-листа', html);

  const renderRows = () => {
    const wrap = document.getElementById('prRowsWrap');
    const countBadge = document.getElementById('prCountBadge');
    if (countBadge) countBadge.textContent = `${draft.items.length} услуг`;
    if (!wrap) return;
    wrap.innerHTML = draft.items
      .map(
        (r, i) => `
        <div class="pr-edit-row">
          <div class="pr-edit-row-top">
            <span class="pr-edit-idx">Услуга #${i + 1}</span>
            <button type="button" class="btn btn-danger pr-edit-del-mob" data-prdel="${i}" title="Удалить строку">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
          <span class="pr-edit-num-pc">${i + 1}</span>
          <label class="pr-edit-field">
            <span class="pr-edit-lbl">Название</span>
            <textarea class="auto-wrap-input" rows="1" placeholder="Например: Визитки односторонние" data-prname="${i}">${esc(r.name)}</textarea>
          </label>
          <label class="pr-edit-field">
            <span class="pr-edit-lbl">Детали</span>
            <textarea class="auto-wrap-input" rows="1" placeholder="Материал, формат, размер..." data-prdet="${i}">${esc(r.details || '')}</textarea>
          </label>
          <label class="pr-edit-field">
            <span class="pr-edit-lbl">Цена</span>
            <div class="price-input-with-suffix">
              <input
                type="text"
                inputmode="numeric"
                placeholder="1 000"
                value="${esc(formatNumberSpaced(r.basePrice || ''))}"
                data-prprice="${i}"
              />
              <span class="input-unit-suffix">сум/шт</span>
            </div>
          </label>
          <button type="button" class="btn btn-danger dyn-del-btn pr-edit-del-pc" data-prdel="${i}" title="Удалить строку">
            <i data-lucide="trash-2"></i>
          </button>
        </div>`
      )
      .join('');
    refreshAdminIcons();
    autoSizeWrapInputs(wrap);
  };

  renderRows();

  document.getElementById('prTitleInp')?.addEventListener('input', (e) => {
    draft.categoryTitle = e.target.value;
  });
  document.getElementById('prNoteInp')?.addEventListener('input', (e) => {
    draft.note = e.target.value;
  });

  document.getElementById('prAddRowBtn')?.addEventListener('click', () => {
    draft.items.push({ name: '', details: '', basePrice: 1000 });
    renderRows();
  });

  document.getElementById('prRowsWrap')?.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.prname !== undefined) draft.items[Number(t.dataset.prname)].name = t.value;
    if (t.dataset.prdet !== undefined) draft.items[Number(t.dataset.prdet)].details = t.value;
    if (t.dataset.prprice !== undefined) {
      const idx = Number(t.dataset.prprice);
      const num = parseSpacedNumber(t.value);
      draft.items[idx].basePrice = num;
      t.value = num > 0 ? formatNumberSpaced(num) : '';
    }
  });

  document.getElementById('prRowsWrap')?.addEventListener('click', (e) => {
    const del = e.target.closest('[data-prdel]');
    if (!del) return;
    draft.items.splice(Number(del.dataset.prdel), 1);
    renderRows();
  });

  document.getElementById('priceStudioForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cleanItems = draft.items
      .filter((r) => String(r.name || '').trim())
      .map((r) => {
        const num = Number(r.basePrice) || 0;
        return {
          name: r.name.trim(),
          details: (r.details || '').trim(),
          priceLabel: num > 0 ? `${num.toLocaleString('ru-RU')} сум/шт` : 'по запросу',
          basePrice: num
        };
      });

    const payload = {
      categoryTitle: draft.categoryTitle.trim(),
      note: draft.note.trim(),
      icon: draft.icon,
      catalogImage: item?.catalogImage || '',
      order: item?.order || 1,
      items: cleanItems
    };

    try {
      if (item?._id) {
        await apiFetch(`/api/admin/prices/${item._id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/prices', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeEditorModal(true);
      showAdminToast('Прайс-лист сохранён');
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message);
    }
  });
}

// ==================== 5. ORDERS (COMPACT CARDS + CUSTOM DESIGN DISTINCTION + SORTING) ====================
function renderOrdersTable() {
  const grid = document.getElementById('ordersCardsGrid');
  const chipsEl = document.getElementById('ordersFilterChips');
  if (!grid) return;
  const allOrders = adminState.data.orders || [];
  const oq = (adminState.orderQuery || '').trim().toLowerCase();

  const isActiveOrder = (o) => o.status !== 'completed' && o.status !== 'cancelled';
  const activeOrders = allOrders.filter(isActiveOrder);
  const newCount = allOrders.filter((o) => o.status === 'new').length;
  const completedCount = allOrders.filter((o) => o.status === 'completed').length;

  const filters = [
    { id: 'all', label: 'Все', count: allOrders.length },
    { id: 'active', label: 'Активные', count: activeOrders.length },
    { id: 'new', label: 'Новые', count: newCount },
    { id: 'completed', label: 'Выполненные', count: completedCount }
  ];

  if (chipsEl) {
    chipsEl.innerHTML = filters
      .map(
        (f) => `
        <button type="button" class="order-filter-chip ${f.cls || ''} ${adminState.orderFilter === f.id ? 'active' : ''}" data-order-filter="${f.id}">
          <span>${f.label}</span>
          <em>${f.count}</em>
        </button>`
      )
      .join('');
  }

  const filterMenuEl = document.getElementById('adminOrderFilterMenu');
  const filterLblEl = document.getElementById('adminOrderFilterLabel');
  if (filterMenuEl) {
    const activeF = filters.find((f) => f.id === adminState.orderFilter) || filters[0];
    if (filterLblEl) filterLblEl.textContent = `${activeF.label} (${activeF.count})`;
    filterMenuEl.innerHTML = filters
      .map(
        (f) => `
        <button type="button" class="mp-select-opt ${adminState.orderFilter === f.id ? 'active' : ''}" data-order-filter="${f.id}">
          <span>${f.label}</span>
          <span class="mp-select-opt-right">
            <em class="mp-opt-cnt">${f.count}</em>
            <i data-lucide="check"></i>
          </span>
        </button>`
      )
      .join('');
  }

  let orders = allOrders.filter((o) => {
    if (oq) {
      // При поиске ищем среди ВСЕХ заявок, включая уже выполненные!
      const hay = [
        o.orderNumber,
        o.customerName,
        o.phone,
        o.telegram,
        o.city,
        o.customDetails,
        ...(o.items || []).map((i) => i.title)
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(oq);
    }
    if (adminState.orderFilter === 'active') return isActiveOrder(o);
    if (adminState.orderFilter === 'completed') return o.status === 'completed';
    if (adminState.orderFilter === 'new') return o.status === 'new';
    return true;
  });

  const ts = (o) => (o.createdAt ? new Date(o.createdAt).getTime() : 0);
  if (adminState.orderSort === 'oldest') {
    orders = [...orders].sort((a, b) => ts(a) - ts(b));
  } else if (adminState.orderSort === 'amount_desc') {
    orders = [...orders].sort((a, b) => (Number(b.totalAmount) || 0) - (Number(a.totalAmount) || 0));
  } else if (adminState.orderSort === 'amount_asc') {
    orders = [...orders].sort((a, b) => (Number(a.totalAmount) || 0) - (Number(b.totalAmount) || 0));
  } else {
    orders = [...orders].sort((a, b) => ts(b) - ts(a));
  }

  const pagerEl = document.getElementById('ordersPager');

  if (orders.length === 0) {
    const msg =
      allOrders.length === 0
        ? 'Новых заявок пока нет — они появятся здесь сразу после оформления на сайте.'
        : 'По выбранному фильтру заявок нет.';
    grid.innerHTML = `<div class="admin-empty-state">${msg}</div>`;
    if (pagerEl) pagerEl.innerHTML = '';
    refreshAdminIcons();
    return;
  }

  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  if (adminState.orderPage >= totalPages) adminState.orderPage = totalPages - 1;
  if (adminState.orderPage < 0) adminState.orderPage = 0;
  const pageOrders = orders.slice(adminState.orderPage * PAGE_SIZE, (adminState.orderPage + 1) * PAGE_SIZE);

  const ORDER_STATUSES = [
    { id: 'new', label: 'Новый', icon: 'sparkles' },
    { id: 'processing', label: 'В работе', icon: 'clock' },
    { id: 'shipped', label: 'Отправлен', icon: 'truck' },
    { id: 'completed', label: 'Выполнен', icon: 'check-circle-2' },
    { id: 'cancelled', label: 'Отменён', icon: 'x-circle' }
  ];

  grid.innerHTML = pageOrders
    .map((o) => {
      const st = o.status || 'new';
      const stObj = ORDER_STATUSES.find((s) => s.id === st) || ORDER_STATUSES[0];
      const dateStr = o.createdAt
        ? new Date(o.createdAt).toLocaleString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '';
      const cleanDigits = String(o.phone || '').replace(/[^\d]/g, '');
      const waHref = cleanDigits ? `https://wa.me/${cleanDigits}` : '#';
      const tgHandle = String(o.telegram || '').trim().replace(/^@/, '');
      const tgHref = tgHandle ? `https://t.me/${tgHandle}` : '';
      const itemsList = Array.isArray(o.items) ? o.items : [];
      const itemsSummary = itemsList.length
        ? itemsList
            .map((i) => `${esc(i.title)}${i.variant ? ` (${esc(i.variant)})` : ''} × ${i.qty}`)
            .join(' · ')
        : 'Заявка без позиций';

      return `
        <article class="ord-row is-st-${esc(st)}">
          <div class="ord-col-id">
            <div class="ord-num-line">
              <strong class="ord-num">${esc(o.orderNumber)}</strong>
            </div>
            <span class="ord-date">${esc(dateStr)}</span>
          </div>

          <div class="ord-col-client">
            <div class="ord-client-top">
              <strong class="ord-client-name">${esc(o.customerName)}</strong>
              <span class="ord-client-meta">${esc(o.city || 'г. Бухара')}</span>
            </div>
            <div class="ord-contact-links">
              <a href="${waHref}" target="_blank" class="ord-link wa">
                <i data-lucide="phone-call"></i> ${esc(o.phone)}
              </a>
              ${
                tgHref
                  ? `<a href="${tgHref}" target="_blank" class="ord-link tg">
                      <i data-lucide="send"></i> @${esc(tgHandle)}
                    </a>`
                  : ''
              }
            </div>
          </div>

          <div class="ord-col-items">
            <div class="ord-items-text">${itemsSummary}</div>
            ${
              o.customDetails
                ? `<div class="ord-note-pill"><i data-lucide="message-square"></i> ${esc(o.customDetails)}</div>`
                : ''
            }
          </div>

          <div class="ord-col-sum">
            ${
              Number(o.cashbackUsed) > 0 && Number(o.totalAmount) === 0
                ? `<strong class="ord-sum" style="color:#059669;">0 сум (кешбек)</strong>`
                : Number(o.totalAmount) > 0
                  ? `<strong class="ord-sum">${fmtSum(o.totalAmount)}</strong>`
                  : `<span class="ord-sum-unset">Не указана</span>`
            }
            ${
              Number(o.cashbackUsed) > 0
                ? `<span style="display:inline-block;font-size:11px;font-weight:700;color:#be185d;background:#fdf2f8;border:1px solid #fbcfe8;border-radius:999px;padding:2px 7px;margin-top:3px;">🎁 −${fmtSum(o.cashbackUsed)}</span>`
                : ''
            }
            ${
              o.cashbackAwarded && Number(o.cashbackEarned) > 0
                ? `<span style="display:inline-block;font-size:11px;font-weight:700;color:#047857;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:999px;padding:2px 7px;margin-top:3px;">✨ +${fmtSum(o.cashbackEarned)}</span>`
                : ''
            }
            <button type="button" class="ord-price-edit-btn" data-edit-order-price="${esc(o._id)}" title="Указать или изменить цену заказа">
              <i data-lucide="pencil"></i>
              <span>${Number(o.totalAmount) > 0 ? 'Изм.' : 'Указать'}</span>
            </button>
          </div>

          <div class="ord-col-actions">
            <div class="mp-select ord-status-drop" data-order-status-wrap="${esc(o._id)}">
              <button type="button" class="mp-select-trigger ord-st-trigger st-${esc(st)}" data-order-status-btn="${esc(o._id)}" aria-expanded="false">
                <span class="mp-select-left">
                  <i data-lucide="${stObj.icon}"></i>
                  <span>${stObj.label}</span>
                </span>
                <i data-lucide="chevron-down" class="mp-select-chev"></i>
              </button>
              <div class="mp-select-menu ord-st-menu">
                ${ORDER_STATUSES.map(
                  (s) => `
                  <button type="button" class="mp-select-opt ord-st-opt st-${s.id} ${st === s.id ? 'active' : ''}" data-set-order-status="${esc(o._id)}" data-status-val="${s.id}">
                    <span class="ord-st-opt-l"><i data-lucide="${s.icon}"></i> ${s.label}</span>
                    <i data-lucide="check"></i>
                  </button>`
                ).join('')}
              </div>
            </div>
            ${
              st !== 'completed'
                ? `<button type="button" class="ord-icon-btn done" data-complete-order="${esc(o._id)}" title="Отметить выполненным">
                    <i data-lucide="check"></i>
                  </button>`
                : ''
            }
            <button type="button" class="ord-icon-btn del" data-del-order="${esc(o._id)}" title="Удалить заявку">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  if (pagerEl) {
    if (totalPages > 1) {
      pagerEl.innerHTML = `
        <button type="button" class="btn btn-outline ord-page-btn" data-order-page="${adminState.orderPage - 1}" ${adminState.orderPage <= 0 ? 'disabled' : ''}>
          <i data-lucide="chevron-left"></i> Назад
        </button>
        <span class="ord-page-info">Стр. <strong>${adminState.orderPage + 1}</strong> из ${totalPages} · всего ${orders.length}</span>
        <button type="button" class="btn btn-outline ord-page-btn" data-order-page="${adminState.orderPage + 1}" ${adminState.orderPage >= totalPages - 1 ? 'disabled' : ''}>
          Вперёд <i data-lucide="chevron-right"></i>
        </button>
      `;
    } else {
      pagerEl.innerHTML = '';
    }
  }

  refreshAdminIcons();
}

function openOrderPriceModal(order) {
  if (!order) return;
  const curAmt = Number(order.totalAmount) || 0;
  const html = `
    <form id="orderPriceEditForm" style="display:grid;gap:14px;">
      <div class="field">
        <label>Заказ ${esc(order.orderNumber)} · ${esc(order.customerName)}</label>
        <div class="price-input-with-suffix">
          <input
            type="number"
            id="orderPriceInput"
            min="0"
            step="1000"
            value="${curAmt > 0 ? curAmt : ''}"
            placeholder="Например: 150000"
            autofocus
          />
          <span class="input-unit-suffix">сум</span>
        </div>
        <small style="color:var(--ink-500);margin-top:4px;display:block;">
          Оставьте пустым или введите 0, чтобы отображалось «Не указана».
        </small>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="quick-pick-chip" data-quick-ord-price="0">Сбросить (не указана)</button>
        <button type="button" class="quick-pick-chip" data-quick-ord-price="50000">50 000</button>
        <button type="button" class="quick-pick-chip" data-quick-ord-price="100000">100 000</button>
        <button type="button" class="quick-pick-chip" data-quick-ord-price="150000">150 000</button>
        <button type="button" class="quick-pick-chip" data-quick-ord-price="250000">250 000</button>
      </div>
      <button type="submit" class="btn btn-rose" style="padding:12px;">
        <i data-lucide="check-circle-2"></i> Сохранить цену
      </button>
    </form>
  `;
  showEditorModal(`Цена заказа ${order.orderNumber}`, html);

  const form = document.getElementById('orderPriceEditForm');
  const inp = document.getElementById('orderPriceInput');
  form?.querySelectorAll('[data-quick-ord-price]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = Number(btn.dataset.quickOrdPrice) || 0;
      if (inp) inp.value = v > 0 ? String(v) : '';
    });
  });

  form?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nextAmt = Math.max(0, Math.round(Number(inp?.value || 0) || 0));
    try {
      const res = await apiFetch(`/api/admin/orders/${order._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ totalAmount: nextAmt })
      });
      const localOrd = (adminState.data.orders || []).find((o) => String(o._id) === String(order._id));
      if (localOrd && res.order) {
        localOrd.totalAmount = res.order.totalAmount;
        localOrd.items = res.order.items;
      }
      closeEditorModal(true);
      renderOrdersTable();
      if (typeof renderOverviewStats === 'function') renderOverviewStats();
      showAdminToast(nextAmt > 0 ? `Цена сохранена: ${fmtSum(nextAmt)}` : 'Цена сброшена («Не указана»)');
    } catch (err) {
      showAdminToast(err.message);
    }
  });
}

// ==================== 6. HOMEPAGE SLOGANS & HERO STUDIO WITH LIVE PREVIEW ====================
function renderLiveHeroPreviewFromForm() {
  const form = document.getElementById('settingsForm');
  const box = document.getElementById('liveHeroPreviewBox');
  if (!form || !box) return;

  const val = (name, fallback = '') => form.elements[name]?.value || fallback;
  const ribbonOn = Boolean(form.elements.promoRibbonActive?.checked);
  const ribbonTxt = val('promoRibbonText', '');
  const accent = val('heroAccentTheme', 'rose');
  const slogansCsv = val('rotatingSlogansCsv', '');
  const firstSlogan = slogansCsv.split(',')[0]?.trim() || 'Индивидуальный дизайн за 1 день';

  const accentGradients = {
    rose: 'linear-gradient(135deg, #e5487b, #b42657)',
    sunset: 'linear-gradient(135deg, #d97706, #e11d48)',
    berry: 'linear-gradient(135deg, #be123c, #831843)',
    violet: 'linear-gradient(135deg, #9333ea, #db2777)'
  };

  box.innerHTML = `
    <div class="live-hero-modern">
      <div class="live-hero-modern-left">
        <div class="live-hero-modern-title">
          ${esc(val('heroTitleStart', 'Memory Print —'))}<br />
          <span style="font-family:'Marck Script',cursive;font-weight:400;font-size:25px;background:${
            accentGradients[accent] || accentGradients.rose
          };-webkit-background-clip:text;background-clip:text;color:transparent;">
            ${esc(val('heroTitleAccent', 'Воплощаем ваши идеи'))}
          </span><br />
          ${esc(val('heroTitleEnd', 'в жизнь!'))}
        </div>
        <p class="live-hero-modern-sub">${esc(val('heroSubtitle', ''))}</p>
        <div class="live-hero-modern-btns">
          <span class="btn btn-rose" style="padding:7px 13px;font-size:11px;pointer-events:none;">Открыть каталог</span>
          <span class="btn btn-outline" style="padding:7px 13px;font-size:11px;pointer-events:none;border-style:dashed;">Свой дизайн в TG</span>
        </div>
      </div>

      <div class="live-hero-bento">
        <div class="lhb-tile"><strong>Фотокниги</strong><span>от 60 000 сум</span></div>
        <div class="lhb-tile"><strong>Полароиды</strong><span>от 4 000 сум</span></div>
        <div class="lhb-tile"><strong>Полиграфия</strong><span>от 700 сум/шт</span></div>
        <div class="lhb-tile"><strong>PDF-файлы</strong><span>от 50 000 сум</span></div>
      </div>
    </div>
  `;
}

function populateSettingsForm() {
  const form = document.getElementById('settingsForm');
  const s = adminState.data.settings || {};
  if (!form) return;

  Array.from(form.elements).forEach((el) => {
    if (!el.name) return;
    if (el.type === 'checkbox') {
      el.checked = Boolean(s[el.name]);
    } else if (el.name === 'phoneDisplay') {
      el.value = formatUzPhoneMask(s.phoneDisplay || s.whatsapp || '998930005338') || '+998 (93) 000-53-38';
    } else if (el.name === 'rotatingSlogansCsv') {
      const arr = Array.isArray(s.rotatingSlogans) && s.rotatingSlogans.length ? s.rotatingSlogans : [s.topBarMiddle || 'Индивидуальный дизайн за 1 день'];
      el.value = arr.join(', ');
    } else if (el.name === 'cashbackPercent') {
      el.value = s.cashbackPercent !== undefined && s.cashbackPercent !== null ? s.cashbackPercent : 10;
    } else if (el.name === 'cashbackMinRedeem') {
      const raw = s.cashbackMinRedeem !== undefined && s.cashbackMinRedeem !== null ? Number(s.cashbackMinRedeem) : 0;
      el.value = fmtSumSpaces(raw);
    } else if (s[el.name] !== undefined) {
      el.value = s[el.name];
    }
  });

  syncSeasonUI();
  syncAdminCashbackUI();
  renderLiveHeroPreviewFromForm();
  adminState.settingsBaseline = readSettingsSnapshot();
  syncSettingsDirtyUI();
}

function syncSeasonUI() {
  const inp = document.getElementById('seasonThemeInp');
  const cur = (inp && inp.value) || 'off';
  document.querySelectorAll('#seasonOptions [data-season]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.season === cur);
  });
}

function syncAdminCashbackUI() {
  const pctInp = document.getElementById('adminCashbackPercentInp');
  const val = Math.max(0, Math.min(100, Number(pctInp?.value ?? adminState.data?.settings?.cashbackPercent ?? 10) || 0));
  const mobBadge = document.getElementById('mobileCashbackQuickVal');
  if (mobBadge) mobBadge.textContent = `${val}%`;
  document.querySelectorAll('#adminCashbackPresets [data-cb-preset]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.cbPreset) === val);
  });
}

function fmtSumSpaces(n) {
  return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function renderUsersTable() {
  const grid = document.getElementById('usersCardsGrid');
  const sumEl = document.getElementById('adminUsersSummary');
  if (!grid) return;

  const all = Array.isArray(adminState.data.users) ? adminState.data.users : [];
  const totalCbAll = all.reduce((s, u) => s + Math.max(0, Math.round(Number(u.cashbackBalance) || 0)), 0);
  if (sumEl) {
    sumEl.innerHTML = `Клиентов: <strong>${all.length}</strong> · Общий кешбек: <strong>${fmtSumSpaces(totalCbAll)} сум</strong>`;
  }

  const q = String(adminState.userQuery || '').trim().toLowerCase();
  const filter = adminState.userFilter || 'all';

  const list = all.filter((u) => {
    if (filter === 'cashback' && !(Number(u.cashbackBalance) > 0)) return false;
    if (filter === 'orders' && !(Number(u.ordersCount) > 0)) return false;
    if (!q) return true;
    const hay = `${u.fullName || ''} ${u.phone || ''} ${u.phoneDigits || ''} ${u.login || ''} ${u.telegram || ''} ${u.city || ''}`.toLowerCase();
    return hay.includes(q);
  });

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="users-empty-card">
        <i data-lucide="users"></i>
        <strong>${all.length === 0 ? 'Зарегистрированных клиентов пока нет' : 'Никого не найдено'}</strong>
        <span>${all.length === 0 ? 'Как только клиенты создадут аккаунт на сайте, они появятся здесь.' : 'Попробуйте изменить запрос или сбросить фильтр.'}</span>
      </div>`;
    refreshAdminIcons();
    return;
  }

  grid.innerHTML = list
    .map((u) => {
      const uid = esc(String(u._id));
      const name = esc(u.fullName || 'Без имени');
      const initials = String(u.fullName || '?')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0] || '')
        .join('')
        .toUpperCase() || '?';
      const cb = Math.max(0, Math.round(Number(u.cashbackBalance) || 0));
      const ordersCnt = Number(u.ordersCount) || 0;
      const spent = Math.max(0, Math.round(Number(u.totalSpent) || 0));
      const tg = String(u.telegram || '').replace(/^@/, '').trim();
      const subParts = [u.phone || '', u.city || ''].filter(Boolean).map(esc).join(' · ');
      const ordLabel = ordersCnt > 0 ? `${ordersCnt} зак. · ${fmtSumSpaces(spent)} сум` : 'Нет заказов';

      return `
        <article class="user-admin-card">
          <div class="user-card-top">
            <div class="user-avatar">${esc(initials)}</div>
            <div class="user-card-id">
              <h4>${name}</h4>
              <div class="user-card-sub">${subParts}</div>
            </div>
            <button type="button" class="user-cb-pill ${cb > 0 ? 'has-cb' : ''}" data-edit-user-cb="${uid}" title="Изменить кешбек">
              <span>${fmtSumSpaces(cb)} сум</span>
              <i data-lucide="pencil"></i>
            </button>
          </div>

          <div class="user-card-foot">
            <span class="user-foot-meta">${ordLabel}</span>
            ${
              tg
                ? `<a class="user-foot-tg" href="https://t.me/${encodeURIComponent(tg)}" target="_blank" rel="noopener">@${esc(tg)}</a>`
                : ''
            }
          </div>
        </article>`;
    })
    .join('');

  refreshAdminIcons();
}

function openUserCashbackModal(userId) {
  const user = (adminState.data.users || []).find((u) => String(u._id) === String(userId));
  if (!user) return;

  const modal = document.getElementById('editorModal');
  const titleEl = document.getElementById('editorModalTitle');
  const bodyEl = document.getElementById('editorModalBody');
  const footerEl = document.getElementById('editorModalFooter');
  if (!modal || !bodyEl) return;

  const curCb = Math.max(0, Math.round(Number(user.cashbackBalance) || 0));
  const history = Array.isArray(user.cashbackHistory) ? [...user.cashbackHistory].reverse().slice(0, 12) : [];

  if (titleEl) titleEl.textContent = 'Кешбек клиента';
  if (footerEl) {
    footerEl.style.display = 'none';
    footerEl.innerHTML = '';
  }

  bodyEl.innerHTML = `
    <div class="user-cb-modal">
      <div class="user-cb-who">
        <strong>${esc(user.fullName || 'Без имени')}</strong>
        <span class="user-cb-cur">${fmtSumSpaces(curCb)} сум</span>
      </div>

      <div class="user-cb-modes" id="uCbModes">
        <button type="button" class="user-cb-mode active" data-cb-mode="set">= Задать</button>
        <button type="button" class="user-cb-mode" data-cb-mode="add">+ Начислить</button>
        <button type="button" class="user-cb-mode" data-cb-mode="sub">− Списать</button>
      </div>

      <div class="field">
        <input type="text" id="uCbAmountInp" value="${fmtSumSpaces(curCb)}" inputmode="numeric" placeholder="Сумма в сумах" style="font-weight:800;font-size:17px;" />
        <div class="user-cb-preview" id="uCbPreview"></div>
      </div>

      <input type="text" id="uCbNoteInp" maxlength="140" placeholder="Комментарий (необязательно)" />

      <button type="button" class="btn btn-rose" id="uCbSaveBtn" style="width:100%;padding:12px;font-size:14px;">
        Сохранить
      </button>

      ${
        history.length > 0
          ? `<details class="user-cb-details">
              <summary>История операций (${history.length})</summary>
              <div class="user-cb-history">
                ${history
                  .map((h) => {
                    const amt = Math.round(Number(h.amount) || 0);
                    const plus = amt > 0;
                    const dt = h.createdAt
                      ? new Date(h.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })
                      : '';
                    return `<div class="user-cb-h-row">
                      <div>
                        <strong>${esc(h.note || (plus ? 'Начисление' : 'Списание'))}</strong>
                        <span>${esc(dt)}${h.orderNumber ? ` · ${esc(h.orderNumber)}` : ''}</span>
                      </div>
                      <b class="${plus ? 'pos' : 'neg'}">${plus ? '+' : '−'}${fmtSumSpaces(Math.abs(amt))}</b>
                    </div>`;
                  })
                  .join('')}
              </div>
            </details>`
          : ''
      }
    </div>
  `;

  modal.classList.add('open');
  syncAdminModalScrollLock();
  refreshAdminIcons();

  let mode = 'set';
  const amtInp = document.getElementById('uCbAmountInp');
  const noteInp = document.getElementById('uCbNoteInp');
  const previewEl = document.getElementById('uCbPreview');
  const saveBtn = document.getElementById('uCbSaveBtn');

  const parseAmt = () => Math.max(0, Number(String(amtInp?.value || '').replace(/\D/g, '')) || 0);
  const updatePreview = () => {
    const val = parseAmt();
    let next = curCb;
    if (mode === 'add') next = curCb + val;
    else if (mode === 'sub') next = Math.max(0, curCb - val);
    else next = val;
    if (previewEl) {
      previewEl.innerHTML = `Итоговый баланс: <strong>${fmtSumSpaces(next)} сум</strong>`;
    }
  };

  document.getElementById('uCbModes')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cb-mode]');
    if (!btn) return;
    const prevMode = mode;
    mode = btn.dataset.cbMode;
    document.querySelectorAll('#uCbModes [data-cb-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    if (amtInp) {
      if (mode === 'set') amtInp.value = fmtSumSpaces(curCb);
      else if (prevMode === 'set') amtInp.value = '';
    }
    updatePreview();
  });

  amtInp?.addEventListener('input', () => {
    const n = parseAmt();
    amtInp.value = amtInp.value.trim() ? fmtSumSpaces(n) : '';
    updatePreview();
  });

  updatePreview();

  saveBtn?.addEventListener('click', async () => {
    const amount = parseAmt();
    const note = (noteInp?.value || '').trim();
    saveBtn.disabled = true;
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(String(user._id))}/cashback`, {
        method: 'PATCH',
        body: JSON.stringify({ mode, amount, note })
      });
      if (res.user) {
        const idx = (adminState.data.users || []).findIndex((x) => String(x._id) === String(user._id));
        if (idx >= 0) {
          adminState.data.users[idx] = {
            ...adminState.data.users[idx],
            ...res.user
          };
        }
      }
      adminState.editorDirty = false;
      closeEditorModal(true);
      renderUsersTable();
      showAdminToast(`Кешбек обновлён: ${fmtSumSpaces(res.user?.cashbackBalance ?? 0)} сум`);
    } catch (err) {
      showAdminToast(err.message || 'Ошибка при обновлении кешбека');
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function openCashbackQuickModal() {
  const s = adminState.data?.settings || {};
  const curPct = s.cashbackPercent !== undefined && s.cashbackPercent !== null ? Number(s.cashbackPercent) : 10;
  const curMin = s.cashbackMinRedeem !== undefined && s.cashbackMinRedeem !== null ? Number(s.cashbackMinRedeem) : 0;
  const fmtSp = (n) => String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  const modal = document.getElementById('editorModal');
  const titleEl = document.getElementById('editorModalTitle');
  const bodyEl = document.getElementById('editorModalBody');
  const footerEl = document.getElementById('editorModalFooter');
  if (!modal || !bodyEl) return;

  if (titleEl) titleEl.textContent = 'Настройка кешбека';
  if (footerEl) {
    footerEl.style.display = 'none';
    footerEl.innerHTML = '';
  }

  bodyEl.innerHTML = `
    <div style="display:grid;gap:14px;">
      <p style="margin:0;font-size:13px;color:var(--ink-600);line-height:1.5;">
        Укажите процент кешбека, который клиенты получают на аккаунт после выполнения заказа.
      </p>

      <div class="cb-admin-preset-row" id="quickCbPresets">
        ${[0, 5, 10, 15, 20]
          .map(
            (v) =>
              `<button type="button" class="cb-preset-chip ${curPct === v ? 'active' : ''}" data-qcb="${v}">${v}%</button>`
          )
          .join('')}
      </div>

      <div class="field">
        <label style="font-size:12.5px;font-weight:700;margin-bottom:6px;display:block;">Процент кешбека (%)</label>
        <div class="cb-stepper-input">
          <button type="button" class="cb-step-btn" id="qCbMinus">−</button>
          <input type="number" id="qCbPctInp" min="0" max="100" step="1" value="${curPct}" inputmode="numeric" />
          <button type="button" class="cb-step-btn" id="qCbPlus">+</button>
        </div>
      </div>

      <div class="field">
        <label style="font-size:12.5px;font-weight:700;margin-bottom:6px;display:block;">Минимальный порог списания (сум, 0 = любой)</label>
        <input type="text" id="qCbMinInp" value="${fmtSp(curMin)}" inputmode="numeric" placeholder="0" style="font-weight:800;" />
      </div>

      <button type="button" class="btn btn-rose" id="qCbSaveBtn" style="width:100%;padding:13px;font-size:14px;">
        <i data-lucide="save"></i> Сохранить кешбек
      </button>
    </div>
  `;

  modal.classList.add('open');
  syncAdminModalScrollLock();
  refreshAdminIcons();

  const pctEl = document.getElementById('qCbPctInp');
  const minEl = document.getElementById('qCbMinInp');
  const syncChips = () => {
    const v = Math.max(0, Math.min(100, Math.round(Number(pctEl?.value) || 0)));
    document.querySelectorAll('#quickCbPresets [data-qcb]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.qcb) === v);
    });
  };
  const setPct = (next) => {
    if (!pctEl) return;
    pctEl.value = String(Math.max(0, Math.min(100, Math.round(Number(next) || 0))));
    syncChips();
  };

  pctEl?.addEventListener('input', syncChips);
  document.getElementById('qCbMinus')?.addEventListener('click', () => setPct((Number(pctEl?.value) || 0) - 1));
  document.getElementById('qCbPlus')?.addEventListener('click', () => setPct((Number(pctEl?.value) || 0) + 1));
  document.getElementById('quickCbPresets')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-qcb]');
    if (b) setPct(b.dataset.qcb);
  });
  minEl?.addEventListener('input', (e) => {
    const digits = String(e.target.value || '').replace(/\D/g, '');
    e.target.value = digits ? fmtSp(parseInt(digits, 10)) : '';
  });

  document.getElementById('qCbSaveBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('qCbSaveBtn');
    const nextPct = Math.max(0, Math.min(100, Math.round(Number(pctEl?.value) || 0)));
    const minDigits = String(minEl?.value || '').replace(/\D/g, '');
    const nextMin = minDigits ? parseInt(minDigits, 10) : 0;
    const payload = {
      ...(adminState.data.settings || {}),
      cashbackPercent: nextPct,
      cashbackMinRedeem: nextMin
    };
    if (btn) btn.disabled = true;
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
      modal.classList.remove('open');
      syncAdminModalScrollLock();
      showAdminToast(`Кешбек обновлён: ${nextPct}%`);
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message || 'Не удалось сохранить');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

function autoSizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  const maxH = 84; // до ~3 строк вниз, дальше появляется вертикальный скролл
  const nextH = Math.min(el.scrollHeight, maxH);
  el.style.height = `${Math.max(40, nextH)}px`;
  el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
}

function autoSizeWrapInputs(root = document) {
  root.querySelectorAll('textarea.auto-wrap-input').forEach(autoSizeTextarea);
}

document.addEventListener('input', (e) => {
  if (e.target && e.target.matches && e.target.matches('textarea.auto-wrap-input')) {
    autoSizeTextarea(e.target);
  }
});

function syncAdminModalScrollLock() {
  const anyOpen =
    document.getElementById('editorModal')?.classList.contains('open') ||
    document.getElementById('confirmDeleteModal')?.classList.contains('open');
  document.documentElement.classList.toggle('modal-open', Boolean(anyOpen));
  document.body.classList.toggle('modal-open', Boolean(anyOpen));
}

function syncMobilePreviewPinUI() {
  const pinned = adminState.mobilePreviewPinned !== false;
  document.body.classList.toggle('mobile-preview-unpinned', !pinned);
  document.querySelectorAll('.preview-pin-btn').forEach((btn) => {
    btn.classList.toggle('is-unpinned', !pinned);
    btn.title = pinned ? 'Открепить превью сверху' : 'Закрепить превью сверху';
    btn.innerHTML = pinned
      ? '<i data-lucide="pin-off"></i><span>Открепить</span>'
      : '<i data-lucide="pin"></i><span>Закрепить</span>';
  });
  refreshAdminIcons();
}

function showEditorModal(title, html) {
  const body = document.getElementById('editorModalBody');
  const footer = document.getElementById('editorModalFooter');
  document.getElementById('editorModalTitle').textContent = title;
  body.innerHTML = html;
  body.scrollTop = 0;

  // Добавляем кнопку «Открепить / Закрепить» прямо в шапку карточки превью (видна только на телефонах)
  body.querySelectorAll('.studio-preview-pane .preview-label-top').forEach((bar) => {
    if (!bar.querySelector('.preview-pin-btn')) {
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'preview-pin-btn';
      bar.appendChild(pinBtn);
    }
  });
  syncMobilePreviewPinUI();

  // Закрепляем основную кнопку «Сохранить / Опубликовать» внизу окна, чтобы всегда была под руками
  if (footer) {
    footer.innerHTML = '';
    const form = body.querySelector('form');
    const submitBtn = form?.querySelector('button[type="submit"]');
    if (form && submitBtn) {
      if (!form.id) form.id = 'editorActiveForm';
      submitBtn.setAttribute('form', form.id);
      footer.appendChild(submitBtn);
      footer.style.display = 'block';
    } else {
      footer.style.display = 'none';
    }
  }

  adminState.editorDirty = false;
  document.getElementById('editorModal').classList.add('open');
  syncAdminModalScrollLock();
  refreshAdminIcons();
  requestAnimationFrame(() => autoSizeWrapInputs(body));
}

function closeEditorModal(force = false) {
  const modal = document.getElementById('editorModal');
  if (!modal || !modal.classList.contains('open')) return;

  if (force !== true && adminState.editorDirty) {
    askDeleteConfirmation({
      title: 'Закрыть без сохранения?',
      desc: 'Вы внесли изменения — если выйти сейчас, все несохранённые данные будут потеряны.',
      confirmLabel: 'Закрыть',
      cancelLabel: 'Остаться',
      icon: 'alert-triangle',
      onConfirm: () => closeEditorModal(true)
    });
    return;
  }

  adminState.editorDirty = false;
  modal.classList.remove('open');
  syncAdminModalScrollLock();
}

function askDeleteConfirmation({
  title = 'Подтвердите удаление',
  desc = 'Вы действительно хотите удалить этот элемент?',
  confirmLabel = 'Да, удалить',
  cancelLabel = 'Отмена',
  icon = 'trash-2',
  onConfirm
}) {
  const modal = document.getElementById('confirmDeleteModal');
  const titleEl = document.getElementById('confirmDeleteTitle');
  const descEl = document.getElementById('confirmDeleteDesc');
  const iconWrap = document.getElementById('confirmDeleteIcon');
  const confirmBtn = document.getElementById('confirmDeleteActionBtn');
  const cancelBtn = document.getElementById('cancelDeleteModalBtn');
  if (!modal) return;
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (iconWrap) iconWrap.innerHTML = `<i data-lucide="${esc(icon)}"></i>`;
  if (confirmBtn) confirmBtn.innerHTML = `<i data-lucide="${esc(icon)}"></i> ${esc(confirmLabel)}`;
  if (cancelBtn) cancelBtn.textContent = cancelLabel;
  adminState.pendingDeleteAction = onConfirm;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  syncAdminModalScrollLock();
  refreshAdminIcons();
}

function closeDeleteConfirmation() {
  const modal = document.getElementById('confirmDeleteModal');
  if (modal) {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }
  adminState.pendingDeleteAction = null;
  syncAdminModalScrollLock();
}

document.addEventListener('DOMContentLoaded', () => {
  refreshAdminIcons();

  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      switchAdminTab(tabBtn.dataset.tab);
      return;
    }
    const statJump = e.target.closest('[data-jump-admin-tab]');
    if (statJump) {
      switchAdminTab(statJump.dataset.jumpAdminTab);
    }
  });

  document.getElementById('adminProdSearch')?.addEventListener('input', (e) => {
    adminState.prodQuery = e.target.value || '';
    renderProductsTable();
  });

  document.getElementById('adminOrdersSearch')?.addEventListener('input', (e) => {
    adminState.orderQuery = e.target.value || '';
    adminState.orderPage = 0;
    renderOrdersTable();
  });

  document.getElementById('adminUsersSearch')?.addEventListener('input', (e) => {
    adminState.userQuery = e.target.value || '';
    renderUsersTable();
  });

  document.getElementById('adminUsersFilterPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-user-filter]');
    if (!btn) return;
    adminState.userFilter = btn.dataset.userFilter || 'all';
    document.querySelectorAll('#adminUsersFilterPills [data-user-filter]').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderUsersTable();
  });

  document.getElementById('refreshUsersBtn')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch('/api/admin/users');
      adminState.data.users = res.users || [];
      const statEl = document.getElementById('statUsers');
      if (statEl) statEl.textContent = String(adminState.data.users.length);
      renderUsersTable();
      showAdminToast('Список клиентов обновлён');
    } catch (err) {
      showAdminToast(err.message || 'Не удалось обновить список');
    }
  });

  document.getElementById('usersCardsGrid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit-user-cb]');
    if (btn) openUserCashbackModal(btn.dataset.editUserCb);
  });

  document.getElementById('logoutBtn')?.addEventListener('click', () => logoutAdmin(false));
  document.getElementById('mobileLogoutBtn')?.addEventListener('click', () => logoutAdmin(false));
  document.getElementById('closeEditorModalBtn')?.addEventListener('click', () => closeEditorModal(false));

  const editorBodyEl = document.getElementById('editorModalBody');
  const markEditorDirty = () => {
    if (document.getElementById('editorModal')?.classList.contains('open')) {
      adminState.editorDirty = true;
    }
  };
  editorBodyEl?.addEventListener('input', markEditorDirty);
  editorBodyEl?.addEventListener('change', markEditorDirty);
  editorBodyEl?.addEventListener('click', (e) => {
    const pinBtn = e.target.closest('.preview-pin-btn');
    if (pinBtn) {
      adminState.mobilePreviewPinned = !adminState.mobilePreviewPinned;
      try {
        localStorage.setItem('mp_admin_mobile_preview_pinned', adminState.mobilePreviewPinned ? '1' : '0');
      } catch {}
      syncMobilePreviewPinUI();
      showAdminToast(adminState.mobilePreviewPinned ? 'Превью закреплено сверху' : 'Превью откреплено');
      return;
    }
    const btn = e.target.closest(
      'button[data-pbadge], button[data-vdel], button[data-prdel], button[data-photo-del], button[data-photo-main], button[data-btype], button[data-bbadge], button[data-dpct], button[data-bmode], button[data-blink], button[data-cicon], #pAddVariantBtn, #prAddRowBtn'
    );
    if (btn) markEditorDirty();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.getElementById('confirmDeleteModal')?.classList.contains('open')) {
      closeDeleteConfirmation();
    } else if (document.getElementById('editorModal')?.classList.contains('open')) {
      closeEditorModal(false);
    }
  });
  document.getElementById('addNewProductBtn')?.addEventListener('click', () => openProductModal());
  document.getElementById('addNewBannerBtn')?.addEventListener('click', () => openBannerModal());
  document.getElementById('addNewCategoryBtn')?.addEventListener('click', () => openCategoryModal());
  document.getElementById('addNewPriceGroupBtn')?.addEventListener('click', () => openPriceModal());
  document.getElementById('refreshOrdersBtn')?.addEventListener('click', async () => {
    await loadAdminData();
    showAdminToast('Список заявок обновлён');
  });

  // Живая студия главной страницы и слоганов + автоформат телефона +998 (xx) xxx-xx-xx
  const settingsForm = document.getElementById('settingsForm');
  const adminPhoneInp = document.getElementById('adminPhoneMaskInp');
  bindAdminUzPhoneInput(adminPhoneInp);
  adminPhoneInp?.addEventListener('input', (e) => {
    const formatted = formatUzPhoneMask(e.target.value);
    e.target.value = formatted;
    const digitsOnly = String(e.target.value || '').replace(/\D/g, '');
    const waHidden = document.getElementById('adminWhatsappAutoInp');
    if (waHidden && digitsOnly.length >= 9) {
      waHidden.value = digitsOnly.startsWith('998') ? digitsOnly : `998${digitsOnly.slice(-9)}`;
    }
  });

  // Быстрое переключение процента кешбека (удобно с телефона и ПК)
  const cbPctInp = document.getElementById('adminCashbackPercentInp');
  const setCbPct = (next) => {
    if (!cbPctInp) return;
    const clamped = Math.max(0, Math.min(100, Math.round(Number(next) || 0)));
    cbPctInp.value = String(clamped);
    syncAdminCashbackUI();
    syncSettingsDirtyUI();
  };
  cbPctInp?.addEventListener('input', syncAdminCashbackUI);
  document.getElementById('cbPctMinusBtn')?.addEventListener('click', () => setCbPct((Number(cbPctInp?.value) || 0) - 1));
  document.getElementById('cbPctPlusBtn')?.addEventListener('click', () => setCbPct((Number(cbPctInp?.value) || 0) + 1));
  document.getElementById('adminCashbackPresets')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cb-preset]');
    if (!chip) return;
    setCbPct(chip.dataset.cbPreset);
  });
  document.getElementById('mobileCashbackQuickBtn')?.addEventListener('click', openCashbackQuickModal);

  settingsForm?.addEventListener('input', () => {
    renderLiveHeroPreviewFromForm();
    syncSettingsDirtyUI();
  });
  settingsForm?.addEventListener('change', () => {
    renderLiveHeroPreviewFromForm();
    syncSettingsDirtyUI();
  });

  window.addEventListener('beforeunload', (e) => {
    const dirty = getDirtySettingsSections();
    if (dirty.length > 0) {
      e.preventDefault();
      e.returnValue = `Несохранённые разделы: ${dirty.join(', ')}`;
      return e.returnValue;
    }
  });

  document.getElementById('heroAccentSwatches')?.addEventListener('click', (e) => {
    const dot = e.target.closest('[data-accent]');
    if (!dot) return;
    document.getElementById('heroAccentThemeInput').value = dot.dataset.accent;
    document.querySelectorAll('[data-accent]').forEach((d) => d.classList.toggle('active', d === dot));
    renderLiveHeroPreviewFromForm();
  });

  document.getElementById('heroMoodPresets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mood]');
    if (!btn || !settingsForm) return;
    const preset = HERO_MOOD_PRESETS[btn.dataset.mood];
    if (!preset) return;
    document.querySelectorAll('[data-mood]').forEach((b) => b.classList.toggle('active', b === btn));
    Object.entries(preset).forEach(([k, v]) => {
      const el = settingsForm.elements[k];
      if (!el) return;
      if (el.type === 'checkbox') el.checked = Boolean(v);
      else el.value = v;
    });
    document.querySelectorAll('[data-accent]').forEach((d) => {
      d.classList.toggle('active', d.dataset.accent === (preset.heroAccentTheme || 'rose'));
    });
    renderLiveHeroPreviewFromForm();
    syncSettingsDirtyUI();
    showAdminToast('Шаблон применён к превью — нажмите «Сохранить», чтобы опубликовать');
  });

  document.getElementById('seasonOptions')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-season]');
    const inp = document.getElementById('seasonThemeInp');
    if (!btn || !inp) return;
    inp.value = btn.dataset.season;
    syncSeasonUI();
    syncSettingsDirtyUI();
    showAdminToast('Тема выбрана — нажмите «Сохранить»');
  });

  document.getElementById('adminCashbackMinRedeemInp')?.addEventListener('input', (e) => {
    const digits = String(e.target.value || '').replace(/\D/g, '');
    e.target.value = digits ? fmtSumSpaces(Number(digits)) : '';
  });

  settingsForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { ...(adminState.data.settings || {}) };
    Array.from(e.target.elements).forEach((el) => {
      if (!el.name || el.name === 'rotatingSlogansCsv') return;
      if (el.type === 'hidden' && (el.name === 'promoRibbonActive' || el.name === 'promoRibbonText')) return;
      if (el.name === 'cashbackMinRedeem') {
        const digits = String(el.value || '').replace(/\D/g, '');
        payload[el.name] = digits ? Math.max(0, Number(digits)) : 0;
      } else if (el.type === 'checkbox') payload[el.name] = el.checked;
      else if (el.type === 'number') {
        const n = Number(el.value);
        payload[el.name] = Number.isFinite(n) ? n : el.name === 'cashbackPercent' ? 10 : 0;
      } else payload[el.name] = el.value.trim();
    });
    const phoneDigits = String(payload.phoneDisplay || '').replace(/\D/g, '');
    if (phoneDigits.length >= 9) {
      payload.whatsapp = phoneDigits.startsWith('998') ? phoneDigits : `998${phoneDigits.slice(-9)}`;
    }
    const slogansArr = (e.target.elements.rotatingSlogansCsv?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    payload.rotatingSlogans = slogansArr;
    if (slogansArr[0]) payload.topBarMiddle = slogansArr[0];

    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
      showAdminToast('Оформление главной страницы и контакты сохранены');
      await loadAdminData();
    } catch (err) {
      showAdminToast(err.message);
    }
  });

  document.getElementById('cancelDeleteModalBtn')?.addEventListener('click', closeDeleteConfirmation);
  document.getElementById('confirmDeleteActionBtn')?.addEventListener('click', async () => {
    const fn = adminState.pendingDeleteAction;
    closeDeleteConfirmation();
    if (typeof fn === 'function') {
      try {
        await fn();
      } catch (err) {
        showAdminToast(err.message || 'Ошибка при удалении');
      }
    }
  });

  document.addEventListener('click', async (e) => {
    if (e.target.classList.contains('admin-modal-bg')) {
      closeEditorModal();
      return;
    }
    if (e.target.classList.contains('admin-confirm-bg')) {
      closeDeleteConfirmation();
      return;
    }

    const pickerTrigger = e.target.closest('#adminCatPickerBtn');
    if (pickerTrigger) {
      const wrap = document.getElementById('adminCatPickerWrap');
      const isOpen = wrap?.classList.toggle('open');
      pickerTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      return;
    }

    const pickerReset = e.target.closest('#adminCatResetBtn');
    if (pickerReset) {
      adminState.prodCatFilter = 'all';
      document.getElementById('adminCatPickerWrap')?.classList.remove('open');
      renderProductsTable();
      return;
    }

    const adminCatBtn = e.target.closest('[data-admin-pcat]');
    if (adminCatBtn) {
      adminState.prodCatFilter = adminCatBtn.dataset.adminPcat;
      const wrap = document.getElementById('adminCatPickerWrap');
      wrap?.classList.remove('open');
      document.getElementById('adminCatPickerBtn')?.setAttribute('aria-expanded', 'false');
      renderProductsTable();
      return;
    }

    if (!e.target.closest('#adminCatPickerWrap')) {
      document.getElementById('adminCatPickerWrap')?.classList.remove('open');
      document.getElementById('adminCatPickerBtn')?.setAttribute('aria-expanded', 'false');
    }

    const editProd = e.target.closest('[data-edit-product]');
    if (editProd) {
      const item = adminState.data.products.find((p) => String(p._id) === editProd.dataset.editProduct);
      if (item) openProductModal(item);
      return;
    }
    const delProd = e.target.closest('[data-del-product]');
    if (delProd) {
      const id = delProd.dataset.delProduct;
      const item = adminState.data.products.find((p) => String(p._id) === id);
      askDeleteConfirmation({
        title: 'Удалить товар из каталога?',
        desc: `Карточка «${item?.title || 'Товар'}» будет удалена с витрины сайта. Вы уверены?`,
        onConfirm: async () => {
          await apiFetch(`/api/admin/products/${id}`, { method: 'DELETE' });
          showAdminToast('Товар удалён');
          await loadAdminData();
        }
      });
      return;
    }

    const editBanner = e.target.closest('[data-edit-banner]');
    if (editBanner) {
      const item = adminState.data.banners.find((b) => String(b._id) === editBanner.dataset.editBanner);
      if (item) openBannerModal(item);
      return;
    }
    const delBanner = e.target.closest('[data-del-banner]');
    if (delBanner) {
      const id = delBanner.dataset.delBanner;
      const item = adminState.data.banners.find((b) => String(b._id) === id);
      askDeleteConfirmation({
        title: 'Удалить фото-баннер?',
        desc: `Баннер «${item?.title || 'Фото-баннер'}» будет удалён с главной страницы.`,
        onConfirm: async () => {
          await apiFetch(`/api/admin/banners/${id}`, { method: 'DELETE' });
          showAdminToast('Баннер удалён');
          await loadAdminData();
        }
      });
      return;
    }

    const editCat = e.target.closest('[data-edit-cat]');
    if (editCat) {
      const item = adminState.data.categories.find((c) => String(c._id) === editCat.dataset.editCat);
      if (item) openCategoryModal(item);
      return;
    }
    const delCat = e.target.closest('[data-del-cat]');
    if (delCat) {
      const id = delCat.dataset.delCat;
      const item = adminState.data.categories.find((c) => String(c._id) === id);
      askDeleteConfirmation({
        title: 'Удалить категорию?',
        desc: `Раздел «${item?.name || 'Категория'}» будет удалён из списка категорий.`,
        onConfirm: async () => {
          await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
          showAdminToast('Категория удалена');
          await loadAdminData();
        }
      });
      return;
    }

    const editPrice = e.target.closest('[data-edit-price]');
    if (editPrice) {
      const item = adminState.data.priceGroups.find((g) => String(g._id) === editPrice.dataset.editPrice);
      if (item) openPriceModal(item);
      return;
    }
    const delPrice = e.target.closest('[data-del-price]');
    if (delPrice) {
      const id = delPrice.dataset.delPrice;
      const item = adminState.data.priceGroups.find((g) => String(g._id) === id);
      askDeleteConfirmation({
        title: 'Удалить раздел прайс-листа?',
        desc: `Раздел «${item?.categoryTitle || 'Прайс'}» со всеми его строками цен будет удалён.`,
        onConfirm: async () => {
          await apiFetch(`/api/admin/prices/${id}`, { method: 'DELETE' });
          showAdminToast('Раздел прайса удалён');
          await loadAdminData();
        }
      });
      return;
    }

    const delOrder = e.target.closest('[data-del-order]');
    if (delOrder) {
      const id = delOrder.dataset.delOrder;
      const item = adminState.data.orders.find((o) => String(o._id) === id);
      askDeleteConfirmation({
        title: 'Удалить заявку клиента?',
        desc: `Заказ ${item?.orderNumber || ''} (${item?.customerName || 'клиент'}) будет удалён из базы.`,
        onConfirm: async () => {
          await apiFetch(`/api/admin/orders/${id}`, { method: 'DELETE' });
          showAdminToast('Заявка удалена');
          await loadAdminData();
        }
      });
      return;
    }

    const orderFilterTrigger = e.target.closest('#adminOrderFilterBtn');
    const orderFilterWrap = document.getElementById('adminOrderFilterWrap');
    if (orderFilterTrigger && orderFilterWrap) {
      document.getElementById('adminOrderSortWrap')?.classList.remove('open');
      const open = orderFilterWrap.classList.toggle('open');
      orderFilterTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }

    const orderFilterBtn = e.target.closest('[data-order-filter]');
    if (orderFilterBtn) {
      adminState.orderFilter = orderFilterBtn.dataset.orderFilter || 'all';
      adminState.orderPage = 0;
      orderFilterWrap?.classList.remove('open');
      document.getElementById('adminOrderFilterBtn')?.setAttribute('aria-expanded', 'false');
      renderOrdersTable();
      return;
    }

    if (orderFilterWrap && !e.target.closest('#adminOrderFilterWrap')) {
      orderFilterWrap.classList.remove('open');
      document.getElementById('adminOrderFilterBtn')?.setAttribute('aria-expanded', 'false');
    }

    const statusDropBtn = e.target.closest('[data-order-status-btn]');
    if (statusDropBtn) {
      const wrap = statusDropBtn.closest('.ord-status-drop');
      const wasOpen = wrap?.classList.contains('open');
      document.querySelectorAll('.ord-status-drop.open').forEach((el) => {
        el.classList.remove('open');
        el.querySelector('[data-order-status-btn]')?.setAttribute('aria-expanded', 'false');
      });
      if (wrap && !wasOpen) {
        wrap.classList.add('open');
        statusDropBtn.setAttribute('aria-expanded', 'true');
      }
      return;
    }

    const setStatusBtn = e.target.closest('[data-set-order-status]');
    if (setStatusBtn) {
      const oid = setStatusBtn.dataset.setOrderStatus;
      const nextStatus = setStatusBtn.dataset.statusVal;
      document.querySelectorAll('.ord-status-drop.open').forEach((el) => el.classList.remove('open'));
      await apiFetch(`/api/admin/orders/${oid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      const localOrd = (adminState.data.orders || []).find((o) => String(o._id) === oid);
      if (localOrd) localOrd.status = nextStatus;
      renderOrdersTable();
      showAdminToast('Статус заказа обновлён');
      return;
    }

    if (!e.target.closest('.ord-status-drop')) {
      document.querySelectorAll('.ord-status-drop.open').forEach((el) => {
        el.classList.remove('open');
        el.querySelector('[data-order-status-btn]')?.setAttribute('aria-expanded', 'false');
      });
    }

    const editPriceBtn = e.target.closest('[data-edit-order-price]');
    if (editPriceBtn) {
      const oid = editPriceBtn.dataset.editOrderPrice;
      const ord = (adminState.data.orders || []).find((o) => String(o._id) === oid);
      if (ord) openOrderPriceModal(ord);
      return;
    }

    const completeOrdBtn = e.target.closest('[data-complete-order]');
    if (completeOrdBtn) {
      const oid = completeOrdBtn.dataset.completeOrder;
      await apiFetch(`/api/admin/orders/${oid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'completed' })
      });
      const localOrd = (adminState.data.orders || []).find((o) => String(o._id) === oid);
      if (localOrd) localOrd.status = 'completed';
      renderOrdersTable();
      showAdminToast('Заказ отмечен как выполненный');
      return;
    }

    const orderPageBtn = e.target.closest('[data-order-page]');
    if (orderPageBtn && !orderPageBtn.disabled) {
      adminState.orderPage = Number(orderPageBtn.dataset.orderPage) || 0;
      renderOrdersTable();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const orderSortTrigger = e.target.closest('#adminOrderSortBtn');
    const orderSortWrap = document.getElementById('adminOrderSortWrap');
    if (orderSortTrigger && orderSortWrap) {
      const open = orderSortWrap.classList.toggle('open');
      orderSortTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }

    const orderSortOpt = e.target.closest('[data-order-sort]');
    if (orderSortOpt && orderSortWrap) {
      adminState.orderSort = orderSortOpt.dataset.orderSort || 'newest';
      const lbl = document.getElementById('adminOrderSortLabel');
      if (lbl) lbl.textContent = orderSortOpt.querySelector('span')?.textContent || 'Сначала новые';
      orderSortWrap.querySelectorAll('[data-order-sort]').forEach((b) => {
        b.classList.toggle('active', b === orderSortOpt);
      });
      orderSortWrap.classList.remove('open');
      document.getElementById('adminOrderSortBtn')?.setAttribute('aria-expanded', 'false');
      renderOrdersTable();
      return;
    }

    if (orderSortWrap && !e.target.closest('#adminOrderSortWrap')) {
      orderSortWrap.classList.remove('open');
      document.getElementById('adminOrderSortBtn')?.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('change', async (e) => {
    const statusSel = e.target.closest('[data-order-status]');
    if (!statusSel) return;
    const oid = statusSel.dataset.orderStatus;
    const nextStatus = statusSel.value;
    await apiFetch(`/api/admin/orders/${oid}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus })
    });
    const localOrd = (adminState.data.orders || []).find((o) => String(o._id) === oid);
    if (localOrd) localOrd.status = nextStatus;
    renderOrdersTable();
    showAdminToast('Статус заказа обновлён');
  });

  window.addEventListener('popstate', () => {
    if (!adminState.token) return;
    switchAdminTab(getAdminTabFromPath(), false);
  });

  if (adminState.token) {
    loadAdminData();
  } else {
    const loginInp = document.getElementById('loginInput');
    const pwdInp = document.getElementById('passwordInput');
    if (loginInp) loginInp.value = '';
    if (pwdInp) pwdInp.value = '';
    if (window.location.pathname === '/admin' || window.location.pathname === '/admin/') {
      window.history.replaceState({}, '', '/admin/login');
    }
  }
});
