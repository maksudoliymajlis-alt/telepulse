import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DonorChannel, DonorPost, PublishSettings, TargetChannel } from './types';
import { Header } from './components/Header';
import { DonorChannelsList } from './components/DonorChannelsList';
import { FeedStream } from './components/FeedStream';
import { PostEditor } from './components/PostEditor';
import { PublishGuideModal } from './components/PublishGuideModal';
import { SettingsModal } from './components/SettingsModal';
import { ScheduledPostsModal } from './components/ScheduledPostsModal';
import { ImportPostModal } from './components/ImportPostModal';
import { SecurityGate } from './components/SecurityGate';
import { secureFetch, getAuthToken, removeAuthToken } from './utils/api';
import { fetchTelegramChannelPosts } from './utils/telegramParser';
import { getScheduledPosts, initSchedulerRunner } from './utils/scheduledPostsManager';
import { Radio, Newspaper, Layers } from 'lucide-react';
import { Language, translations } from './locales/translations';

const DEFAULT_BOT_TOKEN = '';
const DEFAULT_BOT_USERNAME = 'your_news_bot';

const INITIAL_DONORS: DonorChannel[] = [
  { id: '1', username: 'MILITSIYA_UZB', title: 'Militsiya UZB', isActive: true },
  { id: '2', username: 'TYUZBEK', title: 'Toshkentliklar / TYUZBEK', isActive: true },
  { id: '3', username: 'daryo_live', title: 'Daryo Live', isActive: true },
  { id: '4', username: 'nexta_live', title: 'NEXTA Live', isActive: true },
  { id: '5', username: 'pressauz', title: 'Pressa UZ', isActive: true },
  { id: '6', username: 'TYXUZBEK', title: 'TYX UZBEK', isActive: true },
  { id: '7', username: 'pressuzb', title: 'Press UZB', isActive: true },
  { id: '8', username: 'segmentuz', title: 'Segment UZ', isActive: true },
  { id: '9', username: 'platformauzb', title: 'Platforma UZB', isActive: true },
];

