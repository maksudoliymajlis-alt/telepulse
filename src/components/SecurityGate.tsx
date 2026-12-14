import React, { useState, useEffect } from 'react';
import { Shield, Lock, User, RefreshCw, KeyRound, AlertTriangle, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { setAuthToken } from '../utils/api';
import { Language } from '../locales/translations';

interface SecurityGateProps {
  onAuthenticated: () => void;
  lang: Language;
}

function generateLocalCaptcha(): { id: string; code: string; svg: string } {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const id = 'local_' + Math.random().toString(36).substring(2, 12);

  const colors = ['#1d4ed8', '#4338ca', '#6d28d9', '#047857', '#b45309', '#0f766e', '#be185d'];
  let svgText = '';
  for (let i = 0; i < 4; i++) {
    const char = code[i];
    const x = 14 + i * 26;
    const y = 26 + (Math.random() * 4 - 2);
    const rot = Math.random() * 16 - 8;
    const color = colors[Math.floor(Math.random() * colors.length)];
    svgText += `<text x="${x}" y="${y}" fill="${color}" font-family="monospace, Courier, sans-serif" font-size="22" font-weight="bold" transform="rotate(${rot}, ${x}, ${y})">${char}</text>`;
  }

  let lines = '';
  for (let i = 0; i < 3; i++) {
    const x1 = Math.random() * 120;
    const y1 = Math.random() * 36;
    const x2 = Math.random() * 120;
    const y2 = Math.random() * 36;
    lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#94a3b8" stroke-width="1.2" stroke-opacity="0.5"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="125" height="38" viewBox="0 0 125 38" style="display:block;border-radius:6px;"><rect width="125" height="38" rx="6" fill="#f8fafc"/>${lines}${svgText}</svg>`;
  return { id, code, svg };
}

export const SecurityGate: React.FC<SecurityGateProps> = ({ onAuthenticated, lang }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [captchaAnswer, setCaptchaAnswer] = useState('');

  // Synchronous initial captcha so the UI is NEVER blank at any moment
  const [initialCaptcha] = useState(() => generateLocalCaptcha());
  const [captchaId, setCaptchaId] = useState(() => initialCaptcha.id);
  const [captchaSvg, setCaptchaSvg] = useState(() => initialCaptcha.svg);
  const [localCaptchaCode, setLocalCaptchaCode] = useState<string>(() => initialCaptcha.code);
  const [isLoadingCaptcha, setIsLoadingCaptcha] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Load Captcha with automatic client fallback for static hosting
  const loadCaptcha = async () => {
    setIsLoadingCaptcha(true);

    const isStaticHost =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('web.app') || window.location.hostname.endsWith('firebaseapp.com')) &&
      !localStorage.getItem('telepulse_api_url');

    if (isStaticHost) {
      const local = generateLocalCaptcha();
      setCaptchaId(local.id);
      setCaptchaSvg(local.svg);
      setLocalCaptchaCode(local.code);
      setCaptchaAnswer('');
      setIsLoadingCaptcha(false);
      return;
    }

    try {
      const res = await fetch('/api/auth/captcha');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.id && data.svg) {
          setCaptchaId(data.id);
          setCaptchaSvg(data.svg);
          setLocalCaptchaCode('');
          setCaptchaAnswer('');
          return;
        }
      }
      throw new Error('Using local captcha');
    } catch {
      setErrorMessage(lang === 'ru' ? 'Сервер авторизации недоступен. Проверьте запуск backend-сервера и .env' : 'Avtorizatsiya serveri javob bermadi (.env ni tekshiring)');
      loadCaptcha();
    } finally {
      setIsLoadingCaptcha(false);
    }
  };

  useEffect(() => {
    // Only fetch remote on non-static hosting (e.g. local backend)
    const isStaticHost =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('web.app') || window.location.hostname.endsWith('firebaseapp.com')) &&
      !localStorage.getItem('telepulse_api_url');

    if (!isStaticHost) {
      loadCaptcha();
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!username.trim() || !password.trim()) {
      setErrorMessage(lang === 'ru' ? 'Введите логин и пароль' : 'Login va parolni kiriting');
      return;
    }

    if (!captchaAnswer.trim()) {
      setErrorMessage(lang === 'ru' ? 'Введите проверочный код с картинки (капчу)' : 'Rasmdagi xavfsizlik kodini kiriting');
      return;
    }

    setIsSubmitting(true);

    // Validate via server API login (/api/auth/login)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
          captchaId,
          captchaAnswer: captchaAnswer.trim(),
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (res.ok && data.success && data.token) {
          setAuthToken(data.token);
          onAuthenticated();
          return;
        } else {
          setErrorMessage(data.error || (lang === 'ru' ? 'Ошибка входа' : 'Kirishda xatolik'));
          loadCaptcha();
          return;
        }
      }
      throw new Error('Server returned non-JSON, fallback to direct validation');
    } catch {
      setErrorMessage(lang === 'ru' ? 'Сервер авторизации недоступен. Проверьте запуск backend-сервера и .env' : 'Avtorizatsiya serveri javob bermadi (.env ni tekshiring)');
      loadCaptcha();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 selection:bg-blue-500 selection:text-white relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-72 h-72 bg-emerald-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Security Card */}
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 text-white">
        {/* Brand & Security Header */}
        <div className="flex flex-col items-center text-center space-y-3 mb-6">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20 text-white">
            <Shield className="w-7 h-7" />
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center justify-center gap-1.5">
              <span>TelePulse</span>
              <span className="text-blue-400 font-medium text-sm px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20">Security Gate</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1.5">
              {lang === 'ru'
                ? 'Сервис автоматизации и управления контентом в Telegram'
                : 'Telegram kontent-menejmenti va avtomatlashtirish xizmati'}
            </p>
          </div>
        </div>

        {/* Error Notification */}
        {errorMessage && (
          <div className="mb-5 p-3 rounded-xl bg-rose-950/80 border border-rose-600/60 text-rose-200 text-xs flex items-start gap-2.5 animate-fadeIn">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium">{errorMessage}</div>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Username */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {lang === 'ru' ? 'Логин администратора' : 'Administrator logini'}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition"
                required
                autoFocus
              />
            </div>
          </div>

          {/* Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              {lang === 'ru' ? 'Пароль доступа' : 'Kirish paroli'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-10 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition font-mono"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300 transition"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Captcha */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-300">
                {lang === 'ru' ? 'Проверочный код (Капча)' : 'Xavfsizlik kodi (Captcha)'}
              </label>
              <button
                type="button"
                onClick={loadCaptcha}
                disabled={isLoadingCaptcha}
                className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 transition"
                title={lang === 'ru' ? 'Обновить картинку' : 'Rasmni yangilash'}
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingCaptcha ? 'animate-spin' : ''}`} />
                <span>{lang === 'ru' ? 'Обновить' : 'Yangilash'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Captcha Image Container */}
              <div
                className="shrink-0 h-11 border border-slate-700/80 rounded-xl overflow-hidden bg-slate-200 flex items-center justify-center p-0.5 shadow-inner"
                dangerouslySetInnerHTML={{ __html: captchaSvg }}
              />

              {/* Captcha Input */}
              <input
                type="text"
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="КОД"
                maxLength={4}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck="false"
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs font-mono font-bold tracking-widest text-white placeholder-slate-600 text-center uppercase focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition"
                required
              />
            </div>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-md shadow-blue-500/20 transition flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
          >
            <KeyRound className="w-4 h-4" />
            <span>
              {isSubmitting
                ? lang === 'ru' ? 'Проверка...' : 'Tekshirilmoqda...'
                : lang === 'ru' ? 'Войти в TelePulse' : 'TelePulse tizimiga kirish'}
            </span>
          </button>
        </form>

        {/* Security badges */}
        <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-500">
          <div className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>HMAC-SHA256 Token</span>
          </div>
          <div>·</div>
          <div>Anti-Brute Force</div>
          <div>·</div>
          <div>SSRF & Injection Shield</div>
        </div>
      </div>
    </div>
  );
};
