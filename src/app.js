const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:4200,http://127.0.0.1:4200')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
if (process.env.NODE_ENV !== 'test') app.use(morgan(':method :status :response-time ms'));

app.get('/health', async (req, res) => {
  const health = { status: 'ok', database: 'unknown' };
  try {
    const { testConnection } = require('./config/database');
    await testConnection();
    health.database = 'connected';
    res.json({ success: true, data: health });
  } catch (error) {
    health.status = 'degraded';
    health.database = 'disconnected';
    health.reason = 'Database unavailable';
    res.status(503).json({ success: false, data: health });
  }
});

app.use(['/api/auth', '/api/v1/auth'], require('./routes/auth.routes'));
app.use(['/api/catalog', '/api/v1/catalog'], require('./routes/catalog.routes'));
app.use(['/api/addresses', '/api/v1/addresses'], require('./routes/address.routes'));
app.use(['/api/cart', '/api/v1/cart'], require('./routes/cart.routes'));
app.use(['/api/orders', '/api/v1/orders'], require('./routes/order.routes'));
app.use(['/api/settings', '/api/v1/settings'], require('./routes/settings.routes'));
app.use(['/api/admin', '/api/v1/admin'], require('./routes/admin.routes'));
require('./routes/image.routes').mountImages(app);
app.use(notFound);
app.use(errorHandler);
module.exports = app;
