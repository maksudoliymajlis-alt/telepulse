import express from 'express';
import fs from 'fs';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Body parser with 50MB limit for high-res photo/video uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Gracefully handle malformed JSON syntax errors without leaking server stack trace
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Некорректный синтаксис JSON в запросе' });
  }
  next();
});

// Comprehensive Security Headers Middleware
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), payment=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
});

// Serve public static assets (including favicons) immediately
app.use(express.static(path.resolve(__dirname, 'public')));

// Explicit Favicon Routes with standard MIME types and cache headers
app.get('/favicon.ico', (_req, res) => {
  res.setHeader('Content-Type', 'image/x-icon');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'public', 'favicon.ico'));
});

app.get('/favicon.svg', (_req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'public', 'favicon.svg'));
});

app.get('/favicon-32x32.png', (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'public', 'favicon-32x32.png'));
});

app.get('/favicon-16x16.png', (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'public', 'favicon-16x16.png'));
});

app.get('/apple-touch-icon.png', (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, 'public', 'apple-touch-icon.png'));
});

// Disable sensitive API caching
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Credentials & Security Configuration
const DEFAULT_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const DEFAULT_BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || '';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';

// Secrets must come from the environment (.env) — never hardcode them in source.
function requireSecret(name: string, minLength: number): string {
  const value = process.env[name];
  if (!value || value.trim().length < minLength) {
    console.error(
      `[SECURITY] Переменная окружения ${name} не задана или слишком короткая (минимум ${minLength} символов). ` +
        `Укажите её в файле .env (см. .env.example).`
    );
    process.exit(1);
  }
  return value;
}

const ADMIN_PASSWORD = requireSecret('ADMIN_PASSWORD', 10);
const SESSION_SECRET = requireSecret('SESSION_SECRET', 32);

function isValidAdminUsername(username: string): boolean {
  if (!username || typeof username !== 'string') return false;
  const clean = username.trim().toLowerCase();
  const allowed = [ADMIN_USERNAME.toLowerCase()];
  return allowed.includes(clean);
}

// Constant-Time String Comparison (Timing-Attack Defense)
function safeStringCompare(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// Client IP extractor with sanitization
function getClientIp(req: express.Request): string {
  const xForwardedFor = req.headers['x-forwarded-for'];
  if (typeof xForwardedFor === 'string' && xForwardedFor.trim()) {
    const candidate = xForwardedFor.split(',')[0].trim();
    if (/^[0-9a-fA-F:.]+$/.test(candidate)) {
      return candidate;
    }
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

// Rate Limiting & Brute-Force Shield
interface LoginAttempt {
  attempts: number;
  lockUntil: number;
  lastAttempt: number;
}
const loginAttempts = new Map<string, LoginAttempt>();

// General API request window counter: IP -> { count: number, resetAt: number }
interface RateLimitBucket {
  count: number;
  resetAt: number;
}
const apiRateLimits = new Map<string, RateLimitBucket>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = apiRateLimits.get(key);

  if (!bucket || bucket.resetAt <= now) {
    apiRateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (bucket.count >= maxRequests) {
    return false;
  }

  bucket.count += 1;
  return true;
}

// Periodic cleanup of rate limit maps every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of apiRateLimits.entries()) {
    if (v.resetAt <= now) apiRateLimits.delete(k);
  }
  for (const [k, v] of loginAttempts.entries()) {
    if (v.lockUntil <= now && now - v.lastAttempt > 30 * 60 * 1000) {
      loginAttempts.delete(k);
    }
  }
}, 10 * 60 * 1000);

// Captcha store: id -> { code: string, expiresAt: number }
interface CaptchaEntry {
  code: string;
  expiresAt: number;
}
const captchaStore = new Map<string, CaptchaEntry>();

// Channel Cache to prevent Telegram 429 rate limit: channel -> { posts: any[], timestamp: number }
interface ChannelCacheEntry {
  posts: any[];
  timestamp: number;
}
const channelCache = new Map<string, ChannelCacheEntry>();

// Generate SVG Captcha with anti-OCR noise & rotation
function generateCaptcha(): { id: string; svg: string } {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }

  const id = crypto.randomUUID();
  captchaStore.set(id, {
    code: code.toUpperCase(),
    expiresAt: Date.now() + 5 * 60 * 1000, // 5 min expiry
  });

  // Limit max in-memory captchas to 1,000 to prevent RAM DoS
  if (captchaStore.size > 1000) {
    const oldestKey = captchaStore.keys().next().value;
    if (oldestKey) captchaStore.delete(oldestKey);
  }

  const width = 130;
  const height = 44;
  const colors = ['#2563eb', '#1d4ed8', '#0284c7', '#0369a1'];

  let lettersSvg = '';
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    const x = 16 + i * 26;
    const y = 30 + (Math.random() * 4 - 2);
    const rotate = Math.random() * 16 - 8;
    const color = colors[i % colors.length];
    lettersSvg += `<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-weight="bold" font-size="24" fill="${color}" transform="rotate(${rotate}, ${x}, ${y})">${char}</text>`;
  }

  // Anti-bot noise lines
  let linesSvg = '';
  for (let i = 0; i < 3; i++) {
    const x1 = Math.random() * width;
    const y1 = Math.random() * height;
    const x2 = Math.random() * width;
    const y2 = Math.random() * height;
    linesSvg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-width="1.2" stroke-opacity="0.5"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background:#e2e8f0;border-radius:8px;user-select:none;">${linesSvg}${lettersSvg}</svg>`;

  return { id, svg };
}

// Session Token Generation & Verification (HMAC-SHA256 with nonce and safe compare)
function createSessionToken(username: string): string {
  const payload = {
    u: username,
    nonce: crypto.randomBytes(16).toString('hex'),
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  };
  const payloadStr = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadStr)
    .digest('base64url');
  return `${payloadStr}.${signature}`;
}

function verifySessionToken(token: string): boolean {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadStr, signature] = parts;
  if (!payloadStr || !signature) return false;

  const expectedSignature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadStr)
    .digest('base64url');

  if (!safeStringCompare(signature, expectedSignature)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf-8'));
    if (!payload.exp || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return false;
    }
    return isValidAdminUsername(payload.u);
  } catch {
    return false;
  }
}

// Auth Middleware: enforces valid session tokens on private API endpoints
function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Доступ запрещен. Требуется авторизация в системе TelePulse.' });
  }

  const token = authHeader.slice(7).trim();
  if (!verifySessionToken(token)) {
    return res.status(401).json({ error: 'Сессия истекла или недействительна. Пожалуйста, выполните вход заново.' });
  }

  next();
}

// SSRF (Server-Side Request Forgery) Protection helper
function isSafeMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    // Protocol must be strictly http or https
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    // Reject credentials in URL
    if (parsed.username || parsed.password) {
      return false;
    }
    // Only standard HTTP/HTTPS ports
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();

    // Reject localhost, local, internal domains
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.lan')
    ) {
      return false;
    }

    // Reject IPv6 loopback / private
    if (
      hostname === '[::1]' ||
      hostname === '::1' ||
      hostname.startsWith('fe80:') ||
      hostname.startsWith('fc00:') ||
      hostname.startsWith('fd00:')
    ) {
      return false;
    }

    // Check IPv4 octets
    const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [, o1, o2, o3, o4] = ipv4Match.map(Number);
      if (o1 > 255 || o2 > 255 || o3 > 255 || o4 > 255) return false;
      // 0.0.0.0/8
      if (o1 === 0) return false;
      // 127.0.0.0/8 loopback
      if (o1 === 127) return false;
      // 10.0.0.0/8 private
      if (o1 === 10) return false;
      // 169.254.0.0/16 link-local / Cloud metadata
      if (o1 === 169 && o2 === 254) return false;
      // 172.16.0.0/12 private
      if (o1 === 172 && o2 >= 16 && o2 <= 31) return false;
      // 192.168.0.0/16 private
      if (o1 === 192 && o2 === 168) return false;
      // 100.64.0.0/10 carrier NAT
      if (o1 === 100 && o2 >= 64 && o2 <= 127) return false;
      // Broadcast
      if (o1 === 255 && o2 === 255 && o3 === 255 && o4 === 255) return false;
    }

    return true;
  } catch {
    return false;
  }
}

// Extract exact native video dimensions and duration using ffprobe
function extractVideoMetadata(filePath: string): { width?: number; height?: number; duration?: number } {
  try {
    const cmd = `ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration -of json "${filePath}"`;
    const out = execSync(cmd, { timeout: 6000 }).toString();
    const data = JSON.parse(out);
    if (data.streams && data.streams[0]) {
      const s = data.streams[0];
      return {
        width: s.width ? Number(s.width) : undefined,
        height: s.height ? Number(s.height) : undefined,
        duration: s.duration ? Math.round(Number(s.duration)) : undefined,
      };
    }
  } catch (err) {
    console.warn('ffprobe metadata extraction failed:', err);
  }
  return {};
}

// ----------------- AUTH ENDPOINTS -----------------

// 1. Get Captcha with rate-limiting
app.get('/api/auth/captcha', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`captcha_${ip}`, 30, 60 * 1000)) {
    return res.status(429).json({ error: 'Слишком много запросов капчи. Подождите 1 минуту.' });
  }
  const captcha = generateCaptcha();
  return res.json(captcha);
});

