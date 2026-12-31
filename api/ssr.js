// /api/ssr — 운영지원실 목록(/lab) · 글(/article?id=N) · 사이트맵(/sitemap.xml)을
// 서버에서 내용을 채워 내보낸다. (vercel.json 의 rewrites 가 이 세 주소를 여기로 보낸다)
//
// 왜: 글 제목·본문을 브라우저 스크립트가 그려 넣으면, 스크립트를 실행하지 않는 검색 로봇·AI 로봇은
// 빈 페이지를 본다. 여기서 같은 내용을 HTML 에 미리 넣어 준다.
//
// 화면은 그대로다: 틀 파일(lab.tpl.html · article.tpl.html)의 스크립트가 예전처럼 한 번 더 그린다.
// 그래서 아래 마크업은 틀 파일의 renderFeatured / renderGrid / renderArticle 과 같은 모양을 유지할 것.
// 여기서 무슨 일이 생겨도(글 저장소 응답 없음 등) 틀 파일을 그대로 내보내 예전 방식으로 뜨게 한다.

import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SITE = 'https://www.ssentif.kr';
const OG_DEFAULT = `${SITE}/og-image.png`;
const AUTHOR_URL = 'https://www.instagram.com/ssentif_founder/';

const files = {};
const read = (f) => (files[f] ??= readFileSync(path.join(ROOT, f), 'utf8'));

