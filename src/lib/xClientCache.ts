export interface XCommunityDef {
  id: string;
  name: string;
  description: string;
  category: string;
  members: string;
  query: string;
  isCustom?: boolean;
}

export const X_COMMUNITIES_CATALOG: XCommunityDef[] = [
  { id: 'tech-br', name: 'Dev & IA Brasil', description: 'Inteligência artificial, LLMs, engenharia de software e novidades dev.', category: 'Tecnologia', members: '148k', query: 'OpenAI IA tecnologia programacao' },
  { id: 'futebol', name: 'Futebol & Brasileirão', description: 'Gols, lances, contratações, tabela e resenha pós-rodada.', category: 'Esportes', members: '412k', query: 'futebol brasileirao flamengo palmeiras' },
  { id: 'ciencia', name: 'Ciência & Espaço', description: 'NASA, SpaceX, astronomia, física e descobertas científicas.', category: 'Ciência', members: '295k', query: 'NASA SpaceX astronomia ciencia' },
  { id: 'cinema', name: 'Cinema & Séries', description: 'Trailers, estreias, críticas, bastidores e teorias de filmes e séries.', category: 'Cultura', members: '184k', query: 'filmes series trailers cinema' },
  { id: 'games', name: 'Games & E-sports', description: 'Lançamentos de jogos, mods, PlayStation, Xbox, Nintendo e PC.', category: 'Games', members: '360k', query: 'games jogos GTA PlayStation Nintendo' },
  { id: 'brasil-news', name: 'Brasil Tempo Real', description: 'Principais notícias, plantão, economia e acontecimentos do país.', category: 'Brasil', members: '520k', query: 'brasil noticias hoje urgente' },
  { id: 'musica', name: 'Música & Shows', description: 'Lançamentos, álbuns, festivais, pop, rock, rap e sertanejo.', category: 'Cultura', members: '231k', query: 'musica album show lancamento' },
  { id: 'f1', name: 'Fórmula 1 & Automobilismo', description: 'Treinos, classificação, estratégia de boxes e bastidores da F1.', category: 'Esportes', members: '176k', query: 'Formula 1 F1 corrida piloto' },
  { id: 'financas', name: 'Finanças & Mercado', description: 'Bolsa, cripto, macroeconomia, dólar e educação financeira.', category: 'Negócios', members: '204k', query: 'economia bolsa dolar bitcoin mercado' },
  { id: 'design', name: 'Design & UI/UX', description: 'Interfaces, tipografia, motion design, branding e referências visuais.', category: 'Tecnologia', members: '98k', query: 'design UI UX interface figma' },
  { id: 'anime', name: 'Anime & Mangá', description: 'Episódios semanais, mangás, estúdios japoneses e discussões.', category: 'Cultura', members: '264k', query: 'anime manga one piece jujutsu' },
  { id: 'memes', name: 'Humor & Memes BR', description: 'Os melhores memes, virais e comentários engraçados da timeline.', category: 'Humor', members: '615k', query: 'meme humor brasil viral' },
  { id: 'programacao', name: 'Programação & Open Source', description: 'TypeScript, Python, Rust, Linux, GitHub e arquitetura web.', category: 'Tecnologia', members: '132k', query: 'github javascript python linux codigo' },
  { id: 'nba', name: 'Basquete & NBA', description: 'Jogadas, playoffs, estatísticas e notícias da NBA e NBB.', category: 'Esportes', members: '158k', query: 'NBA basquete lakers celtics' },
  { id: 'marvel-dc', name: 'Marvel, DC & HQs', description: 'Quadrinhos, teorias do multiverso, trailers e notícias de heróis.', category: 'Cultura', members: '245k', query: 'Marvel Avengers DC Batman quadrinhos' },
  { id: 'fotografia', name: 'Fotografia & Vídeo', description: 'Dicas de câmera, edição, composição e galerias de fotos.', category: 'Arte', members: '87k', query: 'fotografia camera foto cinema' },
  { id: 'saude', name: 'Saúde, Treino & Nutrição', description: 'Musculação, corrida, bem-estar, sono e alimentação saudável.', category: 'Estilo de Vida', members: '142k', query: 'saude treino corrida academia nutricao' },
  { id: 'culinaria', name: 'Culinária & Receitas', description: 'Pratos rápidos, churrasco, cafeterias e gastronomia pelo mundo.', category: 'Estilo de Vida', members: '119k', query: 'receita culinaria comida cafe' },
  { id: 'mundo', name: 'Geopolítica & Mundo', description: 'Análises internacionais, tecnologia global e fatos do exterior.', category: 'Brasil', members: '193k', query: 'world news international geopolitica' },
  { id: 'hardware', name: 'PC Hardware & Smartphones', description: 'GPUs, notebooks, iPhone, Android e comparativos de desempenho.', category: 'Tecnologia', members: '169k', query: 'iPhone Android NVIDIA GPU hardware' },
  { id: 'educacao', name: 'Estudos, Livros & Carreira', description: 'Dicas de leitura, produtividade, idiomas e mercado de trabalho.', category: 'Educação', members: '112k', query: 'livros leitura carreira estudos' },
  { id: 'viagem', name: 'Viagens & Destinos', description: 'Roteiros, passagens, dicas de viagem e lugares incríveis.', category: 'Estilo de Vida', members: '134k', query: 'viagem destino turismo roteiro' }
];

