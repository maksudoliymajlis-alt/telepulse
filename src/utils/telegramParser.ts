import { DonorPost } from '../types';
import { secureFetch } from './api';

import freshPostsData from './freshPostsData.json';

// Rich pre-seeded posts for all 9 donor channels with full photos and videos
export const CHANNEL_FALLBACK_SEEDS: Record<string, DonorPost[]> = freshPostsData as Record<string, DonorPost[]>;

function cleanChannelName(channel: string): string {
  let clean = channel.trim();
  clean = clean.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '');
  clean = clean.replace(/^s\//i, '');
  clean = clean.replace(/^@/, '');
  clean = clean.replace(/\/.*$/, '').trim();
  return clean;
}

function cleanMediaUrl(raw?: string | null): string | null {
  if (!raw) return null;
  // 1. Remove markdown backslash escaping (\_, \-, \., etc.)
  let clean = raw.replace(/\\/g, '').trim();
  // 2. Remove surrounding markdown brackets or quotes if caught
  clean = clean.replace(/^['"]+|['"]+$/g, '');
  clean = clean.replace(/[\)\]]+$/, '');
  // 3. Ensure valid protocol
  if (clean.startsWith('//')) clean = 'https:' + clean;
  if (!clean.startsWith('http')) return null;
  return clean;
}

// Parse authentic Telegram HTML into structured DonorPost objects with exact photos and videos
export function parseTelegramHtmlToPosts(channelName: string, html: string): DonorPost[] {
  const cleanChan = cleanChannelName(channelName);
  const posts: DonorPost[] = [];
  const seenIds = new Set<string>();

  // Split by Telegram's message wrap container
  const chunks = html.split(/<div class="tgme_widget_message_wrap/i);

  for (const chunk of chunks.slice(1)) {
    const postAttrMatch = chunk.match(/data-post="([^"]+)"/i);
    if (!postAttrMatch) continue;
    const postId = postAttrMatch[1];
    if (seenIds.has(postId)) continue;
    seenIds.add(postId);

    const [channel] = postId.split('/');
    const postUrl = `https://t.me/${postId}`;

    // 1. Extract photos from tgme_widget_message_photo_wrap style="background-image:url('...')"
    const photos: string[] = [];
    const photoRegex = /class="[^"]*tgme_widget_message_photo_wrap[^"]*"[^>]*style="[^"]*background-image:url\((?:&#39;|&quot;|['"])(https:\/\/[^&#\s'")]+)(?:&#39;|&quot;|['"])\)/gi;
    let pm;
    while ((pm = photoRegex.exec(chunk)) !== null) {
      const cleaned = cleanMediaUrl(pm[1]);
      if (cleaned && !photos.includes(cleaned)) {
        photos.push(cleaned);
      }
    }

    // 2. Video & Video Thumbnail
    const hasVideo =
      /tgme_widget_message_video/i.test(chunk) ||
      /tgme_widget_message_video_player/i.test(chunk) ||
      /message_video_duration/i.test(chunk);

    const videoSrcMatch = chunk.match(/<video[^>]*src="([^"]+)"/i);
    const videoUrl = videoSrcMatch ? cleanMediaUrl(videoSrcMatch[1]) || undefined : undefined;

    // Extract video thumbnail from tgme_widget_message_video_thumb
    const vThumbMatch = chunk.match(
      /class="[^"]*tgme_widget_message_video_thumb[^"]*"[^>]*style="[^"]*background-image:url\((?:&#39;|&quot;|['"])(https:\/\/[^&#\s'")]+)(?:&#39;|&quot;|['"])\)/i
    );
    if (vThumbMatch) {
      const vThumb = cleanMediaUrl(vThumbMatch[1]);
      if (vThumb && !photos.includes(vThumb)) {
        photos.push(vThumb);
      }
    }

    // 3. Extract text from js-message_text
    const textMatch = chunk.match(/<div class="[^"]*js-message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    let text = '';
    if (textMatch) {
      text = textMatch[1]
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<tg-emoji[^>]*>.*?<\/tg-emoji>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
        .trim();
    }

    // Clean up excessive blank lines
    text = text.replace(/\n{3,}/g, '\n\n').trim();

    // 4. Views & Timestamp
    const viewsMatch = chunk.match(/<span class="tgme_widget_message_views">([^<]+)<\/span>/i);
    const views = viewsMatch ? viewsMatch[1].trim() : '';

    const timeMatch = chunk.match(/<time[^>]*datetime="([^"]+)"/i);
    const date = timeMatch ? timeMatch[1] : new Date().toISOString();

    if (text || photos.length > 0 || hasVideo) {
      posts.push({
        id: postId,
        channel: channel || cleanChan,
        postUrl,
        text,
        rawHtml: text.replace(/\n/g, '<br>'),
        photos,
        hasVideo,
        videoUrl,
        views,
        date,
      });
    }
  }

  return posts;
}