// 2. Login with Credentials, Captcha, Timing-Safe verification, and Brute-force protection
app.post('/api/auth/login', (req, res) => {
  const ip = getClientIp(req);

  // General rate limit: max 12 login submissions per minute per IP
  if (!checkRateLimit(`login_${ip}`, 12, 60 * 1000)) {
    return res.status(429).json({
      error: 'Слишком много попыток входа за короткое время. Подождите 1 минуту.',
    });
  }

  const attempt = loginAttempts.get(ip);
  const now = Date.now();

  // Check lockout
  if (attempt && attempt.lockUntil > now) {
    const remainingMin = Math.ceil((attempt.lockUntil - now) / (60 * 1000));
    return res.status(429).json({
      error: `Доступ заблокирован для защиты от подбора пароля. Попробуйте снова через ${remainingMin} мин.`,
    });
  }

  const { username, password, captchaId, captchaAnswer } = req.body;

  // Validate Captcha presence
  if (!captchaId || !captchaAnswer || typeof captchaAnswer !== 'string') {
    return res.status(400).json({ error: 'Пожалуйста, введите проверочный код с картинки (капчу).' });
  }

  const storedCaptcha = captchaStore.get(captchaId);
  if (!storedCaptcha || storedCaptcha.expiresAt < now) {
    if (storedCaptcha) captchaStore.delete(captchaId);
    return res.status(400).json({ error: 'Срок действия капчи истек. Нажмите «Обновить» и введите новый код.' });
  }

  // Captcha single-use consumption
  captchaStore.delete(captchaId);

  if (captchaAnswer.trim().toUpperCase() !== storedCaptcha.code) {
    return res.status(400).json({ error: 'Неверный проверочный код (капча). Проверьте символы и повторите ввод.' });
  }

  // Timing-safe comparison of Username & Password
  const cleanUser = typeof username === 'string' ? username.trim() : '';
  const cleanPass = typeof password === 'string' ? password.trim() : '';

  const userMatches = isValidAdminUsername(cleanUser);
  const passMatches = safeStringCompare(cleanPass, ADMIN_PASSWORD);

  if (!userMatches || !passMatches) {
    const currentAttempts = (attempt?.attempts || 0) + 1;
    const lockUntil = currentAttempts >= 5 ? now + 15 * 60 * 1000 : 0;
    loginAttempts.set(ip, { attempts: currentAttempts, lockUntil, lastAttempt: now });

    if (currentAttempts >= 5) {
      return res.status(429).json({
        error: 'Превышен лимит попыток (5 из 5). В целях безопасности доступ заблокирован на 15 минут.',
      });
    }

    return res.status(401).json({
      error: `Неверный логин или пароль! Осталось попыток: ${5 - currentAttempts}.`,
    });
  }

  // Login Success
  loginAttempts.delete(ip);
  const token = createSessionToken(cleanUser);
  return res.json({
    success: true,
    token,
    user: cleanUser,
  });
});

// 3. Verify Session
app.get('/api/auth/verify', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ valid: false });
  }
  const token = authHeader.slice(7).trim();
  const isValid = verifySessionToken(token);
  if (!isValid) {
    return res.status(401).json({ valid: false });
  }
  return res.json({ valid: true, user: ADMIN_USERNAME });
});

// Helper to clean channel username
function sanitizeChannelName(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let name = input.trim();
  name = name.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '');
  name = name.replace(/^s\//i, '');
  name = name.replace(/^@/, '');
  name = name.replace(/\/.*$/, '');
  return name.trim();
}

// Rotating user-agents for Telegram web preview fetching
const TELEGRAM_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0',
];

// Fallback seed posts in case Telegram server blocks cloud runner IP temporarily
const CHANNEL_FALLBACK_SEEDS: Record<string, any[]> = {
  militsiya_uzb: [
    {
      id: 'MILITSIYA_UZB/175480',
      channel: 'MILITSIYA_UZB',
      postUrl: 'https://t.me/MILITSIYA_UZB/175480',
      text: '☄️ 2027 йилдан бошлаб ишлайдиган оналарнинг 2–3 ёшли фарзандлари учун хусусий боғча харажатлари қисман қоплаб берилади.\n\nБу ҳақда Ўзбекистон Республикаси Мактабгача ва мактаб таълими вазирлиги матбуот хизмати хабар берди.',
      rawHtml: '☄️ 2027 йилдан бошлаб ишлайдиган оналарнинг 2–3 ёшли фарзандлари учун хусусий боғча харажатлари қисман қоплаб берилади.<br><br>Бу ҳақда Ўзбекистон Республикаси Мактабгача ва мактаб таълими вазирлиги матбуот хизмати хабар берди.',
      date: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
      views: '42.8K',
      photos: ['https://cdn4.telesco.pe/file/T5cMFixvWqq59obJm_Nu30jEg2iiiDo1lOqwdZaXEs2zhkn-CYmXCfmq1Hox6DQCcyNJkKIhqWOUy02aXTFYzzoqoMyFHSQb3FZPMksxIg8ga2tr-xA1zxqjDpo9kMbii4Pry87sSnTs6IJJ9cnnGweomzkN4YlX3mAASwSO1BFs5R7n0OwsTQAu8cTDPIMeCj9NijzhkGKLCNOvm18H70K5xCYBAUYr8LHiAJkOlyfogvnABBpYNpp9peNf_luTsjyixS3a_hJouSX2_Y-RqjPrJOULAot-rqW0Vh82eCfPaS0ecg19jpQ7JoN1810NDSedpbqZMa8npSQbxfPcJw.jpg'],
      hasVideo: false,
    },
    {
      id: 'MILITSIYA_UZB/175479',
      channel: 'MILITSIYA_UZB',
      postUrl: 'https://t.me/MILITSIYA_UZB/175479',
      text: '⚠️ Йўл ҳаракати хавфсизлиги хизмати ҳайдовчиларни об-ҳаво ўзгариши сабабли эҳтиёткорликка чақиради.\n\nЁғингарчилик ва туман туфайли йўлларда кўриниш масофаси қисқариши мумкин. Тезлик меъёрига ва оралиқ масофага қатъий риоя қилинг.',
      rawHtml: '⚠️ Йўл ҳаракати хавфсизлиги хизмати ҳайдовчиларни об-ҳаво ўзгариши сабабли эҳтиёткорликка чақиради.<br><br>Ёғингарчилик ва туман туфайли йўлларда кўриниш масофаси қисқариши мумкин.',
      date: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
      views: '35.1K',
      photos: [],
      hasVideo: false,
    }
  ],
  daryo_live: [
    {
      id: 'daryo_live/147635',
      channel: 'daryo_live',
      postUrl: 'https://t.me/daryo_live/147635',
      text: 'Oʻqituvchilarga toʻlangan mukofot pulidan daromad soligʻi olinadi.\n\nMaktabgacha va maktab ta’limi vazirligi ushbu masala yuzasidan rasmiy izoh berdi hamda qonunchilik talablarini eslatib o‘tdi.',
      rawHtml: 'Oʻqituvchilarga toʻlangan mukofot pulidan daromad soligʻi olinadi.<br><br>Maktabgacha va maktab ta’limi vazirligi ushbu masala yuzasidan rasmiy izoh berdi.',
      date: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      views: '28.4K',
      photos: ['https://cdn4.telesco.pe/file/hbJ9Nv__C2IOLQkL96v5aeQAjjtRZUS8n2SC3SJFKo6ADd8zLYTvUz96fnLc1PrEGdeG3v8gAg8cb9sHzwyW1OVdCvUEsQq7dHbZ31VkGYdyApOr77BPcjYmBmOJSwFMl9H5HtRqTtwqv6DPks9opmkYi7zqwQlg4Vz5fNaqo924VrjsbfxlGqnsNQR-YuhCK0msEw3hYfmvfgMRQC-69Bt8LL9ryPx0sQx0kPII7t-4jjmIY7j3MU30wJuSCkUyhp4J3pDirGfieKFeklT2awwIVbTQvKzLPPwg4PXOcFEmvyftkXhTCx-Bwrj97tQyeouYHpF6ZsPQ5jyhqf-zyw.jpg'],
      hasVideo: false,
    }
  ]
};

// Core Telegram Channel Parser function
async function parseSingleTelegramChannel(channelName: string): Promise<any[]> {
  const cleanName = sanitizeChannelName(channelName);
  if (!cleanName || !/^[a-zA-Z0-9_]{3,64}$/.test(cleanName)) {
    return [];
  }

  const cacheKey = cleanName.toLowerCase();
  const cached = channelCache.get(cacheKey);
  const now = Date.now();

  // Return fresh cache (< 60 seconds) immediately for lightning performance
  if (cached && now - cached.timestamp < 60000 && cached.posts.length > 0) {
    return cached.posts;
  }

  const randomUa = TELEGRAM_USER_AGENTS[Math.floor(Math.random() * TELEGRAM_USER_AGENTS.length)];

  try {
    const url = `https://t.me/s/${cleanName}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': randomUa,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'uz,ru;q=0.9,en;q=0.8',
        'Cache-Control': 'max-age=0',
        'Sec-Ch-Ua': '"Chromium";v="124", "Google Chrome";v="124"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"Windows"',
      },
      signal: AbortSignal.timeout(15000), // 15-second timeout for resilient cloud network
    });

    if (!response.ok) {
      if (cached && cached.posts.length > 0) {
        console.warn(`Telegram returned ${response.status} for ${cleanName}, serving cached posts`);
        return cached.posts;
      }
      return CHANNEL_FALLBACK_SEEDS[cacheKey] || [];
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    const posts: Array<{
      id: string;
      channel: string;
      postUrl: string;
      text: string;
      rawHtml: string;
      date: string;
      views: string;
      photos: string[];
      hasVideo: boolean;
      videoUrl?: string;
    }> = [];

    $('.tgme_widget_message_wrap').each((_, element) => {
      const $post = $(element);
      const postAttr = $post.find('.tgme_widget_message').attr('data-post') || $post.attr('data-post');
      if (!postAttr) return;

      const postUrl = `https://t.me/${postAttr}`;
      const $textEl = $post.find('.tgme_widget_message_text');

      const photos: string[] = [];

      // 1. Check style background-image
      $post.find('.tgme_widget_message_photo_wrap').each((_, photoEl) => {
        const style = $(photoEl).attr('style') || '';
        const match = style.match(/background-image:\s*url\(['"]?(.*?)['"]?\)/i);
        if (match && match[1]) {
          photos.push(match[1]);
        }
      });

      // 2. Check direct img tags in photo wraps
      $post.find('.tgme_widget_message_photo_wrap img, .tgme_widget_message img.tgme_widget_message_photo').each((_, imgEl) => {
        const src = $(imgEl).attr('src');
        if (src && !photos.includes(src)) {
          photos.push(src);
        }
      });

      // 3. Extract video thumbnail if present
      $post.find('.tgme_widget_message_video_thumb, .tgme_widget_message_video_player i').each((_, thumbEl) => {
        const style = $(thumbEl).attr('style') || '';
        const match = style.match(/background-image:\s*url\(['"]?(.*?)['"]?\)/i);
        if (match && match[1] && !photos.includes(match[1])) {
          photos.push(match[1]);
        }
      });

      // Video detection
      let videoUrl = '';
      const $video = $post.find('video');
      if ($video.length > 0) {
        videoUrl = $video.attr('src') || $video.find('source').attr('src') || '';
      }
      if (!videoUrl) {
        videoUrl =
          $post.find('.tgme_widget_message_video_player video').attr('src') ||
          $post.find('.tgme_widget_message_roundvideo video').attr('src') ||
          $post.find('.tgme_widget_message_video_wrap video').attr('src') ||
          '';
      }
      if (videoUrl) {
        videoUrl = videoUrl.replace(/&amp;/g, '&');
        if (videoUrl.startsWith('//')) {
          videoUrl = 'https:' + videoUrl;
        }
      }

      const hasVideo =
        Boolean(videoUrl) ||
        $post.find('.tgme_widget_message_video_wrap').length > 0 ||
        $post.find('.tgme_widget_message_video_player').length > 0 ||
        $post.find('.tgme_widget_message_roundvideo').length > 0 ||
        $video.length > 0;

      const $time = $post.find('time');
      let date = $time.attr('datetime') || '';
      if (!date) {
        const timeText = $time.text().trim();
        if (timeText) {
          const parsed = Date.parse(timeText);
          if (!isNaN(parsed)) {
            date = new Date(parsed).toISOString();
          } else {
            const hm = timeText.match(/(\d{1,2}):(\d{2})/);
            if (hm) {
              const now = new Date();
              now.setHours(parseInt(hm[1], 10), parseInt(hm[2], 10), 0, 0);
              date = now.toISOString();
            }
          }
        }
      }
      if (!date) {
        date = new Date().toISOString();
      }
      const views = $post.find('.tgme_widget_message_views').text().trim();

      // Convert <br> tags to newlines before getting text so paragraphs do not glue together
      $textEl.find('br').replaceWith('\n');
      let text = $textEl.text().trim();
      text = text
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
      const rawHtml = $textEl.html() || '';

      if (text || photos.length > 0 || hasVideo) {
        posts.push({
          id: postAttr,
          channel: cleanName,
          postUrl,
          text,
          rawHtml,
          date,
          views,
          photos,
          hasVideo,
          videoUrl: videoUrl || undefined,
        });
      }
    });

    const reversedPosts = [...posts].reverse();
    if (reversedPosts.length > 0) {
      channelCache.set(cacheKey, { posts: reversedPosts, timestamp: now });
      return reversedPosts;
    }

    if (cached && cached.posts.length > 0) {
      return cached.posts;
    }

    return CHANNEL_FALLBACK_SEEDS[cacheKey] || [];
  } catch (error) {
    console.error(`Error parsing channel ${cleanName}:`, error);
    if (cached && cached.posts.length > 0) {
      return cached.posts;
    }
    return CHANNEL_FALLBACK_SEEDS[cacheKey] || [];
  }
}

// Telegram parser endpoint: Supports both single channel and batch comma-separated channels.
// Public proxy with IP-based rate limiting (120 req/min) so feed loading is never blocked by expired sessions.
app.get('/api/parse-channel', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`parse_${ip}`, 120, 60 * 1000)) {
    return res.status(429).json({ error: 'Слишком много запросов на парсинг. Подождите 1 минуту.' });
  }

  const rawInput = (req.query.channel as string) || (req.query.channels as string);
  if (!rawInput) {
    return res.status(400).json({ error: 'Kanal nomi kiritilmadi' });
  }

  const channelList = rawInput
    .split(',')
    .map((s) => sanitizeChannelName(s))
    .filter((s) => s.length >= 3);

  if (channelList.length === 0) {
    return res.status(400).json({ error: 'Noto‘g‘ri kanal nomi' });
  }

  // Single channel request
  if (channelList.length === 1) {
    const singleChannel = channelList[0];
    const posts = await parseSingleTelegramChannel(singleChannel);
    return res.json({
      channel: singleChannel,
      posts,
      count: posts.length,
    });
  }

  // Batch multi-channel request
  try {
    const results = await Promise.allSettled(
      channelList.map((ch) => parseSingleTelegramChannel(ch))
    );

    let allPosts: any[] = [];
    results.forEach((r) => {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        allPosts = allPosts.concat(r.value);
      }
    });

    // Sort descending by date safely without NaN breaks
    const getTime = (d: string) => {
      if (!d) return 0;
      const t = new Date(d).getTime();
      return isNaN(t) ? 0 : t;
    };
    allPosts.sort((a, b) => getTime(b.date) - getTime(a.date));

    return res.json({
      channels: channelList,
      posts: allPosts,
      count: allPosts.length,
    });
  } catch (err: any) {
    console.error('Batch parse error:', err);
    return res.status(500).json({ error: 'Xabarlarni yuklashda xatolik yuz berdi' });
  }
});

