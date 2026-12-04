/* Inkstreak: write daily, hit your character goal, keep your streak. */
(() => {
  const KEY = 'inkstreak.v1';
  const MAX_SAVES = 2;
  const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 365, 500, 1000];
  const DEFAULTS = {
    goal: 750, countSpaces: true,
    theme: 'system', palette: 'ink',
    notify: false, daily: true, time: '19:00', late: true, lateTime: '21:30', events: true,
    days: {}, seenUsed: [], chat: [],
  };
  const state = Object.assign({}, DEFAULTS, safeParse(localStorage.getItem(KEY)));
  state.ai = Object.assign({
    url: '', api: 'ollama', model: '', key: '', share: true,
    system: 'You are a supportive writing coach. Be specific and honest, and keep replies short unless asked for more. Never rewrite the user\'s work unless they ask.',
  }, state.ai);
  state.sync = Object.assign({ url: '', token: '', mode: 'manual', last: '' }, state.sync);
  if (!Array.isArray(state.chat)) state.chat = [];
  if (!Array.isArray(state.seenUsed)) state.seenUsed = [];
  const $ = (id) => document.getElementById(id);

  function safeParse(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

  /* ---------- dates ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => keyOf(new Date());
  const shift = (k, n) => { const [y, m, d] = k.split('-').map(Number); return keyOf(new Date(y, m - 1, d + n)); };

  /* ---------- counting ---------- */
  function count(text) {
    if (!text) return 0;
    return state.countSpaces ? text.length : text.replace(/\s/g, '').length;
  }
  function goalFor(k) {
    return k === today() ? state.goal : (state.days[k] && state.days[k].goal) || state.goal;
  }
  function hit(k) {
    const d = state.days[k];
    return !!d && count(d.text) >= goalFor(k);
  }

  /* ---------- streak + saves ----------
     Rules, enforced by replaying history one calendar day at a time:
       1. A day adds at most 1 to the streak, however much is written.
       2. A day earns at most 1 save (needs 2x the goal), and you can hold at most 2.
          A save earned while holding 2 is not banked.
       3. When a day ends without the goal met, a save is checked FIRST: if the streak
          is alive and a save is held, one save is spent and the streak is kept (it does
          not grow). Only with no save does the streak reset to 0.
       4. Today is never judged until it is over, so it can still be rescued by writing.
     Because everything is derived from the stored days, nothing can be double counted. */
  function calc() {
    const res = { streak: 0, best: 0, saves: 0, used: new Set(), earned: new Set() };
    const keys = Object.keys(state.days).filter((k) => count(state.days[k].text) > 0).sort();
    if (!keys.length) return res;
    const t = today();
    for (let k = keys[0]; k <= t; k = shift(k, 1)) {
      if (hit(k)) {
        res.streak++;
        if (count(state.days[k].text) >= 2 * goalFor(k) && res.saves < MAX_SAVES) { res.saves++; res.earned.add(k); }
      } else if (k !== t) {
        if (res.streak > 0 && res.saves > 0) { res.saves--; res.used.add(k); }
        else res.streak = 0;
      }
      res.best = Math.max(res.best, res.streak);
    }
    return res;
  }

  /* ---------- write tab ---------- */
  const editor = $('editor');
  let wasHit = false, saveTimer, lastDay = today();

  // If the date changes while the app is open (e.g. writing past midnight), whatever is
  // in the editor belongs to the day that just ended. File it there, then start the new
  // day on a clean page, so yesterday's text can never count toward today.
  function rollOverIfNewDay() {
    if (today() === lastDay) return false;
    const old = state.days[lastDay] || (state.days[lastDay] = { text: '', goal: state.goal });
    if (editor.value.length >= old.text.length) old.text = editor.value;
    save();
    lastDay = today();
    loadToday();
    checkUsedSaves();
    scheduleReminders();
    if ($('tab-streak').classList.contains('active')) renderStreak();
    toast('New day. A fresh page 🌅');
    return true;
  }
  setInterval(rollOverIfNewDay, 30000);

  function todayEntry() {
    const k = today();
    if (!state.days[k]) state.days[k] = { text: '', goal: state.goal };
    return state.days[k];
  }

  function renderMeter() {
    const n = count(editor.value), goal = state.goal, c = calc();
    const done = n >= goal;
    $('count').textContent = n.toLocaleString();
    $('goalLabel').textContent = goal.toLocaleString();
    $('fill').style.width = Math.min(100, (n / goal) * 100) + '%';
    $('fill').classList.toggle('done', done);
    $('bonusBar').classList.toggle('on', done);
    $('fill2').style.width = Math.min(100, Math.max(0, ((n - goal) / goal) * 100)) + '%';
    let msg;
    if (!done) msg = `${(goal - n).toLocaleString()} to go`;
    else if (c.earned.has(today())) msg = 'Streak save earned 🛡️';
    else if (c.saves >= MAX_SAVES) msg = 'Goal hit. Saves are full.';
    else msg = `Goal hit. ${(2 * goal - n).toLocaleString()} more for a save 🛡️`;
    $('remaining').textContent = msg;
    $('streakNum').textContent = c.streak;
    $('streakPill').classList.toggle('lit', done);
    $('saveNum').textContent = c.saves;
    $('savePill').classList.toggle('has', c.saves > 0);
    return { done, c, n };
  }

  editor.addEventListener('input', () => {
    if (rollOverIfNewDay()) return;   // this keystroke belonged to the day that just ended
    const e = todayEntry();
    e.text = editor.value;
    e.goal = state.goal;
    const { done, c } = renderMeter();
    $('saved').textContent = 'Saving…';
    renderSyncState();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(); $('saved').textContent = 'Saved'; }, 400);

    if (done && !wasHit) {
      toast('Goal hit! Streak kept 🔥');
      if (MILESTONES.includes(c.streak) && !e.msNotified) {
        e.msNotified = true;
        notifyEvent(`${c.streak}-day streak! 🔥`, 'You are on a roll. Keep it going tomorrow.');
      }
      save(); scheduleReminders();
      if (state.sync.mode === 'goal') syncDoc(false);
    }
    if (c.earned.has(today()) && !e.earnNotified) {
      e.earnNotified = true;
      toast('Streak save earned 🛡️');
      notifyEvent('Streak save earned 🛡️', `You wrote double your goal. You now hold ${c.saves} of ${MAX_SAVES} saves.`);
      save(); scheduleReminders();
    }
    wasHit = done;
  });

  function loadToday() {
    const e = state.days[today()];
    editor.value = e ? e.text : '';
    wasHit = renderMeter().done;
  }

  // Tell the user when a save has been spent covering a missed day.
  function checkUsedSaves() {
    const c = calc();
    const fresh = [...c.used].filter((k) => !state.seenUsed.includes(k));
    if (!fresh.length) return;
    state.seenUsed.push(...fresh); save();
    const left = c.saves;
    const msg = `A streak save covered ${fresh.length > 1 ? fresh.length + ' missed days' : 'a missed day'}. Your ${c.streak}-day streak lives. ${left} save${left === 1 ? '' : 's'} left.`;
    toast('Streak save used 🛡️');
    notifyEvent('Streak save used 🛡️', msg);
  }

  /* ---------- streak tab ---------- */
  function renderStreak() {
    const c = calc();
    $('statCurrent').textContent = c.streak;
    $('statBest').textContent = c.best;
    $('statSaves').textContent = `${c.saves}/${MAX_SAVES}`;
    let total = 0;
    for (const k in state.days) total += count(state.days[k].text);
    $('statTotal').textContent = total.toLocaleString();

    const cal = $('cal'); cal.innerHTML = '';
    const t = today();
    const dow = new Date().getDay(); // Sunday = 0
    const start = shift(t, -(28 + dow));
    for (let k = start; k <= shift(t, 6 - dow); k = shift(k, 1)) {
      const div = document.createElement('div');
      div.textContent = Number(k.slice(8));
      if (k > t) div.style.opacity = '.3';
      else if (hit(k)) div.className = 'hit';
      else if (c.used.has(k)) div.className = 'saved';
      else if (state.days[k] && count(state.days[k].text) > 0) div.className = 'part';
      if (c.earned.has(k)) div.classList.add('earn');
      if (k === t) div.classList.add('today');
      cal.appendChild(div);
    }

    const h = $('history'); h.innerHTML = '';
    const keys = Object.keys(state.days).filter((k) => count(state.days[k].text) > 0).sort().reverse();
    if (!keys.length) h.innerHTML = '<p class="muted">Nothing yet. Go write something.</p>';
    for (const k of keys) {
      const d = state.days[k];
      const el = document.createElement('div'); el.className = 'entry';
      const head = document.createElement('header');
      const l = document.createElement('span'); l.textContent = new Date(k + 'T00:00').toDateString();
      const r = document.createElement('span');
      r.textContent = `${count(d.text).toLocaleString()} / ${goalFor(k).toLocaleString()}${hit(k) ? ' ✓' : ''}${c.earned.has(k) ? ' 🛡️' : ''}`;
      head.append(l, r);
      const p = document.createElement('p'); p.textContent = d.text;
      el.append(head, p); h.appendChild(el);
    }
  }

  /* ---------- theme ---------- */
  const PALETTES = [
    { id: 'ink', name: 'Inkstreak', note: 'Warm amber' },
    { id: 'catppuccin', name: 'Catppuccin', note: 'Mocha / Latte' },
    { id: 'rosepine', name: 'Rosé Pine', note: 'Main / Dawn' },
    { id: 'nord', name: 'Nord', note: 'Cool and calm' },
    { id: 'gruvbox', name: 'Gruvbox', note: 'Retro earthy' },
  ];
  if (!PALETTES.some((p) => p.id === state.palette)) state.palette = 'ink';
  const lightQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  function applyTheme() {
    const dark = state.theme === 'dark' || (state.theme === 'system' && !(lightQuery && lightQuery.matches));
    const root = document.documentElement;
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-palette', state.palette);
    // Match the browser/status-bar color to the page background.
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#14110f');
    renderSwatches(dark ? 'dark' : 'light');
  }
  function renderSwatches(mode) {
    const box = $('swatches'); box.innerHTML = '';
    for (const p of PALETTES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'swatch' + (p.id === state.palette ? ' sel' : '');
      b.setAttribute('data-theme', mode); b.setAttribute('data-palette', p.id);
      b.innerHTML = '<b></b><span class="dots"><i></i><i></i><i></i><i></i></span><small></small>';
      b.querySelector('b').textContent = p.name; b.querySelector('small').textContent = p.note;
      b.addEventListener('click', () => { state.palette = p.id; save(); applyTheme(); });
      box.appendChild(b);
    }
  }
  if (lightQuery && lightQuery.addEventListener) lightQuery.addEventListener('change', applyTheme);
  $('themeInput').addEventListener('change', (e) => { state.theme = e.target.value; save(); applyTheme(); });
  applyTheme();

  /* ---------- settings ---------- */
  function renderSettings() {
    $('themeInput').value = state.theme;
    $('goalInput').value = state.goal;
    $('spacesInput').checked = state.countSpaces;
    $('notifyInput').checked = state.notify;
    $('dailyInput').checked = state.daily;
    $('timeInput').value = state.time;
    $('lateInput').checked = state.late;
    $('lateTimeInput').value = state.lateTime;
    $('eventsInput').checked = state.events;
    $('notifyGroup').style.opacity = state.notify ? 1 : 0.5;
    renderBackupNote();
    $('syncUrl').value = state.sync.url; $('syncToken').value = state.sync.token; $('syncMode').value = state.sync.mode;
    renderSyncNote();
    $('aiUrl').value = state.ai.url; $('aiApi').value = state.ai.api; $('aiModel').value = state.ai.model;
    $('aiKey').value = state.ai.key; $('aiSystem').value = state.ai.system;
    const isNative = native();
    ['aiWarn', 'aiWarn2', 'notifyWarn'].forEach((id) => $(id).classList.toggle('hidden', isNative));
  }
  $('goalInput').addEventListener('change', (e) => {
    const v = Math.max(1, parseInt(e.target.value, 10) || state.goal);
    state.goal = v; e.target.value = v;
    const t = state.days[today()]; if (t) t.goal = v;
    save(); wasHit = renderMeter().done; scheduleReminders();
  });
  $('spacesInput').addEventListener('change', (e) => { state.countSpaces = e.target.checked; save(); wasHit = renderMeter().done; });
  $('notifyInput').addEventListener('change', async (e) => {
    state.notify = e.target.checked;
    if (state.notify && native()) {
      const r = await LN().requestPermissions();
      if (r.display !== 'granted') { state.notify = false; e.target.checked = false; toast('Notification permission denied'); }
    }
    $('notifyGroup').style.opacity = state.notify ? 1 : 0.5;
    save(); scheduleReminders();
  });
  const bindN = (id, field, kind) => $(id).addEventListener('change', (e) => {
    state[field] = kind === 'bool' ? e.target.checked : (e.target.value || DEFAULTS[field]);
    save(); scheduleReminders();
  });
  bindN('dailyInput', 'daily', 'bool'); bindN('timeInput', 'time');
  bindN('lateInput', 'late', 'bool'); bindN('lateTimeInput', 'lateTime');
  bindN('eventsInput', 'events', 'bool');
  $('notifyTest').addEventListener('click', async () => {
    if (!native()) { toast('Notifications need the Android app'); return; }
    if (!state.notify) { toast('Turn on "Enable notifications" first'); return; }
    await notifyNow('Inkstreak test 🔔', 'Notifications are working.');
  });
  /* ---------- backup, restore, export ---------- */
  const cap = (name) => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name];
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // Android's app view cannot do browser-style downloads, so on the phone the file is written
  // to the cache and handed to the share sheet (save to Drive, email, Files...). On the web a
  // normal download is used.
  async function saveFile(name, text, mime) {
    const FS = cap('Filesystem'), SH = cap('Share');
    if (native() && FS && SH) {
      const r = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await SH.share({ title: name, url: r.uri, dialogTitle: 'Save or send this file' });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // Everything needed to rebuild the streak, minus secrets (AI key, document link and secret).
  function buildBackup() {
    const today_ = state.days[today()];
    if (today_ && editor.value !== today_.text) today_.text = editor.value;
    return {
      app: 'inkstreak', version: 1, exported: new Date().toISOString(),
      settings: {
        goal: state.goal, countSpaces: state.countSpaces, theme: state.theme, palette: state.palette,
        daily: state.daily, time: state.time, late: state.late, lateTime: state.lateTime, events: state.events,
        sync: { mode: state.sync.mode },
        ai: { url: state.ai.url, api: state.ai.api, model: state.ai.model, system: state.ai.system, share: state.ai.share },
      },
      seenUsed: state.seenUsed, days: state.days,
    };
  }

  // Validates and merges a backup. Days already on the phone are kept unless the backup has
  // more text for that day. Settings are only applied when the phone has no writing yet.
  function importBackup(b) {
    if (!b || b.app !== 'inkstreak' || !b.days || typeof b.days !== 'object') throw new Error('not a backup');
    const incoming = {};
    for (const [k, v] of Object.entries(b.days)) {
      if (!DATE_RE.test(k) || !v || typeof v.text !== 'string') continue;
      incoming[k] = {
        text: v.text, goal: Number(v.goal) > 0 ? Math.floor(Number(v.goal)) : state.goal,
        sentLen: Math.max(0, Math.floor(Number(v.sentLen)) || 0), headerSent: !!v.headerSent,
        msNotified: !!v.msNotified, earnNotified: !!v.earnNotified,
      };
    }
    const keys = Object.keys(incoming).sort();
    if (!keys.length) throw new Error('empty backup');
    const fresh = !Object.keys(state.days).some((k) => count(state.days[k].text) > 0);
    const n = keys.length;
    if (!confirm(`Found ${n} day${n > 1 ? 's' : ''} of writing (${keys[0]} to ${keys[n - 1]}).\n\nAdd ${n > 1 ? 'them' : 'it'} to this phone? Days already here are kept unless the backup has more text for that day.`)) return;

    let added = 0, longer = 0;
    for (const k of keys) {
      const mine = state.days[k];
      if (!mine || !mine.text) { state.days[k] = incoming[k]; added++; }
      else if (incoming[k].text.length > mine.text.length) { state.days[k] = incoming[k]; longer++; }
    }
    if (Array.isArray(b.seenUsed)) state.seenUsed = [...new Set([...state.seenUsed, ...b.seenUsed.filter((x) => DATE_RE.test(x))])];
    if (fresh && b.settings && typeof b.settings === 'object') {
      const s = b.settings, bool = (v, d) => (typeof v === 'boolean' ? v : d), hhmm = (v, d) => (/^\d\d:\d\d$/.test(v) ? v : d);
      if (Number(s.goal) > 0) state.goal = Math.floor(Number(s.goal));
      state.countSpaces = bool(s.countSpaces, state.countSpaces);
      if (['system', 'light', 'dark'].includes(s.theme)) state.theme = s.theme;
      if (PALETTES.some((p) => p.id === s.palette)) state.palette = s.palette;
      state.daily = bool(s.daily, state.daily); state.time = hhmm(s.time, state.time);
      state.late = bool(s.late, state.late); state.lateTime = hhmm(s.lateTime, state.lateTime);
      state.events = bool(s.events, state.events);
      if (s.sync && ['manual', 'goal', 'leave'].includes(s.sync.mode)) state.sync.mode = s.sync.mode;
      if (s.ai && typeof s.ai === 'object') {
        for (const f of ['url', 'model', 'system']) if (typeof s.ai[f] === 'string') state.ai[f] = s.ai[f];
        if (['ollama', 'openai'].includes(s.ai.api)) state.ai.api = s.ai.api;
        state.ai.share = bool(s.ai.share, state.ai.share);
      }
    }
    save(); loadToday(); renderSettings(); applyTheme(); scheduleReminders(); renderSyncState();
    toast(`Restored ${added} new day${added === 1 ? '' : 's'}${longer ? `, ${longer} extended` : ''}`);
  }

  function renderBackupNote() {
    const el = $('backupNote');
    if (!state.lastBackupAt) { el.textContent = 'No backup yet.'; return; }
    const days = Math.floor((Date.now() - state.lastBackupAt) / 86400000);
    el.textContent = `Last backup: ${new Date(state.lastBackupAt).toLocaleDateString()} (${days === 0 ? 'today' : days + ' day' + (days > 1 ? 's' : '') + ' ago'}).`
      + (days >= 14 ? ' It has been a while. Back up again.' : '');
  }

  $('backupBtn').addEventListener('click', async () => {
    try {
      await saveFile(`inkstreak-backup-${today()}.json`, JSON.stringify(buildBackup(), null, 1), 'application/json');
      state.lastBackupAt = Date.now(); save(); renderBackupNote();
    } catch (err) { if (!/cancel/i.test(String(err && err.message))) toast('Could not save the backup'); }
  });
  $('restoreBtn').addEventListener('click', () => $('restoreFile').click());
  $('restoreFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try { importBackup(JSON.parse(await file.text())); }
    catch (err) { toast('That is not an Inkstreak backup'); }
  });
  $('exportBtn').addEventListener('click', async () => {
    const body = Object.keys(state.days).sort().map((k) => `=== ${k} ===\n${state.days[k].text}\n`).join('\n');
    try { await saveFile(`inkstreak-${today()}.txt`, body, 'text/plain'); }
    catch (err) { if (!/cancel/i.test(String(err && err.message))) toast('Could not export'); }
  });

  /* ---------- cloud document ---------- */
  // POSTs only the text written since the last successful send to the URL you
  // entered. The first send of a day also carries a date header.
  let syncing = false;
  async function postSync(payload) {
    const s = state.sync;
    const r = await fetch(s.url.trim(), {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ app: 'inkstreak', token: s.token }, payload)),
    });
    // Browsers return an opaque response in no-cors mode, so success cannot be read there.
    if (r.type !== 'opaque') {
      if (!r.ok) throw new Error(`The document service replied ${r.status}.`);
      const body = typeof r.text === 'function' ? await r.text().catch(() => '') : '';
      if (/forbidden/i.test(body)) throw new Error('The secret does not match the one in your script.');
    }
  }

  // Every day with text that has not been sent yet is "pending". Sync sends the
  // pending text oldest day first, and only marks text as sent after the server
  // accepts it, so a failure never loses anything: it simply stays pending and is
  // retried (when the app opens, when the connection returns, and on a timer).
  let syncErr = '', retryTimer = null, retryDelay = 60000;
  const dateLabel = (k) => new Date(k + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const unsentFrom = (e) => Math.min(e.sentLen || 0, e.text.length);
  function pendingKeys() {
    return Object.keys(state.days).sort().filter((k) => {
      const e = state.days[k];
      return e && e.text && e.text.slice(unsentFrom(e)).trim();
    });
  }

  async function syncDoc(manual) {
    const s = state.sync;
    if (!s.url) { if (manual) toast('Add your document link in Settings first'); return; }
    if (syncing) return;
    let keys = pendingKeys();
    // "When I hit my goal" mode only ever sends days that reached their goal.
    if (!manual && s.mode === 'goal') keys = keys.filter(hit);
    if (!keys.length) { if (manual) toast('Everything is already sent'); renderSyncState(); return; }
    syncing = true; clearTimeout(retryTimer); renderSyncState();
    let ok = true, sentAny = false;
    for (const k of keys) {
      const e = state.days[k];
      const from = unsentFrom(e), delta = e.text.slice(from);
      try {
        await postSync({ date: k, header: e.headerSent ? '' : dateLabel(k), text: delta, total: count(e.text) });
        e.sentLen = from + delta.length; e.headerSent = true; sentAny = true;
        save();
      } catch (err) {
        ok = false;
        syncErr = err instanceof TypeError ? 'Could not reach the document link' : err.message;
        break;
      }
    }
    syncing = false;
    if (sentAny) { s.last = new Date().toLocaleString(); save(); }
    if (ok) {
      syncErr = ''; retryDelay = 60000;
      if (manual || sentAny) toast('Sent to your document ✓');
    } else {
      if (manual) toast(syncErr);
      // Automatic modes keep trying with a growing delay (1 min, 2, 4 ... up to 15).
      if (s.mode !== 'manual') { retryTimer = setTimeout(() => syncDoc(false), retryDelay); retryDelay = Math.min(retryDelay * 2, 900000); }
    }
    renderSyncState(); renderSyncNote();
  }

  // Small status next to "Saved": nothing / sending / waiting / will retry / synced.
  function renderSyncState() {
    const el = $('syncState');
    if (!state.sync.url) { el.textContent = ''; return; }
    const n = pendingKeys().length;
    el.textContent = syncing ? '· ☁ sending…' : syncErr ? '· ☁ will retry' : n ? `· ☁ ${n} day${n > 1 ? 's' : ''} unsent` : '· ☁ synced ✓';
    el.title = syncErr || '';
  }

  function renderSyncNote() {
    const s = state.sync;
    const n = pendingKeys().length;
    $('syncNote').textContent = !s.url ? 'Not connected.'
      : (s.last ? `Connected. Last sent ${s.last}.` : 'Connected. Nothing sent yet.') + (n ? ` ${n} day${n > 1 ? 's' : ''} waiting to send.` : '') + (syncErr ? ` Last error: ${syncErr}.` : '');
  }
  const bindS = (id, field) => $(id).addEventListener('change', (e) => { state.sync[field] = e.target.value; save(); renderSyncNote(); renderSyncState(); });
  bindS('syncUrl', 'url'); bindS('syncToken', 'token'); bindS('syncMode', 'mode');
  $('sendDoc').addEventListener('click', () => syncDoc(true));
  $('syncTest').addEventListener('click', async () => {
    ['syncUrl', 'syncToken', 'syncMode'].forEach((id) => $(id).dispatchEvent(new Event('change')));
    if (!state.sync.url) { $('syncNote').textContent = 'Paste your document link first.'; return; }
    try {
      await postSync({ date: today(), header: 'Inkstreak test', text: 'Connected. If you can read this, sync works.', total: 0 });
      $('syncNote').textContent = 'Test line sent. Check your document.' + (native() ? '' : ' (Browsers cannot confirm delivery.)');
    } catch (err) { $('syncNote').textContent = err instanceof TypeError ? 'Could not reach that link.' : err.message; }
  });
  $('copyGas').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('gasCode').textContent); toast('Script copied'); }
    catch { toast('Select the script and copy it'); }
  });
  $('shareBtn').addEventListener('click', async () => {
    const text = (state.days[today()] || {}).text || '';
    if (!text.trim()) { toast('Nothing to share yet'); return; }
    try {
      if (navigator.share) await navigator.share({ title: 'Inkstreak', text });
      else { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
    } catch (err) { if (err.name !== 'AbortError') toast('Could not share'); }
  });

  /* ---------- notifications (Android via Capacitor) ---------- */
  const LN = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
  const native = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && LN());

  // IDs 100-199 are the scheduled reminders; instant notifications use higher IDs
  // so rescheduling never cancels them.
  async function notifyNow(title, body) {
    if (!native()) return;
    try {
      await LN().schedule({ notifications: [{
        id: 1000 + Math.floor(Math.random() * 1e6), title, body,
        schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
      }] });
    } catch (err) { console.warn('notify failed', err); }
  }
  function notifyEvent(title, body) {
    if (state.notify && state.events) notifyNow(title, body);
  }

  // Schedules the next 14 days as one-shot notifications so today's can be
  // skipped once the goal is hit. Re-run on open, on goal hit and on any change.
  async function scheduleReminders() {
    if (!native()) return;
    try {
      const pending = await LN().getPending();
      const mine = pending.notifications.filter((n) => n.id >= 100 && n.id < 200);
      if (mine.length) await LN().cancel({ notifications: mine.map((n) => ({ id: n.id })) });
      if (!state.notify) return;

      const c = calc(), streak = c.streak, now = new Date(), list = [];
      const todayLeft = Math.max(0, state.goal - count(editor.value));
      const at = (base, hhmm) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(base); d.setHours(h, m, 0, 0); return d; };

      for (let i = 0; i < 14; i++) {
        if (i === 0 && hit(today())) continue;
        const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);

        if (state.daily) {
          const when = at(base, state.time);
          if (when > now) {
            let body;
            if (i === 0) body = streak ? `${todayLeft} characters to keep your ${streak}-day streak.` : `Write ${state.goal} characters to start a streak.`;
            else body = streak ? `Keep your ${streak}-day streak going. Hit ${state.goal} characters.` : `Hit ${state.goal} characters today.`;
            list.push({ id: 100 + i * 2, title: 'Time to write ✍️', body, schedule: { at: when, allowWhileIdle: true } });
          }
        }
        if (state.late) {
          const when = at(base, state.lateTime);
          const early = state.daily && when <= at(base, state.time);
          if (when > now && !early) {
            let body = 'A few hours left today. Even a short session finishes it.';
            if (streak) body = i === 0 && c.saves
              ? `${todayLeft} characters left. A save would cover you, but keep it for a rainy day.`
              : `Your ${streak}-day streak is on the line. ${i === 0 ? todayLeft + ' characters to go.' : ''}`.trim();
            list.push({ id: 101 + i * 2, title: 'Your streak is on the line 🔥', body, schedule: { at: when, allowWhileIdle: true } });
          }
        }
      }
      if (list.length) await LN().schedule({ notifications: list });
    } catch (err) { console.warn('schedule failed', err); }
  }

  /* ---------- AI (self-hosted, e.g. over Tailscale) ---------- */
  // Sends requests only to the server address you enter. In the Android app,
  // CapacitorHttp routes fetch natively, which avoids CORS and mixed-content blocks.
  const QUICK = {
    feedback: 'Give me honest, constructive feedback on what I wrote today. Name one strength and one thing to improve.',
    prompt: 'Suggest a short writing prompt to keep me going, based on what I have written so far.',
    summary: 'Summarize what I wrote today in three sentences.',
  };

  async function aiRequest(messages) {
    const a = state.ai;
    if (!a.url || !a.model) throw new Error('Set the server address and model in Settings first.');
    let base = a.url.trim().replace(/\/+$/, '');
    if (a.api === 'openai') base = base.replace(/\/v1$/, '');
    const url = base + (a.api === 'ollama' ? '/api/chat' : '/v1/chat/completions');
    const headers = { 'Content-Type': 'application/json' };
    if (a.key) headers.Authorization = 'Bearer ' + a.key;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 180000);
    try {
      const r = await fetch(url, { method: 'POST', headers, signal: ctl.signal,
        body: JSON.stringify({ model: a.model, messages, stream: false }) });
      if (!r.ok) throw new Error(`Server replied ${r.status}. ${(await r.text().catch(() => '')).slice(0, 160)}`);
      const j = await r.json();
      const out = a.api === 'ollama' ? j.message && j.message.content : j.choices && j.choices[0].message.content;
      if (!out) throw new Error('The server sent an empty reply.');
      return out;
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Timed out waiting for the server.');
      if (err instanceof TypeError) throw new Error('Could not reach the server. Is Tailscale connected, and is the address right?' + (native() ? '' : ' (Browsers block this. Use the Android app.)'));
      throw err;
    } finally { clearTimeout(timer); }
  }

  function renderChat() {
    $('aiWarn').classList.toggle('hidden', native());
    const log = $('chatLog'); log.innerHTML = '';
    if (!state.chat.length) {
      const p = document.createElement('p'); p.className = 'muted';
      p.textContent = 'Ask your AI about your writing. Its replies never count toward your goal.';
      log.appendChild(p);
    }
    for (const m of state.chat) {
      const d = document.createElement('div');
      d.className = 'msg ' + m.role; d.textContent = m.content; log.appendChild(d);
    }
    log.scrollTop = log.scrollHeight;
  }

  let aiBusy = false;
  async function sendChat(text) {
    text = text.trim();
    if (!text || aiBusy) return;
    aiBusy = true; $('chatSend').disabled = true;
    state.chat.push({ role: 'user', content: text });
    renderChat();
    const typing = document.createElement('div'); typing.className = 'msg ai'; typing.textContent = '…';
    $('chatLog').appendChild(typing); $('chatLog').scrollTop = 1e9;

    let system = state.ai.system;
    const mine = (todayEntry().text || '').trim();
    if (state.ai.share && mine) system += `\n\nThe user's writing today:\n"""\n${mine.slice(0, 20000)}\n"""`;
    const history = state.chat.filter((m) => m.role === 'user' || m.role === 'ai').slice(-20)
      .map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.content }));
    try {
      const reply = await aiRequest([{ role: 'system', content: system }, ...history]);
      state.chat.push({ role: 'ai', content: reply });
    } catch (err) {
      state.chat.push({ role: 'err', content: err.message });
    }
    state.chat = state.chat.slice(-60);
    save(); renderChat();
    aiBusy = false; $('chatSend').disabled = false;
  }

  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = $('chatInput'); const t = i.value; i.value = ''; sendChat(t);
  });
  document.querySelectorAll('.quick button').forEach((b) => b.addEventListener('click', () => {
    if (!state.ai.share) { state.ai.share = true; $('shareInput').checked = true; save(); }
    sendChat(QUICK[b.dataset.q]);
  }));
  $('shareInput').checked = state.ai.share;
  $('shareInput').addEventListener('change', (e) => { state.ai.share = e.target.checked; save(); });

  const bind = (id, field) => $(id).addEventListener('change', (e) => { state.ai[field] = e.target.value; save(); });
  bind('aiUrl', 'url'); bind('aiApi', 'api'); bind('aiModel', 'model'); bind('aiKey', 'key'); bind('aiSystem', 'system');
  $('aiTest').addEventListener('click', async () => {
    ['aiUrl', 'aiApi', 'aiModel', 'aiKey', 'aiSystem'].forEach((id) => $(id).dispatchEvent(new Event('change')));
    $('aiNote').textContent = 'Testing…';
    try {
      await aiRequest([{ role: 'user', content: 'Reply with the single word OK.' }]);
      $('aiNote').textContent = 'Connected.';
    } catch (err) { $('aiNote').textContent = err.message; }
  });

  /* ---------- plumbing ---------- */
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 2400);
  }
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'streak') renderStreak();
    if (b.dataset.tab === 'settings') renderSettings();
    if (b.dataset.tab === 'ai') renderChat();
    if (b.dataset.tab === 'write') editor.focus();
  }));

  // Refresh when returning to the app (handles crossing midnight).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      save();
      if (state.sync.mode !== 'manual') syncDoc(false);   // "goal" mode filters to goal-hit days itself
      return;
    }
    rollOverIfNewDay();
    checkUsedSaves();
    scheduleReminders();
    if (state.sync.mode !== 'manual') syncDoc(false);     // retry anything that failed earlier
  });
  window.addEventListener('pagehide', save);
  // Back online: retry unsent text straight away.
  window.addEventListener('online', () => { if (state.sync.mode !== 'manual') { retryDelay = 60000; syncDoc(false); } });

  loadToday();
  renderSettings();
  renderSyncState();
  checkUsedSaves();
  scheduleReminders();
  if (state.sync.mode !== 'manual') syncDoc(false);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
