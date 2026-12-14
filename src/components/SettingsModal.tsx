import React, { useState, useRef } from 'react';
import { PublishSettings, TargetChannel, DonorChannel } from '../types';
import { X, Bot, Check, Sparkles, Key, AlertCircle, Plus, Trash2, Download, Upload, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { translations, Language } from '../locales/translations';
import { secureFetch } from '../utils/api';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PublishSettings;
  onSaveSettings: (settings: PublishSettings) => void;
  channels: DonorChannel[];
  onUpdateChannels?: (channels: DonorChannel[]) => void;
  lang: Language;
  onSetLang: (lang: Language) => void;
}

const DEFAULT_BOT_TOKEN = '';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  channels,
  onUpdateChannels,
  lang,
  onSetLang,
}) => {
  const t = translations[lang];

  const [botToken, setBotToken] = useState(settings.botToken || DEFAULT_BOT_TOKEN);
  const [testingBot, setTestingBot] = useState(false);
  const [botTestResult, setBotTestResult] = useState<{
    ok: boolean;
    botUsername?: string;
    botFirstName?: string;
    error?: string;
  } | null>(null);

  const [targetChannels, setTargetChannels] = useState<TargetChannel[]>(
    settings.targetChannels || []
  );

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [newChanName, setNewChanName] = useState('');
  const [newChanUsername, setNewChanUsername] = useState('');
  const [targetChannelError, setTargetChannelError] = useState('');
  const [backupMessage, setBackupMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isServerSyncing, setIsServerSyncing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  // Test Bot Token via /api/test-bot
  const handleTestBot = async () => {
    if (!botToken.trim()) return;
    setTestingBot(true);
    setBotTestResult(null);

    try {
      const res = await secureFetch('/api/test-bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botToken: botToken.trim() }),
      });
      const data = await res.json();
      if (data.ok) {
        setBotTestResult({
          ok: true,
          botUsername: data.botUsername,
          botFirstName: data.botFirstName,
        });
      } else {
        setBotTestResult({
          ok: false,
          error: data.error || 'Noto‘g‘ri token / Ошибка токена',
        });
      }
    } catch (e: any) {
      setBotTestResult({
        ok: false,
        error: e.message || 'Tarmoq xatosi / Ошибка сети',
      });
    } finally {
      setTestingBot(false);
    }
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    setTargetChannelError('');
    if (!newChanName.trim() || !newChanUsername.trim()) {
      setTargetChannelError(
        lang === 'ru'
          ? 'Заполните название и @юзернейм канала'
          : 'Kanal nomi va @usernameni to‘ldiring'
      );
      return;
    }

    let cleanUser = newChanUsername.trim();
    cleanUser = cleanUser.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '');
    cleanUser = cleanUser.replace(/^s\//i, '');
    cleanUser = cleanUser.replace(/\/.*$/, '').trim();
    if (!cleanUser) {
      setTargetChannelError(
        lang === 'ru'
          ? 'Введите корректный @юзернейм канала'
          : 'Kanal @usernamesini to‘g‘ri kiriting'
      );
      return;
    }
    if (!cleanUser.startsWith('@')) cleanUser = `@${cleanUser}`;

    const newTarget: TargetChannel = {
      id: 'target_' + Date.now(),
      name: newChanName.trim(),
      username: cleanUser,
      badge: 'Канал',
      stylePrompt: 'Qisqa va ravon o‘zbek tilidagi xabar.',
      signature: cleanUser,
      themeColor: 'indigo',
    };

    setTargetChannels([...targetChannels, newTarget]);
    setNewChanName('');
    setNewChanUsername('');
    setTargetChannelError('');
  };

  // Export full backup
  const handleExportBackup = () => {
    try {
      const backupData = {
        app: 'TelePulse',
        version: '1.0',
        exportedAt: new Date().toISOString(),
        donors: channels,
        settings: {
          ...settings,
          botToken,
          targetChannels,
        },
      };
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `telepulse-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupMessage({
        type: 'success',
        text: lang === 'ru' ? 'Резервная копия успешно скачана!' : 'Zaxira nusxasi muvaffaqiyatli yuklandi!',
      });
      setTimeout(() => setBackupMessage(null), 4000);
    } catch (e: any) {
      setBackupMessage({
        type: 'error',
        text: (lang === 'ru' ? 'Ошибка экспорта: ' : 'Eksport xatosi: ') + e.message,
      });
    }
  };

  // Import backup from file
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object') {
          throw new Error('Некорректный формат JSON');
        }

        if (Array.isArray(data.donors) && onUpdateChannels) {
          onUpdateChannels(data.donors);
        }

        if (data.settings && typeof data.settings === 'object') {
          if (data.settings.botToken) setBotToken(data.settings.botToken);
          if (Array.isArray(data.settings.targetChannels)) setTargetChannels(data.settings.targetChannels);
          onSaveSettings({
            ...settings,
            ...data.settings,
          });
        }

        // Push immediately to server
        await secureFetch('/api/user-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            donors: data.donors || channels,
            settings: data.settings || { ...settings, botToken, targetChannels },
          }),
        });

        setBackupMessage({
          type: 'success',
          text: lang === 'ru' ? 'Все каналы и настройки успешно восстановлены!' : 'Barcha kanallar va sozlamalar tiklandi!',
        });
        setTimeout(() => setBackupMessage(null), 5000);
      } catch (err: any) {
        setBackupMessage({
          type: 'error',
          text: (lang === 'ru' ? 'Ошибка импорта: ' : 'Import xatosi: ') + err.message,
        });
      } finally {
        if (e.target) e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Explicit Save to Server
  const handleSaveToServer = async () => {
    setIsServerSyncing(true);
    try {
      const res = await secureFetch('/api/user-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          donors: channels,
          settings: {
            ...settings,
            botToken,
            targetChannels,
          },
        }),
      });
      if (res.ok) {
        setBackupMessage({
          type: 'success',
          text: lang === 'ru' ? 'Конфигурация зафиксирована на сервере для всех устройств!' : 'Konfiguratsiya barcha qurilmalar uchun serverda saqlandi!',
        });
        setTimeout(() => setBackupMessage(null), 4000);
      }
    } catch (err: any) {
      setBackupMessage({
        type: 'error',
        text: (lang === 'ru' ? 'Ошибка сохранения: ' : 'Saqlash xatosi: ') + err.message,
      });
    } finally {
      setIsServerSyncing(false);
    }
  };

  const handleRemoveChannel = (id: string) => {
    setTargetChannels(targetChannels.filter((c) => c.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...settings,
      botToken: botToken.trim(),
      botUsername: botTestResult?.botUsername || settings.botUsername,
      uiLanguage: lang,
      targetChannels,
    });
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-6 text-slate-900 dark:text-white shadow-2xl relative my-6 transition-colors">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-600/20 border border-blue-200 dark:border-blue-500/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.settingsTitle}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.settingsSubtitle}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* UI Language Selection */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.interfaceLanguage}
            </label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => onSetLang('ru')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  lang === 'ru'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                🇷🇺 Русский
              </button>
              <button
                type="button"
                onClick={() => onSetLang('uz')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  lang === 'uz'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                🇺🇿 O‘zbekcha
              </button>
            </div>
          </div>

          {/* Bot Token with Live Tester */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>{t.botTokenLabel}</span>
              </label>
              <a
                href="https://t.me/BotFather"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
              >
                @BotFather ↗
              </a>
            </div>

            <div className="flex gap-2">
              <input
                type="password"
                placeholder="..."
                value={botToken}
                onChange={(e) => {
                  setBotToken(e.target.value);
                  setBotTestResult(null);
                }}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={handleTestBot}
                disabled={testingBot || !botToken.trim()}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition disabled:opacity-40"
              >
                {testingBot ? '...' : t.testBotBtn}
              </button>
            </div>

            {/* Test result feedback */}
            {botTestResult && (
              <div
                className={`p-2 rounded-lg text-xs flex items-center gap-2 ${
                  botTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-600/40 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-600/40 text-rose-800 dark:text-rose-300'
                }`}
              >
                {botTestResult.ok ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      {t.botValidMsg} <strong>@{botTestResult.botUsername}</strong> ({botTestResult.botFirstName})
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <span>{botTestResult.error}</span>
                  </>
                )}
              </div>
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'ru'
                ? 'Токен хранится локально в вашем браузере и используется только для прямой публикации.'
                : 'Bot tokeni xavfsiz holda brauzeringizda saqlanadi va to‘g‘ridan-to‘g‘ri yuborishda ishlatiladi.'}
            </p>
          </div>

          {/* Target Channels List */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-300">
              {t.myChannels} ({targetChannels.length})
            </label>

            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {targetChannels.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                    <span className="text-slate-500 dark:text-slate-400">{c.username}</span>
                  </div>
                  {targetChannels.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveChannel(c.id)}
                      className="text-slate-400 hover:text-red-500 transition"
                      title={t.delete}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Quick add target channel inline */}
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                placeholder={lang === 'ru' ? 'Имя канала' : 'Kanal nomi'}
                value={newChanName}
                onChange={(e) => {
                  setNewChanName(e.target.value);
                  if (targetChannelError) setTargetChannelError('');
                }}
                className={`w-1/2 bg-white dark:bg-slate-950 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white transition ${
                  targetChannelError && !newChanName.trim()
                    ? 'border-rose-500 focus:border-rose-500 ring-1 ring-rose-500/30'
                    : 'border-slate-300 dark:border-slate-700 focus:border-blue-500'
                }`}
              />
              <input
                type="text"
                placeholder="@username"
                value={newChanUsername}
                onChange={(e) => {
                  setNewChanUsername(e.target.value);
                  if (targetChannelError) setTargetChannelError('');
                }}
                className={`w-1/2 bg-white dark:bg-slate-950 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white transition ${
                  targetChannelError && !newChanUsername.trim()
                    ? 'border-rose-500 focus:border-rose-500 ring-1 ring-rose-500/30'
                    : 'border-slate-300 dark:border-slate-700 focus:border-blue-500'
                }`}
              />
              <button
                type="button"
                onClick={handleAddChannel}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shrink-0 transition shadow-xs flex items-center justify-center"
                title={t.add}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            {targetChannelError && (
              <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400 font-medium animate-fadeIn pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{targetChannelError}</span>
              </div>
            )}
          </div>

          {/* Backup & Persistence Section */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div>
              <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-blue-500" />
                <span>{lang === 'ru' ? 'Резервная копия и сохранение на сервере' : 'Zaxira nusxa va serverda saqlash'}</span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'ru'
                  ? 'Чтобы ваши добавленные каналы и настройки не сбрасывались при перепубликациях, скачайте бэкап или зафиксируйте их на сервере.'
                  : 'Yangilanishlarda kanallar va sozlamalar o‘chib ketmasligi uchun zaxira nusxasini oling yoki serverda saqlang.'}
              </p>
            </div>

            {backupMessage && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                  backupMessage.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                {backupMessage.type === 'success' ? (
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                )}
                <span>{backupMessage.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium border border-slate-200 dark:border-slate-700 transition"
              >
                <Download className="w-3.5 h-3.5 text-blue-500" />
                <span>{lang === 'ru' ? 'Скачать бэкап' : 'Zaxira yuklash'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium border border-slate-200 dark:border-slate-700 transition"
              >
                <Upload className="w-3.5 h-3.5 text-amber-500" />
                <span>{lang === 'ru' ? 'Восстановить' : 'Fayldan tiklash'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveToServer}
                disabled={isServerSyncing}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-medium border border-blue-200 dark:border-blue-800 transition disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>
                  {isServerSyncing
                    ? (lang === 'ru' ? 'Сохранение...' : 'Saqlanmoqda...')
                    : (lang === 'ru' ? 'Зафиксировать' : 'Serverga saqlash')}
                </span>
              </button>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              accept=".json,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            {savedSuccess ? (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <Check className="w-4 h-4" />
                {t.allSaved}
              </span>
            ) : (
              <span></span>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs transition"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-xs"
              >
                {t.save}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