// Dynamic single-post media resolver: extracts direct MP4 video URL strictly for the requested post
app.get('/api/resolve-media', async (req, res) => {
  const postUrl = req.query.postUrl as string;
  if (!postUrl || typeof postUrl !== 'string') {
    return res.status(400).json({ error: 'postUrl is required' });
  }

  const match = postUrl.match(/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]+)\/(\d+)/i);
  if (!match) {
    return res.status(400).json({ error: 'Invalid Telegram post URL' });
  }

  const [, channel, postId] = match;
  let videoUrl: string | null = null;
  let photoUrl: string | null = null;
  let hasVideo = false;

  try {
    // 1. First attempt: Single post embed view (https://t.me/channel/postId?embed=1)
    // Embed view renders ONLY the single requested message widget. It never leaks other posts.
    try {
      const embedUrl = `https://t.me/${channel}/${postId}?embed=1`;
      const embedRes = await fetch(embedUrl, {
        headers: {
          'User-Agent': TELEGRAM_USER_AGENTS[0],
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ru,uz;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(6000),
      });

      if (embedRes.ok) {
        const embedHtml = await embedRes.text();
        const $embed = cheerio.load(embedHtml);

        const $video = $embed('video');
        if ($video.length > 0) {
          const rawSrc = $video.attr('src') || $video.find('source').attr('src');
          if (rawSrc) videoUrl = rawSrc.replace(/&amp;/g, '&');
        }
        if (!videoUrl) {
          const rawSrc =
            $embed('.tgme_widget_message_video_player video').attr('src') ||
            $embed('.tgme_widget_message_roundvideo video').attr('src') ||
            $embed('.tgme_widget_message_video_wrap video').attr('src');
          if (rawSrc) videoUrl = rawSrc.replace(/&amp;/g, '&');
        }

        const thumbStyle =
          $embed('.tgme_widget_message_video_thumb').attr('style') ||
          $embed('.tgme_widget_message_photo_wrap').attr('style') ||
          '';
        const thumbMatch = thumbStyle.match(/background-image:\s*url\(['"]?(.*?)['"]?\)/i);
        if (thumbMatch && thumbMatch[1]) {
          photoUrl = thumbMatch[1].replace(/&amp;/g, '&');
        }

        if (
          videoUrl ||
          $embed('.tgme_widget_message_video_player, .tgme_widget_message_video_wrap, .tgme_widget_message_roundvideo').length > 0
        ) {
          hasVideo = true;
        }
      }
    } catch (e: any) {
      console.warn('Embed view resolve failed:', e.message);
    }

    // 2. Second attempt if videoUrl not found in embed: check https://t.me/s/channel/postId
    // CRITICAL: We MUST search ONLY the element with data-post="${channel}/${postId}"!
    // We NEVER perform a global regex match on the HTML, which causes older posts to leak!
    if (!videoUrl) {
      try {
        const singleUrl = `https://t.me/s/${channel}/${postId}`;
        const sRes = await fetch(singleUrl, {
          headers: {
            'User-Agent': TELEGRAM_USER_AGENTS[0],
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ru,uz;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(6000),
        });

        if (sRes.ok) {
          const sHtml = await sRes.text();
          const $ = cheerio.load(sHtml);

          // STRICTLY select only the widget message element matching this exact post ID
          const $post = $(`[data-post="${channel}/${postId}"], [data-post$="/${postId}"]`).first();
          if ($post.length > 0) {
            const $video = $post.find('video');
            if ($video.length > 0) {
              const rawSrc = $video.attr('src') || $video.find('source').attr('src');
              if (rawSrc) videoUrl = rawSrc.replace(/&amp;/g, '&');
            }
            if (!videoUrl) {
              const rawSrc =
                $post.find('.tgme_widget_message_video_player video').attr('src') ||
                $post.find('.tgme_widget_message_roundvideo video').attr('src') ||
                $post.find('.tgme_widget_message_video_wrap video').attr('src');
              if (rawSrc) videoUrl = rawSrc.replace(/&amp;/g, '&');
            }
            if (!photoUrl) {
              const thumbStyle =
                $post.find('.tgme_widget_message_video_thumb').attr('style') ||
                $post.find('.tgme_widget_message_photo_wrap').attr('style') ||
                '';
              const thumbMatch = thumbStyle.match(/background-image:\s*url\(['"]?(.*?)['"]?\)/i);
              if (thumbMatch && thumbMatch[1]) {
                photoUrl = thumbMatch[1].replace(/&amp;/g, '&');
              }
            }
            if (
              videoUrl ||
              $post.find('.tgme_widget_message_video_player, .tgme_widget_message_video_wrap, .tgme_widget_message_roundvideo').length > 0
            ) {
              hasVideo = true;
            }
          }
        }
      } catch (e: any) {
        console.warn('Channel view resolve failed:', e.message);
      }
    }

    if (videoUrl && videoUrl.startsWith('//')) {
      videoUrl = 'https:' + videoUrl;
    }
    if (photoUrl && photoUrl.startsWith('//')) {
      photoUrl = 'https:' + photoUrl;
    }

    return res.json({
      hasVideo,
      videoUrl: videoUrl || null,
      photoUrl: photoUrl || null,
    });
  } catch (err: any) {
    console.error('Failed to resolve media:', err);
    return res.status(500).json({ error: 'Failed to resolve media: ' + err.message });
  }
});

// Proxy endpoint to download raw media file directly without browser CORS/token issues
app.get('/api/download-media', async (req, res) => {
  const mediaUrl = req.query.url as string;
  const fileName = (req.query.filename as string) || 'telegram_video.mp4';

  if (!mediaUrl || !isSafeMediaUrl(mediaUrl)) {
    return res.status(400).send('Invalid media URL');
  }

  try {
    const upstream = await fetch(mediaUrl, {
      headers: {
        'User-Agent': TELEGRAM_USER_AGENTS[0],
      },
      signal: AbortSignal.timeout(60000),
    });

    if (!upstream.ok) {
      return res.status(upstream.status).send('Failed to fetch media');
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
    const arrayBuf = await upstream.arrayBuffer();
    return res.send(Buffer.from(arrayBuf));
  } catch (err: any) {
    return res.status(500).send('Download failed: ' + err.message);
  }
});

// Rule-based Uzbek Cyrillic to Latin transliterator fallback
function cyrillicToLatinUzbek(text: string): string {
  const map: { [key: string]: string } = {
    'А': 'A', 'а': 'a',
    'Б': 'B', 'б': 'b',
    'В': 'V', 'в': 'v',
    'Г': 'G', 'г': 'g',
    'Д': 'D', 'д': 'd',
    'Ё': 'Yo', 'ё': 'yo',
    'Ж': 'J', 'ж': 'j',
    'З': 'Z', 'з': 'z',
    'И': 'I', 'и': 'i',
    'Й': 'Y', 'й': 'y',
    'К': 'K', 'к': 'k',
    'Л': 'L', 'л': 'l',
    'М': 'M', 'м': 'm',
    'Н': 'N', 'н': 'n',
    'О': 'O', 'о': 'o',
    'П': 'P', 'п': 'p',
    'Р': 'R', 'р': 'r',
    'С': 'S', 'с': 's',
    'Т': 'T', 'т': 't',
    'У': 'U', 'у': 'u',
    'Ф': 'F', 'ф': 'f',
    'Х': 'X', 'х': 'x',
    'Ц': 'Ts', 'ц': 'ts',
    'Ч': 'Ch', 'ч': 'ch',
    'Ш': 'Sh', 'ш': 'sh',
    'Щ': 'Sh', 'щ': 'sh',
    'Ъ': '’', 'ъ': '’',
    'Ы': 'I', 'ы': 'i',
    'Ь': '', 'ь': '',
    'Э': 'E', 'э': 'e',
    'Ю': 'Yu', 'ю': 'yu',
    'Я': 'Ya', 'я': 'ya',
    'Ў': 'O‘', 'ў': 'o‘',
    'Ғ': 'G‘', 'ғ': 'g‘',
    'Қ': 'Q', 'қ': 'q',
    'Ҳ': 'H', 'ҳ': 'h',
  };

  let result = text.replace(/(^|[\s\n.,!?;:«»"()\[\]])Е/g, '$1Ye');
  result = result.replace(/(^|[\s\n.,!?;:«»"()\[\]])е/g, '$1ye');
  result = result.replace(/Е/g, 'E');
  result = result.replace(/е/g, 'e');

  return result.split('').map((char) => (map[char] !== undefined ? map[char] : char)).join('');
}

// Remove emojis cleanly
function removeAllEmojis(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, '')
    .replace(/[👉👈👆👇⚡📌🔥🏛📊⚡️❗️⚠️🚀]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n')
    .trim();
}

// Helper to convert Markdown formatting to Telegram-compatible HTML
// Helper to convert Markdown formatting to Telegram-compatible HTML with safe character escaping
function convertToTelegramHtml(text: string): string {
  if (!text) return '';
  let out = text;

  // Convert Markdown bold **text** to <b>text</b>
  out = out.replace(/\*\*(.+?)\*\*/gu, '<b>$1</b>');

  // Convert Markdown italic *text* or _text_ to <i>text</i>
  out = out.replace(/(^|[\s(])\*([^*\n]+?)\*([)\s.,!?:]|$)/gu, '$1<i>$2</i>$3');
  out = out.replace(/(^|[\s(])_([^_\n]+?)_([)\s.,!?:]|$)/gu, '$1<i>$2</i>$3');

  // Convert strikethrough ~~text~~ to <s>text</s>
  out = out.replace(/~~(.+?)~~/gu, '<s>$1</s>');
  out = out.replace(/(^|[\s(])~([^~\n]+?)~([)\s.,!?:]|$)/gu, '$1<s>$2</s>$3');

  // Convert code `text` to <code>text</code>
  out = out.replace(/`([^`\n]+?)`/gu, '<code>$1</code>');

  // Convert links [text](url) to <a href="url">text</a>
  out = out.replace(/\[([^\]]+?)\]\((https?:\/\/[^\s)]+)\)/gu, '<a href="$2">$1</a>');

  // Protect valid tags before escaping raw HTML entities
  const tokens: string[] = [];
  const tagRegex = /<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre)\b[^>]*>|<a\s+href="[^"]*"\s*>[^<]*<\/a>/gi;
  out = out.replace(tagRegex, (match) => {
    const placeholder = `__TG_TAG_${tokens.length}__`;
    tokens.push(match);
    return placeholder;
  });

  // Escape bare characters to prevent Telegram 400 "can't parse entities"
  out = out.replace(/&/g, '&amp;');
  out = out.replace(/</g, '&lt;');
  out = out.replace(/>/g, '&gt;');

  // Restore protected tags
  tokens.forEach((tag, idx) => {
    out = out.replace(`__TG_TAG_${idx}__`, tag);
  });

  return out;
}

// Normalize screaming caps lock
function normalizeSentenceCaps(text: string): string {
  if (!text) return '';
  const lines = text.split('\n');

  const processed = lines.map((line) => {
    let trimmed = line.trim();
    if (!trimmed) return '';

    let normalized = trimmed.replace(/\b([A-ZА-ЯЁO‘G‘]{2,})\b/gu, (match) => {
      if (['AQSH', 'BMT', 'OAV', 'KXDR', 'IIB', 'YHXBB', 'FVB', 'DXX', 'UZB'].includes(match)) {
        return match;
      }
      return match.charAt(0).toUpperCase() + match.slice(1).toLowerCase();
    });

    normalized = normalized.replace(/(^|[.!?]\s+)([a-zа-яё])/gu, (_m, prefix, char) => {
      return prefix + char.toUpperCase();
    });

    if (normalized.length > 0 && !normalized.startsWith('@') && !normalized.startsWith('<')) {
      normalized = normalized.charAt(0).toUpperCase() + normalized.slice(1);
    }

    return normalized;
  });

  return processed.join('\n');
}

// Telegram Bot Token Format Validator: digits:30-60 chars
function isValidBotToken(token: string): boolean {
  return /^\d{6,16}:[A-Za-z0-9_-]{30,60}$/.test(token);
}

// Test Telegram Bot Token
app.post('/api/test-bot', requireAuth, async (req, res) => {
  const { botToken } = req.body;
  const cleanToken = (botToken && typeof botToken === 'string' && botToken.trim()) ? botToken.trim() : DEFAULT_BOT_TOKEN;

  if (!isValidBotToken(cleanToken)) {
    return res.status(400).json({ error: 'Некорректный формат Telegram Bot Token (ожидается формат: 123456789:ABCDefgh...)' });
  }

  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`, {
      signal: AbortSignal.timeout(10000),
    });
    const data = await tgRes.json();
    if (!data.ok) {
      return res.status(400).json({ error: data.description || 'Неверный токен бота' });
    }
    return res.json({
      ok: true,
      botUsername: data.result.username,
      botFirstName: data.result.first_name,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Ошибка соединения с Telegram API' });
  }
});

// Persistent User Configuration on Server (syncs donor channels, target channels, and settings across all browsers/devices)
const CONFIG_FILE_PATH = path.join(process.cwd(), 'data', 'user-config.json');

try {
  if (!fs.existsSync(path.join(process.cwd(), 'data'))) {
    fs.mkdirSync(path.join(process.cwd(), 'data'), { recursive: true });
  }
} catch (e) {
  console.warn('Failed to create data directory:', e);
}

app.get('/api/user-config', requireAuth, (req, res) => {
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const content = fs.readFileSync(CONFIG_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(content);
      return res.json({ ok: true, config: parsed });
    }
    return res.json({ ok: true, config: null });
  } catch (err: any) {
    console.error('Error reading user config:', err);
    return res.status(500).json({ error: 'Failed to read configuration' });
  }
});

app.post('/api/user-config', requireAuth, (req, res) => {
  try {
    const { donors, settings } = req.body;
    let currentConfig: any = {};
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      try {
        currentConfig = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf-8'));
      } catch {}
    }

    const updatedConfig = {
      ...currentConfig,
      ...(donors && Array.isArray(donors) ? { donors } : {}),
      ...(settings && typeof settings === 'object' ? { settings } : {}),
      updatedAt: new Date().toISOString(),
    };

    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(updatedConfig, null, 2), 'utf-8');
    return res.json({ ok: true, config: updatedConfig });
  } catch (err: any) {
    console.error('Error saving user config:', err);
    return res.status(500).json({ error: 'Failed to save configuration' });
  }
});

// Rewrite endpoint using Gemini models with multi-model fallback & safe rate limiting
app.post('/api/rewrite', requireAuth, async (req, res) => {
  const { text, targetChannel, channelName, channelUsername, customInstructions, signature } = req.body;

  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'Текст не указан / Matn kiritilmadi' });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  let cleanUsername = typeof channelUsername === 'string' ? channelUsername.trim() : '';
  if (cleanUsername && !cleanUsername.startsWith('@') && !cleanUsername.startsWith('-100')) {
    cleanUsername = `@${cleanUsername}`;
  }

  const targetSignature = signature
    ? signature.replace(/^[👉\s\-_•:]+/, '').trim()
    : cleanUsername || '@telepulse';

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
      });

      let targetInstructions = '';

      if (customInstructions && typeof customInstructions === 'string' && customInstructions.trim()) {
        targetInstructions = `
KANAL NOMI: "${channelName || 'Telegram Kanal'}" (${cleanUsername})
MAXSUS USLUB KO'RSATMASI:
${customInstructions.trim()}
OXIRIDAGI IMZO: Faqat quyidagi kanal nomi:
${targetSignature}
`;
      } else if (targetChannel === 'analytical') {
        targetInstructions = `
KANAL MAQSADI: "Analytical Desk" (${cleanUsername || '@analytical_desk'}).
USLUB VA TALABLAR:
- Uslub: Tushunarli, tahliliy, mantiqiy, jiddiy va ekspertlik darajasidagi nufuzli matn.
- SIYOSAT, IQTISODIYOT VA BIZNES: Agar xabar siyosat, qonunchilik, iqtisodiyot, moliya, biznes yoki davlat boshqaruviga oid bo'lsa, voqeaning TUB MOHIYATINI, KELIB CHIQISH SABABLARINI VA KELTIRIB CHIQARADIGAN OQIBATLARINI o'quvchiga sodda, tushunarli va chuqur qilib tushuntirib bering!
- ODDIY YANGILIKLARDA: Shunchaki quruq fakt berib ketmang, albatta o'ziga xos "FISHKA" (insight, voqea ortidagi muhim jihat yoki bu narsa jamiyat/biznes uchun nimani anglatishi) bilan boyiting.
- HAJMI: Analytical Desk uchun matn hajmi 1000 dan 1600 belgigacha bo'lishi mumkin. Voqea mohiyatini to'liq ochib berish uchun zarur bo'lgan barcha muhim tafsilotlarni qamrab oling.
- Sarlavha birinchi qatorda <b> va </b> teglari bilan qalin (bold) qilib yozilsin.
- OXIRIDAGI IMZO: Postning eng oxirida yangi qatorda FAQAT va QAT'IY ravishda:
${targetSignature}
`;
      } else if (targetChannel === 'breaking') {
        targetInstructions = `
KANAL MAQSADI: "Breaking Desk" (${cleanUsername || '@breaking_news'}).
USLUB VA TALABLAR:
- Uslub: Sof tezkor yangiliklar OAV (media) uslubi. Dinamik, qisqa, aniq, chaqqon.
- ENG ASOSIY URG'U: Eng muhim faktlar, sanalar, asosiy raqamlar va xulosaga asosiy urg'u (aksent) bering.
- Keraksiz lirik chekinishlarsiz, har bir jumla aniq axborot tashuvchi bo'lsin.
- HAJMI: 650 dan 950 belgigacha ixcham xabar.
- Sarlavha birinchi qatorda <b> va </b> teglari bilan qalin (bold) qilib yozilsin.
- OXIRIDAGI IMZO: Postning eng oxirida yangi qatorda FAQAT va QAT'IY ravishda:
${targetSignature}
`;
      } else {
        targetInstructions = `
KANAL MAQSADI: "${channelName || 'Telegram Kanal'}" (${cleanUsername}).
- Qisqa, baquvvat, o'qishga oson, zamonaviy Telegram formati.
- Sarlavha birinchi qatorda bo'lsin.
- OXIRIDAGI IMZO:
${targetSignature}
`;
      }

      const prompt = `
Siz professional o‘zbek jurnalisti va katta tahrirchisisiz.
Vazifangiz quyidagi manba xabarni tahlil qilib, uni to‘liq o‘zbek tilida sifatli, jozibador, ravon va o‘qishga qulay qilib qayta yozish (chuqur re-write qilish).

ENG MUHIM TALABLAR (TIL VA TARJIMA):
1. AGAR ASL MANBA RUS TILIDA BO'LSA:
   - Uni so‘zma-so‘z tarjimon kabi emas, balki ma’nosini to‘liq saqlagan holda 100% TOZA ADABIY O‘ZBEK LOTIN ALIFBOSIGA tarjima qiling va chuqur qayta yozing!
   - Bitta ham ruscha so‘z yoki kirillcha harf qolmasin.
2. AGAR ASL MANBA O‘ZBEK KIRILLCHASIDA BO'LSA:
   - Uni to‘liq o‘zbek lotinchasiga o‘tkazing va gaplarini ravonroq qilib tahrirlang.
3. AGAR ASL MANBA O‘ZBEK LOTINCHASIDA BO'LSA:
   - Manba gaplarini shunchaki ko‘chirmang, yangi jumlalar va sinonimlar bilan chuqur qayta yozing (plagiat bo‘lmasin).

QAT'IY FORMAT QOIDALARI:
1. SARLAVHA (ENG BIRINCHI QATOR): Har doim postning eng birinchi qatoridagi sarlavhani <b> va </b> teglari bilan QALIN (BOLD) qilib yozing! Masalan: <b>O‘zbekistonda yangi qonun qabul qilindi</b>. Hech qachon sarlavhani oddiy qilib qoldirmang.
2. ABZATSLAR ORASIDA ALBATTA BO'SH QATOR BO'LSIN: Har bir abzats (fikr bo'lagi) orasida ALBATTA bittadan to'liq BO'SH QATOR (\n\n) qoldiring! Sarlavhadan keyin ham bo'sh qator bo'lsin. Hech qachon abzatslarni bir-biriga yopishtirib bitta yaxlit matn qilib yozmang.
3. EMOJILAR VA SMIYLIKLAR BUTUNLAY TAQIQLANADI: Matnda umuman HECH QANDAY emoji, belgi, kulgich (👉, ⚡️, 📌, 🔥, 🏛, ❗️ va boshqa har qanday emoji) BO'LMASIN! Faqat toza matn.
4. KAPSLOK (KATTA HARFLAR BILAN BAQIRIB YOZISH) TAQIQLANADI: Sarlavhada ham, matnda ham so'zlarni butunlay katta harflar bilan YOZMANG.
5. REKLAMA VA MANBALARNI TOZALASH: Asl manbadagi barcha begona Telegram kanallari (@nomi, t.me/...), begona havolalar, "Obuna bo'ling", "Подписывайтесь" kabi chaqiriqlarni butunlay olib tashlang.
6. POSTNING HAJMI (UZUNLIGI): Tanlangan kanal uslubiga qat'iy rioya qiling. Agar Analytical Desk bo'lsa — chuqur, tushunarli, sabab-oqibatli tahliliy hajm (1000–1600 belgigacha). Agar Aksent yoki tezkor OAV bo'lsa — ixcham, tezkor, asosiy urg'uga qaratilgan hajm (650–950 belgi).
7. YAKUNIY IMZO: Postning oxirida alohida bo'sh qatordan keyin faqat quyidagi imzo bo'lsin:
${targetSignature}

${targetInstructions}

ASL MANBA MATNI:
"""
${text}
"""

Faqat tayyor post matnini qaytaring. Har bir abzats orasida 1 ta bo'sh qator bo'lsin.
`;

      const candidateModels = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'];
      let rewrittenText = '';
      let usedModel = '';

      for (const m of candidateModels) {
        try {
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout 10s for model ${m}`)), 10000)
          );
          const response = await Promise.race([
            ai.models.generateContent({
              model: m,
              contents: prompt,
            }),
            timeoutPromise,
          ]);
          if (response && response.text && response.text.trim()) {
            rewrittenText = response.text.trim();
            usedModel = m;
            break;
          }
        } catch (err: any) {
          console.warn(`Model ${m} encountered an issue:`, err.message);
        }
      }

      if (rewrittenText) {
        rewrittenText = removeAllEmojis(rewrittenText);

        // Convert Markdown **bold** to <b>bold</b>
        rewrittenText = rewrittenText.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
        rewrittenText = rewrittenText.replace(/^#+\s*(.*)$/gm, '<b>$1</b>');

        // Split text into non-empty paragraphs
        let rawParagraphs = rewrittenText
          .split(/\n+/)
          .map((p) => p.trim())
          .filter(Boolean);

        // Remove signature from paragraphs if already present at the end so we can append cleanly
        rawParagraphs = rawParagraphs.filter(
          (p) => !p.includes(targetSignature) && p !== targetSignature && !p.startsWith('@')
        );

        if (rawParagraphs.length > 0) {
          // Format Title (first paragraph strictly bold)
          let title = rawParagraphs[0];
          if (!title.startsWith('<b>') && !title.startsWith('<strong>')) {
            title = `<b>${title.replace(/<\/?[b|strong]>/g, '')}</b>`;
          }
          rawParagraphs[0] = title;

          // If there is only 1 or 2 giant paragraphs, split them naturally by sentence endings
          // so the post is readable with empty lines between paragraphs
          const paragraphs: string[] = [];
          for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
            const p = rawParagraphs[pIdx];
            if (pIdx === 0) {
              paragraphs.push(p);
            } else if (p.length > 360 && !p.startsWith('http')) {
              // Split into smaller readable paragraphs (2-3 sentences each)
              const sentences = p.match(/[^.!?]+[.!?]+["'»)]*|\s*[^.!?]+$/g) || [p];
              let currentPara = '';
              for (const s of sentences) {
                if ((currentPara + s).length > 260 && currentPara.length > 80) {
                  paragraphs.push(currentPara.trim());
                  currentPara = s.trim();
                } else {
                  currentPara += (currentPara ? ' ' : '') + s.trim();
                }
              }
              if (currentPara.trim()) {
                paragraphs.push(currentPara.trim());
              }
            } else {
              paragraphs.push(p);
            }
          }

          // Join ALL paragraphs with guaranteed double newlines (empty line between every paragraph)
          rewrittenText = paragraphs.join('\n\n') + `\n\n${targetSignature}`;
        } else {
          rewrittenText = `${rewrittenText.trim()}\n\n${targetSignature}`;
        }

        return res.json({
          rewrittenText,
          source: usedModel,
        });
      }
    } catch (err: any) {
      console.error('All Gemini models failed, falling back:', err);
    }
  }

  // Fallback: Smart Algorithmic Rewriter
  let cleanText = text;
  cleanText = cleanText.replace(/https?:\/\/[^\s]+/g, '');
  cleanText = cleanText.replace(/t\.me\/[^\s]+/g, '');
  cleanText = cleanText.replace(/@[a-zA-Z0-9_]+/g, '');
  cleanText = cleanText.replace(/(Kanalga obuna bo‘ling|Obuna bo‘ling|Kanalimizga ulaning|Подписывайтесь)[^\n]*/gi, '');
  cleanText = cleanText.trim();

  let latinText = cyrillicToLatinUzbek(cleanText);
  latinText = removeAllEmojis(latinText);
  latinText = normalizeSentenceCaps(latinText);

  // Split into clean paragraphs and ensure double newlines
  let rawParagraphs = latinText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  rawParagraphs = rawParagraphs.filter((p) => !p.includes(targetSignature) && p !== targetSignature && !p.startsWith('@'));

  if (rawParagraphs.length === 1 && rawParagraphs[0].length > 150) {
    // If entire post is 1 block, split first sentence as title, and remaining into readable paragraphs
    const block = rawParagraphs[0];
    const sentences = block.match(/[^.!?]+[.!?]+["'»)]*|\s*[^.!?]+$/g) || [block];
    const generatedParas: string[] = [];
    if (sentences.length > 0) {
      generatedParas.push(`<b>${sentences[0].trim()}</b>`);
      let currentChunk = '';
      for (let sIdx = 1; sIdx < sentences.length; sIdx++) {
        const s = sentences[sIdx];
        if ((currentChunk + s).length > 250 && currentChunk.length > 80) {
          generatedParas.push(currentChunk.trim());
          currentChunk = s.trim();
        } else {
          currentChunk += (currentChunk ? ' ' : '') + s.trim();
        }
      }
      if (currentChunk.trim()) {
        generatedParas.push(currentChunk.trim());
      }
      rawParagraphs = generatedParas;
    }
  } else if (rawParagraphs.length > 0) {
    if (!rawParagraphs[0].startsWith('<b>')) {
      rawParagraphs[0] = `<b>${rawParagraphs[0]}</b>`;
    }
  }

  const finalFormatted = rawParagraphs.join('\n\n') + `\n\n${targetSignature}`;

  return res.json({
    rewrittenText: finalFormatted,
    source: 'algorithmic-fallback',
  });
});

// General-purpose AI text generation endpoint using Gemini API securely on backend
app.post('/api/generate', requireAuth, async (req, res) => {
  const { prompt, systemInstruction, model } = req.body;
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'Промпт не указан / Prompt kiritilmadi' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY не настроен на сервере' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const targetModel = model || 'gemini-3.8-flash';
    const response = await ai.models.generateContent({
      model: targetModel,
      contents: prompt,
      config: systemInstruction ? { systemInstruction } : undefined,
    });
    return res.json({
      text: response.text || '',
      model: targetModel,
    });
  } catch (err: any) {
    console.error('Gemini generate error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка генерации Gemini' });
  }
});

// General-purpose AI chat endpoint using Gemini API securely on backend
app.post('/api/chat', requireAuth, async (req, res) => {
  const { messages, systemInstruction, model } = req.body;
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Сообщения не указаны / Xabarlar kiritilmadi' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY не настроен на сервере' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const targetModel = model || 'gemini-3.8-flash';

    const contents = messages.map((m: any) => ({
      role: m.role === 'assistant' ? 'model' : m.role || 'user',
      parts: [{ text: typeof m.content === 'string' ? m.content : m.text || '' }],
    }));

    const response = await ai.models.generateContent({
      model: targetModel,
      contents,
      config: systemInstruction ? { systemInstruction } : undefined,
    });

    return res.json({
      reply: response.text || '',
      model: targetModel,
    });
  } catch (err: any) {
    console.error('Gemini chat error:', err);
    return res.status(500).json({ error: err.message || 'Ошибка чата Gemini' });
  }
});

// Persistent Storage Paths for Scheduled Posts & Media
const SCHEDULED_POSTS_FILE_PATH = path.join(process.cwd(), 'data', 'scheduled-posts.json');
const SCHEDULED_MEDIA_DIR = path.join(process.cwd(), 'data', 'media');

try {
  if (!fs.existsSync(SCHEDULED_MEDIA_DIR)) {
    fs.mkdirSync(SCHEDULED_MEDIA_DIR, { recursive: true });
  }
} catch (e) {
  console.warn('Failed to create media directory:', e);
}

interface ScheduledPostRecord {
  id: string;
  channelUsername: string;
  targetChannelId?: string;
  targetChannelName?: string;
  text: string;
  photoUrl?: string | null;
  videoUrl?: string | null;
  scheduledAt: string; // ISO 8601 string
  createdAt: string; // ISO 8601 string
  status: 'pending' | 'processing' | 'published' | 'failed' | 'cancelled';
  publishedAt?: string;
  telegramMessageId?: number;
  postUrl?: string;
  errorReason?: string;
  botToken?: string;
}

function loadScheduledPosts(): ScheduledPostRecord[] {
  try {
    if (fs.existsSync(SCHEDULED_POSTS_FILE_PATH)) {
      const data = fs.readFileSync(SCHEDULED_POSTS_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed.map((p) => {
          if (p.status === 'processing') {
            return { ...p, status: 'pending' as const };
          }
          return p;
        });
      }
    }
  } catch (e) {
    console.error('Error loading scheduled posts:', e);
  }
  return [];
}

function saveScheduledPosts(posts: ScheduledPostRecord[]) {
  try {
    fs.writeFileSync(SCHEDULED_POSTS_FILE_PATH, JSON.stringify(posts, null, 2), 'utf-8');
  } catch (e) {
    console.error('Error saving scheduled posts:', e);
  }
}

// Unified Core Publisher: Sends text, photo, or video to Telegram channel
async function executeTelegramPublish(params: {
  channelUsername: string;
  text: string;
  photoUrl?: string | null;
  videoUrl?: string | null;
  botToken?: string | null;
}): Promise<{ success: boolean; messageId?: number; postUrl?: string; error?: string }> {
  const { channelUsername, text, photoUrl, videoUrl, botToken } = params;
  const cleanToken = (botToken && typeof botToken === 'string' && botToken.trim()) ? botToken.trim() : DEFAULT_BOT_TOKEN;

  if (!isValidBotToken(cleanToken)) {
    return { success: false, error: 'Некорректный формат Telegram Bot Token.' };
  }

  if (!channelUsername || typeof channelUsername !== 'string' || !channelUsername.trim()) {
    return { success: false, error: 'Имя канала не указано.' };
  }

  let cleanChannel = channelUsername.trim();
  if (!cleanChannel.startsWith('@') && !cleanChannel.startsWith('-100')) {
    cleanChannel = `@${cleanChannel}`;
  }

  // Strict channel username validation (letters, numbers, underscores, or -100 numeric chat ids)
  if (!/^(@[a-zA-Z0-9_]{3,64}|-100\d{8,15})$/.test(cleanChannel)) {
    return { success: false, error: 'Некорректный юзернейм или ID канала Telegram.' };
  }

  if (!text || typeof text !== 'string' || !text.trim()) {
    return { success: false, error: 'Текст поста пуст.' };
  }

  const postText = text.trim();

  try {
    // Format text with HTML tags for Telegram
    const formattedHtmlText = convertToTelegramHtml(postText);

    // 1. Try sending with VIDEO if videoUrl is available
    if (videoUrl && typeof videoUrl === 'string') {
      let tempVideoPath: string | null = null;
      let tempThumbPath: string | null = null;

      try {
        let videoBlob: Blob | null = null;
        let filename = 'video.mp4';
        let videoBuffer: Buffer | null = null;

        if (videoUrl.startsWith('data:')) {
          const [header, base64Data] = videoUrl.split(',');
          const mime = header.match(/:(.*?);/)?.[1] || 'video/mp4';
          const ext = mime.split('/')[1] || 'mp4';
          filename = `video.${ext}`;
          videoBuffer = Buffer.from(base64Data, 'base64');
          videoBlob = new Blob([new Uint8Array(videoBuffer)], { type: mime });
        } else if (videoUrl.startsWith('/') && fs.existsSync(videoUrl)) {
          // Local media file on disk
          videoBuffer = fs.readFileSync(videoUrl);
          filename = path.basename(videoUrl);
          videoBlob = new Blob([new Uint8Array(videoBuffer)], { type: 'video/mp4' });
        } else if (videoUrl.startsWith('http')) {
          if (!isSafeMediaUrl(videoUrl)) {
            return { success: false, error: 'Недопустимый или небезопасный URL видеофайла (SSRF Shield).' };
          }

          try {
            console.log(`Downloading original raw video from ${videoUrl.slice(0, 80)}...`);
            const vidRes = await fetch(videoUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Accept': '*/*',
              },
              signal: AbortSignal.timeout(60000),
            });

            if (vidRes.ok) {
              const contentLength = Number(vidRes.headers.get('content-length') || '0');
              if (contentLength > 50 * 1024 * 1024) {
                return { success: false, error: 'Размер видео превышает допустимый лимит (50 МБ).' };
              }

              const arrayBuffer = await vidRes.arrayBuffer();
              videoBuffer = Buffer.from(arrayBuffer);
              const contentType = vidRes.headers.get('content-type') || 'video/mp4';
              videoBlob = new Blob([new Uint8Array(videoBuffer)], { type: contentType });
              console.log(`Original raw video downloaded successfully (${videoBuffer.length} bytes).`);
            }
          } catch (e) {
            console.warn('Failed to pre-download video buffer, will try direct URL fallback:', e);
          }
        }

        // Write buffer to temporary file for exact metadata probing with ffprobe
        let videoWidth: number | undefined;
        let videoHeight: number | undefined;
        let videoDuration: number | undefined;

        if (videoBuffer) {
          try {
            const tmpName = `tg_video_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp4`;
            tempVideoPath = path.join('/tmp', tmpName);
            fs.writeFileSync(tempVideoPath, videoBuffer);

            const meta = extractVideoMetadata(tempVideoPath);
            if (meta.width) videoWidth = meta.width;
            if (meta.height) videoHeight = meta.height;
            if (meta.duration) videoDuration = meta.duration;
            console.log(`Extracted video dimensions: ${videoWidth}x${videoHeight}, duration: ${videoDuration}s`);
          } catch (probeErr) {
            console.warn('Error saving or probing temp video:', probeErr);
          }
        }

        // Ensure high-quality video thumbnail matching the video's exact aspect ratio (16:9 or 9:16)
        let thumbBlob: Blob | null = null;

        // 1. Primary: Generate crystal-clear frame directly from the video file using ffmpeg
        if (tempVideoPath) {
          try {
            const generatedThumbPath = tempVideoPath.replace(/\.mp4$/, '_thumb.jpg');
            tempThumbPath = generatedThumbPath;
            execSync(`ffmpeg -y -ss 00:00:00.500 -i "${tempVideoPath}" -vframes 1 -q:v 2 "${generatedThumbPath}" 2>/dev/null || ffmpeg -y -i "${tempVideoPath}" -vframes 1 -q:v 2 "${generatedThumbPath}"`, { timeout: 6000 });
            if (fs.existsSync(generatedThumbPath)) {
              const genBuffer = fs.readFileSync(generatedThumbPath);
              if (genBuffer.length > 1000) {
                thumbBlob = new Blob([new Uint8Array(genBuffer)], { type: 'image/jpeg' });
                console.log(`Generated native aspect-ratio video thumbnail via ffmpeg: ${genBuffer.length} bytes.`);
              }
            }
          } catch (ffmpegErr) {
            console.warn('ffmpeg frame extraction failed, will use remote thumbnail fallback:', ffmpegErr);
          }
        }

        // 2. Fallback: If ffmpeg was unavailable, use remote photoUrl
        if (!thumbBlob && photoUrl && typeof photoUrl === 'string') {
          let cleanThumbUrl = photoUrl;
          if (cleanThumbUrl.startsWith('//')) cleanThumbUrl = 'https:' + cleanThumbUrl;
          if (cleanThumbUrl.startsWith('/') && fs.existsSync(cleanThumbUrl)) {
            const thumbBuffer = fs.readFileSync(cleanThumbUrl);
            if (thumbBuffer.length > 1000) {
              thumbBlob = new Blob([new Uint8Array(thumbBuffer)], { type: 'image/jpeg' });
            }
          } else if (cleanThumbUrl.startsWith('http') && isSafeMediaUrl(cleanThumbUrl) && !cleanThumbUrl.includes('/emoji/')) {
            try {
              const thumbRes = await fetch(cleanThumbUrl, { signal: AbortSignal.timeout(8000) });
              if (thumbRes.ok) {
                const thumbBuffer = Buffer.from(await thumbRes.arrayBuffer());
                if (thumbBuffer.length > 1000) {
                  thumbBlob = new Blob([new Uint8Array(thumbBuffer)], { type: 'image/jpeg' });
                  console.log(`Using remote video thumbnail fallback: ${thumbBuffer.length} bytes.`);
                }
              }
            } catch (thumbErr) {
              console.warn('Failed to fetch remote thumbnail fallback:', thumbErr);
            }
          }
        }

        const canFitCaption = formattedHtmlText.length <= 1024;
        const captionToSend = canFitCaption
          ? formattedHtmlText
          : formattedHtmlText.slice(0, 1000) + '...';

        const sendVideoRequest = async (useHtml: boolean) => {
          if (videoBlob) {
            const formData = new FormData();
            formData.append('chat_id', cleanChannel);
            formData.append('video', videoBlob, filename);
            formData.append('supports_streaming', 'true');
            if (videoWidth && videoHeight) {
              formData.append('width', String(videoWidth));
              formData.append('height', String(videoHeight));
            }
            if (videoDuration) {
              formData.append('duration', String(Math.round(videoDuration)));
            }
            if (thumbBlob) {
              formData.append('thumbnail', thumbBlob, 'thumbnail.jpg');
            }
            if (captionToSend) {
              formData.append('caption', captionToSend);
              if (useHtml) formData.append('parse_mode', 'HTML');
            }
            return fetch(`https://api.telegram.org/bot${cleanToken}/sendVideo`, {
              method: 'POST',
              body: formData,
            });
          } else {
            return fetch(`https://api.telegram.org/bot${cleanToken}/sendVideo`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: cleanChannel,
                video: videoUrl,
                caption: captionToSend,
                supports_streaming: true,
                ...(useHtml && captionToSend ? { parse_mode: 'HTML' } : {}),
              }),
            });
          }
        };

        let vidRes = await sendVideoRequest(true);
        let vidData = await vidRes.json();

        if (!vidData.ok && vidData.description?.includes("can't parse entities")) {
          vidRes = await sendVideoRequest(false);
          vidData = await vidRes.json();
        }

        if (vidData.ok) {
          const msgId = vidData.result?.message_id;

          if (!canFitCaption) {
            const remainder = formattedHtmlText.slice(1000).trim();
            if (remainder) {
              await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: cleanChannel,
                  text: remainder,
                  parse_mode: 'HTML',
                  disable_web_page_preview: true,
                }),
              });
            }
          }

          return {
            success: true,
            messageId: msgId,
            postUrl: `https://t.me/${cleanChannel.replace('@', '')}/${msgId}`,
          };
        } else {
          console.warn('sendVideo failed with description:', vidData.description);
          const isMediaFetchError =
            vidData.description?.includes('failed to get HTTP URL') ||
            vidData.description?.includes('wrong file identifier') ||
            vidData.description?.includes('wrong remote file') ||
            vidData.description?.includes('FILE_PARTS_INVALID') ||
            vidData.description?.includes('VIDEO_PROCESS_FAILED');

          if (!isMediaFetchError) {
            let errorMsg = `Ошибка отправки видео в Telegram: ${vidData.description}.`;
            if (vidData.description?.includes('bot is not a member') || vidData.description?.includes('administrator')) {
              errorMsg = `Бот @${DEFAULT_BOT_USERNAME} не добавлен как администратор в канал ${cleanChannel}. Добавьте бота в канал с правом «Публикация сообщений».`;
            }
            return { success: false, error: errorMsg };
          }
          console.warn('Falling back to sending post as text...');
        }
      } catch (err: any) {
        console.error('Video upload process error, falling back to text:', err);
      } finally {
        if (tempVideoPath) {
          try {
            if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath);
          } catch {}
        }
        if (tempThumbPath) {
          try {
            if (fs.existsSync(tempThumbPath)) fs.unlinkSync(tempThumbPath);
          } catch {}
        }
      }
    }

    // 2. Try sending with PHOTO if photoUrl is available
    if (photoUrl && typeof photoUrl === 'string') {
      try {
        let photoBlob: Blob | null = null;
        let filename = 'photo.jpg';

        if (photoUrl.startsWith('data:')) {
          const [header, base64Data] = photoUrl.split(',');
          const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
          const ext = mime.split('/')[1] || 'jpg';
          filename = `photo.${ext}`;
          const buffer = Buffer.from(base64Data, 'base64');
          photoBlob = new Blob([new Uint8Array(buffer)], { type: mime });
        } else if (photoUrl.startsWith('/') && fs.existsSync(photoUrl)) {
          // Local media file on disk
          const buffer = fs.readFileSync(photoUrl);
          filename = path.basename(photoUrl);
          const ext = filename.split('.').pop() || 'jpg';
          photoBlob = new Blob([new Uint8Array(buffer)], { type: `image/${ext}` });
        } else if (photoUrl.startsWith('http')) {
          if (!isSafeMediaUrl(photoUrl)) {
            return { success: false, error: 'Недопустимый или небезопасный URL изображения (SSRF Shield).' };
          }

          try {
            const imgRes = await fetch(photoUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
              },
              signal: AbortSignal.timeout(12000),
            });

            if (imgRes.ok) {
              const contentLength = Number(imgRes.headers.get('content-length') || '0');
              if (contentLength > 20 * 1024 * 1024) {
                return { success: false, error: 'Размер изображения превышает лимит (20 МБ).' };
              }

              const arrayBuffer = await imgRes.arrayBuffer();
              const buffer = Buffer.from(arrayBuffer);
              const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
              photoBlob = new Blob([new Uint8Array(buffer)], { type: contentType });
            }
          } catch (e) {
            console.warn('Failed to pre-download image buffer, will try direct URL fallback:', e);
          }
        }

        const canFitCaption = formattedHtmlText.length <= 1024;
        const captionToSend = canFitCaption
          ? formattedHtmlText
          : formattedHtmlText.slice(0, 1000) + '...';

        if (!canFitCaption && photoUrl.startsWith('http')) {
          const singleMessageText = `<a href="${photoUrl}">&#8203;</a>${formattedHtmlText}`;
          const resSingle = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: cleanChannel,
              text: singleMessageText,
              parse_mode: 'HTML',
              link_preview_options: {
                url: photoUrl,
                prefer_large_media: true,
                show_above_text: true,
              },
            }),
          });
          const dataSingle = await resSingle.json();
          if (dataSingle.ok) {
            const msgId = dataSingle.result?.message_id;
            return {
              success: true,
              messageId: msgId,
              postUrl: `https://t.me/${cleanChannel.replace('@', '')}/${msgId}`,
            };
          }
        }

        const sendPhotoRequest = async (useHtml: boolean) => {
          if (photoBlob) {
            const formData = new FormData();
            formData.append('chat_id', cleanChannel);
            formData.append('photo', photoBlob, filename);
            if (captionToSend) {
              formData.append('caption', captionToSend);
              if (useHtml) formData.append('parse_mode', 'HTML');
            }
            return fetch(`https://api.telegram.org/bot${cleanToken}/sendPhoto`, {
              method: 'POST',
              body: formData,
            });
          } else {
            return fetch(`https://api.telegram.org/bot${cleanToken}/sendPhoto`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: cleanChannel,
                photo: photoUrl,
                caption: captionToSend,
                ...(useHtml && captionToSend ? { parse_mode: 'HTML' } : {}),
              }),
            });
          }
        };

        let photoRes = await sendPhotoRequest(true);
        let photoData = await photoRes.json();

        if (!photoData.ok && photoData.description?.includes("can't parse entities")) {
          photoRes = await sendPhotoRequest(false);
          photoData = await photoRes.json();
        }

        if (photoData.ok) {
          const msgId = photoData.result?.message_id;

          if (!canFitCaption) {
            const remainder = formattedHtmlText.slice(1000).trim();
            if (remainder) {
              await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: cleanChannel,
                  text: remainder,
                  parse_mode: 'HTML',
                  disable_web_page_preview: true,
                }),
              });
            }
          }

          return {
            success: true,
            messageId: msgId,
            postUrl: `https://t.me/${cleanChannel.replace('@', '')}/${msgId}`,
          };
        } else {
          console.warn('sendPhoto failed with description:', photoData.description);
          const isMediaFetchError =
            photoData.description?.includes('failed to get HTTP URL') ||
            photoData.description?.includes('wrong file identifier') ||
            photoData.description?.includes('wrong remote file') ||
            photoData.description?.includes('IMAGE_PROCESS_FAILED');

          if (!isMediaFetchError) {
            let errorMsg = `Ошибка отправки фото в Telegram: ${photoData.description}.`;
            if (photoData.description?.includes('bot is not a member') || photoData.description?.includes('administrator')) {
              errorMsg = `Бот @${DEFAULT_BOT_USERNAME} не добавлен как администратор в канал ${cleanChannel}. Добавьте бота в канал с правом «Публикация сообщений».`;
            }
            return { success: false, error: errorMsg };
          }
          console.warn('Photo fetch failed, falling back to text sendMessage...');
        }
      } catch (err: any) {
        console.error('Photo upload process error, falling back to text:', err);
      }
    }

    // 3. Fallback to sendMessage (text message)
    const safeText = formattedHtmlText.length > 4090 ? formattedHtmlText.slice(0, 4080) + '...' : formattedHtmlText;

    const sendMessageRequest = async (useHtml: boolean) => {
      return fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChannel,
          text: safeText,
          ...(useHtml ? { parse_mode: 'HTML' } : {}),
          disable_web_page_preview: false,
        }),
      });
    };

    let msgRes = await sendMessageRequest(true);
    let msgData = await msgRes.json();

    if (!msgData.ok && msgData.description?.includes("can't parse entities")) {
      msgRes = await sendMessageRequest(false);
      msgData = await msgRes.json();
    }

    if (!msgData.ok) {
      const errDesc = msgData.description || 'Неизвестная ошибка Telegram';
      let userFriendlyMsg = `Ошибка Telegram: ${errDesc}`;

      if (errDesc.includes('chat not found')) {
        userFriendlyMsg = `Канал ${cleanChannel} не найден. Проверьте юзернейм канала и убедитесь, что он публичный.`;
      } else if (errDesc.includes('bot is not a member') || errDesc.includes('administrator')) {
        userFriendlyMsg = `Бот не является администратором в канале ${cleanChannel}. Добавьте бота в канал и дайте право «Публикация сообщений».`;
      } else if (errDesc.includes('Unauthorized')) {
        userFriendlyMsg = 'Неверный токен бота. Проверьте токен в Настройках.';
      }

      return { success: false, error: userFriendlyMsg };
    }

    const msgId = msgData.result?.message_id;
    return {
      success: true,
      messageId: msgId,
      postUrl: `https://t.me/${cleanChannel.replace('@', '')}/${msgId}`,
    };
  } catch (error: any) {
    console.error('Publish error:', error);
    return {
      success: false,
      error: `Ошибка отправки: ${error.message || 'Сбой сети'}. Проверьте доступность Telegram.`,
    };
  }
}

