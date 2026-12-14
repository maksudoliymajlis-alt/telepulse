import React, { useState } from 'react';
import { X, Link2, FileText, Upload, Image as ImageIcon, Check, AlertCircle, Clipboard, Sparkles, ExternalLink } from 'lucide-react';
import { DonorChannel, DonorPost } from '../types';
import { Language } from '../locales/translations';
import { secureFetch } from '../utils/api';

interface ImportPostModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (post: DonorPost) => void;
  channels: DonorChannel[];
  lang: Language;
}

export const ImportPostModal: React.FC<ImportPostModalProps> = ({
  isOpen,
  onClose,
  onImport,
  channels,
  lang,
}) => {
  const [activeTab, setActiveTab] = useState<'url' | 'text'>('url');
  
  // URL tab state
  const [telegramUrl, setTelegramUrl] = useState('');
  const [urlText, setUrlText] = useState('');
  const [urlPhoto, setUrlPhoto] = useState('');
  const [urlChannel, setUrlChannel] = useState('');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [urlError, setUrlError] = useState('');

  // Text tab state
  const [manualText, setManualText] = useState('');
  const [manualChannel, setManualChannel] = useState(channels[0]?.username || 'daryo_live');
  const [manualPhoto, setManualPhoto] = useState('');
  const [isPhotoUploading, setIsPhotoUploading] = useState(false);

  if (!isOpen) return null;

  // Handle parsing a Telegram link
  const handleParseUrl = async (inputUrl: string = telegramUrl) => {
    setUrlError('');
    const clean = inputUrl.trim();
    if (!clean) {
      setUrlError(lang === 'ru' ? 'Введите ссылку на Telegram-пост' : 'Telegram post havolasini kiriting');
      return;
    }

    const match = clean.match(/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]+)\/(\d+)/i);
    if (!match) {
      setUrlError(
        lang === 'ru'
          ? 'Неверный формат ссылки. Пример: https://t.me/daryo_live/147742'
          : 'Havola formati noto‘g‘ri. Masalan: https://t.me/daryo_live/147742'
      );
      return;
    }

    const [, chanName, postId] = match;
    setUrlChannel(chanName);

    setIsLoadingUrl(true);
    try {
      // Try local/cloud backend media resolver if available
      const res = await secureFetch(`/api/resolve-media?postUrl=${encodeURIComponent(clean)}`, {
        signal: AbortSignal.timeout(4000),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (data.photoUrl) setUrlPhoto(data.photoUrl);
        if (data.text) setUrlText(data.text);
      }
    } catch {
      // Fallback: Embed link remains valid
    } finally {
      setIsLoadingUrl(false);
    }
  };

  // Paste from clipboard helper
  const handlePasteClipboard = async (target: 'url' | 'text') => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      if (target === 'url') {
        setTelegramUrl(text);
        if (text.includes('t.me/')) {
          handleParseUrl(text);
        }
      } else {
        setManualText(text);
      }
    } catch {
      // Browser permission denied
    }
  };

  // Handle image upload from file system
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, isUrlTab: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsPhotoUploading(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        if (isUrlTab) setUrlPhoto(result);
        else setManualPhoto(result);
      }
      setIsPhotoUploading(false);
    };
    reader.readAsDataURL(file);
  };

  // Submit and create DonorPost
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    let finalChannel = '';
    let finalText = '';
    let finalPhotos: string[] = [];
    let finalPostUrl = '';
    let finalId = '';

    if (activeTab === 'url') {
      const match = telegramUrl.trim().match(/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]+)\/(\d+)/i);
      finalChannel = urlChannel || (match ? match[1] : 'custom_channel');
      finalId = match ? `${match[1]}/${match[2]}` : `custom_${Date.now()}`;
      finalPostUrl = telegramUrl.trim() || `https://t.me/${finalChannel}`;
      finalText = urlText.trim() || (lang === 'ru' ? 'Новость из Telegram' : 'Telegram yangiligi');
      if (urlPhoto.trim()) finalPhotos.push(urlPhoto.trim());
    } else {
      if (!manualText.trim()) {
        alert(lang === 'ru' ? 'Введите текст новости' : 'Yangilik matnini kiriting');
        return;
      }
      finalChannel = manualChannel.trim().replace(/^@/, '');
      finalId = `${finalChannel}/${Date.now()}`;
      finalPostUrl = `https://t.me/${finalChannel}`;
      finalText = manualText.trim();
      if (manualPhoto.trim()) finalPhotos.push(manualPhoto.trim());
    }

    const newPost: DonorPost = {
      id: finalId,
      channel: finalChannel,
      postUrl: finalPostUrl,
      text: finalText,
      rawHtml: finalText.replace(/\n/g, '<br>'),
      photos: finalPhotos,
      hasVideo: false,
      date: new Date().toISOString(),
      views: 'Imported',
    };

    onImport(newPost);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 text-slate-900 dark:text-white shadow-2xl relative my-6 transition-colors">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title */}
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-600/20 border border-blue-200 dark:border-blue-500/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Link2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ru' ? 'Импорт новости в редактор' : 'Yangilikni tahrirlovchiga kiritish'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ru'
                ? 'Вставьте ссылку на пост Telegram или скопированный текст'
                : 'Telegram post havolasi yoki nusxalangan matnni kiriting'}
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex rounded-xl bg-slate-100 dark:bg-slate-950 p-1 mb-5 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('url')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
              activeTab === 'url'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'По ссылке Telegram' : 'Telegram havolasi'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition ${
              activeTab === 'text'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Вставка текста' : 'Matn kiritish'}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {activeTab === 'url' ? (
            <>
              {/* URL Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {lang === 'ru' ? 'Ссылка на пост (t.me/...)' : 'Post havolasi (t.me/...)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => handlePasteClipboard('url')}
                    className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Clipboard className="w-3 h-3" />
                    <span>{lang === 'ru' ? 'Вставить из буфера' : 'Xotiradan qo‘yish'}</span>
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="https://t.me/daryo_live/147742"
                    value={telegramUrl}
                    onChange={(e) => {
                      setTelegramUrl(e.target.value);
                      if (e.target.value.includes('t.me/')) {
                        handleParseUrl(e.target.value);
                      }
                    }}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
                  />
                  <button
                    type="button"
                    onClick={() => handleParseUrl()}
                    disabled={isLoadingUrl}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition disabled:opacity-50"
                  >
                    {isLoadingUrl ? '...' : (lang === 'ru' ? 'ОК' : 'Tekshirish')}
                  </button>
                </div>
                {urlError && <p className="text-[11px] text-rose-500">{urlError}</p>}
              </div>

              {/* Text input for URL */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'ru' ? 'Текст поста (скопируйте из Telegram)' : 'Post matni (Telegramdan nusxalang)'}
                </label>
                <textarea
                  rows={4}
                  placeholder={lang === 'ru' ? 'Вставьте текст новости...' : 'Yangilik matnini kiriting...'}
                  value={urlText}
                  onChange={(e) => setUrlText(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition resize-none leading-relaxed"
                />
              </div>

              {/* Photo attachment for URL */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>{lang === 'ru' ? 'Фото (URL или файл с устройства)' : 'Rasm (URL yoki fayl)'}</span>
                  {urlPhoto && (
                    <button
                      type="button"
                      onClick={() => setUrlPhoto('')}
                      className="text-[10px] text-rose-500 hover:underline"
                    >
                      {lang === 'ru' ? 'Удалить фото' : 'O‘chirish'}
                    </button>
                  )}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... или выберите файл"
                    value={urlPhoto.startsWith('data:') ? '📎 Фото загружено с устройства' : urlPhoto}
                    onChange={(e) => setUrlPhoto(e.target.value)}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
                  />
                  <label className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 shrink-0 border border-blue-200 dark:border-blue-800/40">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Файл' : 'Fayl'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileUpload(e, true)}
                      className="hidden"
                    />
                  </label>
                </div>
                {urlPhoto && (
                  <div className="mt-2 w-20 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                    <img src={urlPhoto} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Text Tab */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'ru' ? 'Канал-донор (источник)' : 'Manba kanal'}
                </label>
                <select
                  value={manualChannel}
                  onChange={(e) => setManualChannel(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 transition"
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.username}>
                      @{c.username} ({c.title})
                    </option>
                  ))}
                  <option value="custom">
                    {lang === 'ru' ? '+ Произвольный источник' : '+ Boshqa manba'}
                  </option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {lang === 'ru' ? 'Текст новости' : 'Yangilik matni'}
                  </label>
                  <button
                    type="button"
                    onClick={() => handlePasteClipboard('text')}
                    className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Clipboard className="w-3 h-3" />
                    <span>{lang === 'ru' ? 'Вставить из буфера' : 'Xotiradan qo‘yish'}</span>
                  </button>
                </div>
                <textarea
                  rows={5}
                  required
                  placeholder={lang === 'ru' ? 'Вставьте текст новости для рерайта...' : 'Qayta ishlash uchun matnni kiriting...'}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition resize-none leading-relaxed"
                />
              </div>

              {/* Photo attachment for Text */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>{lang === 'ru' ? 'Фото (необязательно)' : 'Rasm (ixtiyoriy)'}</span>
                  {manualPhoto && (
                    <button
                      type="button"
                      onClick={() => setManualPhoto('')}
                      className="text-[10px] text-rose-500 hover:underline"
                    >
                      {lang === 'ru' ? 'Удалить фото' : 'O‘chirish'}
                    </button>
                  )}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... или выберите файл"
                    value={manualPhoto.startsWith('data:') ? '📎 Фото загружено с устройства' : manualPhoto}
                    onChange={(e) => setManualPhoto(e.target.value)}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
                  />
                  <label className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 shrink-0 border border-blue-200 dark:border-blue-800/40">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Файл' : 'Fayl'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleFileUpload(e, false)}
                      className="hidden"
                    />
                  </label>
                </div>
                {manualPhoto && (
                  <div className="mt-2 w-20 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                    <img src={manualPhoto} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>
            </>
          )}

          {/* Action Buttons */}
          <div className="flex gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              {lang === 'ru' ? 'Отмена' : 'Bekor qilish'}
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-md shadow-blue-500/25 flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{lang === 'ru' ? 'Загрузить в редактор' : 'Tahrirlovchiga yuklash'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
