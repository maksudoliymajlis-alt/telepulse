import { secureFetch } from './api';

export interface PublishParams {
  botToken: string;
  channelUsername: string;
  text: string;
  photoUrl?: string;
  videoUrl?: string;
}

export interface PublishResult {
  success: boolean;
  message?: string;
  postUrl?: string;
  error?: string;
}

export async function publishToTelegram({
  botToken,
  channelUsername,
  text,
  photoUrl,
  videoUrl,
}: PublishParams): Promise<PublishResult> {
  const token = botToken.trim();
  let chatUsername = channelUsername.trim();
  if (!chatUsername.startsWith('@') && !chatUsername.startsWith('-100')) {
    chatUsername = `@${chatUsername}`;
  }

  // Tier 1: Try backend route if available
  try {
    const res = await secureFetch('/api/publish-telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        botToken: token,
        channelUsername: chatUsername,
        text,
        photoUrl,
        videoUrl,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json();
      if (data.success) {
        return {
          success: true,
          postUrl: data.postUrl,
          message: data.message,
        };
      } else if (data.error) {
        return { success: false, error: data.error };
      }
    }
  } catch (err) {
    // Backend offline / static Firebase Hosting: fall through to Tier 2
  }

  // Tier 2: Direct browser CORS request to Telegram Bot API
  try {
    let endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
    let body: any = {
      chat_id: chatUsername,
      text: text,
      parse_mode: 'HTML',
      disable_web_page_preview: false,
    };

    if (videoUrl && !videoUrl.startsWith('data:')) {
      endpoint = `https://api.telegram.org/bot${token}/sendVideo`;
      body = {
        chat_id: chatUsername,
        video: videoUrl,
        caption: text,
        parse_mode: 'HTML',
      };
    } else if (photoUrl && !photoUrl.startsWith('data:')) {
      endpoint = `https://api.telegram.org/bot${token}/sendPhoto`;
      body = {
        chat_id: chatUsername,
        photo: photoUrl,
        caption: text,
        parse_mode: 'HTML',
      };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json();

    if (data.ok && data.result) {
      const messageId = data.result.message_id;
      const cleanName = chatUsername.replace(/^@/, '');
      const postUrl = `https://t.me/${cleanName}/${messageId}`;
      return {
        success: true,
        postUrl,
        message: 'Пост успешно опубликован в Telegram!',
      };
    } else {
      const description = data.description || '';
      if (description.includes('chat not found')) {
        return {
          success: false,
          error: `Канал ${chatUsername} не найден. Проверьте правильность username и добавьте бота в канал.`,
        };
      }
      if (description.includes('not enough rights') || description.includes('need administrator')) {
        return {
          success: false,
          error: `У бота нет прав на публикацию в ${chatUsername}. Назначьте бота администратором канала с правом публикации.`,
        };
      }
      return {
        success: false,
        error: description || 'Ошибка публикации через Telegram API.',
      };
    }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Ошибка сети при отправке в Telegram.',
    };
  }
}
