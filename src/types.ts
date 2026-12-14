export interface DonorChannel {
  id: string;
  username: string;
  title: string;
  avatarUrl?: string;
  description?: string;
  isActive: boolean;
}

export interface DonorPost {
  id: string;
  channel: string;
  postUrl: string;
  text: string;
  rawHtml: string;
  date: string;
  views: string;
  photos: string[];
  hasVideo: boolean;
  videoUrl?: string;
  detectedLang?: 'uz-cyr' | 'ru' | 'uz-lat' | 'mixed';
}

export type RewriteTargetScript = 'uz-lat' | 'uz-cyr' | 'ru' | 'auto';

export interface TargetChannel {
  id: string;
  name: string;
  username: string; // e.g. '@news_channel'
  badge: string;
  stylePrompt: string;
  signature: string;
  themeColor: string;
}

export interface PublishSettings {
  botToken: string;
  botUsername?: string;
  uiLanguage: 'ru' | 'uz';
  targetChannels: TargetChannel[];
  autoAttachPhoto: boolean;
}

export type ScheduledPostStatus = 'pending' | 'processing' | 'published' | 'failed' | 'cancelled';

export interface ScheduledPost {
  id: string;
  channelUsername: string;
  targetChannelId?: string;
  targetChannelName?: string;
  text: string;
  photoUrl?: string | null;
  videoUrl?: string | null;
  scheduledAt: string; // ISO 8601 string
  createdAt: string; // ISO 8601 string
  status: ScheduledPostStatus;
  publishedAt?: string;
  telegramMessageId?: number;
  postUrl?: string;
  errorReason?: string;
}
