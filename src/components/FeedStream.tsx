import React, { useState } from 'react';
import { DonorPost } from '../types';
import { detectLanguage } from '../utils/transliterate';
import { Eye, Clock, ExternalLink, Search, Newspaper, ArrowRight, Video, RefreshCw, Plus } from 'lucide-react';
import { translations, Language } from '../locales/translations';
import { getProxiedImageUrl } from '../utils/mediaUrl';

interface FeedStreamProps {
  posts: DonorPost[];
  isLoading: boolean;
  selectedPostId: string | null;
  onSelectPost: (post: DonorPost) => void;
  channelFilter: string | null;
  lang: Language;
  onRefresh?: () => void;
  onOpenImport?: () => void;
}

export const FeedStream: React.FC<FeedStreamProps> = ({
  posts,
  isLoading,
  selectedPostId,
  onSelectPost,
  channelFilter,
  lang,
  onRefresh,
  onOpenImport,
}) => {
  const t = translations[lang];
  const [searchQuery, setSearchQuery] = useState('');

  const filteredPosts = posts.filter((p) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return p.text.toLowerCase().includes(q) || p.channel.toLowerCase().includes(q);
  });

  const getLanguageLabel = (text: string) => {
    const detected = detectLanguage(text);
    if (detected === 'ru') return lang === 'ru' ? 'Русский' : 'Ruscha';
    if (detected === 'uz-cyr') return lang === 'ru' ? 'Кириллица' : 'Kirillcha';
    return lang === 'ru' ? 'Латиница' : 'Lotincha';
  };

  const formatPostDate = (dateStr?: string) => {
    if (!dateStr) return lang === 'ru' ? 'Недавно' : 'Hozirgina';
    try {
      const d = new Date(dateStr);
      if (!isNaN(d.getTime())) {
        const now = new Date();
        const isToday = d.toDateString() === now.toDateString();
        const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (isToday) return time;
        const dayMonth = d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'uz-UZ', {
          day: 'numeric',
          month: 'short',
        });
        return `${dayMonth}, ${time}`;
      }
    } catch {
      // fallback
    }
    return lang === 'ru' ? 'Недавно' : 'Hozirgina';
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-4 flex flex-col h-full shadow-xs transition-colors">
      {/* Top Bar with Title & Search */}
      <div className="pb-3 border-b border-slate-200 dark:border-slate-800/80 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              {channelFilter
                ? `@${channelFilter}`
                : lang === 'ru'
                ? 'Лента доноров'
                : 'Barcha manbalar lentasi'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 dark:bg-blue-600/20 dark:hover:bg-blue-600/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-500/30 transition shadow-xs"
                title={lang === 'ru' ? 'Вставить ссылку на пост t.me/... или новость' : 't.me/... havolasi yoki yangilik kiritish'}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Импорт поста' : 'Post kiritish'}</span>
              </button>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              {filteredPosts.length} {t.postsFound}
            </span>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder={t.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/90 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition"
          />
        </div>
      </div>

      {/* Posts List */}
      <div className="mt-3 space-y-2.5 flex-1 overflow-y-auto pr-1">
        {isLoading && posts.length === 0 ? (
          <div className="space-y-3 p-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="animate-pulse bg-slate-100 dark:bg-slate-800/40 rounded-xl p-3 space-y-2 border border-slate-200 dark:border-slate-800/60">
                <div className="h-4 bg-slate-200 dark:bg-slate-700/50 rounded w-1/3"></div>
                <div className="h-3 bg-slate-200 dark:bg-slate-700/30 rounded w-full"></div>
                <div className="h-3 bg-slate-200 dark:bg-slate-700/30 rounded w-4/5"></div>
              </div>
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-slate-400 dark:text-slate-500 text-xs space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/40">
              <Newspaper className="w-6 h-6" />
            </div>
            <p className="max-w-xs">{t.noPosts}</p>
            {onRefresh && (
              <button
                onClick={onRefresh}
                disabled={isLoading}
                className="mt-2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>{lang === 'ru' ? 'Обновить ленту' : 'Yangilash'}</span>
              </button>
            )}
          </div>
        ) : (
          filteredPosts.map((post) => {
            const isSelected = selectedPostId === post.id;
            const langLabel = getLanguageLabel(post.text);

            return (
              <div
                key={post.id}
                onClick={() => onSelectPost(post)}
                className={`group p-3.5 rounded-xl border transition-all duration-150 cursor-pointer ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-slate-900 border-blue-500 shadow-xs ring-1 ring-blue-500/20'
                    : 'bg-white dark:bg-slate-950/40 border-slate-200/90 dark:border-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-900/60 shadow-xs'
                }`}
              >
                {/* Header: Channel info & unboxed clean metadata */}
                <div className="flex items-center justify-between gap-2 mb-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-slate-200 truncate">
                      @{post.channel}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {langLabel}
                    </span>
                    {post.hasVideo && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                          <Video className="w-3 h-3" />
                          <span>Video</span>
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-slate-400 dark:text-slate-500 text-[11px] shrink-0">
                    {post.views && (
                      <span className="flex items-center gap-1">
                        <Eye className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                        <span>{post.views}</span>
                      </span>
                    )}
                    <a
                      href={post.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 p-0.5 rounded transition"
                      title="Telegramda ochish"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Media Preview if attached */}
                {post.photos && post.photos.length > 0 && (
                  <div className="mb-2.5 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                    <img
                      src={getProxiedImageUrl(post.photos[0])}
                      alt="News media"
                      referrerPolicy="no-referrer"
                      className="w-full h-32 object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      loading="lazy"
                      onError={(e) => {
                        if (post.photos && post.photos[0] && e.currentTarget.src !== post.photos[0]) {
                          e.currentTarget.src = post.photos[0];
                        }
                      }}
                    />
                  </div>
                )}

                {/* Text excerpt */}
                <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-3 leading-relaxed">
                  {post.text || (lang === 'ru' ? '(Только медиа-файл)' : '(Faqat media biriktirilgan)')}
                </p>

                {/* Bottom action trigger */}
                <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/50 flex items-center justify-between text-xs">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                    {formatPostDate(post.date)}
                  </span>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPost(post);
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700/60'
                    }`}
                  >
                    <span>{t.selectPostBtn}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
