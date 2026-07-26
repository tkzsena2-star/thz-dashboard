/**
 * THZ TikTok Dashboard — API Server  v3  (Puppeteer)
 * ─────────────────────────────────────────────────────────────────────────────
 * Usa Chrome real (headless) para buscar dados do TikTok sem ser bloqueado.
 * Mantém cache de 60s e persiste o último resultado em .last_data.json.
 *
 * Endpoints:
 *   GET  /api/tiktok          → dados do perfil (com cache)
 *   GET  /api/tiktok?force=1  → ignora cache, busca agora
 *   GET  /api/health          → status do servidor
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

const express     = require('express');
const cors        = require('cors');
const NodeCache   = require('node-cache');
const puppeteer   = require('puppeteer-core');
const path        = require('path');
const fs          = require('fs');

const app      = express();
const PORT     = 3001;
const USERNAME = 'thz_oficial1';
const CACHE_TTL = 60; // segundos

// ── Chrome path ───────────────────────────────────────────────────────────────
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const cache     = new NodeCache({ stdTTL: CACHE_TTL });
const SAVE_FILE = path.join(__dirname, '.last_data.json');

app.use(cors());
app.use(express.static(__dirname));

// ── Histórico em memória ──────────────────────────────────────────────────────
let history = [];
function pushHistory(followers) {
  const now   = new Date();
  const label = now.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' })
              + ' ' + now.toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' });
  const last  = history[history.length - 1];
  if (last && last.followers === followers) {
    last.label = label; return;
  }
  history.push({ label, followers });
  if (history.length > 50) history.shift();
}

// ── Persistência ─────────────────────────────────────────────────────────────
function saveData(d) {
  try { fs.writeFileSync(SAVE_FILE, JSON.stringify(d, null, 2)); } catch (_) {}
}
function loadSaved() {
  try { return JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')); } catch (_) { return null; }
}

// ─────────────────────────────────────────────────────────────────────────────
// FETCH com Puppeteer (Chrome real headless)
// ─────────────────────────────────────────────────────────────────────────────
async function fetchWithPuppeteer(username) {
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--window-size=1280,800',
      ],
    });

    const page = await browser.newPage();

    // Esconde sinais de automação
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });

    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    );
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'pt-BR,pt;q=0.9' });

    const url = `https://www.tiktok.com/@${username}`;
    console.log(`  → Abrindo ${url} ...`);

    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 });

    // Aguarda o elemento de stats carregar
    await page.waitForSelector('[data-e2e="followers-count"], strong[title]', {
      timeout: 15_000,
    }).catch(() => {});

    // Extrai dados do window.__NEXT_DATA__ ou do DOM
    const data = await page.evaluate((uname) => {
      // converte "1.2K" → número (disponível dentro do evaluate)
      function parseK(s) {
        if (!s) return 0;
        s = s.replace(/,/g, '').trim();
        if (s.endsWith('M')) return Math.round(parseFloat(s) * 1_000_000);
        if (s.endsWith('K') || s.endsWith('k')) return Math.round(parseFloat(s) * 1_000);
        return parseInt(s) || 0;
      }

      // ── Extrai lista de vídeos do DOM ────────────────────────────────────
      function extractVideos() {
        const items = document.querySelectorAll('[data-e2e="user-post-item"]');
        const result = [];
        items.forEach((item, i) => {
          // título/descrição — tenta várias seletores
          const desc = item.querySelector('[data-e2e="video-desc"]')?.textContent?.trim()
                    || item.querySelector('p')?.textContent?.trim()
                    || `Vídeo ${i + 1}`;
          // views — contador exibido sobre o thumb
          const viewsRaw = item.querySelector('[data-e2e="video-views"]')?.textContent?.trim()
                        || item.querySelector('.video-count strong')?.textContent?.trim()
                        || item.querySelector('strong')?.textContent?.trim()
                        || '0';
          // data de publicação (pode não estar presente)
          const dateEl = item.querySelector('time') || item.querySelector('[class*="date"]');
          const date   = dateEl?.textContent?.trim() || null;
          // link do vídeo
          const link   = item.querySelector('a')?.href || null;

          result.push({
            index:    i + 1,
            title:    desc.length > 60 ? desc.slice(0, 60) + '…' : desc,
            views:    parseK(viewsRaw),
            date:     date,
            link:     link,
          });
        });
        return result;
      }

      // Tenta pegar do JSON embutido
      const scripts = document.querySelectorAll('script[id="__UNIVERSAL_DATA_FOR_REHYDRATION__"]');
      for (const s of scripts) {
        try {
          const json   = JSON.parse(s.textContent);
          const detail = json?.['__DEFAULT_SCOPE__']?.['webapp.user-detail'];
          const info   = detail?.userInfo;
          if (info?.stats) {
            return {
              followers: info.stats.followerCount,
              following: info.stats.followingCount,
              likes:     info.stats.heartCount,
              videos:    info.stats.videoCount,
              nickname:  info.user.nickname,
              avatar:    info.user.avatarThumb,
              verified:  info.user.verified,
              signature: info.user.signature,
              videosData: extractVideos(),
            };
          }
        } catch (_) {}
      }

      // Fallback: pega do DOM diretamente
      const fol = document.querySelector('[data-e2e="followers-count"]')?.textContent?.trim();
      const lik = document.querySelector('[data-e2e="likes-count"]')?.textContent?.trim();
      const vid = document.querySelector('[data-e2e="video-count"]')?.textContent?.trim() ||
                  document.querySelectorAll('[data-e2e="user-post-item"]').length;
      const nick = document.querySelector('[data-e2e="user-title"]')?.textContent?.trim() || uname;
      const ava  = document.querySelector('[data-e2e="user-avatar"] img')?.src || null;
      const bio  = document.querySelector('[data-e2e="user-bio"]')?.textContent?.trim() || '';

      if (!fol) return null;

      return {
        followers:  parseK(fol),
        following:  null,
        likes:      parseK(lik),
        videos:     typeof vid === 'number' ? vid : parseK(vid),
        nickname:   nick,
        avatar:     ava,
        verified:   false,
        signature:  bio,
        videosData: extractVideos(),
      };
    }, username);

    if (!data) throw new Error('Não foi possível extrair dados do DOM');

    return { ...data, source: 'puppeteer', videosData: data.videosData || [] };

  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ENDPOINT /api/tiktok
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/tiktok', async (req, res) => {
  const force = req.query.force === '1';

  if (!force) {
    const cached = cache.get(USERNAME);
    if (cached) return res.json({ ...cached, cached: true });
  }

  let raw = null;
  try {
    console.log(`\n[${new Date().toLocaleTimeString('pt-BR')}] Buscando dados...`);
    raw = await fetchWithPuppeteer(USERNAME);
    console.log(`✅ ${raw.followers} seguidores · ${raw.likes} curtidas · ${raw.videos} vídeos`);
  } catch (err) {
    console.error('❌ Puppeteer:', err.message);
    const saved = loadSaved();
    if (saved) {
      console.warn('⚠️  Retornando dados salvos (offline fallback)');
      return res.json({ ...saved, cached: true, stale: true });
    }
    return res.status(503).json({ error: 'Não foi possível buscar os dados. Tente novamente.' });
  }

  const eng = raw.followers > 0
    ? parseFloat(((raw.likes / raw.followers) * 100).toFixed(1))
    : 0;

  pushHistory(raw.followers);

  const videosData = raw.videosData || [];
  const totalViews = videosData.reduce((sum, v) => sum + (v.views || 0), 0);

  const response = {
    username:    USERNAME,
    nickname:    raw.nickname   || 'THZ',
    avatar:      raw.avatar     || null,
    verified:    raw.verified   || false,
    bio:         raw.signature  || '',
    followers:   raw.followers,
    following:   raw.following,
    likes:       raw.likes,
    videos:      raw.videos,
    totalViews,
    videosData,
    engagement:  eng,
    source:      raw.source,
    updatedAt:   new Date().toISOString(),
    history,
    cached:      false,
  };

  cache.set(USERNAME, response);
  saveData(response);

  res.json(response);
});

// ─────────────────────────────────────────────────────────────────────────────
// ENDPOINT /api/avatar  — proxy para imagens do TikTok CDN
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/avatar', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).send('url param required');
  try {
    const axios = require('axios');
    const resp = await axios.get(url, {
      responseType: 'arraybuffer',
      headers: { 'Referer': 'https://www.tiktok.com/', 'User-Agent': 'Mozilla/5.0' },
      timeout: 8000,
    });
    res.set('Content-Type', resp.headers['content-type'] || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=300');
    res.send(resp.data);
  } catch {
    res.redirect(`https://ui-avatars.com/api/?name=THZ&background=fe2c55&color=fff&bold=true`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ENDPOINT /api/health
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), port: PORT });
});

// ─────────────────────────────────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.clear();
  console.log('');
  console.log('  ╔═══════════════════════════════════════════════════╗');
  console.log('  ║    THZ Dashboard — API Server rodando! 🚀        ║');
  console.log(`  ║    Dashboard : http://localhost:${PORT}               ║`);
  console.log(`  ║    API       : http://localhost:${PORT}/api/tiktok    ║`);
  console.log('  ║                                                   ║');
  console.log('  ║    A primeira busca usa Chrome headless (~15s)    ║');
  console.log('  ║    Após isso, cache responde instantâneo          ║');
  console.log('  ╚═══════════════════════════════════════════════════╝');
  console.log('');

  // Abre o browser automaticamente após 1s
  const { exec } = require('child_process');
  setTimeout(() => {
    exec(`start "" "http://localhost:${PORT}"`);
    console.log(`  ✅ Browser aberto em http://localhost:${PORT}\n`);
  }, 1000);

  // Pré-aquece o cache (busca dados logo que o servidor sobe)
  console.log('  Buscando dados do TikTok em segundo plano...\n');
  const http = require('http');
  setTimeout(() => {
    http.get(`http://localhost:${PORT}/api/tiktok`, (r) => {
      r.resume();
      if (r.statusCode === 200) {
        console.log('  ✅ Cache aquecido! Dashboard atualizado.\n');
      }
    }).on('error', () => {});
  }, 500);
});
