// ============================================================
//  THZ TikTok Dashboard — app.js
//  Consome a API local (server.js) e atualiza em tempo real
// ============================================================

// Funciona tanto no Vercel (URL relativa) quanto local (localhost)
const API_URL       = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:3001/api/tiktok'
  : '/api/tiktok';
const HEALTH_URL    = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:3001/api/health'
  : '/api/health';
const POLL_INTERVAL = 30_000;
const RETRY_DELAY   = 5_000;

// ─── Estado global ─────────────────────────────────────────
let followersChart = null;
let donutChart     = null;
let barChart       = null;
let lastData       = null;
let pollTimer      = null;
let retryTimer     = null;
let apiReady       = false;

// ─── Init ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initCharts();
  tryConnect();          // tenta conectar com retry automático
  initFilterButtons();
});

// ─── Conexão com retry até o servidor ficar pronto ─────────
async function tryConnect() {
  setStatus('loading');
  setLoadingMsg('Conectando ao servidor...');
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      apiReady = true;
      setLoadingMsg('Servidor pronto! Buscando dados do TikTok...');
      fetchAndUpdate();
      pollTimer = setInterval(fetchAndUpdate, POLL_INTERVAL);
    } else {
      scheduleRetry();
    }
  } catch {
    setLoadingMsg('Aguardando servidor iniciar...');
    scheduleRetry();
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(tryConnect, RETRY_DELAY);
}

function setLoadingMsg(msg) {
  const el = document.getElementById('loading-msg');
  if (el) el.textContent = msg;
}

function hideOverlay() {
  const overlay = document.getElementById('loading-overlay');
  if (!overlay) return;
  overlay.classList.add('hide');
  setTimeout(() => overlay.remove(), 600);
}

