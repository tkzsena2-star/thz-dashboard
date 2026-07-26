# THZ Analytics Dashboard

Dashboard ao vivo para o TikTok **@thz_oficial1** — hospedado no Vercel.

## Deploy no Vercel

### 1. Suba para o GitHub

```bash
git init
git add .
git commit -m "feat: THZ dashboard"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/thz-dashboard.git
git push -u origin main
```

### 2. Conecte no Vercel

1. Acesse [vercel.com](https://vercel.com) → **Add New Project**
2. Importe o repositório do GitHub
3. Clique em **Deploy** (as configs do `vercel.json` já cuidam do resto)

### 3. Configure a variável de ambiente (dados ao vivo)

Sem a chave o dashboard funciona em **modo demo** com dados estáticos.
Para dados reais do TikTok:

1. Crie conta grátis em [rapidapi.com](https://rapidapi.com)
2. Assine o plano **Basic** (grátis, 500 req/mês) em:
   `https://rapidapi.com/Lundehund/api/tiktok-scraper7`
3. No painel do Vercel → **Settings → Environment Variables**:
   - Nome: `RAPIDAPI_KEY`
   - Valor: sua chave da RapidAPI
4. **Redeploy** o projeto

## Rodar localmente

```bash
node server.js
```

Abre em `http://localhost:3001` com dados ao vivo via Chrome headless.