export interface CachedFeedEntry {
  tweets: any[];
  matchedAccounts?: any[];
  profileInfo?: any | null;
  nextCursor?: string;
  searchTotalCount?: number;
  searchHasMore?: boolean;
  ts: number;
}

export interface CachedThreadEntry {
  tweet: any | null;
  thread: any[];
  replies: any[];
  nextCursor: string;
  hasMore: boolean;
  ts: number;
}

const feedCache = new Map<string, CachedFeedEntry>();
const threadCache = new Map<string, CachedThreadEntry>();
const threadInFlight = new Map<string, Promise<CachedThreadEntry | null>>();

export const CLIENT_FEED_TTL_MS = 90_000;
export const CLIENT_THREAD_TTL_MS = 120_000;

export function getCachedXFeed(key: string): CachedFeedEntry | null {
  return feedCache.get(key) || null;
}

export function setCachedXFeed(key: string, entry: Omit<CachedFeedEntry, 'ts'>): void {
  if (feedCache.size >= 80) {
    const firstKey = feedCache.keys().next().value;
    if (firstKey) feedCache.delete(firstKey);
  }
  feedCache.set(key, { ...entry, ts: Date.now() });
}

export function getCachedXThread(url: string, sort: 'relevant' | 'recent'): CachedThreadEntry | null {
  if (!url) return null;
  return threadCache.get(`${url}|${sort}`) || null;
}

export function setCachedXThread(url: string, sort: 'relevant' | 'recent', entry: Omit<CachedThreadEntry, 'ts'>): void {
  if (!url) return;
  const k = `${url}|${sort}`;
  if (threadCache.size >= 150) {
    const firstKey = threadCache.keys().next().value;
    if (firstKey) threadCache.delete(firstKey);
  }
  threadCache.set(k, { ...entry, ts: Date.now() });
}

export async function fetchXThreadCached(
  url: string,
  sort: 'relevant' | 'recent',
  options?: { force?: boolean }
): Promise<CachedThreadEntry | null> {
  if (!url || !url.includes('/status/')) return null;
  const k = `${url}|${sort}`;
  const existing = threadCache.get(k);
  if (!options?.force && existing && Date.now() - existing.ts < CLIENT_THREAD_TTL_MS) {
    return existing;
  }

  const inflight = threadInFlight.get(k);
  if (inflight) return inflight;

  const p = fetch(`/api/x/status?url=${encodeURIComponent(url)}&sort=${sort}`)
    .then(r => r.json())
    .then(data => {
      if (!data?.success) return null;
      const entry: CachedThreadEntry = {
        tweet: data.tweet || null,
        thread: Array.isArray(data.thread) ? data.thread : [],
        replies: Array.isArray(data.replies) ? data.replies : [],
        nextCursor: String(data.nextCursor || ''),
        hasMore: Boolean(data.hasMore && data.nextCursor),
        ts: Date.now()
      };
      setCachedXThread(url, sort, entry);
      return entry;
    })
    .catch(() => null)
    .finally(() => {
      threadInFlight.delete(k);
    });

  threadInFlight.set(k, p);
  return p;
}

export function prefetchXThread(url: string, sort: 'relevant' | 'recent' = 'relevant'): void {
  if (!url || !url.includes('/status/')) return;
  const k = `${url}|${sort}`;
  const existing = threadCache.get(k);
  if (existing && Date.now() - existing.ts < CLIENT_THREAD_TTL_MS) return;
  if (threadInFlight.has(k)) return;
  void fetchXThreadCached(url, sort);
}
