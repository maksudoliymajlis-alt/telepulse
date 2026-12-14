import React, { useState, useRef } from 'react';
import { DonorChannel } from '../types';
import { Plus, Trash2, CheckCircle, ExternalLink, Globe, AlertCircle, Check } from 'lucide-react';
import { translations, Language } from '../locales/translations';

interface DonorChannelsListProps {
  channels: DonorChannel[];
  selectedChannelId: string | null;
  onSelectChannel: (id: string | null) => void;
  onAddChannel: (username: string) => void;
  onRemoveChannel: (id: string) => void;
  onResetChannels?: () => void;
  isLoading: boolean;
  lang: Language;
}

export const DonorChannelsList: React.FC<DonorChannelsListProps> = ({
  channels,
  selectedChannelId,
  onSelectChannel,
  onAddChannel,
  onRemoveChannel,
  onResetChannels,
  isLoading,
  lang,
}) => {
  const t = translations[lang];
  const [newChannelInput, setNewChannelInput] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [addError, setAddError] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');

    const input = newChannelInput.trim();
    if (!input) {
      setAddError(
        lang === 'ru'
          ? 'Пожалуйста, введите юзернейм или ссылку на канал (поле не может быть пустым)'
          : 'Iltimos, kanal havolasi yoki nomini kiriting (bo‘sh qoldirish mumkin emas)'
      );
      inputRef.current?.focus();
      return;
    }

    let clean = input.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '');
    clean = clean.replace(/^s\//i, '');
    clean = clean.replace(/^@/, '').replace(/\/.*$/, '').trim();

    if (!clean) {
      setAddError(
        lang === 'ru'
          ? 'Введите корректную ссылку или @юзернейм канала'
          : 'Kanal havolasi yoki nomini to‘g‘ri kiriting'
      );
      inputRef.current?.focus();
      return;
    }

    if (channels.some((c) => c.username.toLowerCase() === clean.toLowerCase())) {
      setAddError(
        lang === 'ru'
          ? `Канал @${clean} уже добавлен в список доноров`
          : `Bu kanal (@${clean}) ro‘yxatda allaqachon mavjud`
      );
      inputRef.current?.focus();
      return;
    }

    setIsSuccess(true);
    onAddChannel(clean);
    setNewChannelInput('');
    setTimeout(() => {
      setIsSuccess(false);
      setShowAddForm(false);
    }, 600);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-4 flex flex-col h-full shadow-xs transition-colors">
      <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-500"></span>
          <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
            {t.donorChannelsTitle} <span className="text-slate-400 dark:text-slate-500 font-normal">({channels.length})</span>
          </h2>
        </div>
        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="text-xs flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition border border-blue-200 dark:border-blue-800/40"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t.add}</span>
        </button>
      </div>

      {/* Add channel dropdown form */}
      {showAddForm && (
        <form onSubmit={handleAddSubmit} className="mt-3 p-3 bg-slate-50 dark:bg-slate-950/80 rounded-xl border border-blue-200 dark:border-blue-500/30 space-y-2.5 animate-fadeIn">
          <label className="block text-xs text-slate-700 dark:text-slate-300 font-medium">
            {lang === 'ru' ? 'Telegram ссылка или @юзернейм канала-донора:' : 'Telegram kanal havolasi yoki @username:'}
          </label>
          <div className="flex gap-2">
            <input
              ref={inputRef}
              type="text"
              placeholder={t.channelInputPlaceholder}
              value={newChannelInput}
              onChange={(e) => {
                setNewChannelInput(e.target.value);
                if (addError) setAddError('');
              }}
              className={`flex-1 bg-white dark:bg-slate-900 border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none transition ${
                addError
                  ? 'border-rose-500 focus:border-rose-500 ring-1 ring-rose-500/30'
                  : 'border-slate-300 dark:border-slate-700/80 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20'
              }`}
              autoFocus
            />
            <button
              type="submit"
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 shrink-0 shadow-xs ${
                isSuccess
                  ? 'bg-emerald-600 text-white'
                  : 'bg-blue-600 hover:bg-blue-500 active:scale-95 text-white'
              }`}
            >
              {isSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{lang === 'ru' ? 'Добавлено!' : 'Qo‘shildi!'}</span>
                </>
              ) : (
                <span>{t.add}</span>
              )}
            </button>
          </div>
          {addError && (
            <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400 font-medium animate-fadeIn">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{addError}</span>
            </div>
          )}
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {lang === 'ru'
              ? 'Посты будут забираться из открытого зеркала Telegram t.me/s/'
              : 'Istalgan ochiq Telegram kanal nomini kiriting (bepul t.me/s/ orqali olinadi)'}
          </p>
        </form>
      )}

      {/* Channels List */}
      <div className="mt-3 space-y-1 flex-1 overflow-y-auto pr-1">
        {/* All Channels Option */}
        <button
          onClick={() => onSelectChannel(null)}
          className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition ${
            selectedChannelId === null
              ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200 dark:bg-blue-600/15 dark:text-blue-400 dark:border-blue-500/30'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-semibold ${
              selectedChannelId === null
                ? 'bg-blue-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}>
              <Globe className="w-3.5 h-3.5" />
            </div>
            <span className="truncate">{t.allChannelsFeed}</span>
          </div>
          {selectedChannelId === null && <CheckCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
        </button>

        {/* Individual Channels */}
        {channels.map((chan) => {
          const isSelected =
            selectedChannelId === chan.username ||
            selectedChannelId === chan.id ||
            (selectedChannelId && selectedChannelId.toLowerCase() === chan.username.toLowerCase());
          const initial = (chan.title || chan.username).charAt(0).toUpperCase();

          return (
            <div
              key={chan.id}
              onClick={() => onSelectChannel(chan.username)}
              className={`group flex items-center justify-between p-2.5 rounded-xl text-xs transition cursor-pointer ${
                isSelected
                  ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200 dark:bg-blue-600/15 dark:text-blue-400 dark:border-blue-500/30'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-[11px] shrink-0 ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 group-hover:bg-slate-300 dark:group-hover:bg-slate-700'
                  }`}
                >
                  {initial}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-900 dark:text-slate-200">
                    {chan.title || chan.username}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    @{chan.username}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={`https://t.me/${chan.username}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition opacity-0 group-hover:opacity-100"
                  title="Telegramda ko‘rish"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>

                {channels.length > 2 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveChannel(chan.id);
                    }}
                    className="p-1 rounded text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition opacity-0 group-hover:opacity-100"
                    title={t.delete}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Reset to standard donors */}
      {onResetChannels && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 mt-2">
          <button
            onClick={onResetChannels}
            className="w-full text-center text-[11px] text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 py-1 transition"
          >
            {lang === 'ru' ? '↺ Восстановить базовые каналы' : '↺ Birlamchi kanallarni qaytarish'}
          </button>
        </div>
      )}
    </div>
  );
};
