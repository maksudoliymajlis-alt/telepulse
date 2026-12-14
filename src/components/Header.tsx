import React from 'react';
import { Newspaper, RefreshCw, Settings, HelpCircle, Languages, Bot, Sun, Moon, LogOut, Clock } from 'lucide-react';
import { translations, Language } from '../locales/translations';

interface HeaderProps {
  lang: Language;
  onToggleLang: () => void;
  onRefreshAll: () => void;
  isRefreshing: boolean;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  onOpenScheduled?: () => void;
  scheduledCount?: number;
  activeDonorCount: number;
  botUsername?: string;
  hasBotToken: boolean;
  isAutoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  countdown: number;
  intervalSeconds: number;
  onChangeInterval: (sec: number) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  lang,
  onToggleLang,
  onRefreshAll,
  isRefreshing,
  onOpenSettings,
  onOpenGuide,
  onOpenScheduled,
  scheduledCount = 0,
  activeDonorCount,
  botUsername,
  hasBotToken,
  isAutoRefresh,
  onToggleAutoRefresh,
  countdown,
  intervalSeconds,
  onChangeInterval,
  theme,
  onToggleTheme,
  onLogout,
}) => {
  const t = translations[lang];

  return (
    <header className="bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800/80 text-slate-800 dark:text-white sticky top-0 z-40 backdrop-blur-md shadow-xs transition-colors w-full max-w-full">
      <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-8 h-14 sm:h-15 flex items-center justify-between gap-1.5 sm:gap-3 min-w-0 w-full">
        {/* Brand */}
        <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/25 text-white shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 sm:w-5 sm:h-5">
              <path d="M22 2L11 13" />
              <path d="M22 2L15 22L11 13L2 9L22 2Z" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-1 sm:gap-1.5">
              <span className="font-extrabold text-sm sm:text-base tracking-tight text-slate-900 dark:text-white">
                Tele<span className="text-blue-600 dark:text-blue-400">Pulse</span>
              </span>
              <span className="text-[9px] uppercase font-bold tracking-wider px-1 sm:px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800">
                PRO
              </span>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {lang === 'ru' ? 'Контент-автоматизация' : 'Kontent-avtomatlashtirish'}
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="flex items-center gap-1.5 text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                <span>{activeDonorCount} {lang === 'ru' ? 'доноров' : 'manba'}</span>
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              {/* Bot status */}
              {hasBotToken ? (
                <button
                  onClick={onOpenSettings}
                  className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 hover:underline transition text-[11px] font-medium"
                  title="Telegram Bot ulangan"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>{botUsername ? `@${botUsername}` : t.botActiveBadge}</span>
                </button>
              ) : (
                <button
                  onClick={onOpenSettings}
                  className="flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline transition text-[11px]"
                  title={t.botTokenHelp}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{t.botInactiveBadge}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Action buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 min-w-0">
          {/* Auto-refresh Switch Toggle */}
          <div className="flex items-center gap-1 sm:gap-2 bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-xl px-1.5 sm:px-2.5 py-1 text-xs shrink-0">
            <span className="text-slate-600 dark:text-slate-400 hidden sm:inline text-[11px]">
              {lang === 'ru' ? 'Авто' : 'Avto'}
            </span>

            {/* Toggle Switch */}
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`relative inline-flex h-4 w-7 sm:h-5 sm:w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                isAutoRefresh ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
              title={
                isAutoRefresh
                  ? lang === 'ru'
                    ? 'Нажмите, чтобы выключить автообновление'
                    : 'Avto-yangilashni o‘chirish'
                  : lang === 'ru'
                  ? 'Нажмите, чтобы включить автообновление'
                  : 'Avto-yangilashni yoqish'
              }
            >
              <span
                className={`pointer-events-none inline-block h-3 w-3 sm:h-4 sm:w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  isAutoRefresh ? 'translate-x-3 sm:translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>

            {/* Status indicator / Countdown */}
            {isAutoRefresh ? (
              <div className="flex items-center gap-0.5 sm:gap-1">
                <span className="text-[10px] sm:text-[11px] font-mono text-blue-600 dark:text-blue-400 font-semibold">{countdown}s</span>
                <select
                  value={intervalSeconds}
                  onChange={(e) => onChangeInterval(Number(e.target.value))}
                  className="hidden md:inline-block bg-transparent text-[10px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white px-1 py-0.5 focus:outline-none cursor-pointer border-l border-slate-300 dark:border-slate-800"
                  title={lang === 'ru' ? 'Интервал' : 'Interval'}
                >
                  <option value={5} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">5s</option>
                  <option value={10} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">10s</option>
                  <option value={30} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">30s</option>
                  <option value={60} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">60s</option>
                </select>
              </div>
            ) : (
              <span className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-500 font-medium hidden xs:inline">
                {lang === 'ru' ? 'Выкл' : 'O‘chiq'}
              </span>
            )}
          </div>

          {/* Theme Switcher Button */}
          <button
            onClick={onToggleTheme}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:hover:text-white transition border border-slate-200 dark:border-slate-700/80 shrink-0"
            title={
              theme === 'dark'
                ? lang === 'ru'
                  ? 'Светлая тема'
                  : 'Yorug‘ mavzu'
                : lang === 'ru'
                ? 'Тёмная тема'
                : 'Qorong‘i mavzu'
            }
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-700" />
            )}
          </button>

          {/* Language Switcher */}
          <button
            onClick={onToggleLang}
            className="flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium transition border border-slate-200 dark:border-slate-700/80 shrink-0"
            title={lang === 'ru' ? 'O‘zbek tiliga o‘tish' : 'Переключить на русский'}
          >
            <Languages className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="text-[10px] sm:text-[11px] font-bold">{lang === 'ru' ? 'RU' : 'UZ'}</span>
          </button>

          {/* Manual refresh button (hidden on tiny screens to avoid crowding) */}
          <button
            onClick={onRefreshAll}
            disabled={isRefreshing}
            title={t.refresh}
            className="hidden sm:flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium transition border border-slate-200 dark:border-slate-700/80 disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`} />
            <span className="hidden md:inline">{t.refresh}</span>
          </button>

          {/* Scheduled Posts button */}
          {onOpenScheduled && (
            <button
              onClick={onOpenScheduled}
              className="relative hidden sm:flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium transition border border-slate-200 dark:border-slate-700/80 shrink-0"
              title={t.scheduledPostsTitle}
            >
              <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden md:inline">{lang === 'ru' ? 'Расписание' : 'Reja'}</span>
              {scheduledCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-blue-600 text-white text-[10px] font-bold">
                  {scheduledCount}
                </span>
              )}
            </button>
          )}

          {/* Settings */}
          <button
            onClick={onOpenSettings}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:hover:text-white transition border border-slate-200 dark:border-slate-700/80 shrink-0"
            title={t.settings}
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          {/* Logout button */}
          {onLogout && (
            <button
              onClick={onLogout}
              className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-600 dark:bg-slate-800 dark:hover:bg-rose-950/80 dark:text-slate-300 dark:hover:text-rose-400 transition border border-slate-200 dark:border-slate-700/80 shrink-0"
              title={lang === 'ru' ? 'Выйти из системы' : 'Tizimdan chiqish'}
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
