import { VideoBookmark } from '../types';

export interface VideoMetadata {
  isVideo: boolean;
  type: 'youtube' | 'vimeo' | 'dailymotion' | 'mp4' | 'shorts' | 'tiktok' | 'x' | 'generic_video';
  id?: string;
  url?: string;
  title: string;
  channelOrAuthor: string;
  duration: string;
  resolution: string;
  thumbnailUrl: string;
  previewGifUrl?: string;
  previewFrames?: string[];
}

export interface ResolvedVideoEmbed {
  type: 'youtube' | 'pornhub' | 'xvideos' | 'xnxx' | 'xhamster' | 'redtube' | 'youporn' | 'spankbang' | 'vimeo' | 'dailymotion' | 'direct_file' | 'x' | 'generic';
  provider: string;
  id?: string;
  embedUrl: string;
  proxyEmbedUrl: string;
  isDirectMedia: boolean;
}

export function extractYouTubeId(urlOrId?: string): string | null {
  if (!urlOrId) return null;
  let str = String(urlOrId).trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;

  try {
    if (str.includes('url=')) {
      const match = str.match(/url=([^&]+)/);
      if (match) {
        str = decodeURIComponent(match[1]);
        if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
      }
    }
  } catch {}

  const imgMatch = str.match(/(?:ytimg\.com\/vi\/|img\.youtube\.com\/vi\/)([a-zA-Z0-9_-]{11})/);
  if (imgMatch) return imgMatch[1];

  const vParamMatch = str.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (vParamMatch) return vParamMatch[1];

  const youtuBeMatch = str.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (youtuBeMatch) return youtuBeMatch[1];

  const pathMatch = str.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
  if (pathMatch) return pathMatch[1];

  const genMatch = str.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/);
  if (genMatch) return genMatch[1];

  return null;
}