/* 글 저장소 주소·공개 키는 브라우저가 쓰는 supabase-client.js 에서 읽는다(값을 두 군데 두지 않는다) */
function store() {
  const src = read('supabase-client.js');
  return {
    url: /SUPABASE_URL\s*=\s*'([^']+)'/.exec(src)[1],
    key: /SUPABASE_ANON\s*=\s*'([^']+)'/.exec(src)[1],
  };
}
async function articles(query) {
  const { url, key } = store();
  const r = await fetch(`${url}/rest/v1/articles?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(4000),
  });
  if (!r.ok) throw new Error(`articles ${r.status}`);
  return r.json();
}

/* 본문 변환기는 브라우저와 같은 md.js 를 쓴다 — 쓸 때 본 모양 = 발행된 모양 */
let renderMarkdown;
function md(text) {
  if (!renderMarkdown) {
    const w = {};
    new Function('window', read('md.js'))(w);
    renderMarkdown = w.renderMarkdown;
  }
  return renderMarkdown(text || '');
}

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtDate = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? d.slice(0, 10).replace(/-/g, '.') : '');
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

function fallbackImg(category) {
  const map = {
    '데이터 분석': 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&auto=format&fit=crop',
    '운영 전략': 'https://images.unsplash.com/photo-1581009137042-c552e485697a?w=600&auto=format&fit=crop',
    '트레이너 팁': 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=600&auto=format&fit=crop',
    '식단 & 영양': 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=600&auto=format&fit=crop',
    '업계 트렌드': 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=600&auto=format&fit=crop',
  };
  return map[category] || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=600&auto=format&fit=crop';
}

/* 틀 파일에서 한 군데를 바꾼다. 못 찾으면 틀이 바뀐 것이니 예외 → 틀 그대로 내보내기로 넘어간다 */
function swap(html, re, to) {
  if (!re.test(html)) throw new Error(`template: ${re}`);
  return html.replace(re, () => to);
}

function send(res, status, type, body, cdn) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  if (cdn) res.setHeader('Vercel-CDN-Cache-Control', 's-maxage=60, stale-while-revalidate=600');
  res.end(body);
}

/* ── /lab ── */
async function lab(res) {
  const tpl = read('lab.tpl.html');
  const data = await articles(
    'select=id,title,category,summary,thumb_url,read_time,published_at,featured'
    + '&status=eq.published&order=published_at.desc');
  if (!data.length) return send(res, 200, 'text/html; charset=utf-8', tpl, true);

  const f = data.find((a) => a.featured) || data[0];
  const rest = data.filter((a) => a.id !== f.id);

  const featured = `
    <a href="article?id=${f.id}" class="featured-article fade-up" style="display:grid;text-decoration:none;color:inherit">
      <div class="featured-article-img">
        <img src="${esc(f.thumb_url || fallbackImg(f.category))}" alt="${esc(f.title)}">
      </div>
      <div class="featured-article-body">
        <div class="article-tag" style="background:var(--accent-light);color:var(--accent-dark)">${esc(f.category || '')}</div>
        <h2 style="font-size:1.7rem;margin:12px 0 16px">${esc(f.title)}</h2>
        <p style="margin-bottom:20px">${esc(f.summary || '')}</p>
        <div class="article-meta">
          <span>${fmtDate(f.published_at)}</span>
          <span>·</span>
          <span>읽는 시간 ${f.read_time || 5}분</span>
        </div>
      </div>
    </a>`;

  const grid = rest.length ? `<div class="articles-grid">${rest.map((a) => `
      <a href="article?id=${a.id}" class="article-card fade-up">
        <div class="article-card-img">
          <img src="${esc(a.thumb_url || fallbackImg(a.category))}" alt="${esc(a.title)}" loading="lazy">
        </div>
        <div class="article-card-body">
          <span class="article-tag">${esc(a.category || '')}</span>
          <h4>${esc(a.title)}</h4>
          <p>${esc(a.summary || '')}</p>
          <div class="article-meta">
            <span>${fmtDate(a.published_at)}</span>
            <span>·</span>
            <span>${a.read_time || 5}분</span>
          </div>
        </div>
      </a>`).join('')}
  </div>` : '';

  const list = ld({
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: '센티프 운영지원실',
    url: `${SITE}/lab`,
    publisher: { '@type': 'Organization', name: '센티프 SSENTIF', url: `${SITE}/` },
    blogPost: data.map((a) => ({
      '@type': 'BlogPosting',
      headline: a.title,
      url: `${SITE}/article?id=${a.id}`,
      ...(a.published_at ? { datePublished: a.published_at } : {}),
    })),
  });

  let html = tpl;
  html = swap(html, /<div id="featuredArticle"><\/div>/, `<div id="featuredArticle">${featured}</div>`);
  html = swap(html, /<div id="articlesGrid">\s*<div class="articles-loading">\s*<div class="articles-loading-spinner"><\/div>[^<]*<\/div>\s*<\/div>/,
    `<div id="articlesGrid">${grid}</div>`);
  html = swap(html, /<\/head>/, `${list}\n</head>`);
  send(res, 200, 'text/html; charset=utf-8', html, true);
}

/* ── /article?id=N ── */
async function article(req, res) {
  const tpl = read('article.tpl.html');
  const id = String(req.query.id || '');
  if (!/^\d+$/.test(id)) {
    res.statusCode = 308;
    res.setHeader('Location', '/lab');
    return res.end();
  }

  const rows = await articles(
    'select=id,title,category,summary,content,thumb_url,read_time,published_at,updated_at'
    + `&id=eq.${id}&status=eq.published&limit=1`);
  const a = rows[0];
  if (!a) {
    /* 없는 글 — 화면 안내는 틀의 스크립트가 띄운다. 검색에는 «없는 페이지»로 알린다 */
    const gone = tpl.replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex">');
    return send(res, 404, 'text/html; charset=utf-8', gone, false);
  }

  let others = [];
  try {
    others = await articles(
      `select=id,title,category,thumb_url&status=eq.published&id=neq.${id}&order=published_at.desc&limit=3`);
  } catch (e) { others = []; }

  const title = `${a.title} — SSENTIF 운영지원실`;
  const desc = a.summary || '피트니스 센터 운영에 도움이 되는 인사이트.';
  const img = a.thumb_url || OG_DEFAULT;
  const url = `${SITE}/article?id=${a.id}`;
  const cover = a.thumb_url || fallbackImg(a.category);
  const dateStr = fmtDate(a.published_at);

  const more = others.map((o) => `
    <a href="article?id=${o.id}" class="art-more-card">
      <div class="thumb"><img src="${esc(o.thumb_url || fallbackImg(o.category))}" alt="${esc(o.title)}" loading="lazy"></div>
      <div class="body">
        <div class="cat">${esc(o.category || '')}</div>
        <h4>${esc(o.title)}</h4>
      </div>
    </a>`).join('');

  const body = `
    <header class="art-hero">
      <div class="container">
        <a href="lab" class="art-back">← 운영지원실</a>
        ${a.category ? `<div class="art-tag">${esc(a.category)}</div>` : ''}
        <h1 class="art-title">${esc(a.title)}</h1>
        <div class="art-meta">
          ${dateStr ? `<span>${dateStr}</span><span class="dot">·</span>` : ''}
          <span>읽는 시간 ${a.read_time || 5}분</span>
        </div>
      </div>
    </header>

    <div class="art-cover">
      <img src="${esc(cover)}" alt="${esc(a.title)}">
    </div>

    <article class="art-body">${md(a.content)}</article>

    <div class="art-author">
      <div class="art-author-card">
        <div class="aa-head">
          <div>
            <div class="aa-name">정진훈 <span class="aa-title">AI 피트니스 워크스페이스, 센티프 대표</span></div>
            <div class="aa-role"><span class="aa-badge">S</span> 피트니스 산업의 인사이트를 정리합니다</div>
          </div>
          <a class="aa-photo" href="${AUTHOR_URL}" target="_blank" rel="noopener">
            <img src="assets/profile/jinhun.jpg" alt="정진훈 프로필 사진">
          </a>
        </div>
        <p class="aa-desc">AI로 대충 쓰지 않습니다. 직접 리서치하고, 확인하고, 정리해서 씁니다.<br>느리더라도 깊은 인사이트로 업계와 함께 고민하겠습니다.</p>
        <div class="aa-foot">
          <span class="aa-handle">@ssentif_founder</span>
          <a class="aa-follow" href="${AUTHOR_URL}" target="_blank" rel="noopener">인스타그램 팔로우</a>
        </div>
      </div>
    </div>

    <div class="art-foot">
      <div class="art-foot-line">
        <a href="lab" class="art-back" style="margin:0">← 운영지원실의 다른 글 보기</a>
      </div>
    </div>

    ${others.length ? `
    <section class="art-more">
      <h3>이런 글도 있어요</h3>
      <div class="art-more-grid">${more}</div>
    </section>` : ''}
  `;

  const meta = ld({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        headline: a.title,
        description: desc,
        image: [img],
        ...(a.published_at ? { datePublished: a.published_at } : {}),
        ...(a.updated_at ? { dateModified: a.updated_at } : {}),
        ...(a.category ? { articleSection: a.category } : {}),
        inLanguage: 'ko',
        mainEntityOfPage: url,
        author: { '@type': 'Person', name: '정진훈', jobTitle: '센티프 대표', url: AUTHOR_URL },
        publisher: {
          '@type': 'Organization',
          name: '센티프 SSENTIF',
          url: `${SITE}/`,
          logo: { '@type': 'ImageObject', url: `${SITE}/favicon-512x512.png` },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '센티프', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: '운영지원실', item: `${SITE}/lab` },
          { '@type': 'ListItem', position: 3, name: a.title, item: url },
        ],
      },
    ],
  });

  let html = tpl;
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = swap(html, /(<meta name="description" content=")[^"]*(")/, `<meta name="description" content="${esc(desc)}"`);
  html = swap(html, /(<link rel="canonical" href=")[^"]*(")/, `<link rel="canonical" href="${url}"`);
  html = swap(html, /(<meta property="og:title" content=")[^"]*(")/, `<meta property="og:title" content="${esc(title)}"`);
  html = swap(html, /(<meta property="og:description" content=")[^"]*(")/, `<meta property="og:description" content="${esc(desc)}"`);
  html = swap(html, /(<meta property="og:image" content=")[^"]*(")/, `<meta property="og:image" content="${esc(img)}"`);
  html = swap(html, /(<meta name="twitter:title" content=")[^"]*(")/, `<meta name="twitter:title" content="${esc(title)}"`);
  html = swap(html, /(<meta name="twitter:description" content=")[^"]*(")/, `<meta name="twitter:description" content="${esc(desc)}"`);
  html = swap(html, /(<meta name="twitter:image" content=")[^"]*(")/, `<meta name="twitter:image" content="${esc(img)}"`);
  html = swap(html, /<\/head>/, `<meta property="og:url" content="${url}">\n${meta}\n</head>`);
  html = swap(html, /<main id="articleRoot">[\s\S]*?<\/main>/, `<main id="articleRoot">${body}</main>`);
  send(res, 200, 'text/html; charset=utf-8', html, true);
}

/* ── /sitemap.xml ── */
async function sitemap(res) {
  const base = read('sitemap.static.xml');
  const data = await articles('select=id,published_at,updated_at&status=eq.published&order=published_at.desc');
  const urls = data.map((a) => {
    const mod = (a.updated_at || a.published_at || '').slice(0, 10);
    return `  <url>\n    <loc>${SITE}/article?id=${a.id}</loc>\n${mod ? `    <lastmod>${mod}</lastmod>\n` : ''}    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>\n`;
  }).join('');
  send(res, 200, 'application/xml; charset=utf-8', swap(base, /<\/urlset>/, `${urls}</urlset>`), true);
}

export default async function handler(req, res) {
  const p = String(req.query.p || '');
  try {
    if (p === 'lab') return await lab(res);
    if (p === 'article') return await article(req, res);
    if (p === 'sitemap') return await sitemap(res);
    res.statusCode = 404;
    return res.end('not found');
  } catch (e) {
    console.error('ssr', p, e);
    /* 예전 방식으로: 틀 그대로 — 화면은 브라우저 스크립트가 그린다 */
    try {
      if (p === 'sitemap') return send(res, 200, 'application/xml; charset=utf-8', read('sitemap.static.xml'), false);
      return send(res, 200, 'text/html; charset=utf-8', read(p === 'lab' ? 'lab.tpl.html' : 'article.tpl.html'), false);
    } catch (e2) {
      res.statusCode = 500;
      return res.end('error');
    }
  }
}
