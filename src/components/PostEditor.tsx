import React, { useState, useEffect, useRef } from 'react';
import { TargetChannel, DonorPost, PublishSettings, RewriteTargetScript } from '../types';
import {
  cyrillicToLatinUzbek,
  latinToCyrillicUzbek,
  toggleUzbekScript,
  cleanDonorAdverts,
  removeAllEmojis,
  normalizeSentenceCaps,
} from '../utils/transliterate';
import { telegramHtmlToVisualHtml, visualHtmlToTelegramHtml, stripHtmlTags } from '../utils/telegramHtml';
import { translations, Language } from '../locales/translations';
import { secureFetch } from '../utils/api';
import { rewriteWithGemini } from '../utils/geminiAi';
import { publishToTelegram } from '../utils/telegramPublisher';
import { getProxiedImageUrl, getTelegramEmbedUrl } from '../utils/mediaUrl';
import { SchedulePostModal } from './SchedulePostModal';
import {
  Sparkles,
  Copy,
  Send,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Video as VideoIcon,
  X,
  AlertCircle,
  HelpCircle,
  Wand2,
  Plus,
  Upload,
  Link2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Heading,
  Download,
  Clock,
  Calendar,
  Eye,
  Code2,
  Languages,
  ArrowLeftRight,
} from 'lucide-react';

interface PostEditorProps {
  currentPost: DonorPost | null;
  settings: PublishSettings;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  lang: Language;
  onAddTargetChannel: (channel: TargetChannel) => void;
  onRemoveTargetChannel: (id: string) => void;
  onOpenScheduled?: () => void;
  onScheduleCreated?: () => void;
}

