import { secureFetch } from './api';
import { publishToTelegram } from './telegramPublisher';

export interface ScheduledPostItem {
  id: string;
  targetChannelId: string;
  channelName: string;
  channelUsername: string;
  text: string;
  photoUrl?: string;
  videoUrl?: string;
  scheduledTime: number; // timestamp ms
  createdAt: number;
  status: 'pending' | 'published' | 'failed' | 'cancelled';
  error?: string;
}

const STORAGE_KEY = 'telepulse_scheduled_posts';

export function getScheduledPosts(): ScheduledPostItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function saveScheduledPosts(posts: ScheduledPostItem[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(posts));
}

export function addScheduledPost(post: Omit<ScheduledPostItem, 'id' | 'createdAt' | 'status'>): ScheduledPostItem {
  const posts = getScheduledPosts();
  const newItem: ScheduledPostItem = {
    ...post,
    id: 'sched_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    createdAt: Date.now(),
    status: 'pending',
  };
  posts.push(newItem);
  saveScheduledPosts(posts);

  // Sync with server if online
  secureFetch('/api/schedule-post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(newItem),
  }).catch(() => {});

  return newItem;
}

export function cancelScheduledPost(id: string): void {
  const posts = getScheduledPosts();
  const updated = posts.map((p) => (p.id === id ? { ...p, status: 'cancelled' as const } : p));
  saveScheduledPosts(updated);

  secureFetch(`/api/scheduled-posts/${id}`, { method: 'DELETE' }).catch(() => {});
}

// Background scheduler runner that checks and fires pending scheduled posts
let tickerInterval: any = null;
export function initSchedulerRunner(botToken: string, onPostFired?: (post: ScheduledPostItem) => void): void {
  if (tickerInterval) clearInterval(tickerInterval);

  tickerInterval = setInterval(async () => {
    const posts = getScheduledPosts();
    const now = Date.now();
    let hasChanges = false;

    for (const post of posts) {
      if (post.status === 'pending' && post.scheduledTime <= now) {
        hasChanges = true;
        try {
          const res = await publishToTelegram({
            botToken,
            channelUsername: post.channelUsername,
            text: post.text,
            photoUrl: post.photoUrl,
            videoUrl: post.videoUrl,
          });

          if (res.success) {
            post.status = 'published';
            if (onPostFired) onPostFired(post);
          } else {
            post.status = 'failed';
            post.error = res.error;
          }
        } catch (e: any) {
          post.status = 'failed';
          post.error = e.message;
        }
      }
    }

    if (hasChanges) {
      saveScheduledPosts(posts);
      window.dispatchEvent(new CustomEvent('scheduled_posts_updated'));
    }
  }, 10000);
}
