/**
 * Memory Print — Специальный скрипт автоматической установки и подготовки проекта
 * Запуск: node setup   или   npm run setup
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const forceInstall = process.argv.includes('--force-install') || !fs.existsSync(path.join(ROOT, 'node_modules', 'swiper'));

console.log('\n======================================================');
console.log(' 🌸 Memory Print — Автоматическая установка и настройка');
console.log('======================================================\n');

// 1. Установка всех npm-зависимостей (сервер + UI-библиотеки)
if (!process.argv.includes('--post')) {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  if (forceInstall || !fs.existsSync(path.join(ROOT, 'node_modules'))) {
    console.log('📦 Шаг 1/3: Установка всех пакетов и UI-библиотек...');
    execSync(`${npmBin} install --no-audit --no-fund`, { cwd: ROOT, stdio: 'inherit' });
  } else {
    console.log('📦 Шаг 1/3: Проверка и докачка пакетов...');
    execSync(`${npmBin} install --no-audit --no-fund`, { cwd: ROOT, stdio: 'inherit' });
  }
}

// 2. Подготовка папок для загрузок и локального резерва БД
console.log('\n📁 Шаг 2/3: Проверка рабочих директорий...');
const dirs = [
  path.join(ROOT, 'public', 'uploads'),
  path.join(ROOT, 'data')
];

for (const dir of dirs) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`   + Создана папка: ${path.relative(ROOT, dir)}`);
  } else {
    console.log(`   ✓ Папка готова:  ${path.relative(ROOT, dir)}`);
  }
}

// 3. Проверка файла .env
console.log('\n🔐 Шаг 3/3: Проверка файла окружения .env...');
const envPath = path.join(ROOT, '.env');
const envExamplePath = path.join(ROOT, '.env.example');

if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
  fs.copyFileSync(envExamplePath, envPath);
  console.log('   + Создан файл .env на основе шаблона .env.example');
} else {
  console.log('   ✓ Файл .env найден');
}

console.log('\n======================================================');
console.log(' ✅ Всё успешно установлено и готово к запуску!');
console.log('------------------------------------------------------');
console.log(' ▶ Запуск сайта:        node server   (или npm start)');
console.log(' 🌐 Адрес магазина:     http://localhost:3000');
console.log(' 🛠  Админ-панель:       http://localhost:3000/admin');
console.log('======================================================\n');
