module.exports = {
  apps: [{
    name: 'breeze-cid-proxy',
    script: 'app.js',
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_restarts: 6,
    restart_delay: 10000,
    min_uptime: 15000,
    kill_timeout: 12000,
    shutdown_with_message: true,
    watch: false,
    env: { NODE_ENV: 'production', PORT: 3000 },
  }],
};
