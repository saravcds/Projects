// Live feed API for the Political Intelligence demo.
// Pulls public Google News RSS (English + Telugu) and recent YouTube videos about Khairatabad.
// No dependencies; needs Node 18+ (built-in fetch). Optional env YT_API_KEY uses the YouTube Data API.
const http = require('http');

const PORT = process.env.PORT || 10000;
const TTL = 15 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

const NEWS_QUERIES = [
  { q: 'Khairatabad', hl: 'en-IN', ceid: 'IN:en', lang: 'English' },
  { q: 'Khairatabad bypoll OR by-election', hl: 'en-IN', ceid: 'IN:en', lang: 'English' },
  { q: 'ఖైరతాబాద్', hl: 'te', ceid: 'IN:te', lang: 'Telugu' },
  { q: '"Keerthi Reddy" BJP', hl: 'en-IN', ceid: 'IN:en', lang: 'English' },
  { q: 'కీర్తి రెడ్డి బీజేపీ', hl: 'te', ceid: 'IN:te', lang: 'Telugu' },
];
const YT_QUERIES = ['Khairatabad by election', 'Khairatabad BJP', 'ఖైరతాబాద్ ఉపఎన్నిక', 'Khairatabad Danam Nagender'];

const PEOPLE = {
  'Keerthi Reddy': [/keerth?[iy]\s*reddy/i, /కీర్తి\s*రెడ్డి/],
  'Chintala': [/chintala/i, /చింతల/],
  'Chikoti Praveen': [/chikoti/i, /చికోటి/],
  'Danam Nagender': [/danam/i, /దానం/],
  'Vijaya Reddy': [/vijaya\s*reddy/i, /విజయా?\s*రెడ్డి/],
  'BRS': [/\bBRS\b/i, /\bKTR\b/, /బీఆర్ఎస్/, /కేటీఆర్/],
  'AIMIM': [/AIMIM|\bMIM\b|owaisi/i, /ఎంఐఎం|ఒవైసీ/],
  'Congress': [/congress|revanth/i, /కాంగ్రెస్|రేవంత్/],
  'BJP': [/\bBJP\b|kishan reddy|ramchander rao/i, /బీజేపీ|బిజెపి|కిషన్\s*రెడ్డి/],
};
const ISSUES = {
  'Voter roll': [/voter\s*(list|roll)|deletion|electoral roll|SIR\b/i, /ఓటర్ల?\s*జాబితా/],
  'Roads & drains': [/road|drain|pothole|flood|nala/i, /రోడ్డు|డ్రైనేజీ|వరద/],
  'Water': [/water|drinking/i, /నీటి|తాగునీ/],
  'Demolitions': [/hydraa|demoli/i, /హైడ్రా|కూల్చివేత/],
  'Court / poll date': [/high court|\bHC\b|poll date|schedule|election commission|\bECI\b/i, /హైకోర్టు|ఎన్నికల\s*సంఘం/],
  'Ticket / candidate': [/ticket|candidate|nominat/i, /టికెట్|అభ్యర్థి/],
};

let cache = null, cacheAt = 0, inflight = null;

const decode = s => (s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/<[^>]+>/g, '').trim();
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]) : ''; };

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-IN,en;q=0.9,te;q=0.8', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

async function news() {
  const out = [], errors = [];
  await Promise.all(NEWS_QUERIES.map(async ({ q, hl, ceid, lang }) => {
    try {
      const xml = await get(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:30d')}&hl=${hl}&gl=IN&ceid=${ceid}`);
      for (const it of xml.split('<item>').slice(1)) {
        let title = tag(it, 'title'); const source = tag(it, 'source');
        if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
        out.push({ title, link: tag(it, 'link'), source, date: new Date(tag(it, 'pubDate')).toISOString(), lang });
      }
    } catch (e) { errors.push('news: ' + e.message); }
  }));
  const seen = new Set();
  const POL = /bypoll|by-?election|election|poll|vote|voter|BJP|BRS|TRS|Congress|AIMIM|MIM|MLA|MLC|GHMC|Danam|Chintala|Keerth?[iy]|Revanth|KTR|KCR|Kishan|Ramchander|Owaisi|party|candidate|ఎన్నిక|బైపోల్|ఓట|బీజేపీ|బిజెపి|కాంగ్రెస్|బీఆర్ఎస్|ఎమ్మెల్యే|అభ్యర్థి|పార్టీ|దానం|కిషన్|రేవంత్|కేసీఆర్|కేటీఆర్|కీర్తి/i;
  const uniq = out.filter(n => {
    if (!POL.test(n.title)) return false; const k = n.title.toLowerCase().slice(0, 70); if (seen.has(k)) return false; seen.add(k); return true; });
  uniq.sort((a, b) => b.date.localeCompare(a.date));
  return { items: uniq.slice(0, 40), errors };
}

function walk(o, fn) { if (o && typeof o === 'object') { if (o.videoRenderer) fn(o.videoRenderer); for (const k in o) walk(o[k], fn); } }
const txt = x => x?.simpleText || (x?.runs || []).map(r => r.text).join('') || '';

async function ytScrape(q) {
  const html = await get(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=CAI%253D`);
  const m = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) || html.match(/ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
  if (!m) throw new Error('no ytInitialData');
  const vids = [];
  walk(JSON.parse(m[1]), v => vids.push({
    id: v.videoId, title: txt(v.title), channel: txt(v.ownerText), when: txt(v.publishedTimeText),
    views: txt(v.viewCountText), thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
    link: `https://www.youtube.com/watch?v=${v.videoId}`,
  }));
  return vids;
}

