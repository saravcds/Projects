/* Agility Tender Portal: shared data layer (Supabase) */
(function () {
  const URL = 'https://almbrpsdzouxzjcdbqsm.supabase.co';
  const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFsbWJycHNkem91eHpqY2RicXNtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyODUwMTMsImV4cCI6MjExMTg2MTAxM30.toA3V9KVBN_6NCVoHdQzOuRKljbzZ1xNsHYT2agmiJ4';
  const DEMO_PW = 'Agility@2026';
  const DEMO = {
    'employee@agility-demo.com': { role: 'employee', name: 'Ahmed Al-Mansoori', title: 'Station manager', company: 'MNZ', department: 'Dubai station · Ground operations' },
    'head@agility-demo.com': { role: 'head', name: 'Layla Haddad', title: 'Head of ground operations, Dubai', company: 'MNZ', department: 'Dubai station · Ground operations' },
    'procurement@agility-demo.com': { role: 'procurement', name: 'Hamad Al-Sabah', title: 'Group procurement manager', company: 'GRP', department: 'Group procurement' },
    'vendor@agility-demo.com': { role: 'vendor', name: 'Omar Haddad', title: 'Commercial manager, Al Noor MEP Contracting' }
  };
  const PORTAL = { employee: 'requests.html', head: 'requests.html', procurement: 'desk.html', vendor: 'contractor.html' };
  const PORTAL_NAME = { employee: 'the Request portal', head: 'the Request portal', procurement: 'the Tender desk', vendor: 'the Contractor portal' };
  if (!window.supabase) { console.error('Supabase library did not load'); return; }
  const sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: true, storageKey: 'agility-tender-auth' } });

  const DB = {
    sb, DEMO, PORTAL, PORTAL_NAME, user: null, profile: null,
    today() { return new Date().toISOString().slice(0, 10); },
    async q(promise) { const { data, error } = await promise; if (error) { console.error(error); throw new Error(error.message); } return data; },
    async init() {
      const { data } = await sb.auth.getSession();
      if (!data || !data.session) return null;
      this.user = data.session.user;
      try { return await this.loadProfile(); } catch (e) { return null; }
    },
    async loadProfile() {
      let { data } = await sb.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
      if (!data) {
        const m = this.user.user_metadata || {};
        data = { id: this.user.id, email: this.user.email, name: m.name || this.user.email, role: m.role || 'vendor', company: m.company || null, department: m.department || null, title: m.title || null };
        await sb.from('profiles').upsert(data);
      }
      if (data.role === 'vendor' && !data.vendor_id) {
        const { data: v } = await sb.from('vendors').select('id').ilike('contact_email', this.user.email).maybeSingle();
        if (v) { await sb.from('profiles').update({ vendor_id: v.id }).eq('id', this.user.id); data.vendor_id = v.id; }
      }
      this.profile = data; return data;
    },
    async signIn(email, pw) {
      email = (email || '').trim().toLowerCase();
      let r = await sb.auth.signInWithPassword({ email, password: pw });
      if (r.error && DEMO[email] && pw === DEMO_PW) {
        const s = await sb.auth.signUp({ email, password: pw, options: { data: DEMO[email] } });
        if (!s.error) r = await sb.auth.signInWithPassword({ email, password: pw });
      }
      if (r.error) throw new Error(/invalid login/i.test(r.error.message) ? 'That email or password is not right.' : r.error.message);
      this.user = r.data.user;
      return this.loadProfile();
    },
    async signUp(email, pw, meta) {
      email = (email || '').trim().toLowerCase();
      const r = await sb.auth.signUp({ email, password: pw, options: { data: meta } });
      if (r.error) throw new Error(r.error.message);
      if (!r.data.session) {
        const s = await sb.auth.signInWithPassword({ email, password: pw });
        if (s.error) throw new Error(/invalid login/i.test(s.error.message) ? 'An account with this email already exists. Sign in instead.' : s.error.message);
      }
      this.user = (await sb.auth.getUser()).data.user;
      return this.loadProfile();
    },
    async signOut() { await sb.auth.signOut(); this.user = null; this.profile = null; },
    wrongPortal(role, here) {
      if (!role || here.includes(role)) return '';
      return `This account belongs to ${PORTAL_NAME[role] || 'another portal'}. <a href="${PORTAL[role] || 'index.html'}">Go there</a>`;
    },
    log(actor, text) { return sb.from('activity').insert({ actor, text }); },
    nextRef(rows, prefix) {
      const n = rows.map(r => +String(r).replace(/\D/g, '')).filter(Boolean);
      return prefix + (Math.max(1000, ...n) + 1);
    }
  };
  window.DB = DB;
})();