// ─── Busca dados da API ─────────────────────────────────────
async function fetchAndUpdate() {
  setStatus('loading');
  try {
    const res  = await fetch(API_URL, { signal: AbortSignal.timeout(35000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    renderDashboard(data);
    setStatus('live');
    hideOverlay();   // ← some o loading quando dados chegam
    lastData = data;
  } catch (err) {
    console.warn('Erro ao buscar API:', err.message);
    setStatus('error', err.message);
    if (lastData) {
      renderDashboard(lastData);
      hideOverlay();
    }
  }
}

// ─── Renderiza todos os widgets com os dados recebidos ──────
function renderDashboard(data) {
  // Views totais
  animateValue('val-views', data.totalViews ?? 0);

  // KPIs
  animateValue('val-followers', data.followers);
  animateValue('val-likes',     data.likes);
  animateValue('val-videos',    data.videos);

  const engEl = document.getElementById('val-eng');
  if (engEl) engEl.textContent = data.engagement + '%';

  // Dias de vida
  const created  = new Date('2026-07-21');
  const hoje     = new Date();
  const diasVida = Math.floor((hoje - created) / 86400000);
  animateValue('val-days', diasVida);

  // Engajamento badge
  updateEngBadge(data.engagement);

  // Subtitle do topbar
  const sub = document.querySelector('.topbar-left p');
  if (sub) {
    const d = new Date(data.updatedAt);
    sub.textContent = `Dados reais · Atualizado às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · Fonte: ${data.source}`;
  }

  // Avatar
  if (data.avatar) {
    const img = document.getElementById('profile-img');
    if (img) {
      // No Vercel não há proxy local; tenta direto e cai no fallback se bloquear CORS
      img.onerror = () => {
        img.onerror = null;
        img.src = `https://ui-avatars.com/api/?name=THZ&background=fe2c55&color=fff&bold=true`;
      };
      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      img.src = isLocal
        ? `http://localhost:3001/api/avatar?url=${encodeURIComponent(data.avatar)}`
        : data.avatar;
    }
  }

  // Nickname
  const nicknameEl = document.querySelector('.profile-info strong');
  if (nicknameEl && data.nickname) {
    nicknameEl.textContent = '@' + data.username;
  }

  // Bio
  const bioEl = document.querySelector('.profile-info .bio');
  if (bioEl && data.bio) bioEl.textContent = data.bio;

  // Gráfico de crescimento
  if (data.history && data.history.length > 0) {
    updateFollowersChart(data.history);
  }

  // Barras de progresso (metas)
  updateMilestones(data);

  // Resumo semanal (rodapé do gráfico de barras)
  const wsTodayEl = document.getElementById('ws-today');
  const wsEngEl   = document.getElementById('ws-eng');
  if (wsTodayEl) wsTodayEl.textContent = formatNumber(data.followers);
  if (wsEngEl)   wsEngEl.textContent   = data.engagement + '%';

  // Tabela dinâmica de vídeos
  renderVideosTable(data);

  // Card de vídeo 1 (mantém compatibilidade com IDs fixos)
  const v1likes = document.getElementById('video1-likes');
  const v1views = document.getElementById('video1-views');
  const v1eng   = document.getElementById('video1-eng');
  if (data.videosData && data.videosData.length > 0) {
    const v1 = data.videosData[0];
    if (v1likes) v1likes.textContent = formatNumber(data.likes);
    if (v1views) v1views.textContent = formatNumber(v1.views);
    if (v1eng)   v1eng.textContent   = data.engagement + '%';
  } else {
    if (v1likes) v1likes.textContent = formatNumber(data.likes);
    if (v1views) v1views.textContent = '—';
    if (v1eng)   v1eng.textContent   = data.engagement + '%';
  }

  // Milestones (texto do m-num também)
  const mf = document.getElementById('m-followers');
  const ml = document.getElementById('m-likes');
  const mv = document.getElementById('m-videos');
  if (mf) mf.textContent = formatNumber(data.followers);
  if (ml) ml.textContent = formatNumber(data.likes);
  if (mv) mv.textContent = formatNumber(data.videos);

  // Novo vídeo detectado?
  if (lastData && data.videos > lastData.videos) {
    showNewVideoAlert(data.videos);
  }

  // Highlight do card de engajamento
  highlightEngagement(data.engagement);
}

// ─── Animação numérica suave ────────────────────────────────
function animateValue(id, target) {
  const el = document.getElementById(id);
  if (!el) return;

  const start    = parseInt(el.dataset.current ?? '0');
  const end      = target ?? 0;
  const duration = 600;
  const step     = 16;
  const steps    = duration / step;
  const inc      = (end - start) / steps;
  let   current  = start;

  const timer = setInterval(() => {
    current += inc;
    if ((inc >= 0 && current >= end) || (inc < 0 && current <= end)) {
      current = end;
      clearInterval(timer);
    }
    el.dataset.current = Math.round(current);
    el.textContent = formatNumber(Math.round(current));
  }, step);
}

// ─── Atualiza badge de engajamento ─────────────────────────
function updateEngBadge(rate) {
  const el = document.getElementById('val-eng');
  if (!el) return;
  el.textContent = rate + '%';

  const card = el.closest('.kpi-card');
  if (!card) return;
  const sub = card.querySelector('.kpi-sub');
  if (!sub) return;

  if (rate >= 50)      sub.textContent = 'Engajamento incrível! 🔥';
  else if (rate >= 20) sub.textContent = 'Excelente para conta nova ✅';
  else if (rate >= 5)  sub.textContent = 'Acima da média ✅';
  else                 sub.textContent = 'Em crescimento...';
}

// ─── Notificação: novo vídeo detectado ─────────────────────
function showNewVideoAlert(total) {
  const banner = document.createElement('div');
  banner.className = 'new-video-toast';
  banner.innerHTML = `
    <span class="toast-icon">🎬</span>
    <div>
      <strong>Novo vídeo postado!</strong>
      <p>Total de ${total} vídeo${total > 1 ? 's' : ''} no perfil</p>
    </div>
    <button onclick="this.parentElement.remove()">✕</button>
  `;
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 8000);
}

// ─── Milestones / barras de progresso ──────────────────────
function updateMilestones(data) {
  const goals = { followers: 100, likes: 100, videos: 10 };
  const map   = { followers: data.followers, likes: data.likes, videos: data.videos };

  Object.entries(map).forEach(([key, val]) => {
    const fill = document.querySelector(`.m-fill[data-key="${key}"]`);
    if (!fill) return;
    const pct = Math.min(100, Math.round((val / goals[key]) * 100));
    fill.style.width = pct + '%';
    const num = fill.closest('.milestone')?.querySelector('.m-num');
    if (num) num.textContent = formatNumber(val);
  });
}

// ─── Highlight card engajamento ────────────────────────────
function highlightEngagement(rate) {
  const card = document.querySelector('.kpi-card.engagement');
  if (!card) return;
  card.style.borderColor = rate >= 50
    ? 'rgba(254,44,85,0.5)'
    : rate >= 20
    ? 'rgba(16,185,129,0.4)'
    : 'rgba(255,255,255,0.07)';
}

// ─── Atualiza gráfico de crescimento ───────────────────────
function updateFollowersChart(history) {
  if (!followersChart) return;
  followersChart.data.labels   = history.map(h => h.label);
  followersChart.data.datasets[0].data = history.map(h => h.followers);
  followersChart.update('active');
}

// ─── Filtra histórico pelo número de dias ────────────────────
function filterHistoryByDays(history, days) {
  if (!history || history.length === 0) return [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const filtered = history.filter(h => {
    // label format: "21/07 14:35" — tenta parsear
    if (h.timestamp) return new Date(h.timestamp).getTime() >= cutoff;
    return true; // sem timestamp, mostra tudo
  });
  // Se poucos pontos, retorna os últimos N proporcional
  if (filtered.length < 2 && history.length > 0) {
    const n = Math.max(1, Math.min(history.length, Math.ceil(days * 2)));
    return history.slice(-n);
  }
  return filtered.length > 0 ? filtered : history;
}

// ─── Atualiza gráfico de barras com dados filtrados ─────────
function updateBarChart(history) {
  if (!barChart || !history || history.length === 0) return;
  barChart.data.labels = history.map(h => h.label);
  barChart.data.datasets[0].data = history.map(h => h.followers);
  barChart.update('active');
}

// ─── Status indicator ───────────────────────────────────────
function setStatus(state, msg) {
  const dot       = document.querySelector('.pulse-dot');
  const container = document.querySelector('.last-update');
  if (!dot || !container) return;

  // Remove texto antigo e reescreve (evita problema com childNodes)
  const textNode = container.lastChild;

  if (state === 'live') {
    dot.style.background = '#10b981';
    if (textNode && textNode.nodeType === 3) textNode.textContent = ' Ao vivo';
  } else if (state === 'loading') {
    dot.style.background = '#f59e0b';
    if (textNode && textNode.nodeType === 3) textNode.textContent = ' Buscando...';
  } else if (state === 'error') {
    dot.style.background = '#fe2c55';
    if (textNode && textNode.nodeType === 3) textNode.textContent = ' Sem conexão';
    if (msg) console.error('API error:', msg);
  }
}

// ─── Filtros de período ─────────────────────────────────────
function initFilterButtons() {
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      this.classList.add('active');

      // Filtra o histórico pelo período selecionado
      const days = parseInt(this.textContent);
      if (lastData && lastData.history) {
        const filtered = filterHistoryByDays(lastData.history, days);
        updateFollowersChart(filtered);
        updateBarChart(filtered);
      }
    });
  });
}

