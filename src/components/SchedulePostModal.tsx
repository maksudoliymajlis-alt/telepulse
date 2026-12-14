import React, { useState, useEffect } from 'react';
import { TargetChannel, ScheduledPost } from '../types';
import { Language, translations } from '../locales/translations';
import { secureFetch } from '../utils/api';
import { addScheduledPost } from '../utils/scheduledPostsManager';
import { Clock, Calendar, X, AlertCircle, CheckCircle2, Video as VideoIcon, Image as ImageIcon } from 'lucide-react';

interface SchedulePostModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetChannel: TargetChannel;
  text: string;
  photoUrl?: string | null;
  videoUrl?: string | null;
  activeMediaType: 'photo' | 'video' | 'none';
  botToken?: string;
  lang: Language;
  onScheduledSuccess: (post: ScheduledPost) => void;
  onOpenQueue: () => void;
}

export const SchedulePostModal: React.FC<SchedulePostModalProps> = ({
  isOpen,
  onClose,
  targetChannel,
  text,
  photoUrl,
  videoUrl,
  activeMediaType,
  botToken,
  lang,
  onScheduledSuccess,
  onOpenQueue,
}) => {
  const t = translations[lang];

  // Helper to get formatted default date & time (default: +30 minutes)
  const getDefaultDateTime = () => {
    const d = new Date(Date.now() + 30 * 60 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return { dateStr, timeStr };
  };

  const [date, setDate] = useState(() => getDefaultDateTime().dateStr);
  const [time, setTime] = useState(() => getDefaultDateTime().timeStr);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successPost, setSuccessPost] = useState<ScheduledPost | null>(null);

  // Reset state when opened
  useEffect(() => {
    if (isOpen) {
      const def = getDefaultDateTime();
      setDate(def.dateStr);
      setTime(def.timeStr);
      setErrorMsg(null);
      setSuccessPost(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // Calculate target Date object
  const getSelectedDateTime = (): Date | null => {
    if (!date || !time) return null;
    const combined = new Date(`${date}T${time}:00`);
    if (isNaN(combined.getTime())) return null;
    return combined;
  };

  const selectedDate = getSelectedDateTime();
  const now = new Date();
  const diffMinutes = selectedDate ? Math.round((selectedDate.getTime() - now.getTime()) / 60000) : null;
  const isTimeValid = diffMinutes !== null && diffMinutes >= 1;

  // Quick Preset Handlers
  const applyPresetMinutes = (minutes: number) => {
    const target = new Date(Date.now() + minutes * 60 * 1000);
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    const hh = String(target.getHours()).padStart(2, '0');
    const min = String(target.getMinutes()).padStart(2, '0');
    setDate(`${yyyy}-${mm}-${dd}`);
    setTime(`${hh}:${min}`);
    setErrorMsg(null);
  };

  const applyTomorrowPreset = (hour: number, minute: number = 0) => {
    const target = new Date();
    target.setDate(target.getDate() + 1);
    target.setHours(hour, minute, 0, 0);
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    const hh = String(hour).padStart(2, '0');
    const min = String(minute).padStart(2, '0');
    setDate(`${yyyy}-${mm}-${dd}`);
    setTime(`${hh}:${min}`);
    setErrorMsg(null);
  };

  const handleScheduleSubmit = async () => {
    if (!selectedDate || !isTimeValid) {
      setErrorMsg(
        lang === 'ru'
          ? 'Пожалуйста, выберите время хотя бы на 1 минуту вперед'
          : 'Iltimos, kamida 1 daqiqa keyingi vaqtni tanlang'
      );
      return;
    }

    if (!text.trim()) {
      setErrorMsg(lang === 'ru' ? 'Текст поста пуст' : 'Post matni bo‘sh');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const payload = {
        channelUsername: targetChannel.username,
        targetChannelId: targetChannel.id,
        targetChannelName: targetChannel.name,
        text: text.trim(),
        photoUrl: activeMediaType === 'photo' ? photoUrl : null,
        videoUrl: activeMediaType === 'video' ? videoUrl : null,
        scheduledAt: selectedDate.toISOString(),
        botToken: botToken || undefined,
      };

      try {
        const res = await secureFetch('/api/schedule-post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && data.post) {
            setSuccessPost(data.post);
            onScheduledSuccess(data.post);
            return;
          }
        }
      } catch {}

      // Fallback: local scheduled posts manager
      const localItem = addScheduledPost({
        targetChannelId: targetChannel.id,
        channelName: targetChannel.name,
        channelUsername: targetChannel.username,
        text: text.trim(),
        photoUrl: activeMediaType === 'photo' ? (photoUrl || undefined) : undefined,
        videoUrl: activeMediaType === 'video' ? (videoUrl || undefined) : undefined,
        scheduledTime: selectedDate.getTime(),
      });

      const schedPost = {
        ...localItem,
        scheduledAt: selectedDate.toISOString(),
      } as any;

      setSuccessPost(schedPost);
      onScheduledSuccess(schedPost);
    } catch (err: any) {
      setErrorMsg(err.message || (lang === 'ru' ? 'Сбой сети' : 'Tarmoq xatosi'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full flex flex-col shadow-2xl overflow-hidden transition-colors">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t.schedulePostModalTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ru'
                  ? `Канал назначения: ${targetChannel.name} (${targetChannel.username})`
                  : `Chiqarish kanali: ${targetChannel.name} (${targetChannel.username})`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Area */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {successPost ? (
            /* Success State */
            <div className="py-6 flex flex-col items-center text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-700 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                {t.scheduledSuccessMsg}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm">
                {lang === 'ru'
                  ? `Пост выйдет в ${targetChannel.username} точно в назначенное время: ${new Date(
                      successPost.scheduledAt
                    ).toLocaleString('ru-RU')}. Вы можете изменить или отменить его в любое время.`
                  : `Post ${targetChannel.username} kanaliga belgilangan vaqtda: ${new Date(
                      successPost.scheduledAt
                    ).toLocaleString('uz-UZ')} da avtomatik chiqariladi.`}
              </p>

              <div className="pt-3 flex flex-wrap gap-2 justify-center w-full">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenQueue();
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-xs transition flex items-center gap-1.5"
                >
                  <Clock className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Посмотреть очередь отправки' : 'Yuborish navbatini ochish'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                >
                  {t.gotItBtn}
                </button>
              </div>
            </div>
          ) : (
            /* Scheduling Form */
            <>
              {/* Media indicator badge */}
              <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {activeMediaType === 'video' ? (
                    <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-300 text-xs font-semibold border border-purple-200 dark:border-purple-800">
                      <VideoIcon className="w-3.5 h-3.5" />
                      <span>{lang === 'ru' ? 'Видеоролик (16:9)' : 'Video (16:9)'}</span>
                    </span>
                  ) : activeMediaType === 'photo' ? (
                    <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 text-xs font-semibold border border-blue-200 dark:border-blue-800">
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>{lang === 'ru' ? 'Фотопост' : 'Rasm'}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {lang === 'ru' ? 'Текстовый пост (без медиа)' : 'Matnli xabar'}
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-500">
                  {text.length} {lang === 'ru' ? 'символов' : 'belgi'}
                </div>
              </div>

              {/* Quick Presets */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t.scheduleQuickPresets}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPresetMinutes(15)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition"
                  >
                    +15 {lang === 'ru' ? 'мин' : 'daq'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMinutes(30)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition"
                  >
                    +30 {lang === 'ru' ? 'мин' : 'daq'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMinutes(60)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition"
                  >
                    +1 {lang === 'ru' ? 'час' : 'soat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMinutes(120)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition"
                  >
                    +2 {lang === 'ru' ? 'часа' : 'soat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMinutes(180)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition"
                  >
                    +3 {lang === 'ru' ? 'часа' : 'soat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTomorrowPreset(9, 0)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-medium border border-blue-200 dark:border-blue-800 transition"
                  >
                    {lang === 'ru' ? 'Завтра в 09:00' : 'Ertaga 09:00 da'}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTomorrowPreset(18, 0)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-medium border border-blue-200 dark:border-blue-800 transition"
                  >
                    {lang === 'ru' ? 'Завтра в 18:00' : 'Ertaga 18:00 da'}
                  </button>
                </div>
              </div>

              {/* Exact Date & Time Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t.scheduleDateLabel}
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      min={todayStr}
                      value={date}
                      onChange={(e) => {
                        setDate(e.target.value);
                        setErrorMsg(null);
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t.scheduleTimeLabel}
                  </label>
                  <div className="relative">
                    <input
                      type="time"
                      value={time}
                      onChange={(e) => {
                        setTime(e.target.value);
                        setErrorMsg(null);
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Dynamic Live Status Summary */}
              {selectedDate && (
                <div
                  className={`p-3 rounded-2xl border text-xs flex items-center gap-2 ${
                    isTimeValid
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <Clock className="w-4 h-4 shrink-0" />
                  <div>
                    {isTimeValid ? (
                      <span>
                        {lang === 'ru'
                          ? `Публикация запланирована на ${selectedDate.toLocaleDateString('ru-RU', {
                              month: 'long',
                              day: 'numeric',
                              weekday: 'short',
                            })} в ${time} (примерно через ${diffMinutes} мин)`
                          : `Chop etish vaqti: ${selectedDate.toLocaleDateString('uz-UZ', {
                              month: 'long',
                              day: 'numeric',
                              weekday: 'short',
                            })} soat ${time} da (taxminan ${diffMinutes} daqiqadan keyin)`}
                      </span>
                    ) : (
                      <span>
                        {lang === 'ru'
                          ? 'Указанное время уже прошло. Выберите время в будущем.'
                          : 'Kiritilgan vaqt o‘tib bo‘lgan. Kelgusi vaqtni tanlang.'}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Error banner */}
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Actions */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  {t.cancel}
                </button>

                <button
                  type="button"
                  onClick={handleScheduleSubmit}
                  disabled={isSubmitting || !isTimeValid}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-500/20 transition flex items-center gap-2 disabled:opacity-50"
                >
                  <Clock className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                  <span>{isSubmitting ? t.scheduling : t.confirmScheduleBtn}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
