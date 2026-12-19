const { spawn } = require('child_process');
const path = require('path');

const port = process.env.PORT || '3000';
const url = `http://localhost:${port}`;
const shouldOpen = !process.argv.includes('--no-open');

const env = {
  ...process.env,
  PORT: port,
  HOST: '127.0.0.1',
  SITE_URL: url,
  LOCAL_PREVIEW: 'true',
  DISABLE_TG_BOT: 'true'
};

console.log('🚀 Запуск локального предпросмотра Memory Print...');
console.log(`🌐 Сайт:         ${url}`);
console.log(`🔐 Админ-панель: ${url}/admin`);
console.log('🛑 Чтобы остановить сервер, закройте это окно или нажмите Ctrl+C.\n');

const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
  stdio: 'inherit',
  env
});

if (shouldOpen) {
  setTimeout(() => {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  }, 1800);
}

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
