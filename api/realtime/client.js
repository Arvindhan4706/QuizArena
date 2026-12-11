module.exports = async function handler(req, res) {
  const { getServerlessSocketClientScript } = await import('../../server/serverlessRealtime.mjs');
  res.writeHead(200, {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(getServerlessSocketClientScript());
};
