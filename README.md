# OmniBrowse Pro

Navegador web avançado (React + Vite + Express) com Google Search, **Visão geral criada por IA (Gemini)**, abas inteligentes, bloqueador de anúncios nativo, histórico categorizado, favoritos com capas animadas e **Nexus (X + Reddit + YouTube)**.

## Publicar com URL pública (`https://...`)

Este projeto possui backend em Node.js/Express e suporte opcional a Chromium headless, portanto deve ser publicado em uma plataforma com suporte a containers/Node (não apenas GitHub Pages).

### Opção 1: Render (via Blueprint)
1. Acesse [render.com](https://render.com) e crie uma conta ou faça login com GitHub.
2. Clique em **New +** → **Blueprint** e selecione este repositório (`Aigoogle`).
3. O arquivo `render.yaml` será detectado automaticamente.
4. Na variável de ambiente `GEMINI_API_KEY`, cole sua chave do Google AI Studio (ou deixe em branco para rodar sem recursos de IA).
5. Clique em **Apply** e aguarde o build Docker finalizar para receber sua URL pública `https://...`.

> Nota: no plano gratuito do Render, a memória é limitada (512 MB), então recursos de navegador ao vivo com Chromium funcionam melhor no plano Starter/Railway/Cloud Run.

### Opção 2: Railway
1. Acesse [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** → selecione `Aigoogle`.
2. O Railway detecta o `Dockerfile` automaticamente.
3. Em **Variables**, adicione:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=<sua_chave_do_google_ai_studio>`
4. Em **Settings → Networking**, clique em **Generate Domain** para obter a URL pública.

### Opção 3: Google Cloud Run
```bash
gcloud run deploy omnibrowse-pro \
  --source . \
  --region southamerica-east1 \
  --allow-unauthenticated \
  --memory 2Gi \
  --set-env-vars "NODE_ENV=production,GEMINI_API_KEY=SUA_CHAVE_AQUI"
```

## Rodar localmente

```bash
npm install
cp .env.example .env
# Edite .env e preencha GEMINI_API_KEY
npm run dev
```

Ou em modo de produção:

```bash
npm run build
npm start
```

O servidor escuta na porta definida por `PORT` (padrão `3000`).

## Segurança
- Nunca faça commit do arquivo `.env` nem da pasta `data/` (ambos estão no `.gitignore`).
- Se sua chave do Gemini já tiver sido compartilhada publicamente ou em chat, gere uma nova chave no Google AI Studio.