export const PostEditor: React.FC<PostEditorProps> = ({
  currentPost,
  settings,
  onOpenGuide,
  onOpenSettings,
  lang,
  onAddTargetChannel,
  onRemoveTargetChannel,
  onOpenScheduled,
  onScheduleCreated,
}) => {
  const t = translations[lang];

  const targetChannels = settings.targetChannels || [];
  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    targetChannels[0]?.id || 'analytical'
  );

  const [contentMap, setContentMap] = useState<Record<string, string>>({});
  const [isRewriting, setIsRewriting] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [copiedChannelId, setCopiedChannelId] = useState<string | null>(null);
  const [publishStatus, setPublishStatus] = useState<{
    type: 'success' | 'error';
    message: string;
    postUrl?: string;
  } | null>(null);

  // Media state: Photo / Video
  const [activeMediaType, setActiveMediaType] = useState<'photo' | 'video' | 'none'>('photo');
  const [includeMedia, setIncludeMedia] = useState(true);
  const [customPhotoUrl, setCustomPhotoUrl] = useState<string | null>(null);
  const [customVideoUrl, setCustomVideoUrl] = useState<string | null>(null);
  const [isResolvingVideo, setIsResolvingVideo] = useState(false);
  const [showMediaUrlInput, setShowMediaUrlInput] = useState(false);
  const [tempMediaUrl, setTempMediaUrl] = useState('');
  const [previewModalUrl, setPreviewModalUrl] = useState<string | null>(null);
  const [targetScript, setTargetScript] = useState<RewriteTargetScript>('uz-lat');

  const photoFileInputRef = useRef<HTMLInputElement>(null);
  const videoFileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Visual WYSIWYG vs Raw HTML mode
  const [editorMode, setEditorMode] = useState<'visual' | 'code'>('visual');
  const visualEditorRef = useRef<HTMLDivElement>(null);
  const isTypingInVisualRef = useRef<boolean>(false);
  const lastSyncedTgHtmlRef = useRef<string>('');
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('https://');

  const [showAddChannelModal, setShowAddChannelModal] = useState(false);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [newChanName, setNewChanName] = useState('');
  const [newChanUsername, setNewChanUsername] = useState('');
  const [newChanPrompt, setNewChanPrompt] = useState('');

  useEffect(() => {
    if (targetChannels.length > 0 && !targetChannels.some((c) => c.id === selectedChannelId)) {
      setSelectedChannelId(targetChannels[0].id);
    }
  }, [targetChannels, selectedChannelId]);

  const lastLoadedPostIdRef = useRef<string | null>(null);
  const mediaAbortControllerRef = useRef<AbortController | null>(null);

  // When donor post is chosen, set photo/video and clean preview
  useEffect(() => {
    if (currentPost && currentPost.id !== lastLoadedPostIdRef.current) {
      if (mediaAbortControllerRef.current) {
        mediaAbortControllerRef.current.abort();
      }
      const abortController = new AbortController();
      mediaAbortControllerRef.current = abortController;
      const targetPostId = currentPost.id;

      lastLoadedPostIdRef.current = targetPostId;
      const initialPhoto = currentPost.photos?.[0] || null;
      const initialVideo = currentPost.videoUrl || null;

      setCustomPhotoUrl(initialPhoto);
      setCustomVideoUrl(initialVideo);
      setPublishStatus(null);
      setIncludeMedia(true);

      if (currentPost.hasVideo) {
        setActiveMediaType('video');
        // If direct videoUrl is missing, auto-resolve strictly for this post
        if (!initialVideo && currentPost.postUrl) {
          setIsResolvingVideo(true);
          fetch(`/api/resolve-media?postUrl=${encodeURIComponent(currentPost.postUrl)}`, {
            signal: abortController.signal,
          })
            .then((r) => r.json())
            .then((data) => {
              // Ensure user is still on this exact post
              if (lastLoadedPostIdRef.current !== targetPostId) return;
              if (data.videoUrl) {
                setCustomVideoUrl(data.videoUrl);
              } else {
                setCustomVideoUrl(null);
              }
              if (data.photoUrl && !initialPhoto) {
                setCustomPhotoUrl(data.photoUrl);
              }
            })
            .catch((err) => {
              if (err.name !== 'AbortError') {
                console.warn('Auto resolve media error:', err);
              }
            })
            .finally(() => {
              if (lastLoadedPostIdRef.current === targetPostId) {
                setIsResolvingVideo(false);
              }
            });
        } else {
          setIsResolvingVideo(false);
        }
      } else if (initialPhoto) {
        setActiveMediaType('photo');
        setIsResolvingVideo(false);
      } else {
        setActiveMediaType('none');
        setIsResolvingVideo(false);
      }

      // Pre-fill clean text for all target channels with their respective signatures
      const cleaned = cleanDonorAdverts(currentPost.text);
      let transformed = cleaned;
      if (targetScript === 'uz-cyr') {
        transformed = latinToCyrillicUzbek(cleaned);
      } else if (targetScript === 'uz-lat' || targetScript === 'auto') {
        transformed = cyrillicToLatinUzbek(cleaned);
      }
      transformed = removeAllEmojis(normalizeSentenceCaps(transformed));

      // Ensure proper paragraph separation with double newlines
      const paragraphs = transformed
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (paragraphs.length > 0) {
        let title = paragraphs[0];
        if (!title.startsWith('<b>')) {
          title = `<b>${title}</b>`;
        }
        paragraphs[0] = title;
      }
      const formattedText = paragraphs.join('\n\n');

      const newMap: Record<string, string> = {};
      targetChannels.forEach((chan) => {
        const sig = (chan.signature || chan.username || '').replace(/^[👉\s\-_•:]+/, '').trim();
        newMap[chan.id] = sig ? `${formattedText}\n\n${sig}` : formattedText;
      });

      setContentMap(newMap);
    }
  }, [currentPost?.id, targetChannels]);

  const activeChannel = targetChannels.find((c) => c.id === selectedChannelId) || targetChannels[0];
  const activeContent = (activeChannel && contentMap[activeChannel.id]) || '';

  const setActiveContent = (val: string) => {
    if (!activeChannel) return;
    setContentMap((prev) => ({
      ...prev,
      [activeChannel.id]: val,
    }));
  };

  // Sync activeContent into visual contentEditable DOM when content or channel changes
  useEffect(() => {
    if (editorMode === 'visual' && visualEditorRef.current) {
      if (activeContent !== lastSyncedTgHtmlRef.current) {
        visualEditorRef.current.innerHTML = telegramHtmlToVisualHtml(activeContent);
        lastSyncedTgHtmlRef.current = activeContent;
      }
    }
  }, [activeContent, selectedChannelId, editorMode]);

  const syncVisualToContent = () => {
    if (!visualEditorRef.current) return;
    const tgHtml = visualHtmlToTelegramHtml(visualEditorRef.current);
    lastSyncedTgHtmlRef.current = tgHtml;
    setActiveContent(tgHtml);
  };

  const handleVisualInput = () => {
    isTypingInVisualRef.current = true;
    syncVisualToContent();
  };

  const handleVisualBlur = () => {
    isTypingInVisualRef.current = false;
    syncVisualToContent();
  };

  // Raw formatting helpers (used in code mode)
  const applyFormat = (tagOpen: string, tagClose: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = activeContent;

    if (start === end) {
      const placeholder = lang === 'ru' ? 'текст' : 'matn';
      const replacement = `${tagOpen}${placeholder}${tagClose}`;
      const nextText = text.substring(0, start) + replacement + text.substring(end);
      setActiveContent(nextText);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + tagOpen.length, start + tagOpen.length + placeholder.length);
      }, 15);
    } else {
      const selected = text.substring(start, end);
      const replacement = `${tagOpen}${selected}${tagClose}`;
      const nextText = text.substring(0, start) + replacement + text.substring(end);
      setActiveContent(nextText);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start, start + replacement.length);
      }, 15);
    }
  };

  const applyTitleBold = () => {
    if (!activeContent) return;
    const lines = activeContent.split('\n');
    let firstLineIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim()) {
        firstLineIdx = i;
        break;
      }
    }
    if (firstLineIdx === -1) return;

    let line = lines[firstLineIdx].trim();
    if (!line.startsWith('<b>') && !line.startsWith('**')) {
      lines[firstLineIdx] = `<b>${line}</b>`;
      setActiveContent(lines.join('\n'));
    }
  };

  // High-level visual format applicator
  const handleApplyFormat = (cmd: 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'code' | 'h1') => {
    if (editorMode === 'visual') {
      const editor = visualEditorRef.current;
      if (!editor) return;
      editor.focus();

      if (cmd === 'h1') {
        const firstBlock = editor.firstElementChild;
        if (firstBlock) {
          const text = firstBlock.textContent?.trim() || '';
          if (text) {
            const isAlreadyBold =
              firstBlock.tagName === 'STRONG' ||
              firstBlock.tagName === 'B' ||
              firstBlock.querySelector('strong, b') !== null;
            if (!isAlreadyBold) {
              const strong = document.createElement('strong');
              strong.className = 'font-bold';
              strong.textContent = text;
              firstBlock.innerHTML = '';
              firstBlock.appendChild(strong);
            }
          }
        } else if (editor.firstChild) {
          const text = editor.firstChild.textContent?.trim() || '';
          if (text) {
            const lines = text.split('\n');
            const firstLine = lines[0];
            const remaining = lines.slice(1).join('\n');
            const strong = document.createElement('strong');
            strong.className = 'font-bold';
            strong.textContent = firstLine;
            editor.innerHTML = '';
            editor.appendChild(strong);
            if (remaining) {
              editor.appendChild(document.createTextNode('\n' + remaining));
            }
          }
        }
        syncVisualToContent();
        return;
      }

      if (cmd === 'code') {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
          const codeNode = document.createElement('code');
          codeNode.className = 'px-1.5 py-0.5 rounded font-mono text-emerald-600 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 text-xs';
          codeNode.textContent = lang === 'ru' ? 'код' : 'kod';
          if (selection && selection.rangeCount > 0) {
            selection.getRangeAt(0).insertNode(codeNode);
          } else {
            editor.appendChild(codeNode);
          }
        } else {
          const range = selection.getRangeAt(0);
          const selectedText = range.toString();
          const codeNode = document.createElement('code');
          codeNode.className = 'px-1.5 py-0.5 rounded font-mono text-emerald-600 dark:text-emerald-400 bg-slate-100 dark:bg-slate-800 text-xs';
          codeNode.textContent = selectedText;
          range.deleteContents();
          range.insertNode(codeNode);
        }
        syncVisualToContent();
        return;
      }

      document.execCommand(cmd, false);
      syncVisualToContent();
    } else {
      if (cmd === 'h1') applyTitleBold();
      else if (cmd === 'bold') applyFormat('<b>', '</b>');
      else if (cmd === 'italic') applyFormat('<i>', '</i>');
      else if (cmd === 'underline') applyFormat('<u>', '</u>');
      else if (cmd === 'strikeThrough') applyFormat('<s>', '</s>');
      else if (cmd === 'code') applyFormat('<code>', '</code>');
    }
  };

  const handleOpenLinkModal = () => {
    setLinkUrlInput('https://');
    setShowLinkModal(true);
  };

  const handleApplyLink = (url: string) => {
    setShowLinkModal(false);
    if (!url || url === 'https://') return;

    if (editorMode === 'visual') {
      const editor = visualEditorRef.current;
      if (!editor) return;
      editor.focus();
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        const link = document.createElement('a');
        link.href = url.trim();
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'text-blue-600 dark:text-blue-400 underline hover:text-blue-800 transition';
        link.textContent = url.trim();
        if (selection && selection.rangeCount > 0) {
          selection.getRangeAt(0).insertNode(link);
        } else {
          editor.appendChild(link);
        }
      } else {
        document.execCommand('createLink', false, url.trim());
      }
      syncVisualToContent();
    } else {
      applyFormat(`<a href="${url.trim()}">`, '</a>');
    }
  };

  // Re-write for single active channel using multi-tier Gemini AI engine
  const handleRewriteSingle = async (chan: TargetChannel) => {
    const rawText = currentPost?.text || activeContent;
    if (!rawText) return;

    setIsRewriting(true);
    setPublishStatus(null);

    try {
      const text = await rewriteWithGemini({ text: rawText, channel: chan, targetScript });
      if (text) {
        setContentMap((prev) => ({
          ...prev,
          [chan.id]: text,
        }));
      }
    } catch (e: any) {
      console.error('Rewrite single error:', e);
      setPublishStatus({
        type: 'error',
        message: e.message || (lang === 'ru' ? 'Сбой связи при рерайте' : 'Qayta yozishda xatolik'),
      });
    } finally {
      setIsRewriting(false);
    }
  };

  // Re-write for ALL target channels at once
  const handleRewriteAll = async (textSource?: string) => {
    const rawText = textSource || currentPost?.text || activeContent;
    if (!rawText || targetChannels.length === 0) return;

    setIsRewriting(true);
    setPublishStatus(null);

    try {
      const results = await Promise.allSettled(
        targetChannels.map(async (chan) => {
          const text = await rewriteWithGemini({ text: rawText, channel: chan, targetScript });
          return { id: chan.id, text };
        })
      );

      const newMap: Record<string, string> = { ...contentMap };
      results.forEach((r) => {
        if (r.status === 'fulfilled' && r.value.text) {
          newMap[r.value.id] = r.value.text;
        }
      });
      setContentMap(newMap);
    } catch (err: any) {
      console.error('Batch rewrite error:', err);
      setPublishStatus({
        type: 'error',
        message: err.message || (lang === 'ru' ? 'Ошибка пакетного рерайта' : 'Paketli qayta yozishda xatolik'),
      });
    } finally {
      setIsRewriting(false);
    }
  };

  // Offline transliterate helper with targetScript support
  const handleOfflineConvert = () => {
    if (!activeChannel) return;
    const raw = activeContent || currentPost?.text || '';
    let cleaned = cleanDonorAdverts(raw);

    let transformed = cleaned;
    if (targetScript === 'uz-cyr') {
      transformed = latinToCyrillicUzbek(cleaned);
    } else if (targetScript === 'uz-lat' || targetScript === 'auto') {
      transformed = cyrillicToLatinUzbek(cleaned);
    }

    transformed = removeAllEmojis(transformed);
    transformed = normalizeSentenceCaps(transformed);

    // Split into clean paragraphs
    const paragraphs = transformed
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (paragraphs.length > 0) {
      let title = paragraphs[0];
      if (!title.startsWith('<b>') && !title.startsWith('**')) {
        title = `<b>${title}</b>`;
      }
      paragraphs[0] = title;
    }

    const sig = (activeChannel.signature || activeChannel.username).replace(/^[👉\s\-_•:]+/, '').trim();
    let result = paragraphs.join('\n\n');
    if (sig && !result.includes(sig)) {
      result += `\n\n${sig}`;
    }
    setActiveContent(result);
  };

  // Instant 1-click script toggle (Lotin ⇄ Кирилл) with 0 tokens
  const handleToggleScript = () => {
    if (!activeContent) return;
    const res = toggleUzbekScript(activeContent);
    setActiveContent(res.text);
    setTargetScript(res.targetScript);
    setPublishStatus({
      type: 'success',
      message:
        res.targetScript === 'uz-lat'
          ? lang === 'ru'
            ? 'Текст переведён в латиницу (O‘zbek lotin)'
            : 'Matn lotin yozuviga o‘tkazildi'
          : lang === 'ru'
          ? 'Текст переведён в кириллицу (Ўзбек кирилл)'
          : 'Matn kirill yozuviga o‘tkazildi',
    });
    setTimeout(() => setPublishStatus(null), 3500);
  };

  // Condense / trim text to fit under Telegram 1024 character caption limit
  const handleFitCaption = () => {
    if (!activeChannel || !activeContent) return;
    const sig = (activeChannel.signature || activeChannel.username || '').replace(/^[👉\s\-_•:]+/, '').trim();
    const maxBodyLen = 1000 - (sig.length + 4);
    if (activeContent.length <= 1024) return;

    let body = activeContent;
    if (body.endsWith(sig)) {
      body = body.slice(0, body.length - sig.length).trim();
    }

    if (body.length > maxBodyLen) {
      const slice = body.slice(0, maxBodyLen);
      const lastSentenceEnd = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf('!\n'),
        slice.lastIndexOf('?\n'),
        slice.lastIndexOf('\n\n'),
        slice.lastIndexOf('.'),
        slice.lastIndexOf('!')
      );
      if (lastSentenceEnd > 400) {
        body = slice.slice(0, lastSentenceEnd + 1).trim();
      } else {
        const lastSpace = slice.lastIndexOf(' ');
        body = (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim() + '...';
      }
    }

    const fitted = `${body}\n\n${sig}`;
    setActiveContent(fitted);
  };

  // Copy for Telegram with robust fallback for mobile & iframes
  const handleCopy = async () => {
    if (!activeContent || !activeChannel) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(activeContent);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedChannelId(activeChannel.id);
      setTimeout(() => setCopiedChannelId(null), 2500);
    } catch (e) {
      console.warn('Navigator clipboard failed, using fallback:', e);
      try {
        const textarea = document.createElement('textarea');
        textarea.value = activeContent;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopiedChannelId(activeChannel.id);
        setTimeout(() => setCopiedChannelId(null), 2500);
      } catch (fallbackErr) {
        console.error('All copy methods failed:', fallbackErr);
      }
    }
  };

  // Share via Telegram using safe link trigger without window.open
  const handleTelegramShare = () => {
    if (!activeContent) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(' ')}&text=${encodeURIComponent(activeContent)}`;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Direct Bot API publishing (supports Photo, Video, or Text)
  const handlePublishDirect = async () => {
    if (!activeChannel) return;

    if (!settings.botToken) {
      setPublishStatus({
        type: 'error',
        message:
          lang === 'ru'
            ? 'Токен бота не настроен. Нажмите «Настройки» и вставьте токен от @BotFather для отправки прямо в канал.'
            : 'Bot tokeni ulanmagan. Iltimos, «Sozlamalar» orqali @BotFather tokenini kiriting.',
      });
      onOpenSettings();
      return;
    }

    setIsPublishing(true);
    setPublishStatus(null);

    const mediaPayload: any = {};
    if (includeMedia) {
      if (activeMediaType === 'video') {
        if (customVideoUrl) {
          mediaPayload.videoUrl = customVideoUrl;
        } else if (customPhotoUrl) {
          // If in video mode but only cover is available, send with cover photo
          mediaPayload.photoUrl = customPhotoUrl;
        }
      } else if (activeMediaType === 'photo' && customPhotoUrl) {
        mediaPayload.photoUrl = customPhotoUrl;
      }
    }

    try {
      const result = await publishToTelegram({
        botToken: settings.botToken,
        channelUsername: activeChannel.username,
        text: activeContent,
        photoUrl: includeMedia && activeMediaType === 'photo' ? (customPhotoUrl || undefined) : undefined,
        videoUrl: includeMedia && activeMediaType === 'video' ? (customVideoUrl || undefined) : undefined,
      });

      if (result.success) {
        setPublishStatus({
          type: 'success',
          message: `${t.postSuccessPublished} ${activeChannel.username}!`,
          postUrl: result.postUrl,
        });
      } else {
        setPublishStatus({
          type: 'error',
          message: result.error || (lang === 'ru' ? 'Ошибка публикации' : 'Chop etishda xatolik'),
        });
      }
    } catch (err: any) {
      setPublishStatus({
        type: 'error',
        message: err.message || (lang === 'ru' ? 'Сбой сети' : 'Tarmoq xatosi'),
      });
    } finally {
      setIsPublishing(false);
    }
  };

  // Upload custom photo from device
  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      setPublishStatus({
        type: 'error',
        message: lang === 'ru' ? 'Размер фото превышает 20 МБ' : 'Rasm hajmi 20 MB dan oshmasligi kerak',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setCustomPhotoUrl(result);
        setActiveMediaType('photo');
        setIncludeMedia(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Upload custom video from device
  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      setPublishStatus({
        type: 'error',
        message: lang === 'ru' ? 'Размер видеофайла превышает лимит 50 МБ' : 'Video hajmi 50 MB dan oshmasligi kerak',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setCustomVideoUrl(result);
        setActiveMediaType('video');
        setIncludeMedia(true);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Download raw video file directly to computer/phone without CORS or Telegram distortion
  const handleDownloadVideo = () => {
    if (!customVideoUrl) return;
    if (customVideoUrl.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = customVideoUrl;
      a.download = `telepulse_video_${Date.now()}.mp4`;
      a.click();
    } else {
      const fileName = (currentPost?.id ? currentPost.id.replace(/[^a-zA-Z0-9_-]/g, '_') : 'telegram_video') + '.mp4';
      const downloadUrl = `/api/download-media?url=${encodeURIComponent(customVideoUrl)}&filename=${encodeURIComponent(fileName)}`;
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = fileName;
      a.click();
    }
  };

  // Custom media link submit (Photo or Video URL)
  const handleMediaUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (tempMediaUrl.trim()) {
      let url = tempMediaUrl.trim();
      if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('data:')) {
        url = `https://${url}`;
      }
      if (activeMediaType === 'video') {
        setCustomVideoUrl(url);
      } else {
        setCustomPhotoUrl(url);
      }
      setIncludeMedia(true);
      setShowMediaUrlInput(false);
      setTempMediaUrl('');
    }
  };

  const handleAddNewTargetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChanName.trim() || !newChanUsername.trim()) return;

    let cleanUser = newChanUsername.trim();
    cleanUser = cleanUser.replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '');
    cleanUser = cleanUser.replace(/^s\//i, '');
    cleanUser = cleanUser.replace(/\/.*$/, '').trim();
    if (!cleanUser.startsWith('@')) cleanUser = `@${cleanUser}`;

    const newTarget: TargetChannel = {
      id: 'target_' + Date.now(),
      name: newChanName.trim(),
      username: cleanUser,
      badge: 'Канал',
      stylePrompt:
        newChanPrompt.trim() ||
        'Auditoriya uchun qiziqarli, qisqa va faktlarga asoslangan o‘zbek lotinchasidagi xabar.',
      signature: cleanUser,
      themeColor: 'indigo',
    };

    onAddTargetChannel(newTarget);
    setSelectedChannelId(newTarget.id);
    setNewChanName('');
    setNewChanUsername('');
    setNewChanPrompt('');
    setShowAddChannelModal(false);
  };

  const charCount = stripHtmlTags(activeContent).length;
  const isMediaActive = includeMedia && ((activeMediaType === 'photo' && customPhotoUrl) || (activeMediaType === 'video' && customVideoUrl));
  const isCaptionOverLimit = isMediaActive && activeMediaType === 'video' && charCount > 1024;
  const isTextOverLimit = charCount > 4096;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-3 sm:p-4 flex flex-col h-full min-h-0 shadow-xs transition-colors min-w-0 w-full max-w-full overflow-hidden">
      {/* Top Header & Channel Switcher */}
      <div className="pb-3 border-b border-slate-200 dark:border-slate-800/80 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-500"></span>
            <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t.targetChannelsTitle}
            </h2>
          </div>

          {/* Rewrite for all channels */}
          <button
            onClick={() => handleRewriteAll()}
            disabled={isRewriting || (!currentPost && !activeContent)}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 transition disabled:opacity-40 shrink-0"
            title={t.rewriteAllTargetChannels}
          >
            <Sparkles className={`w-3.5 h-3.5 ${isRewriting ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isRewriting ? t.rewriting : t.rewriteAllTargetChannels}</span>
            <span className="sm:hidden">{isRewriting ? '...' : lang === 'ru' ? 'Рерайт всех' : 'Barcha kanallar'}</span>
          </button>
        </div>

        {/* Dynamic Channel Segmented Control */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/70 p-1 rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-x-auto touch-pan-x no-scrollbar min-w-0 w-full max-w-full">
          {targetChannels.map((chan) => {
            const isSelected = selectedChannelId === chan.id;
            return (
              <div key={chan.id} className="relative group shrink-0">
                <button
                  onClick={() => setSelectedChannelId(chan.id)}
                  className={`flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium transition ${
                    isSelected
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <span>{chan.name}</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">{chan.username}</span>
                </button>
                {targetChannels.length > 2 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTargetChannel(chan.id);
                    }}
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-800 hover:bg-red-500 hover:text-white text-slate-500 dark:text-slate-400 flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition shadow-xs"
                    title={t.delete}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}

          <button
            onClick={() => setShowAddChannelModal(true)}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 text-xs font-medium transition hover:bg-white/50 dark:hover:bg-slate-900/50"
            title={t.addTargetChannel}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Канал' : 'Kanal'}</span>
          </button>
        </div>
      </div>

      {/* Add Target Channel Modal */}
      {showAddChannelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 text-slate-900 dark:text-white shadow-xl relative">
            <button
              onClick={() => setShowAddChannelModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <h3 className="font-bold text-base mb-3">{t.addTargetChannel}</h3>
            <form onSubmit={handleAddNewTargetSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">{t.channelNameLabel}</label>
                <input
                  type="text"
                  placeholder="Masalan: Iqtisodiyot / Экспресс"
                  value={newChanName}
                  onChange={(e) => setNewChanName(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">{t.channelUsernameLabel}</label>
                <input
                  type="text"
                  placeholder="@mychannel"
                  value={newChanUsername}
                  onChange={(e) => setNewChanUsername(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">{t.channelStyleLabel}</label>
                <textarea
                  placeholder={
                    lang === 'ru'
                      ? 'Опишите стиль (например: только короткие факты без воды, аналитика и т.д.)'
                      : 'Uslubni tavsiflang (masalan: qisqa, tezkor, rasmiy)'
                  }
                  value={newChanPrompt}
                  onChange={(e) => setNewChanPrompt(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs text-slate-900 dark:text-white h-20"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddChannelModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs text-white font-semibold"
                >
                  {t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Editor Content Area */}
      <div className="flex-1 overflow-y-auto mt-3 space-y-3 pr-1 min-h-0">
        {/* Source info if available */}
        {currentPost && (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/70 text-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-800 dark:text-slate-300 font-medium">@{currentPost.channel}</span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-slate-400 dark:text-slate-500">{currentPost.text.length} {t.characters}</span>
              </div>
              <a
                href={currentPost.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white flex items-center gap-1 text-[11px] transition"
              >
                <span>{lang === 'ru' ? 'Оригинал' : 'Asl xabar'}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 italic">
              «{currentPost.text.slice(0, 140)}...»
            </p>
          </div>
        )}

        {/* Media Preview & Controls (Photo / Video Switcher) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-950/70 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {/* Media Type Switcher Tabs */}
            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setActiveMediaType('photo');
                  setIncludeMedia(true);
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                  activeMediaType === 'photo'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Фото' : 'Rasm'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveMediaType('video');
                  setIncludeMedia(true);
                }}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                  activeMediaType === 'video'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <VideoIcon className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Видео' : 'Video'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveMediaType('none');
                  setIncludeMedia(false);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition ${
                  activeMediaType === 'none'
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
                title={lang === 'ru' ? 'Без медиа (только текст)' : 'Mediasiz (faqat matn)'}
              >
                <span>{lang === 'ru' ? 'Текст' : 'Matn'}</span>
              </button>
            </div>

            {/* Upload & Link Action Buttons */}
            {activeMediaType !== 'none' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  type="file"
                  ref={photoFileInputRef}
                  accept="image/*"
                  onChange={handlePhotoFileChange}
                  className="hidden"
                />
                <input
                  type="file"
                  ref={videoFileInputRef}
                  accept="video/*"
                  onChange={handleVideoFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => {
                    if (activeMediaType === 'video') {
                      videoFileInputRef.current?.click();
                    } else {
                      photoFileInputRef.current?.click();
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 text-[11px] font-medium flex items-center gap-1 transition shadow-xs"
                >
                  <Upload className="w-3 h-3" />
                  <span>
                    {activeMediaType === 'video'
                      ? lang === 'ru' ? 'Загрузить видео' : 'Video yuklash'
                      : lang === 'ru' ? 'Сменить фото' : 'Rasmni almashtirish'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMediaUrlInput(!showMediaUrlInput)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 text-[11px] font-medium flex items-center gap-1 transition shadow-xs"
                >
                  <Link2 className="w-3 h-3" />
                  <span>URL</span>
                </button>

                {((activeMediaType === 'video' && customVideoUrl) || (activeMediaType === 'photo' && customPhotoUrl)) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeMediaType === 'video') setCustomVideoUrl(null);
                      else setCustomPhotoUrl(null);
                    }}
                    className="p-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Media URL Input Dropdown */}
          {showMediaUrlInput && activeMediaType !== 'none' && (
            <form onSubmit={handleMediaUrlSubmit} className="flex gap-2 pt-1">
              <input
                type="text"
                placeholder={
                  activeMediaType === 'video'
                    ? 'https://example.com/video.mp4'
                    : 'https://example.com/image.jpg'
                }
                value={tempMediaUrl}
                onChange={(e) => setTempMediaUrl(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500"
                autoFocus
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold"
              >
                OK
              </button>
            </form>
          )}

          {/* Media Content Preview */}
          {activeMediaType === 'video' ? (
            customVideoUrl && (customVideoUrl.startsWith('blob:') || customVideoUrl.startsWith('data:')) ? (
              <div className="space-y-2">
                <div className="relative rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-slate-700 w-full aspect-video max-h-64 flex items-center justify-center">
                  <video
                    src={customVideoUrl}
                    controls
                    className="w-full h-full object-contain"
                  />
                  <div className="absolute top-2 right-2 bg-slate-900/85 backdrop-blur-xs text-[10px] text-emerald-400 font-medium px-2 py-0.5 rounded-md border border-emerald-500/30 flex items-center gap-1 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                    <span>{lang === 'ru' ? 'Загруженный MP4 файл' : 'Yuklangan MP4 fayl'}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-2 pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white">
                    <input
                      type="checkbox"
                      checked={includeMedia}
                      onChange={(e) => setIncludeMedia(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 focus:ring-0"
                    />
                    <span>{t.sendWithVideo}</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCustomVideoUrl(null)}
                      className="text-[11px] text-rose-500 hover:underline px-1 py-1"
                    >
                      {lang === 'ru' ? 'Сбросить' : 'O‘chirish'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <VideoIcon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {lang === 'ru' ? 'Видео к посту' : 'Post videosi'}
                    </span>
                  </div>
                  {customPhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setActiveMediaType('photo')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      {lang === 'ru' ? 'Отправить как фото' : 'Rasm sifatida yuborish'}
                    </button>
                  )}
                </div>

                {/* Official Telegram Embed Widget: Direct video playback from Telegram */}
                {currentPost?.postUrl && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 w-full min-h-[320px] bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center shadow-xs">
                    <iframe
                      src={getTelegramEmbedUrl(currentPost.postUrl) || ''}
                      title="Telegram Post & Video"
                      className="w-full h-84 border-0"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )}

                {customPhotoUrl && (
                  <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div
                      onClick={() => setPreviewModalUrl(getProxiedImageUrl(customPhotoUrl))}
                      className="relative w-16 h-12 rounded overflow-hidden cursor-pointer shrink-0 border border-slate-200 dark:border-slate-700 bg-black"
                    >
                      <img
                        src={getProxiedImageUrl(customPhotoUrl)}
                        alt="Video cover"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          if (customPhotoUrl && e.currentTarget.src !== customPhotoUrl) {
                            e.currentTarget.src = customPhotoUrl;
                          }
                        }}
                      />
                    </div>
                    <div className="flex-1 text-[11px]">
                      <span className="text-slate-700 dark:text-slate-300 font-medium block">
                        {lang === 'ru' ? 'Обложка видео' : 'Video muqovasi'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewModalUrl(getProxiedImageUrl(customPhotoUrl))}
                        className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        {lang === 'ru' ? 'Посмотреть обложку' : 'Muqovani ko‘rish'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => videoFileInputRef.current?.click()}
                    className="flex-1 min-w-[130px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-xs transition"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Загрузить MP4' : 'MP4 yuklash'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMediaUrlInput(true)}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Вставить ссылку' : 'Havola kiritish'}</span>
                  </button>
                  {currentPost?.postUrl && (
                    <a
                      href={currentPost.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-blue-500" />
                      <span>{lang === 'ru' ? 'В Telegram' : 'Telegramda'}</span>
                    </a>
                  )}
                </div>
              </div>
            )
          ) : activeMediaType === 'photo' ? (
            customPhotoUrl ? (
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <div
                    onClick={() => setPreviewModalUrl(getProxiedImageUrl(customPhotoUrl))}
                    className="relative group cursor-pointer overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-900"
                    title={lang === 'ru' ? 'Нажмите для увеличения' : 'Kattalashtirish uchun bosing'}
                  >
                    <img
                      src={getProxiedImageUrl(customPhotoUrl)}
                      alt="Preview"
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 sm:w-28 sm:h-28 object-cover transition-transform duration-200 group-hover:scale-105"
                      onError={(e) => {
                        if (customPhotoUrl && e.currentTarget.src !== customPhotoUrl) {
                          e.currentTarget.src = customPhotoUrl;
                        }
                      }}
                    />
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-medium">
                      🔍 {lang === 'ru' ? 'Открыть' : 'Ko‘rish'}
                    </div>
                  </div>

                  <div className="flex-1 text-xs space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-800 dark:text-slate-200 font-medium">
                      <input
                        type="checkbox"
                        checked={includeMedia}
                        onChange={(e) => setIncludeMedia(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 focus:ring-0"
                      />
                      <span>{t.sendWithPhoto}</span>
                    </label>

                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => photoFileInputRef.current?.click()}
                        className="text-[11px] px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium transition border border-slate-200 dark:border-slate-700"
                      >
                        {lang === 'ru' ? 'Заменить' : 'Almashtirish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewModalUrl(getProxiedImageUrl(customPhotoUrl))}
                        className="text-[11px] px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-600 dark:text-blue-400 font-medium transition border border-blue-200 dark:border-blue-900/40"
                      >
                        {lang === 'ru' ? 'В полном размере' : 'To‘liq o‘lchamda'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomPhotoUrl(null)}
                        className="text-[11px] text-rose-500 hover:underline px-1 py-1"
                      >
                        {lang === 'ru' ? 'Удалить' : 'O‘chirish'}
                      </button>
                    </div>

                    {/* Other photos from donor post */}
                    {currentPost?.photos && currentPost.photos.length > 1 && (
                      <div className="pt-1 space-y-1">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                          {lang === 'ru' ? 'Все фото из поста:' : 'Postdagi barcha rasmlar:'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {currentPost.photos.map((ph, idx) => (
                            <img
                              key={idx}
                              src={getProxiedImageUrl(ph)}
                              alt="thumb"
                              referrerPolicy="no-referrer"
                              onClick={() => setCustomPhotoUrl(ph)}
                              onError={(e) => {
                                if (ph && e.currentTarget.src !== ph) {
                                  e.currentTarget.src = ph;
                                }
                              }}
                              className={`w-9 h-9 object-cover rounded-md cursor-pointer border transition ${
                                customPhotoUrl === ph
                                  ? 'border-blue-600 ring-2 ring-blue-500/40 scale-105'
                                  : 'border-slate-200 dark:border-slate-700 opacity-70 hover:opacity-100'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 py-1 flex items-center justify-between">
                <span>{lang === 'ru' ? 'Фото не выбрано (пост выйдет как текст)' : 'Rasm tanlanmagan (matnli post)'}</span>
                <button
                  type="button"
                  onClick={() => photoFileInputRef.current?.click()}
                  className="text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {lang === 'ru' ? '+ Добавить фото' : '+ Rasm qo‘shish'}
                </button>
              </div>
            )
          ) : (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 py-0.5">
              <span>{lang === 'ru' ? 'Медиа отключено — пост будет отправлен как текстовое сообщение' : 'Media o‘chirilgan — xabar faqat matn sifatida yuboriladi'}</span>
            </div>
          )}
        </div>

        {/* Text Formatting Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 bg-slate-100/90 dark:bg-slate-950/80 px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800/80 text-xs min-w-0 w-full max-w-full">
          {/* Mode Switcher (Visual vs HTML) + Format buttons */}
          <div className="flex items-center gap-1 overflow-x-auto touch-pan-x no-scrollbar py-0.5 max-w-full">
            {/* Visual vs Code Mode Toggle */}
            <div className="flex items-center bg-slate-200/80 dark:bg-slate-800/90 rounded-lg p-0.5 border border-slate-300 dark:border-slate-700/80 shrink-0">
              <button
                type="button"
                onClick={() => setEditorMode('visual')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                  editorMode === 'visual'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={lang === 'ru' ? 'Визуальный редактор (без HTML-тегов в тексте)' : 'Vizual muharrir (toza ko‘rinish)'}
              >
                <Eye className="w-3 h-3" />
                <span>{lang === 'ru' ? 'Текст' : 'Matn'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('code')}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                  editorMode === 'code'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={lang === 'ru' ? 'Режим исходного HTML-кода' : 'HTML kod rejimi'}
              >
                <Code2 className="w-3 h-3" />
                <span>HTML</span>
              </button>
            </div>

            <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 shrink-0 mx-0.5"></div>

            <button
              type="button"
              onClick={() => handleApplyFormat('h1')}
              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-white border border-slate-200 dark:border-slate-700/80 flex items-center gap-1 text-[11px] font-bold shadow-xs shrink-0"
              title={lang === 'ru' ? 'Сделать заголовок жирным (1-я строка)' : 'Sarlavhani qalin qilish (1-qator)'}
            >
              <Heading className="w-3 h-3" />
              <span>H1</span>
            </button>

            <button
              type="button"
              onClick={() => handleApplyFormat('bold')}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Жирный (Bold)' : 'Qalin matn'}
            >
              <Bold className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => handleApplyFormat('italic')}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Курсив (Italic)' : 'Kursiv matn'}
            >
              <Italic className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => handleApplyFormat('underline')}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Подчёркнутый (Underline)' : 'Tagiga chizilgan'}
            >
              <Underline className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => handleApplyFormat('strikeThrough')}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Зачёркнутый (Strikethrough)' : 'Ustiga chizilgan'}
            >
              <Strikethrough className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => handleApplyFormat('code')}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Моноширинный код' : 'Kod / Monospace'}
            >
              <Code className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={handleOpenLinkModal}
              className="p-1.5 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700/80 shadow-xs shrink-0"
              title={lang === 'ru' ? 'Вставить ссылку' : 'Havola qo‘shish'}
            >
              <Link2 className="w-3 h-3" />
            </button>
          </div>

          {/* Quick Clean & AI Buttons */}
          <div className="flex items-center gap-1.5 ml-auto shrink-0 flex-wrap">
            <button
              onClick={handleOfflineConvert}
              className="px-2 sm:px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-amber-700 dark:text-amber-300 border border-slate-200 dark:border-slate-700/80 flex items-center gap-1 text-[11px] font-medium transition shadow-xs shrink-0"
              title={
                targetScript === 'uz-lat'
                  ? (lang === 'ru' ? 'Очистить рекламу, убрать эмодзи и перевести в латиницу (Офлайн / 0 токенов)' : 'Lotinga tezkor tozalash (0 token)')
                  : targetScript === 'uz-cyr'
                  ? (lang === 'ru' ? 'Очистить рекламу, убрать эмодзи и перевести в кириллицу (Офлайн / 0 токенов)' : 'Kirillga tezkor tozalash (0 token)')
                  : (lang === 'ru' ? 'Очистить рекламу и убрать эмодзи на русском (Офлайн / 0 токенов)' : 'Ruscha tezkor tozalash (0 token)')
              }
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span className="hidden sm:inline">{t.offlineCleanBtn}</span>
              <span className="sm:hidden">{lang === 'ru' ? 'Очистить' : 'Tozalash'}</span>
            </button>

            {activeChannel && (
              <button
                onClick={() => handleRewriteSingle(activeChannel)}
                disabled={isRewriting}
                className="px-2.5 sm:px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-600/20 hover:bg-blue-100 dark:hover:bg-blue-600/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/40 flex items-center gap-1 text-[11px] font-semibold transition disabled:opacity-40 shrink-0"
                title={
                  targetScript === 'uz-lat'
                    ? (lang === 'ru' ? 'AI Рерайт на узбекский (латиница) с переводом с RU/UZ · 0 токенов' : 'Lotincha AI re-write (RU-dan tarjima bilan) · 0 token')
                    : targetScript === 'uz-cyr'
                    ? (lang === 'ru' ? 'AI Рерайт на узбекский (кириллица) с переводом с RU/UZ · 0 токенов' : 'Kirillcha AI re-write (RU-dan tarjima bilan) · 0 token')
                    : (lang === 'ru' ? 'AI Рерайт на русском языке с переводом с UZ · 0 токенов' : 'Rus tilida AI re-write · 0 token')
                }
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>
                  {targetScript === 'uz-lat'
                    ? (lang === 'ru' ? 'AI Рерайт (Lotin)' : 'AI Re-write (Lotin)')
                    : targetScript === 'uz-cyr'
                    ? (lang === 'ru' ? 'AI Рерайт (Кирилл)' : 'AI Re-write (Kirill)')
                    : (lang === 'ru' ? 'AI Рерайт (RU)' : 'AI Re-write (Rus)')}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Language & Script Selector Bar */}
        <div className="flex items-center justify-between gap-2 px-1 flex-wrap text-xs bg-slate-50/90 dark:bg-slate-900/60 p-2 rounded-xl border border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <Languages className="w-3.5 h-3.5 text-blue-500" />
              <span>{lang === 'ru' ? 'Язык публикации:' : 'Chiqarish tili:'}</span>
            </span>

            <div className="flex items-center bg-slate-200/80 dark:bg-slate-800/90 rounded-lg p-0.5 border border-slate-300/80 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => setTargetScript('uz-lat')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                  targetScript === 'uz-lat'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={lang === 'ru' ? 'Узбекский (Латиница) — перевод с RU / рерайт на латинице' : 'O‘zbekcha (Lotin) — RU-dan tarjima va lotincha re-write'}
              >
                🇺🇿 UZ Lotin
              </button>

              <button
                type="button"
                onClick={() => setTargetScript('uz-cyr')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                  targetScript === 'uz-cyr'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={lang === 'ru' ? 'Узбекский (Кириллица) — перевод с RU / рерайт на кириллице' : 'Ўзбекча (Кирилл) — RU-дан таржима ва кириллча re-write'}
              >
                🇺🇿 UZ Кирилл
              </button>

              <button
                type="button"
                onClick={() => setTargetScript('ru')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                  targetScript === 'ru'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={lang === 'ru' ? 'Русский язык — перевод с узбекского / рерайт на русском' : 'Rus tili — o‘zbekchadan tarjima va ruscha re-write'}
              >
                🇷🇺 Русский
              </button>
            </div>
          </div>

          {/* Quick Script Converter (Instant Offline Toggle) */}
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={handleToggleScript}
              disabled={!activeContent}
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold transition shadow-xs disabled:opacity-40"
              title={lang === 'ru' ? 'Мгновенно переключить текущий текст между латиницей и кириллицей (офлайн / 0 токенов)' : 'Matnni lotin va kirill yozuvlari o‘rtasida almashtirish (0 token)'}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-blue-500" />
              <span>{lang === 'ru' ? 'Lotin ⇄ Кирилл' : 'Lotin ⇄ Kirill'}</span>
            </button>
          </div>
        </div>

        {/* Editor Channel Badge & Quick 1-Click Copy Result */}
        <div className="flex items-center justify-between px-1 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
              {activeChannel ? `${activeChannel.name} (${activeChannel.username})` : 'Канал'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!activeContent}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition border shadow-xs shrink-0 ${
              copiedChannelId === activeChannel?.id
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-emerald-500/25'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
            } disabled:opacity-40`}
            title={lang === 'ru' ? 'Скопировать результат в один клик' : 'Natijani 1 klikda nusxalash'}
          >
            {copiedChannelId === activeChannel?.id ? (
              <>
                <Check className="w-3.5 h-3.5 text-white" />
                <span>{lang === 'ru' ? 'Скопировано!' : 'Nusxa olindi!'}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{lang === 'ru' ? 'Скопировать результат' : 'Natijani nusxalash'}</span>
              </>
            )}
          </button>
        </div>

        {/* Main Editor (Visual WYSIWYG vs Raw HTML textarea) */}
        <div className="relative min-w-0 w-full group">
          {/* Beautiful Animated AI Generation Loading Overlay */}
          {isRewriting && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-5 rounded-xl backdrop-blur-md bg-white/90 dark:bg-slate-950/90 border border-blue-500/40 shadow-2xl transition-all duration-300 animate-fadeIn select-none">
              {/* Animated Glowing Ring with Sparkles */}
              <div className="relative mb-3.5">
                <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-blue-600 via-indigo-500 to-purple-600 animate-spin p-[2.5px] shadow-lg shadow-blue-500/30">
                  <div className="w-full h-full bg-white dark:bg-slate-950 rounded-full flex items-center justify-center">
                    <Sparkles className="w-6 h-6 text-blue-600 dark:text-blue-400 animate-pulse" />
                  </div>
                </div>
                <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-blue-500"></span>
                </span>
              </div>

              {/* Title & Status */}
              <h3 className="text-sm font-bold text-slate-900 dark:text-white text-center tracking-tight mb-1">
                {targetScript === 'uz-lat'
                  ? (lang === 'ru' ? 'Gemini: перевод и рерайт на узбекский (Латиница)...' : 'Gemini: o‘zbek tiliga tarjima va re-write (Lotin)...')
                  : targetScript === 'uz-cyr'
                  ? (lang === 'ru' ? 'Gemini: перевод и рерайт на узбекский (Кириллица)...' : 'Gemini: ўзбек тилига таржима ва re-write (Кирилл)...')
                  : (lang === 'ru' ? 'Gemini: перевод и рерайт на русский язык...' : 'Gemini: rus tiliga tarjima va re-write...')}
              </h3>

              <p className="text-[11px] text-slate-600 dark:text-slate-400 text-center max-w-xs mb-3">
                {targetScript === 'ru'
                  ? (lang === 'ru' ? 'Очистка рекламы · Литературный русский · 0 эмодзи' : 'Reklama tozalash · Rus adabiy tili · 0 emoji')
                  : (lang === 'ru' ? 'Очистка рекламы и эмодзи · Журналистский стиль · 0 платных токенов' : 'Reklama va emojilardan tozalash · Jurnalistik uslub · 0 token')}
              </p>

              {/* Animated Shimmer Bar */}
              <div className="w-44 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden relative">
                <div className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-purple-600 w-1/2 rounded-full animate-shimmer"></div>
              </div>

              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono mt-2 tracking-wider">
                {activeChannel?.name ? `@${activeChannel.username}` : 'TELEPULSE AI'}
              </span>
            </div>
          )}

          {editorMode === 'visual' ? (
            <div
              ref={visualEditorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={handleVisualInput}
              onBlur={handleVisualBlur}
              data-placeholder={
                activeChannel
                  ? `${activeChannel.username} uchun o‘zbek lotin alifbosidagi matn bu yerda shakllanadi...\n\n${activeChannel.signature}`
                  : 'Matn...'
              }
              className="w-full h-64 bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/90 rounded-xl p-3.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 leading-relaxed font-sans overflow-y-auto transition shadow-2xs visual-editor-content"
            />
          ) : (
            <textarea
              ref={textareaRef}
              value={activeContent}
              onChange={(e) => setActiveContent(e.target.value)}
              placeholder={
                activeChannel
                  ? `${activeChannel.username} uchun o‘zbek lotin alifbosidagi matn bu yerda shakllanadi...\n\n${activeChannel.signature}`
                  : 'Matn...'
              }
              className="w-full h-64 bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/90 rounded-xl p-3.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 leading-relaxed font-mono resize-none transition shadow-2xs"
            />
          )}

          {activeChannel && (
            <div className="absolute bottom-3 right-3 text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100/95 dark:bg-slate-900/95 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 backdrop-blur-xs pointer-events-none">
              {activeChannel.signature || activeChannel.username}
            </div>
          )}
        </div>

        {/* Character Count & Telegram Limit Warning */}
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
          <div className="flex items-center gap-2">
            <span>
              {t.characters}: <strong className="text-slate-700 dark:text-slate-200">{charCount}</strong>
            </span>
            {isMediaActive && (
              <span className={`text-[11px] ${isCaptionOverLimit ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-400 dark:text-slate-500'}`}>
                {activeMediaType === 'video' ? t.videoLimitCaption : t.photoLimitCaption}
              </span>
            )}
            {!isMediaActive && isTextOverLimit && (
              <span className="text-[11px] text-red-500 dark:text-red-400 font-bold">{t.textLimitMsg}</span>
            )}
          </div>
          <button
            onClick={onOpenGuide}
            className="flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline text-[11px]"
          >
            <HelpCircle className="w-3 h-3" />
            <span>{t.guide}</span>
          </button>
        </div>

        {/* Caption Overflow warning & Quick Fit Button */}
        {isMediaActive && isCaptionOverLimit && (
          <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-200 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="shrink-0 text-amber-600 dark:text-amber-400 font-bold">⚠️</span>
              <span className="truncate">
                {lang === 'ru'
                  ? `Текст (${charCount} симв.) длиннее 1024 знаков — может разбиться на 2 сообщения!`
                  : `Matn (${charCount} belgi) 1024 dan oshgan — 2 ta xabarga bo‘linib ketishi mumkin!`}
              </span>
            </div>
            <button
              type="button"
              onClick={handleFitCaption}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[11px] font-semibold shadow-xs shrink-0 transition"
              title={lang === 'ru' ? 'Аккуратно обрезать текст по последней точке под лимит 1024' : 'Matnni 1024 belgiga moslash'}
            >
              {lang === 'ru' ? '⚡️ Уместить под медиа (<1024)' : '⚡️ Media ostiga moslash'}
            </button>
          </div>
        )}
      </div>

      {/* Prominent Status notification banner right above action buttons */}
      {publishStatus && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-start gap-2 my-2 shadow-xs animate-fadeIn ${
            publishStatus.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-300 dark:border-emerald-500 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/90 border-rose-300 dark:border-rose-500 text-rose-800 dark:text-rose-200'
          }`}
        >
          {publishStatus.type === 'success' ? (
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">
            <div className="font-semibold">{publishStatus.message}</div>
            {publishStatus.postUrl && (
              <a
                href={publishStatus.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 underline font-semibold"
              >
                <span>{lang === 'ru' ? 'Открыть пост в Telegram' : 'Postni Telegramda ochish'}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <button
            onClick={() => setPublishStatus(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Action Buttons Bar */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 mt-1 grid grid-cols-2 sm:grid-cols-4 gap-2 min-w-0 w-full">
        {/* 1. Copy for Telegram */}
        <button
          onClick={handleCopy}
          disabled={!activeContent}
          className={`flex items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs font-semibold transition border min-w-0 w-full ${
            copiedChannelId === activeChannel?.id
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-emerald-500/20 shadow-xs'
              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 dark:text-emerald-300 dark:border-emerald-800/60 disabled:opacity-40 shadow-xs'
          }`}
          title={t.copyForTelegram}
        >
          {copiedChannelId === activeChannel?.id ? (
            <>
              <Check className="w-4 h-4 shrink-0" />
              <span className="truncate min-w-0">{t.copiedSuccess}</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate min-w-0">{lang === 'ru' ? 'Скопировать результат' : 'Natijani nusxalash'}</span>
            </>
          )}
        </button>

        {/* 2. Open in Telegram directly */}
        <button
          onClick={handleTelegramShare}
          disabled={!activeContent}
          className="flex items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700/80 text-[11px] sm:text-xs font-semibold transition disabled:opacity-40 shadow-xs min-w-0 w-full"
          title={t.openInTelegram}
        >
          <ExternalLink className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="truncate min-w-0">{lang === 'ru' ? 'В Telegram' : 'Telegramda'}</span>
        </button>

        {/* 3. Schedule Publication ⏰ */}
        <button
          onClick={() => setIsScheduleModalOpen(true)}
          disabled={!activeContent}
          className="flex items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/80 text-[11px] sm:text-xs font-semibold transition disabled:opacity-40 shadow-xs min-w-0 w-full"
          title={t.scheduleBtn}
        >
          <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="truncate min-w-0">{t.scheduleBtn}</span>
        </button>

        {/* 4. Direct 1-Click Bot Publish */}
        <button
          onClick={handlePublishDirect}
          disabled={isPublishing || !activeContent}
          className="flex items-center justify-center gap-1.5 py-2.5 px-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] sm:text-xs font-semibold shadow-xs transition disabled:opacity-40 min-w-0 w-full"
          title={t.publishToChannel}
        >
          <Send className={`w-4 h-4 shrink-0 ${isPublishing ? 'animate-pulse' : ''}`} />
          <span className="truncate min-w-0">{isPublishing ? t.publishing : t.publishToChannel}</span>
        </button>
      </div>

      {/* Inline Link Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-4 text-slate-900 dark:text-white shadow-2xl relative">
            <h4 className="font-semibold text-sm mb-2.5 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{lang === 'ru' ? 'Вставить ссылку' : 'Havola kiritish'}</span>
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleApplyLink(linkUrlInput);
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  URL ({lang === 'ru' ? 'адрес ссылки' : 'havola manzili'}):
                </label>
                <input
                  type="url"
                  value={linkUrlInput}
                  onChange={(e) => setLinkUrlInput(e.target.value)}
                  placeholder="https://t.me/example"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 font-mono"
                  autoFocus
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowLinkModal(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 font-medium"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-xs"
                >
                  {lang === 'ru' ? 'Применить' : 'Qo‘llash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Schedule Modal */}
      {activeChannel && (
        <SchedulePostModal
          isOpen={isScheduleModalOpen}
          onClose={() => setIsScheduleModalOpen(false)}
          targetChannel={activeChannel}
          text={activeContent}
          photoUrl={customPhotoUrl}
          videoUrl={customVideoUrl}
          activeMediaType={activeMediaType}
          botToken={settings.botToken}
          lang={lang}
          onScheduledSuccess={(post) => {
            setPublishStatus({
              type: 'success',
              message:
                lang === 'ru'
                  ? `Пост успешно запланирован на ${new Date(post.scheduledAt).toLocaleString('ru-RU')}!`
                  : `Post muvaffaqiyatli ${new Date(post.scheduledAt).toLocaleString('uz-UZ')} vaqtiga rejalashtirildi!`,
            });
            if (onScheduleCreated) onScheduleCreated();
          }}
          onOpenQueue={() => {
            if (onOpenScheduled) onOpenScheduled();
          }}
        />
      )}

      {/* Full Size Image Preview Modal */}
      {previewModalUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setPreviewModalUrl(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-white/10 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-3 border-b border-white/10 text-white text-xs">
              <span className="font-medium">{lang === 'ru' ? 'Просмотр изображения' : 'Rasm ko‘rish'}</span>
              <div className="flex items-center gap-3">
                <a
                  href={previewModalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-400 hover:underline flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{lang === 'ru' ? 'В новой вкладке' : 'Yangi oynada'}</span>
                </a>
                <button
                  onClick={() => setPreviewModalUrl(null)}
                  className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-2 flex items-center justify-center min-h-[300px] max-h-[80vh]">
              <img
                src={previewModalUrl}
                alt="Full preview"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[78vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
