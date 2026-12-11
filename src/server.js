require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

async function start() {
  const port = require('./config/env').serverEnv();
  const app = require('./app');
  const { pool } = require('./config/database');
  const server = app.listen(port, '0.0.0.0', () =>
    console.log(`Velora API listening on port ${port}`),
  );
  server.on('error', (error) => {
    console.error('HTTP listener failed', error.code);
    process.exitCode = 1;
  });
  function shutdown() {
    const deadline = setTimeout(() => process.exit(1), 10000).unref();
    server.close(async () => {
      try {
        await pool.end();
        clearTimeout(deadline);
      } catch {
        process.exitCode = 1;
      }
    });
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('Startup failed:', error.message);
  process.exitCode = 1;
});