// ─── Inicializa os 3 gráficos vazios ───────────────────────
function initCharts() {
  Chart.defaults.color        = '#6b7280';
  Chart.defaults.font.family  = 'Inter, sans-serif';

  // 1. Linha — crescimento de seguidores
  const ctx1 = document.getElementById('followersChart');
  if (ctx1) {
    followersChart = new Chart(ctx1, {
      type: 'line',
      data: {
        labels: [],
        datasets: [{
          label: 'Seguidores',
          data: [],
          borderColor: '#fe2c55',
          backgroundColor: createGradient(ctx1, '#fe2c55', '#fe2c5508'),
          borderWidth: 2.5,
          pointRadius: 4,
          pointBackgroundColor: '#fe2c55',
          pointHoverRadius: 7,
          tension: 0.4,
          fill: true,
        }],
      },
      options: {
        responsive: true,
        animation: { duration: 500 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1a1a24',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            padding: 12,
            callbacks: {
              label: ctx => ' ' + formatNumber(ctx.raw) + ' seguidores',
            },
          },
        },
        scales: {
          x: {
            grid: { color: 'rgba(255,255,255,0.04)' },
            ticks: { maxTicksLimit: 8, font: { size: 11 } },
          },
          y: {
            grid: { color: 'rgba(255,255,255,0.04)' },
            beginAtZero: true,
            ticks: { font: { size: 11 }, callback: v => formatNumber(v) },
          },
        },
      },
    });
  }

  // 2. Rosca — distribuição
  const ctx2 = document.getElementById('donutChart');
  if (ctx2) {
    donutChart = new Chart(ctx2, {
      type: 'doughnut',
      data: {
        labels: ['Curtidas', 'Views', 'Comentários'],
        datasets: [{
          data: [78, 17, 5],
          backgroundColor: ['#fe2c55', '#25f4ee', '#8b5cf6'],
          borderColor: '#13131a',
          borderWidth: 3,
          hoverOffset: 8,
        }],
      },
      options: {
        responsive: true,
        cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1a1a24',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            padding: 12,
            callbacks: { label: ctx => ' ' + ctx.label + ': ' + ctx.raw + '%' },
          },
        },
      },
    });
  }

  // 3. Barras — crescimento diário de seguidores (seed inicial)
  const ctx3 = document.getElementById('barChart');
  if (ctx3) {
    barChart = new Chart(ctx3, {
      type: 'bar',
      data: {
        labels: ['21/Jul', '22/Jul', '23/Jul', '24/Jul', '25/Jul', '26/Jul'],
        datasets: [{
          label: 'Seguidores',
          data: [1, 3, 7, 11, 16, 19],
          backgroundColor: ctx => {
            const val = ctx.dataset.data[ctx.dataIndex];
            const max = Math.max(...ctx.dataset.data);
            return val === max ? '#fe2c55' : 'rgba(37,244,238,0.25)';
          },
          borderColor: ctx => {
            const val = ctx.dataset.data[ctx.dataIndex];
            const max = Math.max(...ctx.dataset.data);
            return val === max ? '#fe2c55' : 'rgba(37,244,238,0.5)';
          },
          borderWidth: 1.5,
          borderRadius: 6,
          borderSkipped: false,
        }],
      },
      options: {
        responsive: true,
        animation: { duration: 500 },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1a1a24',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            padding: 12,
            callbacks: { label: ctx => ' ' + formatNumber(ctx.raw) + ' seguidores' },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 12 } } },
          y: {
            grid: { color: 'rgba(255,255,255,0.04)' },
            beginAtZero: true,
            ticks: { font: { size: 11 }, callback: v => formatNumber(v) },
          },
        },
      },
    });
  }
}

