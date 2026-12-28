(() => {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2200); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into Claude.'); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied. Paste it into Claude.'); } catch { toast('Copy failed. Select the transcript manually.'); } ta.remove(); }
}

/* ---------------- Claude capabilities ---------------- */
const cap = { tts: null, sample: null, db: null, user: null, downloads: null };
const capWaiters = [];
function onCap(fn) { capWaiters.push(fn); }
if (window.claude?.use) {
  for (const n of Object.keys(cap)) {
    window.claude.use(n).then(v => { cap[n] = v; capWaiters.forEach(f => { try { f(n, v); } catch {} }); }).catch(() => {});
  }
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const errText = e => e?.code === 'rate_limited' ? 'Vani is busy. Please wait a minute and try again.' : e?.code === 'not_granted' ? 'AI coaching is turned off for this page.' : 'AI coaching could not run right now. Try again in a moment.';

/* ---------------- Storage: private db area, localStorage backup ---------------- */
const S = { uid: null, ok: false, attempts: store.get('vani.attempts', []), drafts: store.get('vani.drafts', []), level: store.get('vani.level', 1), chain: Promise.resolve() };
function profileRef() { return cap.db.doc('data/users/' + S.uid + '/profile'); }
function queueWrite(fn) { S.chain = S.chain.then(fn).catch(() => {}); return S.chain; }
function saveProfile() {
  store.set('vani.attempts', S.attempts); store.set('vani.level', S.level);
  if (S.ok) queueWrite(() => profileRef().set({ level: S.level, attempts: S.attempts.slice(-300) }));
}
function saveDraftDoc(d) {
  store.set('vani.drafts', S.drafts);
  if (S.ok) queueWrite(() => profileRef().collection('drafts').doc(d.id).set(d));
}
async function initDb() {
  if (S.ok || !cap.db || !cap.user) return;
  const uid = await cap.user.id().catch(() => null);
  if (!uid) return;
  S.uid = uid;
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000));
  try {
    const [prof, drafts] = await Promise.race([Promise.all([profileRef().get(), profileRef().collection('drafts').get()]), timeout]);
    if (prof.metadata?.fromCache && !prof.exists) return; // not confirmed: stay on local copy
    if (prof.exists) { const d = prof.data(); S.attempts = [...(d.attempts || [])]; S.level = d.level || S.level; curLevel = S.level; }
    if (drafts.docs.length) S.drafts = drafts.docs.map(x => ({ ...x.data() })).sort((a, b) => b.at - a.at);
    S.ok = true;
    $('spStore').textContent = 'Drafts are saved privately to your account and follow you across devices.';
    renderLevels(); renderDrafts(); if (location.hash === '#progress') renderProgress();
  } catch { $('spStore').textContent = 'Drafts are kept in this browser for now.'; }
}
onCap(n => { if (n === 'db' || n === 'user') initDb(); });

/* ---------------- Coach: voice + avatar ---------------- */
const MOUTHS = [
  'M106 140 Q120 148 134 140 Q120 144 106 140Z',
  'M108 138 Q120 150 132 138 Q120 141 108 138Z',
  'M107 137 Q120 157 133 137 Q120 140 107 137Z',
  'M113 136 Q120 153 127 136 Q120 133 113 136Z',
];
let muted = false, lastSaid = '', talkTimer = null, voice = null, speakToken = 0;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  return vs.find(v => /en-IN/i.test(v.lang) && /female|heera|veena|neerja|google/i.test(v.name))
    || vs.find(v => /en-IN/i.test(v.lang)) || vs.find(v => /en-GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { voice = pickVoice(); speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); }; }
function mouth(i) { $('mouth').setAttribute('d', MOUTHS[i]); }
function startTalk() { $('head').classList.add('talk'); clearInterval(talkTimer); talkTimer = setInterval(() => mouth(1 + Math.floor(Math.random() * 3)), 120); }
function stopTalk() { clearInterval(talkTimer); talkTimer = null; $('head').classList.remove('talk'); mouth(0); }
function bubble(t) { $('bubble').textContent = t; }
let lastLang = 'en';
function say(text, opt = {}) {
  const lang = opt.lang || 'en';
  lastSaid = text; lastLang = lang; bubble(text);
  const token = ++speakToken;
  if (muted) { fakeTalk(text, token); return Promise.resolve(); }
  if (cap.tts) {
    return cap.tts.speak(text.slice(0, 1900), { voice: 'airy', rate: +$('rateSel').value, language: lang }).catch(() => {}).finally(() => { if (token === speakToken) stopTalk(); });
  }
  if (lang === 'te') { // browser fallback: only a real Telugu voice, never an English voice reading Telugu
    const tv = 'speechSynthesis' in window && speechSynthesis.getVoices().find(v => /^te/i.test(v.lang));
    if (!tv) { fakeTalk(text, token); if (!say.warned) { say.warned = 1; toast('No Telugu voice here: read Vani\'s words on screen'); } return Promise.resolve(); }
    speechSynthesis.cancel();
    return new Promise(res => { const u = new SpeechSynthesisUtterance(text); u.voice = tv; u.lang = tv.lang; u.rate = +$('rateSel').value; u.onstart = startTalk; u.onend = u.onerror = () => { stopTalk(); res(); }; speechSynthesis.speak(u); });
  }
  if (!('speechSynthesis' in window)) { fakeTalk(text, token); return Promise.resolve(); }
  speechSynthesis.cancel();
  const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
  return new Promise(res => {
    let i = 0;
    const next = () => {
      if (token !== speakToken) { stopTalk(); return res(); }
      if (i >= parts.length) { stopTalk(); return res(); }
      const u = new SpeechSynthesisUtterance(parts[i++].trim());
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-IN';
      u.rate = +$('rateSel').value; u.pitch = 1.05;
      u.onstart = startTalk;
      u.onend = next; u.onerror = next;
      speechSynthesis.speak(u);
    };
    next();
  });
}
function fakeTalk(text, token) { // animate briefly even when muted
  startTalk(); setTimeout(() => { if (token === speakToken) stopTalk(); }, Math.min(4000, 40 * text.length));
}
function hush() { speakToken++; try { cap.tts?.stop(); } catch {} if ('speechSynthesis' in window) speechSynthesis.cancel(); stopTalk(); }
onCap((n, t) => { if (n === 'tts' && t) t.onState(({ state }) => state === 'speaking' ? startTalk() : stopTalk()); });
(function blink() { setTimeout(() => { $('eyes').classList.add('blink'); setTimeout(() => $('eyes').classList.remove('blink'), 130); blink(); }, 2600 + Math.random() * 2600); })();
$('repeatBtn').onclick = () => lastSaid && say(lastSaid, { lang: lastLang });

