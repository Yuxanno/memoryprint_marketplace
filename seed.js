require('dotenv').config();
const mongoose = require('mongoose');
const { Category, PriceGroup, Banner } = require('./models/schemas');

const CATEGORIES = [
  {
    slug: 'fotoproduktsiya',
    name: 'Фотопродукция',
    shortName: 'Фото и Polaroid',
    description: 'Фотографии 10×15, Polaroid, коллажи, фото с белыми полями и фотомагниты',
    icon: 'camera',
    themeColor: 'pink',
    isPdf: false,
    order: 1,
    active: true
  },
  {
    slug: 'fotoalbomy-i-fotoknigi',
    name: 'Фотоальбомы и фотокниги',
    shortName: 'Фотокниги',
    description: 'Фотоальбомы и фотокниги на кольцах, пластиковой пружине и в твёрдой обложке',
    icon: 'book-open',
    themeColor: 'purple',
    isPdf: false,
    order: 2,
    active: true
  },
  {
    slug: 'podarochnye-boksy',
    name: 'Подарочные боксы',
    shortName: 'Боксы',
    description: 'Готовые и индивидуальные подарочные коробки с атласной лентой (Мини, Стандарт, Премиум)',
    icon: 'gift',
    themeColor: 'peach',
    isPdf: false,
    order: 3,
    active: true
  },
  {
    slug: 'otkrytki-i-priglasheniya',
    name: 'Открытки и приглашения',
    shortName: 'Открытки',
    description: 'Приглашения на свадьбу, мероприятия, Baby Shower, открытки с конвертом и сургучной печатью',
    icon: 'heart',
    themeColor: 'rose',
    isPdf: false,
    order: 4,
    active: true
  },
  {
    slug: 'vizitki-i-poligrafiya',
    name: 'Визитки и полиграфия',
    shortName: 'Полиграфия',
    description: 'Визитки, флаеры, буклеты, постеры, бейджи, сертификаты, грамоты и меню для бизнеса',
    icon: 'contact-round',
    themeColor: 'amber',
    isPdf: false,
    order: 5,
    active: true
  },
  {
    slug: 'breloki-i-znachki',
    name: 'Брелоки и значки',
    shortName: 'Брелоки',
    description: 'Брелоки с фото, мини-Polaroid, значки с фото и логотипом для бизнеса',
    icon: 'key-round',
    themeColor: 'sky',
    isPdf: false,
    order: 6,
    active: true
  },
  {
    slug: 'stikery-i-nakleyki',
    name: 'Стикеры и наклейки',
    shortName: 'Стикеры',
    description: 'Именные, для упаковки, учёбы и декора — глянцевые, матовые и прозрачные',
    icon: 'sparkles',
    themeColor: 'mint',
    isPdf: false,
    order: 7,
    active: true
  },
  {
    slug: 'kalendari',
    name: 'Календари',
    shortName: 'Календари',
    description: 'Настольные домики, на кольцах, настенные A4/A3, перекидные и карманные календари',
    icon: 'calendar-days',
    themeColor: 'amber',
    isPdf: false,
    order: 8,
    active: true
  },
  {
    slug: 'ezhednevniki-i-planery',
    name: 'Ежедневники и планеры',
    shortName: 'Ежедневники',
    description: 'Ежедневники на пружине и металлических кольцах форматов A5, A6 и B5',
    icon: 'book-open',
    themeColor: 'pink',
    isPdf: false,
    order: 9,
    active: true
  },
  {
    slug: 'razvivayushchie-igry',
    name: 'Развивающие игры и карточки',
    shortName: 'Развивашки',
    description: 'Игры на липучках и двуязычные обучающие карточки (узбекский / русский) для дома и сада',
    icon: 'puzzle',
    themeColor: 'mint',
    isPdf: false,
    order: 10,
    active: true
  },
  {
    slug: 'igralnye-karty',
    name: 'Игральные карты с фото',
    shortName: 'Карты с фото',
    description: 'Персональные колоды на 36 и 54 карты с вашими фотографиями в подарочной коробочке',
    icon: 'award',
    themeColor: 'rose',
    isPdf: false,
    order: 11,
    active: true
  },
  {
    slug: 'pdf-format',
    name: 'PDF-файлы',
    shortName: 'PDF-файлы',
    description: 'Готовые электронные обучающие материалы, игры, рабочие листы и планеры за 5 минут',
    icon: 'file-text',
    themeColor: 'purple',
    isPdf: true,
    order: 12,
    active: true
  }
];

