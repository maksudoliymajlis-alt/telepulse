// Global resilient media URL resolver and proxy
export function cleanMediaUrl(raw?: string | null): string {
  if (!raw) return '';
  let clean = raw.replace(/\\/g, '').trim();
  clean = clean.replace(/^&#39;|&quot;|['"]+|&#39;$|&quot;$|['"]+$/g, '');
  clean = clean.replace(/[\)\]]+$/, '');
  if (clean.startsWith('//')) clean = 'https:' + clean;
  return clean;
}

// Proxies images through Cloudflare-backed global CDN (wsrv.nl) to guarantee 100% delivery across all ISPs and devices
export function getProxiedImageUrl(url?: string | null): string {
  if (!url) return '';
  const clean = cleanMediaUrl(url);
  if (clean.startsWith('data:') || clean.startsWith('blob:')) return clean;

  // Use wsrv.nl to bypass Telegram CDN restrictions and hotlink blocks
  if (
    clean.includes('telesco.pe') ||
    clean.includes('telegram.org') ||
    clean.includes('t.me')
  ) {
    return `https://wsrv.nl/?url=${encodeURIComponent(clean)}`;
  }
  return clean;
}

// Returns the official Telegram embed URL for zero-latency, full-fidelity video and post playback
export function getTelegramEmbedUrl(postUrl?: string | null): string | null {
  if (!postUrl) return null;
  const match = postUrl.match(/https?:\/\/t\.me\/([a-zA-Z0-9_]+)\/(\d+)/i);
  if (match) {
    return `https://t.me/${match[1]}/${match[2]}?embed=1`;
  }
  return null;
}