/* ---------------- Coach language: English or Telugu ---------------- */
let coachLang = store.get('vani.coachLang', 'en');
const isTe = () => coachLang === 'te';
const PH = {
  en: {
    greet: () => 'Namaskaram! I am Vani, your speech coach. Start at level one, pick a topic, and I will guide you.',
    level: L => `Level ${L.n}, ${L.name}. ${L.goal}. Pick a topic to begin.`,
    prep: () => 'Your preparation time starts now. Plan your opening, your points, and your closing line.',
    cancel: () => 'Cancelled. Choose a topic when you are ready.',
    noWords: () => 'I could not hear any words. Please check your microphone and try again in Chrome.',
    done: (a, tip) => `Well done. You spoke for ${Math.floor(a.durSec / 60)} minutes ${Math.round(a.durSec % 60)} seconds, at ${a.wpm} words a minute, with ${a.fillers} filler words. My top tip: ${tip}${cap.sample ? ' Press Get AI coaching for detailed feedback on your content.' : ''}`,
    levelUp: n => `Excellent. You have passed three topics in this level. You are ready for level ${n}.`,
    nextTime: x => 'Next time: ' + x,
    followReady: () => 'Ready for the follow-up? Press Answer the follow-up.',
    qaDone: tip => tip,
    draft: () => 'Here is my version. Review it, then press Use this version if you like it.',
    custom: (t, mins) => `Let's practise ${t.title}. Target time is about ${mins}. Press Start preparation when ready.`,
    working: () => 'Vani is preparing your instructions in Telugu…',
  },
  te: {
    greet: () => 'నమస్కారం! నేను వాణి, మీ ప్రసంగ శిక్షకురాలిని. మొదటి స్థాయి నుంచి మొదలుపెట్టండి. ఒక అంశం ఎంచుకోండి, నేను మీకు దశలవారీగా సహాయం చేస్తాను.',
    level: L => `స్థాయి ${L.n}. ఒక అంశం ఎంచుకుని మొదలుపెట్టండి.`,
    prep: () => 'మీ సన్నద్ధత సమయం ఇప్పుడు మొదలవుతుంది. మీ ప్రారంభ వాక్యం, ముఖ్యాంశాలు, ముగింపు వాక్యం సిద్ధం చేసుకోండి.',
    cancel: () => 'రద్దు చేశాం. మీరు సిద్ధంగా ఉన్నప్పుడు ఒక అంశం ఎంచుకోండి.',
    noWords: () => 'నాకు మీ మాటలు వినిపించలేదు. దయచేసి మైక్రోఫోన్ చూసుకుని, Chrome లో మళ్లీ ప్రయత్నించండి.',
    done: a => `బాగుంది. మీరు ${Math.floor(a.durSec / 60)} నిమిషాలు ${Math.round(a.durSec % 60)} సెకన్లు మాట్లాడారు. నిమిషానికి ${a.wpm} పదాల వేగం, ${a.fillers} పూరక పదాలు.${cap.sample ? ' వివరమైన సలహా కోసం Get AI coaching నొక్కండి.' : ''}`,
    levelUp: n => `అద్భుతం! ఈ స్థాయిలో మూడు అంశాలు పూర్తి చేశారు. మీరు స్థాయి ${n} కి సిద్ధంగా ఉన్నారు.`,
    nextTime: x => 'తర్వాతి సారి: ' + x,
    followReady: () => 'తదుపరి ప్రశ్నకు సిద్ధమా? Answer the follow-up నొక్కండి.',
    qaDone: () => 'మీ సమాధానం పూర్తయింది. సమీక్ష కోసం AI review బటన్ నొక్కండి.',
    draft: () => 'ఇదిగో నా రూపం. చదివి చూడండి. నచ్చితే Use this version నొక్కండి.',
    custom: t => `${t.title} సాధన చేద్దాం. సిద్ధమైనప్పుడు Start preparation నొక్కండి.`,
    working: () => 'వాణి తెలుగులో సూచనలు సిద్ధం చేస్తోంది…',
  },
};
const P = (k, ...a) => say(PH[coachLang][k](...a), { lang: coachLang });
const sayC = text => say(text, { lang: coachLang });
const teCache = store.get('vani.teCache', {});
async function toTelugu(key, english) { // Claude adapts English instructions into natural spoken Telugu; cached per item
  if (teCache[key]) return teCache[key];
  if (!cap.sample) return null;
  try {
    const r = await cap.sample.json(`Rewrite the following coaching text as natural, simple spoken Telugu in Telugu script, the way a warm Hyderabad speech coach would say it aloud. Telangana idiom is welcome. Keep person and place names, and keep button names such as "Start preparation" in English. Do not add new content.\n\nText:\n${english}\n\nReturn only JSON: {"te": "the Telugu text"}`, { modelTier: 'default' });
    if (r?.te) { teCache[key] = r.te; store.set('vani.teCache', teCache); return r.te; }
  } catch {}
  return null;
}
async function sayAdapted(key, english) {
  if (!isTe()) return say(english);
  if (teCache[key]) return say(teCache[key], { lang: 'te' });
  if (!cap.sample) return say(english); // no AI available: fall back to English
  bubble(PH.te.working());
  const te = await toTelugu(key, english);
  return te ? say(te, { lang: 'te' }) : say(english);
}
function hearBtn(text) { // speaks a Telugu (or English) line aloud
  const b = el('button', 'btn small', '🔊 Hear it'); b.type = 'button'; b.style.marginTop = '6px';
  b.onclick = () => say(text, { lang: /[\u0C00-\u0C7F]/.test(text) ? 'te' : 'en' });
  return b;
}
function better(text) { const d = el('div', 'better', text); const w = el('div'); w.append(d, hearBtn(text)); return w; }
$('coachLang').value = coachLang;
$('coachLang').onchange = () => { coachLang = $('coachLang').value; store.set('vani.coachLang', coachLang); P('greet'); };
$('muteBtn').onclick = () => { muted = !muted; $('muteBtn').textContent = muted ? 'Voice off' : 'Voice on'; $('muteBtn').setAttribute('aria-pressed', String(muted)); if (muted) hush(); };

function beep(f = 880, ms = 180) {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.15, a.currentTime); o.start(); o.stop(a.currentTime + ms / 1000); o.onended = () => a.close(); } catch {}
}