// Background Scheduled Posts Worker: checks and publishes due posts every 8 seconds
let isSchedulerRunning = false;
async function processScheduledPosts() {
  if (isSchedulerRunning) return;
  isSchedulerRunning = true;

  try {
    const posts = loadScheduledPosts();
    const now = Date.now();
    let hasChanges = false;

    for (const post of posts) {
      if (post.status === 'pending') {
        const scheduledTime = new Date(post.scheduledAt).getTime();
        // If post is due (within 2s tolerance or past)
        if (scheduledTime <= now + 2000) {
          console.log(`[Scheduler] Executing scheduled post ${post.id} for ${post.channelUsername}...`);
          post.status = 'processing';
          hasChanges = true;
          saveScheduledPosts(posts);

          try {
            const pubRes = await executeTelegramPublish({
              channelUsername: post.channelUsername,
              text: post.text,
              photoUrl: post.photoUrl,
              videoUrl: post.videoUrl,
              botToken: post.botToken,
            });

            if (pubRes.success) {
              post.status = 'published';
              post.publishedAt = new Date().toISOString();
              post.telegramMessageId = pubRes.messageId;
              post.postUrl = pubRes.postUrl;
              post.errorReason = undefined;
              console.log(`[Scheduler] Post ${post.id} published successfully! URL: ${post.postUrl}`);
            } else {
              post.status = 'failed';
              post.errorReason = pubRes.error || 'Неизвестная ошибка публикации';
              console.warn(`[Scheduler] Post ${post.id} failed: ${pubRes.error}`);
            }
          } catch (e: any) {
            post.status = 'failed';
            post.errorReason = e.message || 'Сбой выполнения';
            console.error(`[Scheduler] Exception during post ${post.id}:`, e);
          }
          hasChanges = true;
        }
      }
    }

    if (hasChanges) {
      saveScheduledPosts(posts);
    }
  } catch (err) {
    console.error('[Scheduler] Error in processScheduledPosts loop:', err);
  } finally {
    isSchedulerRunning = false;
  }
}

