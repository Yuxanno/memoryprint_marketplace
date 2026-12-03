module.exports = {
  apps: [
    {
      name: 'memory-print',
      script: 'server.js',
      cwd: '/var/www/memoryprint_marketplace',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3000,
        SITE_URL: 'http://189.74.101.30'
      }
    }
  ]
};