/* ---------------- Speech recognition + media ---------------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function makeListener(lang, liveEl) {
  const L = { finals: [], on: false, rec: null, interim: '' };
  const render = () => {
    const txt = L.finals.map(f => esc(f.t)).join(' ');
    liveEl.innerHTML = (txt || L.interim) ? txt + (L.interim ? ' <em>' + esc(L.interim) + '</em>' : '') : '<em>Listening…</em>';
    liveEl.scrollTop = liveEl.scrollHeight;
  };
  L.start = () => {
    if (!SR) { liveEl.innerHTML = '<em>Live transcription is not available in this browser. Use Chrome for word counts. Timing still works.</em>'; return false; }
    L.rec = new SR(); L.rec.lang = lang; L.rec.continuous = true; L.rec.interimResults = true;
    L.rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) { const t = r[0].transcript.trim(); if (t) L.finals.push({ t, at: performance.now() }); }
        else interim += r[0].transcript;
      }
      L.interim = interim; render();
    };
    L.rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { L.on = false; liveEl.innerHTML = '<em>Microphone not available. Allow it when asked (the page may reload once), then press Start again. In the Claude apps, open this page in Chrome.</em>'; } };
    L.rec.onend = () => { if (L.on) { try { L.rec.start(); } catch {} } };
    L.on = true; liveEl.innerHTML = '<em>Listening…</em>';
    try { L.rec.start(); } catch {}
    return true;
  };
  L.stop = () => { L.on = false; try { L.rec && L.rec.stop(); } catch {} if (L.interim.trim()) { L.finals.push({ t: L.interim.trim(), at: performance.now() }); L.interim = ''; } };
  L.text = () => L.finals.map(f => f.t).join(' ');
  return L;
}

let media = null; // {stream, recorder, chunks, video}
async function startMedia(withCam) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return null;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withCam ? { width: 640, height: 480, facingMode: 'user' } : false });
    const recorder = new MediaRecorder(stream);
    const m = { stream, recorder, chunks: [], video: withCam };
    recorder.ondataavailable = e => e.data.size && m.chunks.push(e.data);
    recorder.start(1000);
    return m;
  } catch (e) { return { error: e.name || 'error' }; }
}
function stopMedia(m) {
  return new Promise(res => {
    if (!m || !m.recorder) return res(null);
    m.recorder.onstop = () => { m.stream.getTracks().forEach(t => t.stop()); res(new Blob(m.chunks, { type: m.recorder.mimeType || (m.video ? 'video/webm' : 'audio/webm') })); };
    try { m.recorder.stop(); } catch { m.stream.getTracks().forEach(t => t.stop()); res(null); }
  });
}

/* ---------------- Analysis ---------------- */
const FILLERS = {
  en: [/\bum+\b/gi, /\buh+\b/gi, /\blike\b/gi, /\bbasically\b/gi, /\bactually\b/gi, /\byou know\b/gi, /\bi mean\b/gi, /\bso so\b/gi],
  te: [/(^|\s)(ఆ+|ఈ+|ఏ+|అంటే|మరి|అయితే|అది|కదా|అదే|ఏంటంటే)(?=\s|$)/g, /\b(aa+|ee+|ante|mari|ayithe|adi|kada)\b/gi, /\bum+\b/gi, /\bbasically\b/gi, /\bactually\b/gi],
};
const STOP = new Set('the and that this with for are you our will have has was were from they them their there what when your into about just very also been more than then here which would could should'.split(' '));
function analyse(finals, durSec, lang, targetSec) {
  const text = finals.map(f => f.t).join(' ');
  const words = text.split(/\s+/).filter(Boolean);
  const n = words.length, mins = Math.max(durSec, 1) / 60;
  const isTe = lang.startsWith('te');
  const wpm = n ? Math.round(n / mins) : 0;
  let fillers = 0;
  for (const re of FILLERS[isTe ? 'te' : 'en']) fillers += (text.match(re) || []).length;
  const fpm = +(fillers / mins).toFixed(1);
  const longest = finals.reduce((m, f) => Math.max(m, f.t.split(/\s+/).filter(Boolean).length), 0);
  const counts = {};
  for (const w of words) { const k = w.toLowerCase().replace(/[.,!?;:"'()]/g, ''); if (k.length >= 4 && !STOP.has(k)) counts[k] = (counts[k] || 0) + 1; }
  const repeats = Object.entries(counts).filter(([, c]) => c >= Math.max(4, n / 40)).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const pace = isTe ? [80, 120] : [110, 150];
  // component scores
  const ratio = targetSec ? durSec / targetSec : 1;
  const sTime = targetSec ? Math.max(0, 30 - Math.max(0, Math.abs(ratio - 1) - 0.15) * 75) : 30;
  const sPace = !n ? 0 : wpm < pace[0] ? Math.max(0, 25 - (pace[0] - wpm) * 0.6) : wpm > pace[1] ? Math.max(0, 25 - (wpm - pace[1]) * 0.6) : 25;
  const sFill = !n ? 0 : fpm <= 2 ? 20 : Math.max(0, 20 - (fpm - 2) * 3.4);
  const sLong = !n ? 0 : longest <= 25 ? 15 : Math.max(0, 15 - (longest - 25) * 0.6);
  const sRep = !n ? 0 : Math.max(0, 10 - repeats.length * 3);
  const auto = Math.round(sTime + sPace + sFill + sLong + sRep);
  return { text, n, wpm, fillers, fpm, longest, repeats, pace, ratio, auto, durSec, targetSec, phrases: finals.length, hasText: n > 0 };
}
function tipsFor(a, topic) {
  const t = [];
  if (!a.hasText) t.push('No words were captured. Check the microphone permission and use Chrome, then try again.');
  if (a.targetSec) {
    if (a.ratio < 0.85) t.push(`You finished early (${fmt(a.durSec)} of ${fmt(a.targetSec)}). Add one example or story to fill the time.`);
    else if (a.ratio > 1.15) t.push(`You ran long (${fmt(a.durSec)} against ${fmt(a.targetSec)}). Cut to three points and end on your strongest line.`);
  }
  if (a.hasText && a.wpm > a.pace[1]) t.push(`You spoke fast (${a.wpm} words a minute). Slow down and pause after each key line, marked || in your script.`);
  if (a.hasText && a.wpm < a.pace[0]) t.push(`Your pace was slow (${a.wpm} words a minute). Prepare your opening line so you start with energy.`);
  if (a.fpm > 2) t.push(`About ${a.fpm} filler words a minute. Replace "aa", "ante" or "um" with a silent pause.`);
  if (a.longest > 30) t.push(`Your longest stretch was ${a.longest} words without a pause. Break long sentences into short ones.`);
  if (a.repeats.length) t.push(`You repeated "${a.repeats.map(r => r[0]).join('", "')}" often. Use variety or a stronger word.`);
  if (topic?.technique) t.push('Technique for next time: ' + topic.technique);
  if (t.length < 3 && a.hasText) t.unshift('Good control. Next, focus on stronger emotion in your closing line.');
  return t.slice(0, 5);
}

/* ---------------- Routing ---------------- */
const TABS = ['practice', 'greats', 'qa', 'studio', 'progress', 'help'];
function route() {
  const h = location.hash.slice(1); const cur = TABS.includes(h) ? h : 'practice';
  TABS.forEach(t => { $(t).hidden = t !== cur; const a = $('n-' + t); if (t === cur) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (cur === 'progress') renderProgress();
  if (cur === 'greats') renderGreats();
}
addEventListener('hashchange', route);

/* ---------------- Practice path ---------------- */
const LV = window.VANI_LEVELS, TP = window.VANI_TOPICS;
let curLevel = S.level, curTopic = null, session = null;
const bestScores = () => { const b = {}; for (const a of S.attempts) b[a.topicId] = Math.max(b[a.topicId] || 0, a.score); return b; };
function renderLevels() {
  const best = bestScores();
  $('levels').innerHTML = LV.map(l => {
    const ts = TP.filter(t => t.level === l.n), passed = ts.filter(t => (best[t.id] || 0) >= 70).length;
    return `<button class="chip" type="button" data-lv="${l.n}" aria-pressed="${l.n === curLevel}">${l.n}. ${esc(l.name)}<small>${passed}/${ts.length}</small></button>`;
  }).join('');
  const L = LV.find(l => l.n === curLevel);
  $('levelGoal').textContent = `Level ${L.n}, ${L.name}: ${L.goal}. ${L.pass}`;
  $('topics').innerHTML = TP.filter(t => t.level === curLevel).map(t => {
    const s = best[t.id];
    return `<button class="topic" type="button" data-tp="${t.id}" aria-pressed="${curTopic && curTopic.id === t.id}"><b>${esc(t.title)}${s >= 70 ? '<span class="badge">Passed</span>' : ''}</b><span class="te">${esc(t.te)}</span><div class="meta">${fmt(t.mins * 60)} speech · best ${s != null ? s : '–'}</div></button>`;
  }).join('');
}
$('levels').onclick = e => { const b = e.target.closest('[data-lv]'); if (!b) return; curLevel = +b.dataset.lv; S.level = curLevel; saveProfile(); curTopic = null; $('detail').hidden = true; renderLevels(); const L = LV.find(l => l.n === curLevel); P('level', L); };
$('topics').onclick = e => { const b = e.target.closest('[data-tp]'); if (!b) return; selectTopic(TP.find(t => t.id === b.dataset.tp)); };

function selectTopic(t, quiet) {
  curTopic = t; renderLevels();
  const d = $('detail'); d.hidden = false;
  $('dLevel').textContent = t.level ? `Level ${t.level} · ${LV.find(l => l.n === t.level).name}` : t.great ? 'Learn from the greats' : 'Your own speech';
  $('dTitle').textContent = t.title; $('dTe').textContent = t.te || '';
  $('dTime').textContent = `Prep ${fmt(t.prep)} · Speak ${fmt(t.mins * 60)}`;
  $('dBrief').textContent = t.brief;
  $('dSteps').innerHTML = t.steps.map(s => `<li>${esc(s)}</li>`).join('');
  $('dTech').textContent = t.technique;
  $('dOpener').textContent = t.opener ? `Possible opening: "${t.opener}"` : '';
  let extra = '';
  if (t.impromptu) { t._prompt = pick(window.VANI_IMPROMPTU); extra = `<div class="qbig">Your topic: ${esc(t._prompt)}</div>`; }
  if (t.heckler) { t._prompt = pick(window.VANI_HECKLES); extra = `<div class="qbig">Heckler shouts: "${esc(t._prompt)}"</div>`; }
  $('dExtra').innerHTML = extra;
  if (t.lang) $('langSel').value = t.lang;
  hideStages();
  if (!quiet) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const pick = a => a[Math.floor(Math.random() * a.length)];
function explain(t) {
  let s = `${t.title}. ${t.brief} `;
  if (t._prompt && t.impromptu) s += `Your topic is: ${t._prompt}. `;
  if (t._prompt && t.heckler) s += `Imagine someone in the crowd shouts: ${t._prompt}. `;
  s += 'Here are your steps. ' + t.steps.map((x, i) => `${i + 1}. ${x}`).join(' ') + ` Remember: ${t.technique} You have ${speakMins(t.mins)} to speak. When you are ready, press Start preparation.`;
  return sayAdapted('topic:' + t.id + ':' + (t._prompt || '') + ':' + (t.id === 'custom' ? t.title : ''), s);
}
const speakMins = m => m < 1 ? `${m * 60} seconds` : m === 1 ? 'one minute' : `${m} minutes`;
$('explainBtn').onclick = () => curTopic && explain(curTopic);

function hideStages() { $('stage').classList.remove('on'); $('fb').classList.remove('on'); }
let tick = null;
function setTimer(elapsed, target, mode) {
  $('sTimer').firstChild.nodeValue = fmt(mode === 'prep' ? target - elapsed : elapsed) + ' ';
  $('sTarget').textContent = mode === 'prep' ? 'preparation left' : `of ${fmt(target)} target`;
  const p = Math.min(1, elapsed / target), bar = $('sBar');
  bar.style.width = (p * 100) + '%';
  bar.className = mode === 'prep' ? '' : elapsed > target * 1.15 ? 'over' : elapsed >= target * 0.85 ? 'in' : '';
}
async function startPrep() {
  if (!curTopic) return;
  hush(); hideStages(); $('stage').classList.add('on');
  session = { topic: curTopic, mode: 'prep', t0: performance.now() };
  $('sMode').textContent = 'Preparation'; $('sHint').textContent = 'Plan your opening line, three points and closing line. Do not write the full speech.';
  $('sLive').innerHTML = '<em>Think about your hook, your points and your last line.</em>';
  $('skipBtn').hidden = false; $('stopBtn').hidden = true; $('cam').hidden = true; $('camNote').textContent = '';
  $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  P('prep');
  const T = curTopic.prep;
  clearInterval(tick);
  tick = setInterval(() => {
    const el = (performance.now() - session.t0) / 1000;
    setTimer(el, T, 'prep');
    if (el >= T) { clearInterval(tick); startSpeaking(); }
  }, 250);
}
async function startSpeaking() {
  if (!curTopic) return;
  clearInterval(tick); hush(); hideStages(); $('stage').classList.add('on');
  const t = curTopic, lang = $('langSel').value, target = t.mins * 60;
  $('sMode').innerHTML = '<span class="recdot"></span>Speaking'; $('sHint').textContent = 'Speak naturally. The bar turns green in the target window and pink if you run long.';
  $('skipBtn').hidden = true; $('stopBtn').hidden = false;
  $('stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const listener = makeListener(lang, $('sLive'));
  const withCam = $('camChk').checked;
  media = await startMedia(withCam);
  if (media?.error) { $('camNote').textContent = 'Camera or microphone recording was blocked, so there will be no playback. Transcription may still work.'; media = null; }
  if (media?.video) { const v = $('cam'); v.srcObject = media.stream; v.hidden = false; v.play().catch(() => {}); $('camNote').textContent = 'Recording. You can watch it back after you stop.'; }
  else if (media) { $('cam').hidden = true; $('camNote').textContent = 'Recording audio for playback.'; }
  beep();
  listener.start();
  session = { topic: t, mode: 'speak', t0: performance.now(), lang, target, listener };
  tick = setInterval(() => {
    const el = (performance.now() - session.t0) / 1000;
    setTimer(el, target, 'speak');
    if (el > target * 1.6) stopSpeaking(); // safety stop
  }, 250);
}
async function stopSpeaking() {
  if (!session || session.mode !== 'speak') return;
  clearInterval(tick);
  const s = session; session = null;
  const dur = (performance.now() - s.t0) / 1000;
  s.listener.stop();
  beep(660, 140);
  await new Promise(r => setTimeout(r, 700)); // let final results arrive
  const blob = await stopMedia(media); const hadVideo = media?.video; media = null;
  const v = $('cam'); v.srcObject = null; v.hidden = true;
  const a = analyse(s.listener.finals, dur, s.lang, s.target);
  showFeedback(s.topic, a, s.lang, blob, hadVideo);
}
function cancelSession() {
  clearInterval(tick); hush();
  if (session?.listener) session.listener.stop();
  session = null; stopMedia(media); media = null; $('cam').srcObject = null; hideStages();
  P('cancel');
}
$('prepBtn').onclick = startPrep;
$('goBtn').onclick = startSpeaking;
$('skipBtn').onclick = startSpeaking;
$('stopBtn').onclick = stopSpeaking;
$('cancelBtn').onclick = cancelSession;

let lastResult = null;
function scoreWithChecks() {
  if (!lastResult) return 0;
  const boxes = [...document.querySelectorAll('#fbChecks input')];
  const pct = boxes.length ? boxes.filter(b => b.checked).length / boxes.length : 0;
  return Math.round(lastResult.a.auto * 0.7 + pct * 30);
}
function statCard(val, label, cls) { return `<div class="stat ${cls || ''}"><b>${val}</b><span>${label}</span></div>`; }
function renderStats() {
  const { a } = lastResult, sc = scoreWithChecks();
  const timeOk = a.targetSec ? Math.abs(a.ratio - 1) <= 0.15 : true;
  const paceOk = a.wpm >= a.pace[0] && a.wpm <= a.pace[1];
  $('fbStats').innerHTML =
    statCard(sc, 'Overall score out of 100', sc >= 70 ? 'good' : 'hot') +
    statCard(fmt(a.durSec), a.targetSec ? `Time (target ${fmt(a.targetSec)})` : 'Time', timeOk ? 'good' : 'hot') +
    statCard(a.hasText ? a.wpm : '–', `Words a minute (aim ${a.pace[0]}–${a.pace[1]})`, a.hasText ? (paceOk ? 'good' : 'hot') : '') +
    statCard(a.hasText ? a.fillers : '–', `Filler words (${a.fpm}/min)`, a.hasText ? (a.fpm <= 2 ? 'good' : 'hot') : '') +
    statCard(a.hasText ? a.longest : '–', 'Longest stretch without pause', a.hasText ? (a.longest <= 30 ? 'good' : 'hot') : '');
}
function showFeedback(topic, a, lang, blob, hadVideo) {
  lastResult = { topic, a, lang, at: Date.now() };
  hideStages(); $('fb').classList.add('on');
  $('fbTitle').textContent = topic.title + (topic._prompt ? ` · ${topic._prompt}` : '');
  $('fbTips').innerHTML = tipsFor(a, topic).map(x => `<li>${esc(x)}</li>`).join('');
  $('fbChecks').innerHTML = topic.checklist.map((c, i) => `<label><input type="checkbox" id="ck${i}"> <span>${esc(c)}</span></label>`).join('');
  $('fbText').textContent = a.text || 'No transcript captured.';
  const m = $('fbMedia'); m.innerHTML = '';
  if (blob && blob.size) {
    const url = URL.createObjectURL(blob);
    const el = document.createElement(hadVideo ? 'video' : 'audio'); el.controls = true; el.src = url; if (hadVideo) el.style.maxWidth = '480px'; else el.style.width = '100%';
    m.append(el);
    if (cap.downloads) {
      const dl = document.createElement('button'); dl.type = 'button'; dl.textContent = 'Download recording'; dl.className = 'btn small'; dl.style.display = 'block'; dl.style.marginTop = '8px';
      const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      dl.onclick = () => cap.downloads.save({ filename: `vani-${topic.id}-${stamp}.webm`, data: blob }).then(() => toast('Recording saved')).catch(e => { if (e?.code !== 'declined') toast('Could not save the recording here'); });
      m.append(dl);
    }
  }
  renderStats();
  resetAI(a);
  $('fb').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const tips = tipsFor(a, topic);
  if (!a.hasText) P('noWords'); else P('done', a, tips[0]);
}
$('fbChecks').onchange = () => lastResult && renderStats();
$('saveBtn').onclick = () => {
  if (!lastResult) return;
  const { topic, a } = lastResult;
  S.attempts.push({ topicId: topic.id, title: topic.title, level: topic.level || 0, date: new Date().toISOString(), score: scoreWithChecks(), ai: lastResult.ai ?? null, dur: Math.round(a.durSec), wpm: a.wpm, fillers: a.fillers });
  S.attempts = S.attempts.slice(-300);
  saveProfile(); toast(S.ok ? 'Attempt saved to your account' : 'Attempt saved in this browser');
  renderLevels();
  const L = curLevel, ts = TP.filter(t => t.level === L), best = bestScores();
  if (L < 5 && ts.filter(t => (best[t.id] || 0) >= 70).length >= 3) P('levelUp', L + 1);
};
$('againBtn').onclick = () => { if (curTopic) { selectTopic(curTopic, true); startPrep(); } };
$('claudeBtn').onclick = () => {
  if (!lastResult) return;
  const { topic, a, lang } = lastResult;
  copy(`Using my telugu-speech-coach skill, give me rehearsal feedback (mode 2) on this practice attempt.

Topic: ${topic.title}${topic._prompt ? ' (' + topic._prompt + ')' : ''} · Level ${topic.level || 'custom'}
Brief: ${topic.brief}
Language: ${lang.startsWith('te') ? 'Telugu' : 'English'}
Time: ${fmt(a.durSec)} (target ${fmt(a.targetSec)}) · Pace: ${a.wpm} words/min · Fillers: ${a.fillers} · Longest stretch: ${a.longest} words

Transcript (machine transcribed, may contain errors):
${a.text || '(none captured)'}`);
};

/* ---------------- AI coaching (Claude) ---------------- */
const COACH_RULES = `You are Vani, a senior Telugu public-speaking coach for Keerthi Reddy, a BJP leader in Hyderabad preparing for a possible Khairatabad by-election. She is educated, articulate and new to mass politics. Target tone: controlled fire, firm on issues, warm with people, never shrill.
Rules: be honest and specific; praise what works, name real weaknesses. Never suggest communal, caste, gender or personal attacks; criticise records and policies only. No false promises: separate what she will do, what she will fight for, and what needs government support. If she states a number or fact that needs checking, say so. Borrow techniques from great Telugu speakers (NTR's pride and pauses, YSR's warmth, KCR's proverbs and Telangana idiom, KTR's bilingual clarity, Venkaiah Naidu's wordplay, Revanth Reddy's punchy lines, Pawan Kalyan's emotion, Garikapati's humour, Kavitha's poise) but never copy their actual lines. The transcript is machine-transcribed and may contain errors; ignore obvious transcription mistakes. Write rewritten lines in the language she used (Telugu script if she spoke Telugu). Keep every field short and practical.`;
function resetAI(a) {
  const box = $('aiBox'), out = $('aiOut'), btn = $('aiBtn');
  out.replaceChildren(); lastResult.ai = null;
  box.hidden = !cap.sample;
  btn.disabled = !a.hasText; btn.hidden = false;
  $('aiNote').textContent = a.hasText ? 'Claude reads your transcript and coaches you on content, structure and language, using techniques of great Telugu speakers.' : 'AI coaching needs a transcript. Try again in Chrome with the microphone allowed.';
}
onCap(n => { if (n === 'sample' && lastResult) $('aiBox').hidden = !cap.sample; });
async function aiCoach() {
  if (!cap.sample || !lastResult) return;
  const { topic, a, lang } = lastResult, btn = $('aiBtn'), out = $('aiOut');
  btn.disabled = true; out.replaceChildren(el('p', 'note', 'Vani is reading your speech…'));
  const prompt = `${COACH_RULES}

Exercise: ${topic.title}${topic._prompt ? ' (' + topic._prompt + ')' : ''}
Brief: ${topic.brief}
Steps: ${topic.steps.join(' | ')}
Technique to apply: ${topic.technique}
Language she chose: ${lang.startsWith('te') ? 'Telugu' : 'English'}
Measured delivery: ${fmt(a.durSec)} against a target of ${fmt(a.targetSec)}, ${a.wpm} words a minute, ${a.fillers} filler words, longest stretch without a pause ${a.longest} words.

Transcript:
<<<${a.text.slice(0, 6000)}>>>

Return only JSON with these fields (write summary, strengths, issue and next_step in ${isTe() ? 'simple spoken Telugu, in Telugu script' : 'English'}):
{"summary": "two sentences Vani says aloud to Keerthi",
 "content_score": integer 0-100 for content and structure only (not delivery),
 "strengths": ["up to 2 short strings"],
 "fixes": [{"issue": "short description", "better_line": "a rewritten line in her language"}] (up to 3),
 "opening": "a stronger opening line in her language",
 "closing": "a stronger closing line in her language",
 "next_step": "one instruction for her next attempt"}`;
  try {
    const r = await cap.sample.json(prompt, { modelTier: 'default' });
    lastResult.ai = Number.isFinite(+r.content_score) ? Math.round(+r.content_score) : null;
    out.replaceChildren();
    const head = el('div', 'stats');
    const st = el('div', 'stat ' + ((lastResult.ai ?? 0) >= 70 ? 'good' : 'hot')); st.append(el('b', null, lastResult.ai ?? '–'), el('span', null, 'AI content score out of 100'));
    head.append(st); out.append(head, el('p', null, r.summary || ''));
    if (r.strengths?.length) { out.append(el('p', 'lbl', 'What worked')); const ul = el('ul', 'tips'); r.strengths.slice(0, 2).forEach(x => ul.append(el('li', null, x))); out.append(ul); }
    (r.fixes || []).slice(0, 3).forEach(f => { const d = el('div', 'fix'); d.append(el('div', null, f.issue || ''), better(f.better_line || '')); out.append(d); });
    if (r.opening) { const d = el('div', 'fix'); d.append(el('div', 'lbl', 'Stronger opening'), better(r.opening)); out.append(d); }
    if (r.closing) { const d = el('div', 'fix'); d.append(el('div', 'lbl', 'Stronger closing'), better(r.closing)); out.append(d); }
    if (r.next_step) out.append(el('p', null, PH[coachLang].nextTime(r.next_step)));
    btn.hidden = true;
    sayC(`${r.summary || ''} ${r.next_step ? PH[coachLang].nextTime(r.next_step) : ''}`);
  } catch (e) {
    out.replaceChildren(el('p', 'note', errText(e)));
    if (e?.code === 'not_granted') $('aiBox').hidden = true; else btn.disabled = false;
  }
}
$('aiBtn').onclick = aiCoach;

/* ---------------- Learn from the greats ---------------- */
const GR = window.VANI_GREATS;
function greatTopic(g) {
  return { id: g.id, level: 0, great: true, title: `${g.who}: ${g.drill.title}`, te: g.skill, mins: g.drill.mins, prep: g.drill.prep,
    brief: g.drill.brief, steps: g.drill.steps, technique: `${g.skill}. ${g.what} Avoid: ${g.avoid}`, checklist: g.drill.checklist, opener: '' };
}
function renderGreats() {
  const best = bestScores();
  $('greatsList').innerHTML = GR.map(g => `<article class="great"><h3>${esc(g.who)}${(best[g.id] || 0) >= 70 ? '<span class="badge">Passed</span>' : ''}</h3><div class="sk">${esc(g.skill)}</div>
    <p><span class="lbl">What they do:</span> ${esc(g.what)}</p><p><span class="lbl">Why it works:</span> ${esc(g.why)}</p><p><span class="lbl">Watch out:</span> ${esc(g.avoid)}</p>
    <p class="note">Drill: ${esc(g.drill.title)} · ${fmt(g.drill.mins * 60)}</p><button class="btn small" type="button" data-g="${g.id}">Practise this</button></article>`).join('');
}
$('greatsList').onclick = e => {
  const b = e.target.closest('[data-g]'); if (!b) return;
  const g = GR.find(x => x.id === b.dataset.g), t = greatTopic(g);
  location.hash = '#practice';
  setTimeout(() => { selectTopic(t); sayAdapted('great:' + g.id, `${g.who}'s technique: ${g.skill}. ${g.what} ${g.why} Your drill: ${g.drill.brief} Press Start preparation when ready.`); }, 50);
};

/* ---------------- Q&A drill ---------------- */
const QA = window.VANI_QA;
$('qaCat').innerHTML = '<option value="all">All categories</option>' + Object.keys(QA).map(k => `<option>${esc(k)}</option>`).join('');
let qa = null, qaThread = [], qaFollow = null;
function qaAsk(followUp) {
  qaStopNow(true);
  const cat = $('qaCat').value;
  const pool = cat === 'all' ? Object.values(QA).flat() : QA[cat];
  const q = typeof followUp === 'string' ? followUp : pick(pool);
  if (typeof followUp !== 'string') qaThread = [];
  $('qaQ').textContent = q; $('qaFb').innerHTML = ''; $('qaLive').innerHTML = '<em>Listen to the question…</em>';
  $('qaTimer').textContent = '0:30'; $('qaBar').style.width = '0'; $('qaBar').className = '';
  const ask = async () => {
    if (isTe() && !/[\u0C00-\u0C7F]/.test(q)) {
      const te = cap.sample ? (bubble(PH.te.working()), await toTelugu('q:' + q, q)) : null;
      if (te) { $('qaQ').textContent = te; $('qaQ').title = q; return say(te, { lang: 'te' }); }
    }
    return say(q, { lang: /[\u0C00-\u0C7F]/.test(q) ? 'te' : 'en' });
  };
  ask().then(() => qaStart(q));
}
function qaStart(q) {
  const lang = $('qaLang').value;
  const listener = makeListener(lang, $('qaLive'));
  beep(); listener.start();
  qa = { q, lang, listener, t0: performance.now() };
  $('qaStop').disabled = false;
  clearInterval(qa.tick);
  qa.tick = setInterval(() => {
    const el = (performance.now() - qa.t0) / 1000;
    $('qaTimer').textContent = fmt(Math.max(0, 30 - el));
    const b = $('qaBar'); b.style.width = Math.min(100, el / 30 * 100) + '%'; b.className = el > 30 ? 'over' : el >= 20 ? 'in' : '';
    if (el >= 40) qaStopNow();
  }, 250);
}
async function qaStopNow(silent) {
  if (!qa) return;
  const s = qa; qa = null; clearInterval(s.tick); s.listener.stop(); $('qaStop').disabled = true;
  if (silent) return;
  beep(660, 140);
  await new Promise(r => setTimeout(r, 600));
  const dur = (performance.now() - s.t0) / 1000;
  const a = analyse(s.listener.finals, dur, s.lang, 30);
  const tips = [];
  if (!a.hasText) tips.push('No words captured. Check the microphone and use Chrome.');
  if (dur < 15 && a.hasText) tips.push('Very short. Add your bridge: one line that takes the question back to your message.');
  if (dur > 35) tips.push('Too long for TV. Aim for 20 to 30 seconds.');
  if (a.fpm > 2) tips.push(`About ${a.fpm} filler words a minute. Pause instead.`);
  if (a.longest > 30) tips.push('Break your answer into short sentences.');
  tips.push('Structure: acknowledge in one line, bridge to your message, end with a clear line.');
  $('qaFb').innerHTML = `<div class="stats">${statCard(fmt(dur), 'Answer length (aim 0:20–0:30)', dur >= 18 && dur <= 35 ? 'good' : 'hot')}${statCard(a.hasText ? a.fillers : '–', 'Filler words', a.fpm <= 2 ? 'good' : 'hot')}${statCard(a.hasText ? a.n : '–', 'Words')}</div><ul class="tips">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
  <div class="checks"><label><input type="checkbox"> I acknowledged the question briefly</label><label><input type="checkbox"> I bridged to my message</label><label><input type="checkbox"> I ended with a clear line</label><label><input type="checkbox"> I stayed calm</label></div>
  <div class="row" style="margin-top:8px"><button class="btn hot small" type="button" id="qaAI">AI review and follow-up</button><button class="btn small" type="button" id="qaCopy">Copy answer</button></div><div id="qaAIOut" aria-live="polite"></div>`;
  $('qaCopy').onclick = () => copy(`Question: ${s.q}\nMy answer (${fmt(dur)}, machine transcribed):\n${a.text || '(none captured)'}`);
  qaThread.push({ q: s.q, a: a.text || '(no answer captured)', dur: Math.round(dur) });
  const aiB = $('qaAI'); aiB.hidden = !cap.sample; aiB.disabled = !a.hasText;
  aiB.onclick = () => qaReview(s.lang);
  P('qaDone', tips[0]);
}
$('qaAsk').onclick = () => qaAsk();
$('qaNext').onclick = () => qaAsk();
$('qaStop').onclick = () => qaStopNow();
async function qaReview(lang) {
  const out = $('qaAIOut'), b = $('qaAI'); if (!cap.sample || !out) return;
  b.disabled = true; out.replaceChildren(el('p', 'note', 'Vani is reviewing your answer…'));
  const hist = qaThread.slice(-4).map((t, i) => `Q${i + 1}: ${t.q}\nHer answer (${t.dur}s): <<<${t.a.slice(0, 1500)}>>>`).join('\n\n');
  const prompt = `${COACH_RULES}

You are also playing a sharp but fair Hyderabad TV reporter in a mock press conference. Ideal answers are 20-30 seconds: acknowledge briefly, bridge to her message, end with a clear line.
Conversation so far:
${hist}

Review her LAST answer. Write verdict, worked, fix and follow_up in ${isTe() ? 'simple spoken Telugu, in Telugu script' : 'English'}. Return only JSON:
{"verdict": "one sentence Vani says aloud",
 "score": integer 0-10,
 "worked": "one short thing that worked",
 "fix": "the single most important fix",
 "better_answer": "a stronger 25-second answer in ${lang.startsWith('te') ? 'Telugu script' : 'English'}, in her voice, with no false promises",
 "follow_up": "a tougher follow-up question a reporter would ask next, based on what she said"}`;
  try {
    const r = await cap.sample.json(prompt, { modelTier: 'default' });
    out.replaceChildren();
    const st = el('div', 'stats'); const c = el('div', 'stat ' + (+r.score >= 7 ? 'good' : 'hot')); c.append(el('b', null, (r.score ?? '–') + '/10'), el('span', null, 'Answer score')); st.append(c);
    const box = el('div', 'ai'); box.append(st, el('p', null, r.verdict || ''));
    if (r.worked) box.append(el('p', null, 'Worked: ' + r.worked));
    if (r.fix) box.append(el('p', null, 'Fix: ' + r.fix));
    if (r.better_answer) { const d = el('div', 'fix'); d.append(el('div', 'lbl', 'A stronger answer'), better(r.better_answer)); box.append(d); }
    if (r.follow_up) {
      qaFollow = r.follow_up;
      const d = el('div', 'fix'); d.append(el('div', 'lbl', 'Reporter follow-up'), el('div', 'better', r.follow_up));
      const go = el('button', 'btn primary small', 'Answer the follow-up'); go.type = 'button'; go.style.marginTop = '8px';
      go.onclick = () => qaAsk(qaFollow); d.append(go); box.append(d);
    }
    out.append(box);
    sayC(`${r.verdict || ''} ${r.follow_up ? PH[coachLang].followReady() : ''}`);
  } catch (e) { out.replaceChildren(el('p', 'note', errText(e))); if (e?.code !== 'not_granted') b.disabled = false; }
}

/* ---------------- Speech studio ---------------- */
const body = $('spBody');
function estimate() {
  const n = body.value.replace(/\|\||\*\*|\(crowd\)/g, ' ').split(/\s+/).filter(Boolean).length;
  const rate = $('spLang').value.startsWith('te') ? 100 : 130;
  const pauses = (body.value.match(/\|\|/g) || []).length;
  const sec = n / rate * 60 + pauses * 1.5;
  $('spStats').textContent = `${n} words · ${pauses} pauses · about ${fmt(sec)} to speak`;
  return { n, sec };
}
body.addEventListener('input', estimate); $('spLang').addEventListener('change', estimate);
document.querySelectorAll('[data-ins],[data-wrap]').forEach(b => b.onclick = () => {
  const s = body.selectionStart, e = body.selectionEnd, v = body.value;
  if (b.dataset.ins) { body.value = v.slice(0, s) + b.dataset.ins + v.slice(e); body.selectionStart = body.selectionEnd = s + b.dataset.ins.length; }
  else { const w = b.dataset.wrap, sel = v.slice(s, e) || 'key line'; body.value = v.slice(0, s) + w + sel + w + v.slice(e); body.selectionStart = s + w.length; body.selectionEnd = s + w.length + sel.length; }
  body.focus(); estimate();
});
function renderSpeech(txt) {
  return txt.split(/\n{1,}/).filter(p => p.trim()).map(p => {
    let h = esc(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\s*\|\|\s*/g, ' <span class="pause">‖</span> ');
    if (/^\s*\(crowd\)/i.test(p)) h = `<span class="crowd">${h.replace(/^\s*\(crowd\)\s*/i, '👥 ')}</span>`;
    else h = h.replace(/\(crowd\)/gi, '👥');
    return `<p>${h}</p>`;
  }).join('');
}
$('spPrint').onclick = () => {
  if (!body.value.trim()) return toast('Write the speech first');
  const { sec } = estimate();
  const title = $('spTitle').value || 'Speech';
  const html = `<!DOCTYPE html><html lang="te"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:22px/1.8 "Noto Sans Telugu",Arial,sans-serif;color:#000;max-width:900px;margin:30px auto;padding:0 24px}h1{font-size:30px;margin:0 0 4px}.m{font-size:14px;color:#444;border-bottom:1px solid #999;padding-bottom:8px;margin-bottom:24px}.pause{color:#C4157F;font-weight:700}.crowd{background:#e8e8e8;border-radius:6px;padding:0 4px}button{font:16px Arial;padding:8px 16px;margin-bottom:16px}@media print{button{display:none}.pause{color:#000}}</style></head><body><button onclick="print()">Print</button><h1>${esc(title)}</h1><div class="m">${esc($('spAud').value || '')}${$('spAud').value ? ' · ' : ''}About ${fmt(sec)} · ‖ = pause · bold = emphasis · 👥 = crowd line</div>${renderSpeech(body.value)}</body></html>`;
  if (!cap.downloads) return toast('Downloads are not available here. Use Copy speech text.');
  const fname = (title.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 60) || 'speech') + '.html';
  cap.downloads.save({ filename: fname, data: html })
    .then(() => toast('Saved. Open the file and press Print.')).catch(e => { if (e?.code !== 'declined') toast('Could not save the file here'); });
};
// teleprompter
let pRun = false, pRaf = 0, pLast = 0;
function pFrame(ts) {
  if (!pRun) return;
  const dt = pLast ? (ts - pLast) / 1000 : 0; pLast = ts;
  const el = $('ptext'); el.scrollTop += dt * +$('pSpeed').value;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) { pRun = false; $('pPlay').textContent = 'Play'; return; }
  pRaf = requestAnimationFrame(pFrame);
}
function pToggle() { pRun = !pRun; $('pPlay').textContent = pRun ? 'Pause' : 'Play'; pLast = 0; if (pRun) pRaf = requestAnimationFrame(pFrame); else cancelAnimationFrame(pRaf); }
$('spPrompt').onclick = () => {
  if (!body.value.trim()) return toast('Write the speech first');
  $('ptext').innerHTML = renderSpeech(body.value); $('ptext').scrollTop = 0; $('prompter').classList.add('on');
  $('ptext').style.fontSize = $('pSize').value + 'px'; pRun = false; $('pPlay').textContent = 'Play'; $('pPlay').focus();
};
$('pPlay').onclick = pToggle;
$('pTop').onclick = () => { $('ptext').scrollTop = 0; };
$('pSize').oninput = () => { $('ptext').style.fontSize = $('pSize').value + 'px'; };
$('pMirror').onchange = () => $('ptext').classList.toggle('mirror', $('pMirror').checked);
function pClose() { pRun = false; cancelAnimationFrame(pRaf); $('prompter').classList.remove('on'); }
$('pClose').onclick = pClose;
addEventListener('keydown', e => {
  if (!$('prompter').classList.contains('on')) return;
  if (e.key === 'Escape') pClose();
  else if (e.key === ' ') { e.preventDefault(); pToggle(); }
  else if (e.key === 'ArrowUp') $('pSpeed').value = +$('pSpeed').value + 5;
  else if (e.key === 'ArrowDown') $('pSpeed').value = Math.max(10, +$('pSpeed').value - 5);
});
// drafts
function drafts() { return S.drafts; }
function renderDrafts() { $('spDrafts').innerHTML = '<option value="">Choose a draft…</option>' + drafts().map((d, i) => `<option value="${i}">${esc(d.title || 'Untitled')} · ${new Date(d.at).toLocaleDateString()}</option>`).join(''); }
$('spSave').onclick = () => {
  if (!body.value.trim()) return toast('Nothing to save yet');
  const list = S.drafts, title = $('spTitle').value.trim() || 'Untitled';
  const i = list.findIndex(x => x.title === title);
  const d = { id: i >= 0 && list[i].id ? list[i].id : 'd' + Date.now().toString(36), title, aud: $('spAud').value, lang: $('spLang').value, body: body.value, at: Date.now() };
  if (i >= 0) list.splice(i, 1); list.unshift(d); S.drafts = list.slice(0, 50);
  saveDraftDoc(d); toast(S.ok ? 'Draft saved to your account' : 'Draft saved in this browser');
  renderDrafts();
};
$('spDrafts').onchange = () => { const d = drafts()[+$('spDrafts').value]; if (!d) return; $('spTitle').value = d.title; $('spAud').value = d.aud || ''; $('spLang').value = d.lang || 'te-IN'; body.value = d.body; estimate(); };
$('spNew').onclick = () => { $('spTitle').value = ''; $('spAud').value = ''; body.value = ''; $('spDrafts').value = ''; estimate(); body.focus(); };
$('spClaude').onclick = () => { if (!body.value.trim()) return toast('Write the speech first'); copy(body.value); };
$('spAI').onclick = async () => {
  if (!body.value.trim()) return toast('Write the speech first');
  if (!cap.sample) return toast('AI is not available in this view');
  const b = $('spAI'); b.disabled = true; $('spAIBox').hidden = false; $('spAIText').value = 'Vani is working on your speech…'; $('spAINotes').textContent = '';
  const prompt = `${COACH_RULES}

Improve this speech draft. Keep her voice and language (${$('spLang').value.startsWith('te') ? 'Telugu, Telangana idiom; English words only where natural' : 'English'}). Give it a strong hook, at most three points (problem, one fact, action, memorable line), fair contrast if relevant, and a call to action with a repeatable slogan. Mark pauses with || , emphasis with **bold**, and crowd call-and-response lines starting with (crowd). Keep roughly the same length unless it is too long. Mark any number or claim that needs checking as [verify].
Title: ${$('spTitle').value}
Audience: ${$('spAud').value}

Draft:
<<<${body.value.slice(0, 8000)}>>>

Return only JSON: {"speech": "the improved speech, paragraphs separated by blank lines", "notes": ["up to 3 short notes in English on what you changed"]}`;
  try {
    const r = await cap.sample.json(prompt, { modelTier: 'default' });
    $('spAIText').value = r.speech || ''; $('spAINotes').textContent = (r.notes || []).slice(0, 3).join(' · ');
    P('draft');
  } catch (e) { $('spAIText').value = ''; $('spAINotes').textContent = errText(e); }
  b.disabled = false;
};
$('spAIUse').onclick = () => { const v = $('spAIText').value.trim(); if (!v) return; S.undo = body.value; body.value = v; $('spAIBox').hidden = true; estimate(); toast('Vani\'s version is in the editor. Save it as a draft to keep it.'); };
$('spAIDrop').onclick = () => { $('spAIBox').hidden = true; };
$('spPractice').onclick = () => {
  if (!body.value.trim()) return toast('Write the speech first');
  const { sec } = estimate();
  const t = { id: 'custom', level: 0, title: $('spTitle').value || 'My speech', te: '', mins: Math.max(0.5, Math.round(sec / 30) / 2), prep: 60, lang: $('spLang').value,
    brief: `Deliver your own speech${$('spAud').value ? ' to: ' + $('spAud').value : ''}. Use the teleprompter or printed copy if you need it, but look up often.`,
    steps: ['Read it once aloud slowly.', 'Mark where you will pause and look up.', 'Deliver it with energy, as if the audience is in front of you.', 'Watch the recording and note one fix.'],
    technique: 'Look up at the end of every sentence. Eye contact builds trust.',
    checklist: ['I looked up at the end of most sentences', 'I paused at the || marks', 'I stressed the bold words', 'My closing line was strong'], opener: '' };
  location.hash = '#practice';
  setTimeout(() => { selectTopic(t); P('custom', t, speakMins(t.mins)); }, 50);
};

/* ---------------- Progress ---------------- */
function renderProgress() {
  const list = S.attempts;
  const last5 = list.slice(-5), avg = last5.length ? Math.round(last5.reduce((s, a) => s + a.score, 0) / last5.length) : 0;
  const best = bestScores();
  const passed = TP.filter(t => (best[t.id] || 0) >= 70).length;
  const fill = list.slice(-5); const avgF = fill.length ? (fill.reduce((s, a) => s + a.fillers / Math.max(a.dur / 60, .1), 0) / fill.length).toFixed(1) : '–';
  $('pgStats').innerHTML = statCard(list.length, 'Practice attempts saved') + statCard(last5.length ? avg : '–', 'Average score, last 5', avg >= 70 ? 'good' : '') + statCard(`${passed}/${TP.length}`, 'Topics passed') + statCard(avgF, 'Fillers a minute, last 5');
  $('pgLevels').innerHTML = LV.map(l => { const ts = TP.filter(t => t.level === l.n), p = ts.filter(t => (best[t.id] || 0) >= 70).length; return `<div class="lvl"><span>${l.n}. ${esc(l.name)}</span><i style="width:${p / ts.length * 100}%"></i><b>${p}/${ts.length}</b></div>`; }).join('');
  $('pgTable').innerHTML = list.length ? list.slice(-15).reverse().map(a => `<tr><td>${new Date(a.date).toLocaleDateString()}</td><td>${esc(a.title)}</td><td class="num">${a.score}${a.ai != null ? ' · AI ' + a.ai : ''}</td><td class="num">${fmt(a.dur)}</td><td class="num">${a.fillers}</td></tr>`).join('') : '<tr><td colspan="5" class="note">No saved attempts yet. Finish a topic and press "Save this attempt".</td></tr>';
}
$('pgClear').onclick = () => {
  const b = $('pgClear');
  if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = 'Click again to delete all history'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Clear history'; }, 4000); return; }
  delete b.dataset.arm; b.textContent = 'Clear history';
  S.attempts = []; saveProfile(); renderProgress(); renderLevels(); renderGreats(); toast('History cleared');
};

/* ---------------- Init ---------------- */
renderLevels(); renderGreats(); renderDrafts(); estimate(); route();
if (!SR) bubble('Namaskaram! I\'m Vani. For live transcription, please open this page in Google Chrome. Timing, recording and the speech studio still work here.');
document.addEventListener('click', function greet() {
  document.removeEventListener('click', greet);
  if (!lastSaid) P('greet');
}, { once: true });
})();
