require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });

async function main() {
  const port = Number(process.env.PORT || 5000);
  for (const path of [
    '/health',
    '/api/v1/catalog/categories',
    '/api/v1/catalog/products',
    '/api/v1/catalog/banners',
  ]) {
    const result = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: AbortSignal.timeout(10000),
    });
    const body = await result.json();
    console.log(`${path} ${result.status}`);
    if (!result.ok || body.success !== true) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('Smoke request failed:', error.cause?.code || error.name);
  process.exitCode = 1;
});
