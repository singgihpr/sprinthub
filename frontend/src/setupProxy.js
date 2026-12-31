// Loaded by the dev server only (npm start). With DEV_API_PROXY set, it serves /api from the same
// origin as the app, as nginx does in production: browsers block the login call across ports.
module.exports = (app) => {
  const target = process.env.DEV_API_PROXY;
  if (!target) return;
  const { createProxyMiddleware } = require("http-proxy-middleware");
  app.use(createProxyMiddleware("/api", { target }));
};