const PRICE_GROUPS = [
  {
    categoryTitle: 'Визитки и флаеры',
    icon: 'contact-round',
    note: 'Полиграфия для бизнеса и мероприятий · плотная бумага, яркие цвета',
    catalogImage: '/uploads/photo_5_2026-12-03_08-38-52.jpg',
    order: 1,
    items: [
      { name: 'Визитки односторонние', details: 'Плотный картон, индивидуальный дизайн', priceLabel: '1 000 сум/шт', basePrice: 1000 },
      { name: 'Визитки двусторонние', details: 'Печать с двух сторон', priceLabel: '1 500 сум/шт', basePrice: 1500 },
      { name: 'Визитки с ламинацией', details: 'Матовая или глянцевая защита', priceLabel: '2 000 сум/шт', basePrice: 2000 },
      { name: 'Флаеры односторонние', details: 'Для рекламы и акций', priceLabel: '700 сум/шт', basePrice: 700 },
      { name: 'Флаеры двусторонние', details: 'Яркая двусторонняя печать', priceLabel: '1 000 сум/шт', basePrice: 1000 }
    ]
  },
  {
    categoryTitle: 'Буклеты и другая полиграфия',
    icon: 'file-text',
    note: 'Полный спектр полиграфических услуг для бизнеса, учёбы и мероприятий',
    catalogImage: '/uploads/photo_4_2026-12-03_08-38-52.jpg',
    order: 2,
    items: [
      { name: 'Буклеты (2–3 сгиба)', details: 'С вашим дизайном и фальцовкой', priceLabel: 'от 3 000 сум/шт', basePrice: 3000 },
      { name: 'Листовки (флаеры)', details: 'Рекламные и информационные', priceLabel: 'от 700 сум/шт', basePrice: 700 },
      { name: 'Постеры / Плакаты', details: 'Форматы A4, A3 и больше', priceLabel: 'от 5 000 сум/шт', basePrice: 5000 },
      { name: 'Бейджи', details: 'Для участников и организаторов', priceLabel: 'от 2 000 сум/шт', basePrice: 2000 },
      { name: 'Сертификаты и дипломы', details: 'Плотная бумага, именная печать', priceLabel: 'от 5 000 сум/шт', basePrice: 5000 },
      { name: 'Грамоты', details: 'Для школ, курсов и мероприятий', priceLabel: 'от 5 000 сум/шт', basePrice: 5000 },
      { name: 'Меню для кафе и ресторанов', details: 'Индивидуальный дизайн, плотная бумага', priceLabel: 'от 10 000 сум/шт', basePrice: 10000 }
    ]
  },
  {
    categoryTitle: 'Polaroid и фотографии',
    icon: 'camera',
    note: 'Стильные фото для альбомов, декора и подарков · плотная фотобумага',
    catalogImage: '/uploads/photo_15_2026-12-03_08-38-52.jpg',
    order: 3,
    items: [
      { name: 'Фото 10×15 (1 шт.)', details: 'Классический формат 10×15 см', priceLabel: '5 000 сум', basePrice: 5000 },
      { name: 'Фото 10×15 (10 шт.)', details: 'Набор 10 фотографий', priceLabel: '45 000 сум', basePrice: 45000 },
      { name: 'Фото 10×15 (50 шт.)', details: 'Выгодный набор 50 фото', priceLabel: '200 000 сум', basePrice: 200000 },
      { name: 'Фото 10×15 (100 шт.)', details: 'Большой набор 100 фото', priceLabel: '300 000 сум', basePrice: 300000 },
      { name: 'Polaroid фото (1 шт.)', details: 'Формат 8,5×10,8 см, можно с подписью', priceLabel: '4 000 сум', basePrice: 4000 },
      { name: 'Polaroid фото (10 шт.)', details: 'Набор 10 снимков Polaroid', priceLabel: '35 000 сум', basePrice: 35000 },
      { name: 'Polaroid фото (50 шт.)', details: 'Набор 50 снимков Polaroid', priceLabel: '150 000 сум', basePrice: 150000 },
      { name: 'Polaroid фото (100 шт.)', details: 'Набор 100 снимков Polaroid', priceLabel: '200 000 сум', basePrice: 200000 },
      { name: 'Популярный набор 20 фото', details: 'С подарочной лентой', priceLabel: '80 000 сум', basePrice: 80000 }
    ]
  },
  {
    categoryTitle: 'Фотоальбомы и фотокниги',
    icon: 'book-open',
    note: 'Индивидуальный дизайн, матовая или глянцевая ламинация',
    catalogImage: '/uploads/photo_16_2026-12-03_08-38-52.jpg',
    order: 4,
    items: [
      { name: 'Фотоальбом на пластиковой пружине A5', details: '15×21 см · прочная и лёгкая обложка', priceLabel: 'от 60 000 сум', basePrice: 60000 },
      { name: 'Фотоальбом на пластиковой пружине A4', details: '21×29,7 см · с ламинацией', priceLabel: 'от 80 000 сум', basePrice: 80000 },
      { name: 'Фотоальбом на металлических кольцах A5', details: '15×21 см · надёжные кольца', priceLabel: 'от 65 000 сум', basePrice: 65000 },
      { name: 'Фотоальбом на металлических кольцах A4', details: '21×29,7 см · надёжные кольца', priceLabel: 'от 85 000 сум', basePrice: 85000 },
      { name: 'Фотокнига на пружине или кольцах A5', details: '15×21 см · плотные страницы', priceLabel: 'от 90 000 сум', basePrice: 90000 },
      { name: 'Фотокнига на пружине или кольцах A4', details: '21×29,7 см · плотные страницы', priceLabel: 'от 120 000 сум', basePrice: 120000 },
      { name: 'Фотокнига (премиум) A5', details: '15×21 см · твёрдая обложка, премиум-печать', priceLabel: 'от 120 000 сум', basePrice: 120000 },
      { name: 'Фотокнига (премиум) A4', details: '21×29,7 см · твёрдая обложка, премиум-печать', priceLabel: 'от 150 000 сум', basePrice: 150000 }
    ]
  },
  {
    categoryTitle: 'Фотомагниты, брелоки и значки',
    icon: 'key-round',
    note: 'С вашим фото или логотипом бизнеса · квадрат, круг, сердце',
    catalogImage: '/uploads/photo_14_2026-12-03_08-38-52.jpg',
    order: 5,
    items: [
      { name: 'Фотомагнит (1 шт.)', details: 'Надёжная магнитная основа', priceLabel: '8 000 сум', basePrice: 8000 },
      { name: 'Фотомагниты (5 шт.)', details: 'Набор 5 магнитов', priceLabel: '35 000 сум', basePrice: 35000 },
      { name: 'Фотомагниты (10 шт.)', details: 'Набор 10 магнитов', priceLabel: '60 000 сум', basePrice: 60000 },
      { name: 'Polaroid магнит (1 шт.)', details: 'Стильный формат Polaroid на магните', priceLabel: '4 000 сум', basePrice: 4000 },
      { name: 'Polaroid магниты (10 шт.)', details: 'Набор 10 магнитов Polaroid', priceLabel: '35 000 сум', basePrice: 35000 },
      { name: 'Polaroid магниты (50 шт.)', details: 'Большой набор 50 магнитов', priceLabel: '150 000 сум', basePrice: 150000 },
      { name: 'Подарочный набор с фотомагнитами (4 шт.)', details: 'В коробочке с атласной лентой', priceLabel: '30 000 сум', basePrice: 30000 },
      { name: 'Подарочный набор с фотомагнитами (6 шт.)', details: 'В коробочке с атласной лентой', priceLabel: '45 000 сум', basePrice: 45000 },
      { name: 'Подарочный набор с фотомагнитами (9 шт.)', details: 'В коробочке с атласной лентой', priceLabel: '65 000 сум', basePrice: 65000 },
      { name: 'Брелоки с фото / логотипом (от тиража)', details: 'Квадрат, сердце или с брендом', priceLabel: 'от 6 000 сум/шт', basePrice: 6000 },
      { name: 'Брелоки-минифото Polaroid', details: 'Миниатюрная рамка Polaroid', priceLabel: 'от 5 000 сум/шт', basePrice: 5000 },
      { name: 'Брелок с фото (штучно, 1 шт.)', details: 'Индивидуальное изготовление', priceLabel: '25 000 сум', basePrice: 25000 },
      { name: 'Значки с фото', details: 'Яркая печать, металлическая булавка', priceLabel: 'от 6 000 сум/шт', basePrice: 6000 },
      { name: 'Значки с логотипом', details: 'Для мероприятий, школ и бизнеса', priceLabel: 'от 5 000 сум/шт', basePrice: 5000 }
    ]
  },
  {
    categoryTitle: 'Подарочные коробки и наборы',
    icon: 'gift',
    note: 'Готовые и индивидуальные боксы с атласной лентой — оформляем под ваш повод',
    catalogImage: '/uploads/photo_10_2026-12-03_08-38-52.jpg',
    order: 6,
    items: [
      { name: 'Мини-бокс', details: 'Компактный подарочный набор с фото и открыткой', priceLabel: '80 000 – 100 000 сум', basePrice: 80000 },
      { name: 'Стандарт-бокс', details: 'Фото Polaroid, брелок, открытка, упаковка с лентой', priceLabel: '150 000 – 180 000 сум', basePrice: 150000 },
      { name: 'Премиум-бокс', details: 'Максимальное наполнение и индивидуальный дизайн', priceLabel: '250 000 – 300 000 сум', basePrice: 250000 }
    ]
  },
  {
    categoryTitle: 'Открытки и приглашения',
    icon: 'heart',
    note: 'Плотный картон, ламинация, закруглённые углы, конверт и сургучная печать',
    catalogImage: '/uploads/photo_11_2026-12-03_08-38-52.jpg',
    order: 7,
    items: [
      { name: 'Открытки (праздничные / день рождения)', details: 'С авторским дизайном', priceLabel: 'от 5 000 – 25 000 сум', basePrice: 5000 },
      { name: 'Открытки благодарности', details: '«Спасибо за заказ» и именные карточки', priceLabel: 'от 5 000 – 20 000 сум', basePrice: 5000 },
      { name: 'Открытки с вашим дизайном / фото', details: 'Персональная печать', priceLabel: 'от 10 000 – 30 000 сум', basePrice: 10000 },
      { name: 'Приглашения на мероприятия', details: 'В конверте, с лентой или печатью', priceLabel: 'от 10 000 – 40 000 сум', basePrice: 10000 },
      { name: 'Приглашения на свадьбу', details: 'Индивидуальный дизайн + конверт', priceLabel: 'от 15 000 – 60 000 сум', basePrice: 15000 },
      { name: 'Приглашения на Baby Shower / Гендер пати', details: 'Особые семейные события', priceLabel: 'от 15 000 – 50 000 сум', basePrice: 15000 },
      { name: 'Наборы открыток', details: 'Комплекты в едином стиле', priceLabel: 'от 25 000 – 100 000 сум', basePrice: 25000 }
    ]
  },
  {
    categoryTitle: 'Наклейки и стикеры',
    icon: 'sparkles',
    note: 'Глянцевые, матовые и прозрачные · любая форма и размер',
    catalogImage: '/uploads/photo_9_2026-12-03_08-38-52.jpg',
    order: 8,
    items: [
      { name: 'Стикеры-наборы', details: 'Яркие стикерпаки для декора и подарков', priceLabel: 'от 10 000 – 40 000 сум', basePrice: 10000 },
      { name: 'Именные стикеры', details: 'С именем, надписью или логотипом', priceLabel: 'от 20 000 – 60 000 сум', basePrice: 20000 },
      { name: 'Стикеры для упаковки', details: '«Спасибо за заказ!», бренд-наклейки', priceLabel: 'от 10 000 – 30 000 сум', basePrice: 10000 },
      { name: 'Стикеры для учёбы', details: 'Для тетрадей, планеров и конспектов', priceLabel: 'от 15 000 – 50 000 сум', basePrice: 15000 },
      { name: 'Мотивационные стикеры', details: 'Тёплые фразы и иллюстрации', priceLabel: 'от 15 000 – 50 000 сум', basePrice: 15000 },
      { name: 'Тематические стикеры', details: 'Праздничные и сезонные наборы', priceLabel: 'от 10 000 – 40 000 сум', basePrice: 10000 }
    ]
  },
  {
    categoryTitle: 'Календари, ежедневники и планеры',
    icon: 'calendar-days',
    note: 'С вашим фото, логотипом или цитатой · печать от 1 штуки',
    catalogImage: '/uploads/photo_7_2026-12-03_08-38-52.jpg',
    order: 9,
    items: [
      { name: 'Карманный календарь (8×5 см)', details: 'Удобный формат-визитка', priceLabel: 'от 5 000 – 15 000 сум', basePrice: 5000 },
      { name: 'Настольный календарь (домик)', details: 'Для дома и офиса', priceLabel: 'от 50 000 – 120 000 сум', basePrice: 50000 },
      { name: 'Настольный календарь на кольцах', details: 'Стильный перекидной на кольцах', priceLabel: 'от 80 000 – 150 000 сум', basePrice: 80000 },
      { name: 'Настенный календарь A4 / A3', details: 'Плотная бумага, яркие цвета', priceLabel: 'от 50 000 – 180 000 сум', basePrice: 50000 },
      { name: 'Перекидной календарь (12 листов)', details: 'Каждый месяц со своим фото', priceLabel: 'от 100 000 – 250 000 сум', basePrice: 100000 },
      { name: 'Календарь с вашим дизайном', details: 'Индивидуальная вёрстка под заказ', priceLabel: 'от 80 000 – 300 000 сум', basePrice: 80000 },
      { name: 'Ежедневник на пружине (металл / пластик)', details: 'Форматы A5, A6, B5 · обложка на выбор', priceLabel: 'от 50 000 – 150 000 сум', basePrice: 50000 },
      { name: 'Ежедневник на кольцах', details: 'Форматы A5, A6, B5 · разделители и трекеры', priceLabel: 'от 100 000 – 250 000 сум', basePrice: 100000 }
    ]
  },
  {
    categoryTitle: 'Развивающие игры, карточки и PDF-файлы',
    icon: 'puzzle',
    note: 'Двуязычные материалы (узб/рус), плотная безопасная ламинация или мгновенный PDF',
    catalogImage: '/uploads/photo_12_2026-12-03_08-38-52.jpg',
    order: 10,
    items: [
      { name: 'Карточки «Цвета»', details: 'Для малышей и дошкольников (узб/рус)', priceLabel: 'от 20 000 сум', basePrice: 20000 },
      { name: 'Игры на липучках (наборы A4)', details: 'Комплекты развивающих игр на липучках', priceLabel: '20 000 – 250 000 сум', basePrice: 20000 },
      { name: 'Алфавит / Цифры и счёт / Найди пару', details: 'Яркие двуязычные карточки', priceLabel: 'от 25 000 сум', basePrice: 25000 },
      { name: 'Карточки «Профессии» / «Одежда»', details: 'Узбекский + русский язык', priceLabel: 'от 25 000 сум', basePrice: 25000 },
      { name: 'Тематические игровые карточки', details: 'Животные, фрукты, овощи, транспорт', priceLabel: '25 000 – 90 000 сум', basePrice: 25000 },
      { name: 'Карточки «Кто? Где? Что делает?» / «Семейное дерево»', details: 'Развитие речи и словарного запаса', priceLabel: 'от 30 000 сум', basePrice: 30000 },
      { name: 'Комплексные обучающие наборы', details: 'Для дома, детского сада и начальных классов', priceLabel: '50 000 – 300 000 сум', basePrice: 50000 },
      { name: 'PDF-файлы (электронный набор)', details: 'Обучающие материалы, игры, рабочие листы, планеры', priceLabel: 'от 50 000 сум/набор', basePrice: 50000 }
    ]
  },
  {
    categoryTitle: 'Игральные карты с вашими фото',
    icon: 'award',
    note: 'Плотная фотобумага + ламинация · подарочная коробочка в подарок · срок 3–5 дней',
    catalogImage: '/uploads/photo_17_2026-12-03_08-38-52.jpg',
    order: 11,
    items: [
      { name: 'Игральные карты с фото (36 карт)', details: 'Индивидуальный дизайн + подарочная коробочка', priceLabel: '200 000 сум', basePrice: 200000 },
      { name: 'Игральные карты с фото (54 карты)', details: 'Полная колода + подарочная коробочка в подарок', priceLabel: '310 000 сум', basePrice: 310000 }
    ]
  }
];