export function resolveVideoEmbed(url: string, timestampSeconds = 0): ResolvedVideoEmbed {
  if (!url) {
    return {
      type: 'generic',
      provider: 'Web Video',
      embedUrl: '',
      proxyEmbedUrl: '',
      isDirectMedia: false
    };
  }

  const cleanUrl = url.trim();

  // 1. YouTube
  const ytId = extractYouTubeId(cleanUrl);
  if (ytId) {
    const timeParam = timestampSeconds > 0 ? `&start=${timestampSeconds}` : '';
    const ytEmbed = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0${timeParam}`;
    return {
      type: 'youtube',
      provider: 'YouTube',
      id: ytId,
      embedUrl: ytEmbed,
      proxyEmbedUrl: ytEmbed,
      isDirectMedia: false
    };
  }

  try {
    const urlObj = new URL(cleanUrl.startsWith('http') ? cleanUrl : `https://${cleanUrl}`);
    const hostname = urlObj.hostname.toLowerCase();
    const pathname = urlObj.pathname;
    const fullUrl = urlObj.toString();

    // 2. Direct Video Files (.mp4, .webm, .ogg, .mov, .m3u8)
    if (pathname.endsWith('.mp4') || pathname.endsWith('.webm') || pathname.endsWith('.ogv') || pathname.endsWith('.mov') || pathname.endsWith('.m3u8')) {
      return {
        type: 'direct_file',
        provider: 'Arquivo de Vídeo',
        embedUrl: fullUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
        isDirectMedia: true
      };
    }

    // 3. Pornhub (pornhub.com, es.pornhub.com, fr.pornhub.com, etc.)
    if (hostname.includes('pornhub.com')) {
      let viewkey = urlObj.searchParams.get('viewkey');
      if (!viewkey && pathname.includes('/embed/')) {
        viewkey = pathname.split('/embed/')[1].split('/')[0].split('?')[0];
      }
      if (!viewkey) {
        const m = fullUrl.match(/viewkey=([a-zA-Z0-9]+)/);
        if (m) viewkey = m[1];
      }
      const embedUrl = viewkey ? `https://www.pornhub.com/embed/${viewkey}` : fullUrl;
      return {
        type: 'pornhub',
        provider: 'Pornhub',
        id: viewkey || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 4. XVideos
    if (hostname.includes('xvideos.com')) {
      const match = pathname.match(/\/video(\d+)\//) || pathname.match(/\/video\.([a-zA-Z0-9_]+)\//) || fullUrl.match(/video(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.xvideos.com/embedframe/${id}` : fullUrl;
      return {
        type: 'xvideos',
        provider: 'XVideos',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 5. XNXX
    if (hostname.includes('xnxx.com')) {
      const match = pathname.match(/\/video-([0-9a-zA-Z]+)\//) || fullUrl.match(/video-([0-9a-zA-Z]+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.xnxx.com/embedframe/${id}` : fullUrl;
      return {
        type: 'xnxx',
        provider: 'XNXX',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 6. xHamster
    if (hostname.includes('xhamster.com')) {
      const match = pathname.match(/\/videos\/[^\/]+-(\d+)/) || pathname.match(/\/videos\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://xhamster.com/xembed.php?video=${id}` : fullUrl;
      return {
        type: 'xhamster',
        provider: 'xHamster',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 7. RedTube
    if (hostname.includes('redtube.com')) {
      const match = pathname.match(/\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://embed.redtube.com/?id=${id}` : fullUrl;
      return {
        type: 'redtube',
        provider: 'RedTube',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 8. YouPorn
    if (hostname.includes('youporn.com')) {
      const match = pathname.match(/\/watch\/(\d+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.youporn.com/embed/${id}` : fullUrl;
      return {
        type: 'youporn',
        provider: 'YouPorn',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 9. SpankBang
    if (hostname.includes('spankbang.com')) {
      const match = pathname.match(/\/([a-zA-Z0-9]+)\/video/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://spankbang.com/${id}/embed/` : fullUrl;
      return {
        type: 'spankbang',
        provider: 'SpankBang',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 10. Vimeo
    if (hostname.includes('vimeo.com')) {
      const id = pathname.replace(/^\//, '').split('/')[0] || '';
      const embedUrl = id ? `https://player.vimeo.com/video/${id}?autoplay=1` : fullUrl;
      return {
        type: 'vimeo',
        provider: 'Vimeo',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 11. Dailymotion
    if (hostname.includes('dailymotion.com') || hostname.includes('dai.ly')) {
      const match = pathname.match(/\/video\/([a-zA-Z0-9]+)/) || pathname.match(/\/([a-zA-Z0-9]+)/);
      const id = match ? match[1] : '';
      const embedUrl = id ? `https://www.dailymotion.com/embed/video/${id}?autoplay=1` : fullUrl;
      return {
        type: 'dailymotion',
        provider: 'Dailymotion',
        id: id || undefined,
        embedUrl,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(embedUrl)}`,
        isDirectMedia: false
      };
    }

    // 12. Twitter / X
    if (hostname.includes('twitter.com') || hostname.includes('x.com')) {
      const match = pathname.match(/\/([^\/]+)\/status\/(\d+)/);
      const id = match ? match[2] : '';
      return {
        type: 'x',
        provider: 'X (Twitter)',
        id: id || undefined,
        embedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
        proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
        isDirectMedia: false
      };
    }

    return {
      type: 'generic',
      provider: hostname.replace(/^www\./, ''),
      embedUrl: fullUrl,
      proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(fullUrl)}`,
      isDirectMedia: false
    };
  } catch {
    return {
      type: 'generic',
      provider: 'Web Video',
      embedUrl: cleanUrl,
      proxyEmbedUrl: `/api/proxy?url=${encodeURIComponent(cleanUrl)}`,
      isDirectMedia: false
    };
  }
}

export function detectVideoMetadata(url: string, pageTitle?: string): VideoMetadata | null {
  if (!url) return null;

  try {
    const ytId = extractYouTubeId(url);
    if (ytId) {
      const isShorts = url.includes('/shorts/');
      const hqThumb = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
      const cleanTitle = pageTitle && !pageTitle.toLowerCase().includes('youtube') 
        ? pageTitle 
        : `Vídeo do YouTube (${ytId})`;

      return {
        isVideo: true,
        type: isShorts ? 'shorts' : 'youtube',
        id: ytId,
        title: cleanTitle,
        channelOrAuthor: 'YouTube Creator',
        duration: isShorts ? '0:58' : '14:20',
        resolution: '4K / 1080p',
        thumbnailUrl: hqThumb,
        // High quality animated GIF combining Começo (hq1), Meio (hq2), Fim (hq3) e Capa (hqdefault)
        previewGifUrl: `/api/video-gif?id=${ytId}&thumb=${encodeURIComponent(hqThumb)}&title=${encodeURIComponent(cleanTitle)}`,
        previewFrames: [
          `https://img.youtube.com/vi/${ytId}/hq1.jpg`,
          `https://img.youtube.com/vi/${ytId}/hq2.jpg`,
          `https://img.youtube.com/vi/${ytId}/hq3.jpg`,
          `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
        ]
      };
    }

    const urlObj = new URL(url.startsWith('http') ? url : `https://${url}`);
    const hostname = urlObj.hostname.toLowerCase();
    const pathname = urlObj.pathname;
    const cleanTitle = pageTitle || hostname.replace(/^www\./, '');

    // 2. Vimeo
    if (hostname.includes('vimeo.com')) {
      const vimeoId = pathname.split('/')[1] || '';
      return {
        isVideo: true,
        type: 'vimeo',
        id: vimeoId,
        title: cleanTitle,
        channelOrAuthor: 'Vimeo Creator',
        duration: '08:45',
        resolution: '4K Ultra HD',
        thumbnailUrl: '',
        previewGifUrl: `/api/video-gif?url=${encodeURIComponent(url)}&title=${encodeURIComponent(cleanTitle)}`,
        previewFrames: []
      };
    }

    // 2.5 Twitter / X Tweet Video
    if (hostname.includes('twitter.com') || hostname.includes('x.com')) {
      const match = pathname.match(/\/([^\/]+)\/status\/(\d+)/);
      if (match) {
        const username = match[1];
        const tweetId = match[2];
        return {
          isVideo: true,
          type: 'x',
          id: tweetId,
          title: pageTitle && !pageTitle.toLowerCase().includes('twitter') ? pageTitle : `Vídeo no X (@${username})`,
          channelOrAuthor: `@${username}`,
          duration: '0:45',
          resolution: '4K / 1080p',
          thumbnailUrl: '',
          previewGifUrl: `/api/video-gif?url=${encodeURIComponent(url)}&title=${encodeURIComponent(pageTitle || 'X Video')}`,
          previewFrames: []
        };
      }
    }

    // 3. Direct video files (.mp4, .webm, .mkv, .mov) or web video portals (Pornhub, Dailymotion, etc.)
    const isVideoFile = pathname.endsWith('.mp4') || pathname.endsWith('.webm') || pathname.endsWith('.mov');
    const hasVideoQuery = url.toLowerCase().includes('video') || 
                          url.toLowerCase().includes('watch') || 
                          url.toLowerCase().includes('stream') || 
                          url.toLowerCase().includes('view_video') ||
                          url.toLowerCase().includes('clip');

    if (isVideoFile || hasVideoQuery) {
      return {
        isVideo: true,
        type: 'generic_video',
        title: cleanTitle,
        channelOrAuthor: urlObj.hostname.replace(/^www\./, ''),
        duration: '10:00',
        resolution: '1080p 60fps',
        thumbnailUrl: '',
        previewGifUrl: `/api/video-gif?url=${encodeURIComponent(url)}&title=${encodeURIComponent(cleanTitle)}`,
        previewFrames: []
      };
    }

    return null;
  } catch (e) {
    return null;
  }
}

// Fetch authentic metadata, real cover thumbnails and duration from backend
export async function fetchVideoMetadataOnline(url: string, pageTitle?: string): Promise<VideoMetadata | null> {
  try {
    const res = await fetch(`/api/extract-video-info?url=${encodeURIComponent(url)}`);
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.isVideo) {
        return {
          isVideo: true,
          type: data.type || 'generic_video',
          id: data.id,
          title: (pageTitle && !pageTitle.includes('http')) ? pageTitle : data.title,
          channelOrAuthor: data.channelOrAuthor || 'Web Video',
          duration: data.duration || '10:00',
          resolution: data.resolution || '1080p',
          thumbnailUrl: data.thumbnailUrl || '',
          previewGifUrl: data.previewGifUrl || `/api/video-gif?url=${encodeURIComponent(url)}`,
          previewFrames: data.previewFrames || []
        };
      }
    }
  } catch {}
  return detectVideoMetadata(url, pageTitle);
}

// Preset library of curated trending & educational videos with dynamic GIF previews ready for instant bookmarking
export const CURATED_DEMO_VIDEOS: Omit<VideoBookmark, 'id' | 'createdAt'>[] = [
  {
    type: 'video',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Rick Astley - Never Gonna Give You Up (Official Music Video 4K Remaster)',
    channelOrAuthor: 'Rick Astley Official',
    duration: '03:33',
    resolution: '4K Ultra HD',
    thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    previewGifUrl: '/api/video-gif?id=dQw4w9WgXcQ',
    previewFrames: [
      'https://img.youtube.com/vi/dQw4w9WgXcQ/hq1.jpg',
      'https://img.youtube.com/vi/dQw4w9WgXcQ/hq2.jpg',
      'https://img.youtube.com/vi/dQw4w9WgXcQ/hq3.jpg',
      'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    ],
    tags: ['Música', 'Clássico', '80s', '4K'],
    timestampSeconds: 45,
    notes: 'Momento icônico aos 00:45 do refrão',
    watchedCount: 12,
    isFavorite: true
  },
  {
    type: 'video',
    url: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (Ultra HD Wildlife & Nature Documentary)',
    channelOrAuthor: 'Jacob + Katie Schwarz',
    duration: '05:15',
    resolution: '4K 60fps HDR',
    thumbnailUrl: 'https://img.youtube.com/vi/LXb3EKWsInQ/hqdefault.jpg',
    previewGifUrl: '/api/video-gif?id=LXb3EKWsInQ',
    previewFrames: [
      'https://img.youtube.com/vi/LXb3EKWsInQ/hq1.jpg',
      'https://img.youtube.com/vi/LXb3EKWsInQ/hq2.jpg',
      'https://img.youtube.com/vi/LXb3EKWsInQ/hq3.jpg',
      'https://img.youtube.com/vi/LXb3EKWsInQ/hqdefault.jpg'
    ],
    tags: ['Natureza', '4K HDR', 'Documentário', 'Relax'],
    timestampSeconds: 120,
    notes: 'Tomada incrível dos tucanos e cachoeira',
    watchedCount: 7,
    isFavorite: true
  },
  {
    type: 'video',
    url: 'https://www.youtube.com/watch?v=EngW7tLk6R8',
    title: 'Telescópio Espacial James Webb: As Maiores Revelações do Universo Profundo',
    channelOrAuthor: 'NASA & Ciência Todo Dia',
    duration: '22:40',
    resolution: '1080p 60fps',
    thumbnailUrl: 'https://img.youtube.com/vi/EngW7tLk6R8/hqdefault.jpg',
    previewGifUrl: '/api/video-gif?id=EngW7tLk6R8',
    previewFrames: [
      'https://img.youtube.com/vi/EngW7tLk6R8/hq1.jpg',
      'https://img.youtube.com/vi/EngW7tLk6R8/hq2.jpg',
      'https://img.youtube.com/vi/EngW7tLk6R8/hq3.jpg',
      'https://img.youtube.com/vi/EngW7tLk6R8/hqdefault.jpg'
    ],
    tags: ['Espaço', 'Astronomia', 'Ciência', 'Webb'],
    timestampSeconds: 310,
    notes: 'Explicação sobre a lente gravitacional e nebulosas',
    watchedCount: 4,
    isFavorite: true
  },
  {
    type: 'video',
    url: 'https://www.youtube.com/watch?v=bMknfKXIFA8',
    title: 'React 19 & Next.js Completo do Zero ao Avançado (Guia Prático)',
    channelOrAuthor: 'DevMaster Tech',
    duration: '48:12',
    resolution: '1080p',
    thumbnailUrl: 'https://img.youtube.com/vi/bMknfKXIFA8/hqdefault.jpg',
    previewGifUrl: '/api/video-gif?id=bMknfKXIFA8',
    previewFrames: [
      'https://img.youtube.com/vi/bMknfKXIFA8/hq1.jpg',
      'https://img.youtube.com/vi/bMknfKXIFA8/hq2.jpg',
      'https://img.youtube.com/vi/bMknfKXIFA8/hq3.jpg',
      'https://img.youtube.com/vi/bMknfKXIFA8/hqdefault.jpg'
    ],
    tags: ['Programação', 'React', 'TypeScript', 'Frontend'],
    timestampSeconds: 840,
    notes: 'Exemplo do hook useActionState e otimizações',
    watchedCount: 15,
    isFavorite: true
  }
];