// ─── Renderiza tabela de vídeos com views ─────────────────────
function renderVideosTable(data) {
  const videos    = data.videosData || [];
  const summary   = document.getElementById('views-summary');
  const list      = document.getElementById('views-per-video-list');
  const totalEl   = document.getElementById('total-views-label');
  const tableBody = document.querySelector('.video-table');

  // Atualiza total de views no banner
  if (totalEl) totalEl.textContent = formatNumber(data.totalViews ?? 0);

  if (!videos.length) {
    if (summary) summary.style.display = 'none';
    return;
  }

  if (summary) summary.style.display = 'block';

  // Limpa linhas antigas (mantém o header)
  if (tableBody) {
    const oldRows = tableBody.querySelectorAll('.video-row:not(.header):not(#video-row-1)');
    oldRows.forEach(r => r.remove());

    // Atualiza a linha fixa do vídeo 1 e adiciona os demais
    videos.forEach((vid, i) => {
      const engPct  = data.followers > 0 && vid.views > 0
        ? parseFloat(((data.likes / data.followers) * 100).toFixed(1))
        : data.engagement;
      const engClass = engPct >= 50 ? 'high' : engPct >= 20 ? 'medium' : 'low';
      const emojis   = ['🎵','🎬','🔥','✨','💥','🎤','🌟','🎯','🚀','💫'];
      const emoji    = emojis[i % emojis.length];
      const gradient = [
        'linear-gradient(135deg,#fe2c55,#ff6b6b)',
        'linear-gradient(135deg,#25f4ee,#0ea5e9)',
        'linear-gradient(135deg,#8b5cf6,#ec4899)',
        'linear-gradient(135deg,#f59e0b,#ef4444)',
        'linear-gradient(135deg,#10b981,#25f4ee)',
      ][i % 5];

      if (i === 0) {
        // Atualiza linha fixa existente
        const row = document.getElementById('video-row-1');
        if (row) {
          const titleEl = row.querySelector('.video-title > div > strong');
          const dateEl  = row.querySelector('.video-title > div > small');
          const thumbEl = row.querySelector('.video-thumb');
          if (titleEl) titleEl.textContent = vid.title || '1º Vídeo do THZ';
          if (dateEl && vid.date) dateEl.textContent = vid.date;
          if (thumbEl) { thumbEl.style.background = gradient; thumbEl.textContent = emoji; }
          const vv = row.querySelector('#video1-views');
          const vl = row.querySelector('#video1-likes');
          const ve = row.querySelector('#video1-eng');
          if (vv) vv.textContent = formatNumber(vid.views);
          if (vl) vl.textContent = formatNumber(data.likes);
          if (ve) { ve.textContent = engPct + '%'; ve.className = `eng-badge ${engClass}`; }
          // Faz link clicável
          if (vid.link) {
            row.style.cursor = 'pointer';
            row.onclick = () => window.open(vid.link, '_blank');
          }
        }
      } else {
        // Cria nova linha
        const row = document.createElement('div');
        row.className = 'video-row';
        if (vid.link) {
          row.style.cursor = 'pointer';
          row.onclick = () => window.open(vid.link, '_blank');
        }
        row.innerHTML = `
          <div class="video-title">
            <div class="video-thumb" style="background:${gradient}">${emoji}</div>
            <div>
              <strong>${vid.title || `Vídeo ${vid.index}`}</strong>
              <small>${vid.date || ''}</small>
            </div>
          </div>
          <span class="views-badge">${formatNumber(vid.views)}</span>
          <span class="likes-badge">—</span>
          <span class="eng-badge ${engClass}">${engPct}%</span>
        `;
        tableBody.appendChild(row);
      }
    });
  }

  // Renderiza barras de views por vídeo
  if (!list) return;
  list.innerHTML = '';
  const maxViews = Math.max(...videos.map(v => v.views || 0), 1);
  videos.forEach(vid => {
    const pct  = Math.round(((vid.views || 0) / maxViews) * 100);
    const item = document.createElement('div');
    item.className = 'views-bar-item';
    item.innerHTML = `
      <div class="vbi-label">
        <span>${vid.title || `Vídeo ${vid.index}`}</span>
        <strong>${formatNumber(vid.views)}</strong>
      </div>
      <div class="vbi-bar">
        <div class="vbi-fill" style="width:${pct}%"></div>
      </div>
    `;
    list.appendChild(item);
  });
}


function createGradient(ctx, colorTop) {
  const gradient = ctx.getContext('2d').createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, colorTop + '50');
  gradient.addColorStop(1, colorTop + '00');
  return gradient;
}

function formatNumber(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'k';
  return n.toString();
}