const BANNERS = [
  {
    title: 'Приглашаем торговых агентов в команду!',
    subtitle:
      'Свободный график в Бухаре (онлайн и офлайн), обучение и комиссия 12% → 15% → 20% с каждого заказа. Опыт не обязателен!',
    type: 'vacancy',
    badgeText: 'Вакансия · 12%–20%',
    discountTag: '',
    image: encodeURI('/uploads/баннер агентов.jpg'),
    displayMode: 'split',
    bgTheme: 'rose',
    buttonText: 'Написать «АГЕНТ» в TG',
    buttonLink: 'https://t.me/memoryprint_uz?text=%D0%90%D0%93%D0%95%D0%9D%D0%A2',
    order: 1,
    active: true
  },
  {
    title: 'Партнёрская программа: уровни и призы',
    subtitle:
      '12% начинающий → 15% активный (15 заказов/мес) → 20% топ-агент (30 заказов/мес) + ежемесячный приз лучшему агенту!',
    type: 'vacancy',
    badgeText: 'Топ-агент · до 20%',
    discountTag: '',
    image: encodeURI('/uploads/баннер агентов 2.jpg'),
    displayMode: 'split',
    bgTheme: 'violet',
    buttonText: 'Стать агентом',
    buttonLink: 'https://t.me/memoryprint_uz?text=%D0%90%D0%93%D0%95%D0%9D%D0%A2',
    order: 2,
    active: true
  }
];

async function runSeed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI не задан в .env');
    process.exit(1);
  }

  console.log('Подключаемся к MongoDB...');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
  console.log('MongoDB подключена.');

  // Обновляем категории (товары не трогаем)
  await Category.deleteMany({});
  const insertedCats = await Category.insertMany(CATEGORIES);
  console.log(`Категории созданы: ${insertedCats.length}`);

  // Обновляем прайс-листы
  await PriceGroup.deleteMany({});
  const insertedPrices = await PriceGroup.insertMany(PRICE_GROUPS);
  const totalItems = insertedPrices.reduce((sum, g) => sum + (g.items || []).length, 0);
  console.log(`Прайс-листы созданы: ${insertedPrices.length} разделов (${totalItems} позиций)`);

  // Обновляем баннеры (объявление о наборе торговых агентов)
  await Banner.deleteMany({});
  const insertedBanners = await Banner.insertMany(BANNERS);
  console.log(`Баннеры созданы: ${insertedBanners.length}`);

  await mongoose.disconnect();
  console.log('Seed успешно завершён!');
}

runSeed().catch((err) => {
  console.error('Ошибка seed:', err);
  process.exit(1);
});
