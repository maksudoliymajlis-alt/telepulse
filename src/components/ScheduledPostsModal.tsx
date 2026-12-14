import React, { useState, useEffect, useCallback } from 'react';
import { ScheduledPost } from '../types';
import {
  X,
  Clock,
  Send,
  Trash2,
  Calendar,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Video as VideoIcon,
  Image as ImageIcon,
  ChevronRight,
  Edit3,
} from 'lucide-react';
import { translations, Language } from '../locales/translations';
import { secureFetch } from '../utils/api';
import { getScheduledPosts, cancelScheduledPost } from '../utils/scheduledPostsManager';

interface ScheduledPostsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onCountChange?: (count: number) => void;
}

export const ScheduledPostsModal: React.FC<ScheduledPostsModalProps> = ({
  isOpen,
  onClose,
  lang,
  onCountChange,
}) => {
  const t = translations[lang];

  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'queue' | 'history'>('queue');
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actingPostId, setActingPostId] = useState<string | null>(null);

  // Reschedule inline state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadPosts = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await secureFetch('/api/scheduled-posts');
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (data.success && Array.isArray(data.posts)) {
          setPosts(data.posts);
          const pendingCount = data.posts.filter((p: ScheduledPost) => p.status === 'pending').length;
          if (onCountChange) onCountChange(pendingCount);
          setIsLoading(false);
          return;
        }
      }
    } catch (e: any) {
      console.warn('Failed to load scheduled posts from server, using local:', e);
    }

    // Fallback: load from local manager
    const local = getScheduledPosts().map((p) => ({
      ...p,
      scheduledAt: new Date(p.scheduledTime).toISOString(),
    })) as any;
    setPosts(local);
    const pendingCount = local.filter((p: any) => p.status === 'pending').length;
    if (onCountChange) onCountChange(pendingCount);
    setIsLoading(false);
  }, [onCountChange]);

  useEffect(() => {
    if (isOpen) {
      loadPosts();
      // Auto refresh every 10 seconds while modal is open
      const interval = setInterval(loadPosts, 10000);
      return () => clearInterval(interval);
    }
  }, [isOpen, loadPosts]);

  if (!isOpen) return null;

  const queuePosts = posts.filter((p) => p.status === 'pending' || p.status === 'processing');
  const historyPosts = posts.filter((p) => p.status !== 'pending' && p.status !== 'processing');

  const formatScheduledTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      const now = new Date();
      const diffMs = date.getTime() - now.getTime();
      const diffMin = Math.round(diffMs / 60000);

      const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const dateStr = date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'uz-UZ', {
        month: 'short',
        day: 'numeric',
      });

      if (diffMs > 0) {
        if (diffMin < 60) {
          return `${lang === 'ru' ? 'Через' : ''} ${diffMin} ${lang === 'ru' ? 'мин' : 'daqiqadan keyin'} (${timeStr})`;
        } else if (diffMin < 24 * 60 && date.getDate() === now.getDate()) {
          const hours = Math.floor(diffMin / 60);
          const mins = diffMin % 60;
          return `${lang === 'ru' ? 'Сегодня' : 'Bugun'} в ${timeStr} (${lang === 'ru' ? 'через' : ''} ${hours}ч ${mins}м)`;
        }
      }
      return `${dateStr}, ${timeStr}`;
    } catch {
      return isoString;
    }
  };

  const handlePublishNow = async (id: string) => {
    setActingPostId(id);
    setActionMessage(null);
    try {
      const res = await secureFetch(`/api/scheduled-posts/${id}/publish-now`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setActionMessage({
          type: 'success',
          text: lang === 'ru' ? 'Пост успешно опубликован в Telegram!' : 'Post muvaffaqiyatli chop etildi!',
        });
        loadPosts();
      } else {
        setActionMessage({
          type: 'error',
          text: data.error || (lang === 'ru' ? 'Ошибка отправки' : 'Yuborishda xatolik'),
        });
      }
    } catch (err: any) {
      setActionMessage({
        type: 'error',
        text: err.message || (lang === 'ru' ? 'Сбой сети' : 'Tarmoq xatosi'),
      });
    } finally {
      setActingPostId(null);
      setTimeout(() => setActionMessage(null), 5000);
    }
  };

  const handleDelete = async (id: string) => {
    setActingPostId(id);
    setConfirmDeleteId(null);
    try {
      cancelScheduledPost(id);
      setPosts((prev) => prev.filter((p) => p.id !== id));
      const newQueue = queuePosts.filter((p) => p.id !== id);
      if (onCountChange) onCountChange(newQueue.length);
      setActionMessage({
        type: 'success',
        text: lang === 'ru' ? 'Пост удален из расписания' : 'Post rejasidan o‘chirildi',
      });
    } catch (e: any) {
      setActionMessage({
        type: 'error',
        text: e.message || 'Xatolik / Ошибка',
      });
    } finally {
      setActingPostId(null);
      setTimeout(() => setActionMessage(null), 3000);
    }
  };

  const startEditSchedule = (post: ScheduledPost) => {
    const d = new Date(post.scheduledAt);
    const dateStr = d.toISOString().slice(0, 10);
    const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    setEditDate(dateStr);
    setEditTime(timeStr);
    setEditingPostId(post.id);
  };

  const submitReschedule = async (id: string) => {
    if (!editDate || !editTime) return;
    const combined = new Date(`${editDate}T${editTime}:00`);
    if (isNaN(combined.getTime())) return;

    setActingPostId(id);
    try {
      const res = await secureFetch(`/api/scheduled-posts/${id}/reschedule`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledAt: combined.toISOString() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setEditingPostId(null);
        setActionMessage({
          type: 'success',
          text: lang === 'ru' ? 'Время публикации успешно изменено!' : 'Chop etish vaqti muvaffaqiyatli yangilandi!',
        });
        loadPosts();
      } else {
        setActionMessage({
          type: 'error',
          text: data.error || 'Ошибка',
        });
      }
    } catch (e: any) {
      setActionMessage({ type: 'error', text: e.message });
    } finally {
      setActingPostId(null);
      setTimeout(() => setActionMessage(null), 4000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden transition-colors">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t.scheduledPostsTitle}
                </h3>
                {queuePosts.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-bold">
                    {queuePosts.length}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ru'
                  ? 'Автоматическая публикация постов в Telegram по заданному времени'
                  : 'Belgilangan vaqt bo‘yicha Telegramga avtomatik chop etish'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={loadPosts}
              disabled={isLoading}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title={t.refresh}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Status Notification */}
        {actionMessage && (
          <div
            className={`mx-4 mt-3 p-3 rounded-xl border text-xs flex items-center gap-2 ${
              actionMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
            }`}
          >
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="flex-1 font-medium">{actionMessage.text}</span>
            <button onClick={() => setActionMessage(null)}>
              <X className="w-3.5 h-3.5 opacity-60 hover:opacity-100" />
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="px-4 pt-3 flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveTab('queue')}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition ${
              activeTab === 'queue'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{t.scheduleQueueTab}</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px]">
              {queuePosts.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`pb-2.5 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition ${
              activeTab === 'history'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{t.scheduleHistoryTab}</span>
            <span className="px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px]">
              {historyPosts.length}
            </span>
          </button>
        </div>

        {/* Posts Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
          {activeTab === 'queue' ? (
            queuePosts.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                  <Clock className="w-6 h-6" />
                </div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t.emptyQueueMsg}
                </div>
                <div className="text-[11px] text-slate-500 max-w-sm">
                  {lang === 'ru'
                    ? 'Чтобы запланировать публикацию, в редакторе нажмите кнопку «Запланировать» рядом с кнопкой отправки.'
                    : 'Postni rejalashtirish uchun muharrirda «Rejalashtirish» tugmasini bosing.'}
                </div>
              </div>
            ) : (
              queuePosts.map((post) => (
                <div
                  key={post.id}
                  className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 hover:border-blue-400 dark:hover:border-blue-700/60 transition space-y-2.5"
                >
                  {/* Top Bar: Channel Badge + Scheduled Time */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 font-bold text-[11px] border border-blue-200 dark:border-blue-800/60">
                        {post.targetChannelName || post.channelUsername}
                      </span>
                      {post.status === 'processing' && (
                        <span className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 animate-pulse font-medium">
                          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                          <span>{t.statusProcessing}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-blue-500" />
                      <span>{formatScheduledTime(post.scheduledAt)}</span>
                    </div>
                  </div>

                  {/* Reschedule Inline Form */}
                  {editingPostId === post.id ? (
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {t.rescheduleBtn}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        />
                        <input
                          type="time"
                          value={editTime}
                          onChange={(e) => setEditTime(e.target.value)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingPostId(null)}
                          className="px-2.5 py-1 rounded-md text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                        >
                          {t.cancel}
                        </button>
                        <button
                          type="button"
                          onClick={() => submitReschedule(post.id)}
                          className="px-3 py-1 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-500"
                        >
                          {t.save}
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Post Text Preview */
                    <div className="text-xs text-slate-800 dark:text-slate-200 line-clamp-3 bg-white dark:bg-slate-900/90 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 font-normal whitespace-pre-line">
                      {post.text}
                    </div>
                  )}

                  {/* Media Indicator + Action Buttons */}
                  <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      {post.videoUrl && (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-300 text-[10px] font-medium border border-purple-200 dark:border-purple-800/40">
                          <VideoIcon className="w-3 h-3" />
                          <span>Видео (16:9)</span>
                        </span>
                      )}
                      {post.photoUrl && !post.videoUrl && (
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-300 text-[10px] font-medium border border-blue-200 dark:border-blue-800/40">
                          <ImageIcon className="w-3 h-3" />
                          <span>Фото</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditSchedule(post)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 transition"
                        title={t.rescheduleBtn}
                      >
                        <Edit3 className="w-3 h-3 text-slate-500" />
                        <span className="hidden sm:inline">{t.rescheduleBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePublishNow(post.id)}
                        disabled={actingPostId === post.id}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50"
                        title={t.publishNowBtn}
                      >
                        <Send className="w-3 h-3" />
                        <span>{actingPostId === post.id ? t.publishing : t.publishNowBtn}</span>
                      </button>

                      {confirmDeleteId === post.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(post.id)}
                            disabled={actingPostId === post.id}
                            className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-xs transition"
                          >
                            {lang === 'ru' ? 'Удалить?' : 'O‘chirilsinmi?'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-1 text-slate-500 hover:text-slate-800 text-[11px]"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(post.id)}
                          disabled={actingPostId === post.id}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition"
                          title={t.delete}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )
          ) : (
            /* History Tab */
            historyPosts.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                  <Calendar className="w-6 h-6" />
                </div>
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t.emptyHistoryMsg}
                </div>
              </div>
            ) : (
              historyPosts.map((post) => (
                <div
                  key={post.id}
                  className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-2"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        {post.targetChannelName || post.channelUsername}
                      </span>
                      {post.status === 'published' && (
                        <span className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{t.statusPublished}</span>
                        </span>
                      )}
                      {post.status === 'failed' && (
                        <span className="flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 font-semibold bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-full border border-rose-300 dark:border-rose-800">
                          <AlertCircle className="w-3 h-3" />
                          <span>{t.statusFailed}</span>
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-500">
                      {post.publishedAt
                        ? new Date(post.publishedAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : new Date(post.scheduledAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                    {post.text}
                  </div>

                  {post.errorReason && (
                    <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px]">
                      {post.errorReason}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    {post.postUrl ? (
                      <a
                        href={post.postUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                      >
                        <span>{lang === 'ru' ? 'Посмотреть в Telegram' : 'Telegramda ko‘rish'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span></span>
                    )}

                    <div className="flex gap-2">
                      {post.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => handlePublishNow(post.id)}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-500 transition"
                        >
                          {lang === 'ru' ? 'Повторить' : 'Qayta urinish'}
                        </button>
                      )}
                      {confirmDeleteId === post.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(post.id)}
                            className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold transition"
                          >
                            {lang === 'ru' ? 'Удалить?' : 'O‘chirilsinmi?'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1 text-slate-500 hover:text-slate-800 text-[10px]"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(post.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 transition"
                          title={t.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )
          )}
        </div>
      </div>
    </div>
  );
};