// Start background scheduler worker
setInterval(processScheduledPosts, 8000);

// API Endpoint: List all scheduled posts
app.get('/api/scheduled-posts', requireAuth, (_req, res) => {
  const posts = loadScheduledPosts();
  const sorted = [...posts].sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (a.status !== 'pending' && b.status === 'pending') return 1;
    if (a.status === 'pending' && b.status === 'pending') {
      return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return res.json({ success: true, posts: sorted });
});

// API Endpoint: Schedule a new post
app.post('/api/schedule-post', requireAuth, async (req, res) => {
  const { channelUsername, targetChannelId, targetChannelName, text, photoUrl, videoUrl, scheduledAt, botToken } = req.body;

  if (!channelUsername || typeof channelUsername !== 'string' || !channelUsername.trim()) {
    return res.status(400).json({ success: false, error: 'Имя канала не указано.' });
  }

  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ success: false, error: 'Текст поста пуст.' });
  }

  if (!scheduledAt || isNaN(new Date(scheduledAt).getTime())) {
    return res.status(400).json({ success: false, error: 'Укажите корректную дату и время публикации.' });
  }

  const scheduledTime = new Date(scheduledAt).getTime();
  if (scheduledTime <= Date.now() - 60000) {
    return res.status(400).json({ success: false, error: 'Время публикации должно быть в будущем.' });
  }

  const postId = `sched_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  let persistedPhotoUrl = photoUrl || null;
  let persistedVideoUrl = videoUrl || null;

  try {
    // 1. Data URLs
    if (photoUrl && typeof photoUrl === 'string' && photoUrl.startsWith('data:')) {
      const [header, base64Data] = photoUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
      const ext = mime.split('/')[1] || 'jpg';
      const imgPath = path.join(SCHEDULED_MEDIA_DIR, `photo_${postId}.${ext}`);
      fs.writeFileSync(imgPath, Buffer.from(base64Data, 'base64'));
      persistedPhotoUrl = imgPath;
    } else if (photoUrl && typeof photoUrl === 'string' && photoUrl.startsWith('http') && isSafeMediaUrl(photoUrl)) {
      // 2. Pre-cache remote photo so temporary CDN tokens don't expire before publish
      try {
        const pRes = await fetch(photoUrl, { signal: AbortSignal.timeout(15000) });
        if (pRes.ok) {
          const arr = await pRes.arrayBuffer();
          const ext = photoUrl.includes('.png') ? 'png' : 'jpg';
          const imgPath = path.join(SCHEDULED_MEDIA_DIR, `photo_${postId}.${ext}`);
          fs.writeFileSync(imgPath, Buffer.from(arr));
          persistedPhotoUrl = imgPath;
        }
      } catch (pErr) {
        console.warn('Pre-cache photo failed, keeping original URL:', pErr);
      }
    }

    if (videoUrl && typeof videoUrl === 'string' && videoUrl.startsWith('data:')) {
      const [header, base64Data] = videoUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] || 'video/mp4';
      const ext = mime.split('/')[1] || 'mp4';
      const vidPath = path.join(SCHEDULED_MEDIA_DIR, `video_${postId}.${ext}`);
      fs.writeFileSync(vidPath, Buffer.from(base64Data, 'base64'));
      persistedVideoUrl = vidPath;
    } else if (videoUrl && typeof videoUrl === 'string' && videoUrl.startsWith('http') && isSafeMediaUrl(videoUrl)) {
      // Pre-cache remote video (up to 50MB)
      try {
        const vRes = await fetch(videoUrl, { signal: AbortSignal.timeout(60000) });
        if (vRes.ok) {
          const arr = await vRes.arrayBuffer();
          if (arr.byteLength <= 50 * 1024 * 1024) {
            const vidPath = path.join(SCHEDULED_MEDIA_DIR, `video_${postId}.mp4`);
            fs.writeFileSync(vidPath, Buffer.from(arr));
            persistedVideoUrl = vidPath;
          }
        }
      } catch (vErr) {
        console.warn('Pre-cache video failed, keeping original URL:', vErr);
      }
    }
  } catch (mediaErr) {
    console.warn('Failed to persist scheduled media to disk:', mediaErr);
  }

  const newPost: ScheduledPostRecord = {
    id: postId,
    channelUsername: channelUsername.trim(),
    targetChannelId,
    targetChannelName,
    text: text.trim(),
    photoUrl: persistedPhotoUrl,
    videoUrl: persistedVideoUrl,
    scheduledAt: new Date(scheduledAt).toISOString(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    botToken: (botToken && typeof botToken === 'string' && botToken.trim()) ? botToken.trim() : undefined,
  };

  const posts = loadScheduledPosts();
  posts.push(newPost);
  saveScheduledPosts(posts);

  console.log(`[Scheduler] New post ${postId} scheduled for ${newPost.scheduledAt}`);
  return res.json({ success: true, post: newPost });
});

// API Endpoint: Delete / Cancel a scheduled post
app.delete('/api/scheduled-posts/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  const posts = loadScheduledPosts();
  const index = posts.findIndex((p) => p.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Запланированный пост не найден' });
  }

  const [removed] = posts.splice(index, 1);
  saveScheduledPosts(posts);

  try {
    if (removed.photoUrl && removed.photoUrl.startsWith(SCHEDULED_MEDIA_DIR) && fs.existsSync(removed.photoUrl)) {
      fs.unlinkSync(removed.photoUrl);
    }
    if (removed.videoUrl && removed.videoUrl.startsWith(SCHEDULED_MEDIA_DIR) && fs.existsSync(removed.videoUrl)) {
      fs.unlinkSync(removed.videoUrl);
    }
  } catch {}

  return res.json({ success: true });
});

// API Endpoint: Publish a scheduled post immediately
app.post('/api/scheduled-posts/:id/publish-now', requireAuth, async (req, res) => {
  const { id } = req.params;
  const posts = loadScheduledPosts();
  const post = posts.find((p) => p.id === id);
  if (!post) {
    return res.status(404).json({ success: false, error: 'Запланированный пост не найден' });
  }

  post.status = 'processing';
  saveScheduledPosts(posts);

  try {
    const pubRes = await executeTelegramPublish({
      channelUsername: post.channelUsername,
      text: post.text,
      photoUrl: post.photoUrl,
      videoUrl: post.videoUrl,
      botToken: post.botToken,
    });

    if (pubRes.success) {
      post.status = 'published';
      post.publishedAt = new Date().toISOString();
      post.telegramMessageId = pubRes.messageId;
      post.postUrl = pubRes.postUrl;
      post.errorReason = undefined;
      saveScheduledPosts(posts);
      return res.json({ success: true, post });
    } else {
      post.status = 'failed';
      post.errorReason = pubRes.error || 'Ошибка публикации';
      saveScheduledPosts(posts);
      return res.status(400).json({ success: false, error: pubRes.error, post });
    }
  } catch (e: any) {
    post.status = 'failed';
    post.errorReason = e.message;
    saveScheduledPosts(posts);
    return res.status(500).json({ success: false, error: e.message, post });
  }
});

// API Endpoint: Reschedule date/time
app.put('/api/scheduled-posts/:id/reschedule', requireAuth, (req, res) => {
  const { id } = req.params;
  const { scheduledAt } = req.body;
  if (!scheduledAt || isNaN(new Date(scheduledAt).getTime())) {
    return res.status(400).json({ success: false, error: 'Укажите корректную дату и время' });
  }

  const posts = loadScheduledPosts();
  const post = posts.find((p) => p.id === id);
  if (!post) {
    return res.status(404).json({ success: false, error: 'Запланированный пост не найден' });
  }

  post.scheduledAt = new Date(scheduledAt).toISOString();
  post.status = 'pending';
  post.errorReason = undefined;
  saveScheduledPosts(posts);

  return res.json({ success: true, post });
});

// Robust Telegram Publish Endpoint with SSRF Shield & Strict Input Sanitization
app.post('/api/publish-telegram', async (req, res) => {
  const { botToken, channelUsername, text, photoUrl, videoUrl } = req.body;
  const ip = getClientIp(req);

  // Rate limit: max 30 publishing calls per minute per IP
  if (!checkRateLimit(`publish_${ip}`, 30, 60 * 1000)) {
    return res.status(429).json({ error: 'Слишком много запросов публикации. Подождите 1 минуту.' });
  }

  const authHeader = req.headers.authorization;
  const isSessionValid = Boolean(
    authHeader && authHeader.startsWith('Bearer ') && verifySessionToken(authHeader.slice(7).trim())
  );

  const cleanToken = (botToken && typeof botToken === 'string' && botToken.trim()) ? botToken.trim() : DEFAULT_BOT_TOKEN;

  if (!isValidBotToken(cleanToken)) {
    return res.status(400).json({ error: 'Некорректный формат Telegram Bot Token.' });
  }

  if (!isSessionValid && !isValidBotToken(cleanToken)) {
    return res.status(401).json({ error: 'Требуется авторизация в системе TelePulse.' });
  }

  try {
    const result = await executeTelegramPublish({
      channelUsername,
      text,
      photoUrl,
      videoUrl,
      botToken: cleanToken,
    });

    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (error: any) {
    console.error('Publish error:', error);
    return res.status(500).json({
      success: false,
      error: `Ошибка отправки: ${error.message || 'Сбой сети'}. Проверьте доступность Telegram.`,
    });
  }
});

// Mount Vite or static server
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}

startServer();