const INITIAL_TARGET_CHANNELS: TargetChannel[] = [
  {
    id: 'analytical',
    name: 'Analytical Desk',
    username: '@analytical_desk',
    badge: 'Tahlil & Biznes',
    stylePrompt:
      'Tushunarli, tahliliy va jiddiy ekspertlik uslubi. Siyosat, iqtisodiyot va biznesda voqeaning tub mohiyatini, sababi va oqibatini oddiy xalqqa va tadbirkorlarga tushuntirib bering. Har bir xabarda o‘ziga xos «fishka» (chuqur ma’no va xulosa) bo‘lsin.',
    signature: '@analytical_desk',
    themeColor: 'blue',
  },
  {
    id: 'breaking',
    name: 'Breaking News',
    username: '@breaking_news',
    badge: 'Tezkor OAV',
    stylePrompt:
      'Sof tezkor yangiliklar OAV uslubi: qisqa, dinamik, asosiy urg‘u (aksent), faktlar va raqamlarga qaratilgan ixcham xabar. Keraksiz tafsilotlarsiz.',
    signature: '@breaking_news',
    themeColor: 'amber',
  },
];

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('desk_ui_lang');
    return (saved as Language) || 'ru';
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('desk_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return 'dark';
  });

  // Authentication State
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => !!getAuthToken());
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);

  useEffect(() => {
    const checkAuth = async () => {
      const token = getAuthToken();
      if (!token) {
        setIsAuthenticated(false);
        setIsCheckingAuth(false);
        return;
      }

      if (token.endsWith('.local-auth')) {
        setIsAuthenticated(true);
        setIsCheckingAuth(false);
        return;
      }

      try {
        const res = await secureFetch('/api/auth/verify');
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = await res.json();
          if (data.ok) {
            setIsAuthenticated(true);
          } else {
            setIsAuthenticated(false);
            removeAuthToken();
          }
        } else {
          // If server is unavailable / returning HTML on static hosting, preserve valid session
          setIsAuthenticated(true);
        }
      } catch {
        // Network blip / offline: keep user logged in if token exists
        setIsAuthenticated(true);
      } finally {
        setIsCheckingAuth(false);
      }
    };

    checkAuth();

    const handleUnauthorized = () => {
      setIsAuthenticated(false);
    };

    window.addEventListener('auth_unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth_unauthorized', handleUnauthorized);
  }, []);

  const handleLogout = () => {
    const confirmed = window.confirm(
      lang === 'ru'
        ? 'Вы уверены, что хотите выйти из защищенной системы?'
        : 'Tizimdan chiqishni xohlaysizmi?'
    );
    if (confirmed) {
      removeAuthToken();
      setIsAuthenticated(false);
    }
  };

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.setAttribute('data-theme', 'light');
    }
    localStorage.setItem('desk_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const [channels, setChannels] = useState<DonorChannel[]>(() => {
    try {
      const saved = localStorage.getItem('desk_donor_channels');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_DONORS;
  });

  const [settings, setSettings] = useState<PublishSettings>(() => {
    const saved = localStorage.getItem('desk_publish_settings');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (!parsed.botToken || !parsed.botToken.trim()) {
          parsed.botToken = DEFAULT_BOT_TOKEN;
          parsed.botUsername = DEFAULT_BOT_USERNAME;
        }
        if (!parsed.targetChannels || parsed.targetChannels.length === 0) {
          parsed.targetChannels = INITIAL_TARGET_CHANNELS;
        } else {
          parsed.targetChannels = parsed.targetChannels.map((tc: TargetChannel) => ({
            ...tc,
            signature: (tc.signature || tc.username || '').replace(/^[👉\s\-_•:]+/, '').trim(),
          }));
        }
        return parsed;
      } catch (e) {
        console.error(e);
      }
    }
    return {
      botToken: DEFAULT_BOT_TOKEN,
      botUsername: DEFAULT_BOT_USERNAME,
      uiLanguage: 'ru',
      targetChannels: INITIAL_TARGET_CHANNELS,
      autoAttachPhoto: true,
    };
  });

  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);

  // Initialize posts from local cache so feed loads instantly without blank screen
  const [posts, setPosts] = useState<DonorPost[]>(() => {
    try {
      const saved = localStorage.getItem('desk_cached_posts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });

  const [selectedPost, setSelectedPost] = useState<DonorPost | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isScheduledOpen, setIsScheduledOpen] = useState<boolean>(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [scheduledCount, setScheduledCount] = useState<number>(0);
  const [mobileTab, setMobileTab] = useState<'channels' | 'feed' | 'editor'>('feed');

  // Load scheduled posts count on startup and start background ticker
  useEffect(() => {
    if (!isAuthenticated) return;

    const updateCount = () => {
      const allScheduled = getScheduledPosts();
      const pending = allScheduled.filter((p) => p.status === 'pending').length;
      setScheduledCount(pending);
    };

    updateCount();
    initSchedulerRunner(settings.botToken, () => {
      updateCount();
    });

    window.addEventListener('scheduled_posts_updated', updateCount);

    // Also sync from server if server is available
    secureFetch('/api/scheduled-posts')
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (data && data.success && Array.isArray(data.posts)) {
          const pending = data.posts.filter((p: any) => p.status === 'pending').length;
          setScheduledCount(pending);
        }
      })
      .catch(() => {});

    return () => window.removeEventListener('scheduled_posts_updated', updateCount);
  }, [isAuthenticated, settings.botToken]);

  // Auto-refresh timer state (gentle 30s default to prevent Telegram IP throttling)
  const [isAutoRefresh, setIsAutoRefresh] = useState<boolean>(() => {
    const saved = localStorage.getItem('desk_auto_refresh');
    return saved !== null ? saved === 'true' : true;
  });
  const [intervalSeconds, setIntervalSeconds] = useState<number>(30);
  const [countdown, setCountdown] = useState<number>(30);

  // Sync tab title
  useEffect(() => {
    document.title = 'TelePulse';
  }, []);

  const activeChannels = useMemo(() => channels.filter((c) => c.isActive), [channels]);

  // Instant zero-lag channel filtering from memory
  const displayedPosts = useMemo(() => {
    if (!selectedChannelId) return posts;
    const cleanId = selectedChannelId.toLowerCase().replace(/^@/, '');
    const chanObj = channels.find(
      (c) => c.id.toLowerCase() === cleanId || c.username.toLowerCase() === cleanId
    );
    const targetUsername = (chanObj ? chanObj.username : cleanId).toLowerCase();
    return posts.filter((p) => p.channel.toLowerCase() === targetUsername);
  }, [posts, selectedChannelId, channels]);

  // Sync state to LocalStorage
  useEffect(() => {
    localStorage.setItem('desk_ui_lang', lang);
  }, [lang]);

  const isInitialServerSyncDone = useRef(false);

  // Sync with server on login / startup so donors & settings persist across all browsers & devices
  useEffect(() => {
    if (!isAuthenticated) return;

    let isMounted = true;
    secureFetch('/api/user-config')
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        if (data.ok && data.config) {
          // 1. Smart merge donors: NEVER wipe user-added channels from localStorage
          setChannels((prevLocal) => {
            const map = new Map<string, DonorChannel>();
            // Add server donors
            if (Array.isArray(data.config.donors)) {
              for (const ch of data.config.donors) {
                if (ch && ch.username) {
                  map.set(ch.username.toLowerCase(), ch);
                }
              }
            }
            // Preserve all user-added donors from local storage
            for (const ch of prevLocal) {
              if (ch && ch.username) {
                const existing = map.get(ch.username.toLowerCase());
                map.set(ch.username.toLowerCase(), {
                  ...(existing || {}),
                  ...ch,
                });
              }
            }
            const merged = Array.from(map.values());

            // If local storage has custom channels the server didn't have, push merged list to server immediately
            if (merged.length > (data.config.donors?.length || 0)) {
              secureFetch('/api/user-config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ donors: merged }),
              }).catch(() => {});
            }

            return merged;
          });

          // 2. Smart merge settings: preserve custom target channels and prompts
          if (data.config.settings && typeof data.config.settings === 'object') {
            setSettings((prevLocal) => {
              const serverTargets = Array.isArray(data.config.settings.targetChannels)
                ? data.config.settings.targetChannels
                : [];
              const targetMap = new Map<string, TargetChannel>();
              for (const t of serverTargets) {
                if (t && t.id) targetMap.set(t.id, t);
              }
              for (const t of prevLocal.targetChannels || []) {
                if (t && t.id) {
                  targetMap.set(t.id, {
                    ...(targetMap.get(t.id) || {}),
                    ...t,
                  });
                }
              }
              return {
                ...prevLocal,
                ...data.config.settings,
                targetChannels: Array.from(targetMap.values()),
              };
            });
          }
        } else {
          // If server config was empty, push local channels and settings to server
          secureFetch('/api/user-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ donors: channels, settings }),
          }).catch(() => {});
        }
        isInitialServerSyncDone.current = true;
      })
      .catch((err) => {
        console.warn('Failed to load server user-config:', err);
        isInitialServerSyncDone.current = true;
      });

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated]);

  // Persist changes to server whenever channels or settings change
  const serverSaveTimeoutRef = useRef<any>(null);
  useEffect(() => {
    localStorage.setItem('desk_donor_channels', JSON.stringify(channels));

    if (!isAuthenticated || !isInitialServerSyncDone.current) return;

    if (serverSaveTimeoutRef.current) {
      clearTimeout(serverSaveTimeoutRef.current);
    }

    serverSaveTimeoutRef.current = setTimeout(() => {
      secureFetch('/api/user-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ donors: channels }),
      }).catch((e) => console.warn('Failed to sync donors to server:', e));
    }, 600);

    return () => {
      if (serverSaveTimeoutRef.current) clearTimeout(serverSaveTimeoutRef.current);
    };
  }, [channels, isAuthenticated]);

  useEffect(() => {
    localStorage.setItem('desk_publish_settings', JSON.stringify(settings));

    if (!isAuthenticated || !isInitialServerSyncDone.current) return;

    secureFetch('/api/user-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings }),
    }).catch((e) => console.warn('Failed to sync settings to server:', e));
  }, [settings, isAuthenticated]);

  useEffect(() => {
    localStorage.setItem('desk_auto_refresh', String(isAutoRefresh));
  }, [isAutoRefresh]);

  // Helper to normalize raw posts
  const mapPost = (p: any): DonorPost => ({
    id: p.id,
    channel: p.channel,
    postUrl: p.postUrl,
    text: p.text || '',
    rawHtml: p.rawHtml || '',
    date: p.date || '',
    views: p.views || '',
    photos: p.photos || [],
    hasVideo: p.hasVideo || false,
    videoUrl: p.videoUrl || undefined,
  });

  // Fetch posts from a single channel using resilient multi-tier parser
  const fetchChannelPosts = async (channelUsername: string): Promise<DonorPost[]> => {
    try {
      return await fetchTelegramChannelPosts(channelUsername);
    } catch (e) {
      console.error(`Failed to fetch ${channelUsername}:`, e);
      return [];
    }
  };

  // Handle manual post import from URL or text
  const handleImportPost = (newPost: DonorPost) => {
    setPosts((prev) => {
      const merged = [newPost, ...prev.filter((p) => p.id !== newPost.id)];
      try {
        localStorage.setItem('desk_cached_posts', JSON.stringify(merged.slice(0, 80)));
      } catch {}
      return merged;
    });
    setSelectedPost(newPost);
    setMobileTab('editor');
  };

  // Main aggregator function
  const refreshFeed = useCallback(
    async (silent: boolean = false) => {
      if (!isAuthenticated) return;
      if (!silent) setIsLoading(true);

      if (activeChannels.length === 0) {
        setPosts([]);
        if (!silent) setIsLoading(false);
        return;
      }

      try {
        let allFetchedPosts: DonorPost[] = [];

        // Parallel fetch across all active channels using resilient parser
        const results = await Promise.allSettled(
          activeChannels.map((ch) => fetchTelegramChannelPosts(ch.username))
        );

        results.forEach((r) => {
          if (r.status === 'fulfilled' && Array.isArray(r.value)) {
            allFetchedPosts = allFetchedPosts.concat(r.value);
          }
        });

        // Deduplicate posts by unique id
        const seenIds = new Set<string>();
        allFetchedPosts = allFetchedPosts.filter((p) => {
          if (!p || !p.id || seenIds.has(p.id)) return false;
          seenIds.add(p.id);
          return true;
        });

        // Sort posts descending by date
        allFetchedPosts.sort((a, b) => {
          if (a.date && b.date) {
            return new Date(b.date).getTime() - new Date(a.date).getTime();
          }
          return 0;
        });

        // Retain previous posts if a network blip occurred
        if (allFetchedPosts.length > 0) {
          setPosts(allFetchedPosts);
          try {
            localStorage.setItem('desk_cached_posts', JSON.stringify(allFetchedPosts.slice(0, 80)));
          } catch (e) {
            console.error('Failed to cache posts to localStorage:', e);
          }
          setSelectedPost((current) => {
            if (!current || !allFetchedPosts.some((p) => p.id === current.id)) {
              return allFetchedPosts[0] || null;
            }
            return current;
          });
        }
      } catch (err) {
        console.error('Error refreshing feed:', err);
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [activeChannels, isAuthenticated]
  );

  // Keep ref of refreshFeed for stable interval timer without jitter
  const refreshFeedRef = useRef(refreshFeed);
  refreshFeedRef.current = refreshFeed;

  // Initial load when authenticated
  useEffect(() => {
    if (isAuthenticated) {
      refreshFeed(posts.length > 0);
    }
  }, [isAuthenticated]);

  // When a specific channel is selected and has 0 posts in memory, fetch it in background
  useEffect(() => {
    if (!isAuthenticated || !selectedChannelId) return;
    const cleanId = selectedChannelId.toLowerCase().replace(/^@/, '');
    const chanObj = channels.find(
      (c) => c.id.toLowerCase() === cleanId || c.username.toLowerCase() === cleanId
    );
    const targetUsername = chanObj ? chanObj.username : cleanId;
    const hasPosts = posts.some((p) => p.channel.toLowerCase() === targetUsername.toLowerCase());
    if (!hasPosts) {
      fetchChannelPosts(targetUsername).then((newPosts) => {
        if (newPosts.length > 0) {
          setPosts((prev) => {
            const merged = [...newPosts, ...prev.filter((p) => p.channel.toLowerCase() !== targetUsername.toLowerCase())];
            return merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          });
        }
      });
    }
  }, [selectedChannelId, isAuthenticated]);

  // Auto-refresh countdown loop
  useEffect(() => {
    if (!isAutoRefresh || !isAuthenticated) return;

    setCountdown(intervalSeconds);
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          refreshFeedRef.current(true);
          return intervalSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isAutoRefresh, intervalSeconds, isAuthenticated]);

  const handleAddChannel = (username: string) => {
    const newChan: DonorChannel = {
      id: Date.now().toString(),
      username,
      title: username,
      isActive: true,
    };
    setChannels((prev) => [...prev, newChan]);
    setSelectedChannelId(newChan.id);

    // Fetch posts immediately so new channel shows content without waiting
    fetchChannelPosts(username).then((newPosts) => {
      if (newPosts.length > 0) {
        setPosts((prev) => {
          const merged = [...newPosts, ...prev.filter((p) => p.channel.toLowerCase() !== username.toLowerCase())];
          return merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        });
        setSelectedPost(newPosts[0]);
      }
    });
  };

  const handleRemoveChannel = (id: string) => {
    setChannels((prev) => prev.filter((c) => c.id !== id));
    if (selectedChannelId === id) {
      setSelectedChannelId(null);
    }
  };

  const handleResetChannels = () => {
    setChannels(INITIAL_DONORS);
    setSelectedChannelId(null);
    localStorage.removeItem('desk_donor_channels');
  };

  const handleSaveSettings = (newSettings: PublishSettings) => {
    setSettings(newSettings);
  };

  const handleAddTargetChannel = (target: TargetChannel) => {
    setSettings((prev) => ({
      ...prev,
      targetChannels: [...(prev.targetChannels || []), target],
    }));
  };

  const handleRemoveTargetChannel = (targetId: string) => {
    setSettings((prev) => ({
      ...prev,
      targetChannels: (prev.targetChannels || []).filter((c) => c.id !== targetId),
    }));
  };

  const activeChannelFilterName = selectedChannelId
    ? channels.find(
        (c) =>
          c.username.toLowerCase() === selectedChannelId.toLowerCase() ||
          c.id.toLowerCase() === selectedChannelId.toLowerCase()
      )?.title || selectedChannelId
    : null;

  // Show loading gate check
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-xs font-mono">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin"></div>
          <span>Verifying security credentials...</span>
        </div>
      </div>
    );
  }

  // If unauthenticated, show Security Gate Login with Captcha
  if (!isAuthenticated) {
    return <SecurityGate onAuthenticated={() => setIsAuthenticated(true)} lang={lang} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] flex flex-col font-sans text-slate-800 dark:text-slate-100 transition-colors duration-200">
      {/* Top Header */}
      <Header
        lang={lang}
        onToggleLang={() => setLang(lang === 'ru' ? 'uz' : 'ru')}
        onRefreshAll={() => {
          setCountdown(intervalSeconds);
          refreshFeed(false);
        }}
        isRefreshing={isLoading}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenGuide={() => setIsGuideOpen(true)}
        onOpenScheduled={() => setIsScheduledOpen(true)}
        scheduledCount={scheduledCount}
        activeDonorCount={activeChannels.length}
        botUsername={settings.botUsername}
        hasBotToken={!!settings.botToken}
        isAutoRefresh={isAutoRefresh}
        onToggleAutoRefresh={() => setIsAutoRefresh(!isAutoRefresh)}
        countdown={countdown}
        intervalSeconds={intervalSeconds}
        onChangeInterval={(sec) => {
          setIntervalSeconds(sec);
          setCountdown(sec);
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
      />

      {/* Mobile Tab Switcher */}
      <div className="lg:hidden flex bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-1.5 gap-1 shadow-2xs">
        <button
          onClick={() => setMobileTab('channels')}
          className={`flex-1 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition ${
            mobileTab === 'channels'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>{lang === 'ru' ? 'Доноры' : 'Manbalar'} ({channels.length})</span>
        </button>
        <button
          onClick={() => setMobileTab('feed')}
          className={`flex-1 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition ${
            mobileTab === 'feed'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Newspaper className="w-3.5 h-3.5" />
          <span>{lang === 'ru' ? 'Лента' : 'Lenta'} ({posts.length})</span>
        </button>
        <button
          onClick={() => setMobileTab('editor')}
          className={`flex-1 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition ${
            mobileTab === 'editor'
              ? 'bg-blue-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{lang === 'ru' ? 'Редактор' : 'Muharrir'}</span>
        </button>
      </div>

      {/* Main 3-Column Desk Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-2 sm:p-4 lg:p-6 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 overflow-y-auto lg:overflow-hidden min-h-0 min-w-0 max-w-full">
        {/* Column 1: Donors List */}
        <section
          className={`lg:col-span-3 min-h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-5.5rem)] flex flex-col min-h-0 min-w-0 w-full max-w-full ${
            mobileTab === 'channels' ? 'block' : 'hidden lg:block'
          }`}
        >
          <DonorChannelsList
            channels={channels}
            selectedChannelId={selectedChannelId}
            onSelectChannel={(id) => {
              setSelectedChannelId(id);
              setMobileTab('feed');
            }}
            onAddChannel={handleAddChannel}
            onRemoveChannel={handleRemoveChannel}
            onResetChannels={handleResetChannels}
            isLoading={isLoading}
            lang={lang}
          />
        </section>

        {/* Column 2: Live Donor Posts Feed */}
        <section
          className={`lg:col-span-4 min-h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-5.5rem)] flex flex-col min-h-0 min-w-0 w-full max-w-full ${
            mobileTab === 'feed' ? 'block' : 'hidden lg:block'
          }`}
        >
          <FeedStream
            posts={displayedPosts}
            isLoading={isLoading}
            selectedPostId={selectedPost?.id || null}
            onSelectPost={(post) => {
              setSelectedPost(post);
              setMobileTab('editor');
            }}
            channelFilter={activeChannelFilterName}
            lang={lang}
            onRefresh={() => refreshFeed(false)}
            onOpenImport={() => setIsImportModalOpen(true)}
          />
        </section>

        {/* Column 3: Rewriter & Publisher Desk */}
        <section
          className={`lg:col-span-5 min-h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-5.5rem)] flex flex-col min-h-0 min-w-0 w-full max-w-full ${
            mobileTab === 'editor' ? 'block' : 'hidden lg:block'
          }`}
        >
          <PostEditor
            currentPost={selectedPost}
            settings={settings}
            onOpenGuide={() => setIsGuideOpen(true)}
            onOpenSettings={() => setIsSettingsOpen(true)}
            lang={lang}
            onAddTargetChannel={handleAddTargetChannel}
            onRemoveTargetChannel={handleRemoveTargetChannel}
            onOpenScheduled={() => setIsScheduledOpen(true)}
            onScheduleCreated={() => setScheduledCount((c) => c + 1)}
          />
        </section>
      </main>

      {/* Modals */}
      <PublishGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        lang={lang}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSaveSettings={handleSaveSettings}
        channels={channels}
        onUpdateChannels={(chans) => setChannels(chans)}
        lang={lang}
        onSetLang={setLang}
      />

      <ScheduledPostsModal
        isOpen={isScheduledOpen}
        onClose={() => setIsScheduledOpen(false)}
        lang={lang}
        onCountChange={(count) => setScheduledCount(count)}
      />

      <ImportPostModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleImportPost}
        channels={channels}
        lang={lang}
      />
    </div>
  );
}