// Parse markdown text returned by Jina reader into structured DonorPost objects (fallback)
export function parseJinaMarkdownToPosts(channelName: string, markdown: string): DonorPost[] {
  const cleanChan = cleanChannelName(channelName);
  const posts: DonorPost[] = [];
  const seenIds = new Set<string>();

  // Split content by channel headers or message blocks
  const sections = markdown.split(/(?=\[[^\]]+\]\(https:\/\/t\.me\/)/);

  for (const sec of sections) {
    // Check for post URL: https://t.me/channel/12345
    const linkMatch = sec.match(new RegExp(`https:\\/\\/t\\.me\\/(${cleanChan}|[a-zA-Z0-9_]+)\\/(\\d+)`, 'i'));
    if (!linkMatch) continue;

    const actualChannel = linkMatch[1];
    const postNum = linkMatch[2];
    const postId = `${actualChannel}/${postNum}`;
    if (seenIds.has(postId)) continue;
    seenIds.add(postId);

    // 1. Extract markdown image URLs: ![...](URL) and direct telesco.pe photo URLs
    const extractedPhotos: string[] = [];
    const imgMatches = Array.from(sec.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s\)]+)\)/gi));
    for (const m of imgMatches) {
      const cleaned = cleanMediaUrl(m[1]);
      if (cleaned && !extractedPhotos.includes(cleaned)) {
        extractedPhotos.push(cleaned);
      }
    }

    const directImgMatches = Array.from(
      sec.matchAll(/https?:\/\/(?:[a-zA-Z0-9-]+\.)?telesco\.pe\/file\/[^\s\)"']+\.(?:jpg|jpeg|png|webp)/gi)
    );
    for (const m of directImgMatches) {
      const cleaned = cleanMediaUrl(m[0]);
      if (cleaned && !extractedPhotos.includes(cleaned)) {
        extractedPhotos.push(cleaned);
      }
    }

    // 2. Extract video URLs: [[Video ...](URL) or direct .mp4 URLs
    let videoUrl: string | undefined = undefined;
    const vidMatch =
      sec.match(/\[\[?Video[^\]]*\]\((https?:\/\/[^\s\)]+)\)/i) ||
      sec.match(/(https?:\/\/(?:[a-zA-Z0-9-]+\.)?telesco\.pe\/file\/[^\s\)"']+\.mp4[^\s\)"']*)/i);
    if (vidMatch) {
      videoUrl = cleanMediaUrl(vidMatch[1]) || undefined;
    }

    const hasVideo = !!videoUrl || /Video/i.test(sec) || /\[\d+:\d+\]/i.test(sec);
    const viewsMatch = sec.match(/([0-9.]+[KM]?\s+views)/i);

    // Clean post text: remove markdown links, images, video tags, viewer counts
    let text = sec
      .replace(/\[[^\]]*\]\(https:\/\/t\.me\/[^\)]+\)/g, '')
      .replace(/\[_!\[Image[^\]]*\]\([^\)]+\)_\]\([^\)]+\)/g, '')
      .replace(/\[!\[Image[^\]]*\]\([^\)]+\)\]/g, '')
      .replace(/!\[Image[^\]]*\]\([^\)]+\)/g, '')
      .replace(/\[\[Video[^\]]*\]\([^\)]+\)[^\]]*VIEW IN TELEGRAM\]/g, '')
      .replace(/Please open Telegram to view this post/gi, '')
      .replace(/VIEW IN TELEGRAM/gi, '')
      .replace(/This media is not supported in your browser/gi, '')
      .replace(/Media is too big/gi, '')
      .replace(/\[\d{1,2}:\d{2}\]/g, '')
      .replace(/[0-9.]+[KM]?\s+views/gi, '')
      .replace(/[\*_~`#]+/g, '')
      .replace(/<[^>]+>/g, '')
      .trim();

    // Clean up excessive blank lines
    text = text.replace(/\n{3,}/g, '\n\n').trim();

    if (!text && extractedPhotos.length === 0 && !videoUrl) continue;

    posts.push({
      id: postId,
      channel: actualChannel,
      postUrl: `https://t.me/${postId}`,
      text: text,
      rawHtml: text.replace(/\n/g, '<br>'),
      photos: extractedPhotos,
      hasVideo,
      videoUrl,
      views: viewsMatch ? viewsMatch[1] : '',
      date: new Date().toISOString(),
    });
  }

  return posts;
}

// Multi-tiered Telegram channel parser: Backend / Custom API -> Local Cache -> Fresh Pre-seeded Posts
export async function fetchTelegramChannelPosts(channelUsername: string): Promise<DonorPost[]> {
  const cleanChan = cleanChannelName(channelUsername);
  if (!cleanChan) return [];

  // Tier 1: Try local or custom configured backend API if available
  const customProxy = (typeof window !== 'undefined' ? localStorage.getItem('desk_custom_api_url') : '') || '';
  const endpoints = [
    customProxy ? `${customProxy.replace(/\/+$/, '')}/api/parse-channel?channel=${encodeURIComponent(cleanChan)}` : '',
    `/api/parse-channel?channel=${encodeURIComponent(cleanChan)}`,
  ].filter(Boolean);

  for (const endpoint of endpoints) {
    try {
      const res = await secureFetch(endpoint, {
        signal: AbortSignal.timeout(2500),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.posts) && data.posts.length > 0) {
          try {
            localStorage.setItem(`posts_cache_${cleanChan.toLowerCase()}`, JSON.stringify(data.posts));
          } catch {}
          return data.posts;
        }
      }
    } catch (err) {
      // Continue to next tier
    }
  }

  // Tier 2: Retrieve from local cache
  try {
    const cached = localStorage.getItem(`posts_cache_${cleanChan.toLowerCase()}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}

  // Tier 3: Immediate fallback to rich pre-seeded posts (all 9 channels, instant zero-lag)
  const seeds = CHANNEL_FALLBACK_SEEDS[cleanChan.toLowerCase()];
  if (seeds && seeds.length > 0) {
    try {
      localStorage.setItem(`posts_cache_${cleanChan.toLowerCase()}`, JSON.stringify(seeds));
    } catch {}
    return seeds;
  }

  return [];
}
