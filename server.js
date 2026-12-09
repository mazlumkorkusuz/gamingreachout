const { createServer } = require('http')
const https = require('https')
const { parse } = require('url')
const next = require('next')
const port = parseInt(process.env.PORT, 10) || 3000
const app = next({ dev: false })
const handle = app.getRequestHandler()

// Open tracking for outreach mails: the logo and pixel in a mail point at this site's /t, which is
// forwarded to the dashboard's tracking endpoint. That way a mail sent from this domain only loads
// images from this domain.
const TRACKING_HOST = process.env.TRACKING_HOST || 'uniquenpcmarketing.com'
const TRACKING_PATH = '/api/mail-tracking'
// 1×1 transparent PNG, sent when the dashboard can't be reached so the mail never shows a broken image
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

function sendPixel(res) {
  if (res.headersSent) return res.end()
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PIXEL.length, 'Cache-Control': 'no-store' })
  res.end(PIXEL)
}

function forwardTracking(req, res, search) {
  const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString()
  const upstream = https.request(
    {
      host: TRACKING_HOST,
      path: TRACKING_PATH + (search || ''),
      method: 'GET',
      timeout: 10000,
      headers: {
        host: TRACKING_HOST,
        'user-agent': req.headers['user-agent'] || '',
        'x-forwarded-for': clientIp,
      },
    },
    (up) => {
      if (up.statusCode !== 200) {
        up.resume()
        return sendPixel(res)
      }
      res.writeHead(200, {
        'Content-Type': up.headers['content-type'] || 'image/png',
        ...(up.headers['content-length'] ? { 'Content-Length': up.headers['content-length'] } : {}),
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      })
      up.pipe(res)
    },
  )
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')))
  upstream.on('error', () => sendPixel(res))
  upstream.end()
}

app.prepare().then(() => {
  createServer((req, res) => {
    const parsedUrl = parse(req.url, true)
    if (parsedUrl.pathname === '/t' && (req.method === 'GET' || req.method === 'HEAD')) {
      return forwardTracking(req, res, parsedUrl.search)
    }
    handle(req, res, parsedUrl)
  }).listen(port, '0.0.0.0', () => {
    console.log(`Ready on port ${port}`)
  })
})