async function ytApi(q) {
  const after = new Date(Date.now() - 30 * 864e5).toISOString();
  const j = JSON.parse(await get(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=date&maxResults=15&regionCode=IN&publishedAfter=${after}&q=${encodeURIComponent(q)}&key=${process.env.YT_API_KEY}`));
  return (j.items || []).map(i => ({
    id: i.id.videoId, title: decode(i.snippet.title), channel: i.snippet.channelTitle,
    when: i.snippet.publishedAt.slice(0, 10), date: i.snippet.publishedAt, views: '',
    thumb: i.snippet.thumbnails?.medium?.url, link: `https://www.youtube.com/watch?v=${i.id.videoId}`,
  }));
}

// Rough recency rank for scraped "3 days ago" strings
const ago = s => { const m = /(\d+)\s*(second|minute|hour|day|week|month|year)/.exec(s || ''); if (!m) return 1e9; return +m[1] * { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 }[m[2]]; };

async function youtube() {
  const out = [], errors = [];
  const fn = process.env.YT_API_KEY ? ytApi : ytScrape;
  await Promise.all(YT_QUERIES.map(async q => { try { out.push(...await fn(q)); } catch (e) { errors.push('youtube: ' + e.message); } }));
  const seen = new Set();
  const rel = /khairatabad|ఖైరతాబాద్|danam|దానం|chintala|చింతల|keerth?[iy]|కీర్తి/i;
  const items = out.filter(v => v.id && !seen.has(v.id) && seen.add(v.id) && rel.test(v.title))
    .sort((a, b) => (a.date && b.date) ? b.date.localeCompare(a.date) : ago(a.when) - ago(b.when));
  return { items: items.slice(0, 24), errors, source: process.env.YT_API_KEY ? 'YouTube Data API' : 'YouTube search page' };
}

function count(texts, dict) {
  const res = {};
  for (const [k, pats] of Object.entries(dict)) res[k] = texts.filter(t => pats.some(p => p.test(t))).length;
  return res;
}

async function build() {
  const [n, y] = await Promise.all([news(), youtube()]);
  const texts = [...n.items.map(i => i.title), ...y.items.map(i => i.title)];
  return {
    updated: new Date().toISOString(),
    news: n.items, videos: y.items, videoSource: y.source,
    mentions: count(texts, PEOPLE), issues: count(texts, ISSUES),
    errors: [...n.errors, ...y.errors],
  };
}

async function feed(force) {
  if (!force && cache && Date.now() - cacheAt < TTL) return cache;
  if (!inflight) inflight = build().then(d => { cache = d; cacheAt = Date.now(); return d; }).finally(() => { inflight = null; });
  return inflight;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const head = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
  if (req.method === 'OPTIONS') { res.writeHead(204, head); return res.end(); }
  if (url.pathname === '/healthz') { res.writeHead(200, head); return res.end('{"ok":true}'); }
  if (url.pathname === '/api/feed') {
    try { const d = await feed(url.searchParams.has('refresh')); res.writeHead(200, head); res.end(JSON.stringify(d)); }
    catch (e) { res.writeHead(502, head); res.end(JSON.stringify({ error: e.message })); }
    return;
  }
  res.writeHead(200, { ...head, 'Content-Type': 'text/plain' });
  res.end('Political Intelligence live feed API. GET /api/feed');
}).listen(PORT, () => { console.log('listening on', PORT); feed().catch(e => console.error(e)); });
