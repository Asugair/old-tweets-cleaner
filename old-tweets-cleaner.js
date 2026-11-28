// Old Tweets Cleaner v2
// Deletes YOUR OWN tweets older than a cutoff date, using your X data archive.
//
// HOW TO USE
//  1. Request your archive: X > Settings > Your account > Download an archive of your data.
//  2. Open x.com on a computer and log in. Open the browser Console (F12), type: allow pasting
//     then paste this whole script and press Enter.
//  3. In the blue bar: choose tweet-headers.js and/or the tweets*.js files from the archive,
//     set the cutoff date, press Preview, then Start. Try a small "Max this run" first.
//
// NOTES
//  - In testing, X allowed about 200 deletions per 15 minutes. The script waits for each window
//    by itself, so tens of thousands of tweets take days. Keep the tab visible and the computer awake.
//  - Progress is saved per account. If the page reloads, paste the script again and select the same files.
//  - Deleting cannot be undone. Keep a copy of your archive.
//  - Automation can get an account limited or locked. Use at your own risk.
//  - Likes are not deleted. X may change its internal query id, in which case the script stops with a message.
//  - Approach based on lucahammer/tweetXer. Runs only in your own browser session and talks only to x.com.
(() => {
  const BEARER = 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const QUERY_ID = 'VaenaVgh5q5ih7kvyVjgtg'; // DeleteTweet. X rotates this now and then.
  const EPOCH = 1288834974657n;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const cookie = (n) => (document.cookie.match(new RegExp('(?:^|;\\s*)' + n + '=([^;]+)')) || [])[1];
  const tsOf = (id) => Number((BigInt(id) >> 22n) + EPOCH); // tweet id -> ms timestamp
  const fmt = (id) => new Date(tsOf(id)).toISOString().slice(0, 10);
  const fmtDur = (s) => {
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + (s % 60) + 's';
  };
  const txId = () => [...crypto.getRandomValues(new Uint8Array(95))]
    .map((x) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[x % 62]).join('');

  // A re-paste of this script kills any older copy that is still running.
  const gen = (window.__ocGen = (window.__ocGen || 0) + 1);
  const alive = () => gen === window.__ocGen;

  let ids = [];            // tweet ids from the archive, oldest first
  let stop = false;
  let running = false;
  let pendingWait = 0;     // seconds to wait before next request (from rate limit headers)
  const lat = { sum: 0, n: 0 }; // request round-trip times, reported in the log
  let wl = null;           // screen wake lock

  const info = (t) => { if (alive() && $('oc_info')) $('oc_info').textContent = t; };
  // Event log shown under the bar. Unlike the status line it is never overwritten by Preview.
  const logLines = [];
  const log = (m) => {
    logLines.push(new Date().toTimeString().slice(0, 8) + ' ' + m);
    if (logLines.length > 40) logLines.shift();
    if (alive() && $('oc_log')) $('oc_log').textContent = logLines.slice(-8).join('\n');
    console.log('[cleaner]', m);
  };
  const validDate = () => !Number.isNaN(Date.parse($('oc_date').value + 'T00:00:00Z'));
  const cutoffMs = () => Date.parse($('oc_date').value + 'T00:00:00Z');
  const targets = () => { const c = cutoffMs(); return ids.filter((id) => tsOf(id) < c); };

  // Saved progress, independent of which files or date are selected:
  //   resumeId = highest tweet id already processed (tweets are processed oldest first, so
  //              everything at or below it is done), failed = ids to retry next run.
  // Stored per X account, so it survives reloads and different file selections.
  const acct = () => decodeURIComponent(cookie('twid') || '').replace(/\D/g, '') || 'x';
  const key = () => `oc3:${acct()}`;
  const load = () => {
    try {
      const s = JSON.parse(localStorage.getItem(key()));
      if (s && /^\d+$/.test(String(s.resumeId)) && Array.isArray(s.failed)) return { resumeId: String(s.resumeId), failed: s.failed };
    } catch { /* ignore */ }
    return { resumeId: '0', failed: [] };
  };
  const save = (s) => { try { localStorage.setItem(key(), JSON.stringify(s)); } catch { /* ignore */ } };
  const storageOk = () => {
    try { localStorage.setItem('oc3:test', '1'); const v = localStorage.getItem('oc3:test') === '1'; localStorage.removeItem('oc3:test'); return v; } catch { return false; }
  };
  // first index in sorted list t whose id is greater than rid
  const posOf = (t, rid) => {
    const r = BigInt(rid || '0');
    let lo = 0, hi = t.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (BigInt(t[m]) <= r) lo = m + 1; else hi = m; }
    return lo;
  };
  let flush = null; // saves progress; called when the page is being closed or reloaded
  const flushNow = () => { if (alive() && flush) flush(); };
  window.addEventListener('pagehide', flushNow);
  window.addEventListener('beforeunload', flushNow);

  async function countdown(sec, label) {
    sec = Math.ceil(sec);
    while (sec > 0 && !stop && alive()) {
      info(`${label} ${fmtDur(sec)} left`);
      await sleep(1000);
      sec--;
    }
  }

  const lock = async () => { try { wl = await navigator.wakeLock.request('screen'); } catch { /* not supported */ } };
  const unlock = async () => { try { if (wl) await wl.release(); } catch { /* ignore */ } wl = null; };
  document.addEventListener('visibilitychange', () => {
    if (alive() && running && document.visibilityState === 'visible') lock();
  });

  // One request. Returns {r: 'ok'|'gone'|'limit'|'blocked'|'fatal'|'fail'|'neterr', msg?, reset?}
  async function del(id) {
    let res;
    const tq = Date.now();
    try {
      res = await fetch(`/i/api/graphql/${QUERY_ID}/DeleteTweet`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          authorization: BEARER,
          'content-type': 'application/json',
          'x-csrf-token': cookie('ct0'),
          'x-client-transaction-id': txId(),
          'x-twitter-active-user': 'yes',
          'x-twitter-auth-type': 'OAuth2Session',
        },
        body: JSON.stringify({ variables: { tweet_id: id, dark_request: false }, queryId: QUERY_ID }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) { return { r: 'neterr', msg: 'network error' }; }
    lat.sum += Date.now() - tq; lat.n++;

    const reset = Number(res.headers.get('x-rate-limit-reset')) || 0;
    if (res.status === 429) return { r: 'limit', reset };
    if (res.status === 401) return { r: 'fatal', msg: 'HTTP 401: X rejected the session. Reload x.com, log in again, check the account is not locked.' };

    let j = null;
    try { j = await res.json(); } catch { /* not json */ }
    if (!del.logged) { del.logged = true; console.log('First DeleteTweet response:', res.status, JSON.stringify(j)); }

    const errs = (j && j.errors) || [];
    if (errs.length && !(j.data && j.data.delete_tweet)) {
      const text = JSON.stringify(errs).toLowerCase();
      // Check the dangerous cases first so they are never mistaken for "already deleted".
      if (/no query|query id|persistedquery|queryid/.test(text)) {
        return { r: 'fatal', msg: 'X rejected the DeleteTweet query id (it changed). The script needs an update. Nothing was marked as done.' };
      }
      if (/"code":(88|429|344|185)\b|rate limit|too many requests/.test(text)) return { r: 'limit', reset };
      if (/"code":(226|326|64|261)\b|automated|locked|suspended/.test(text)) {
        return { r: 'blocked', msg: 'X flagged the activity as automated or the account is locked/suspended. Stopped to protect the account. ' + (errs[0].message || '') };
      }
      if (/"code":144\b|no status found/.test(text)) return { r: 'gone' };
      return { r: 'fail', msg: String(errs[0].message || JSON.stringify(errs[0])).slice(0, 120) };
    }
    if (!res.ok) return { r: 'fail', msg: 'HTTP ' + res.status };

    if (res.headers.get('x-rate-limit-remaining') === '0' && reset) {
      const s = reset - Math.floor(Date.now() / 1000) + 3;
      if (s > 0 && s < 3600) pendingWait = s;
    }
    return { r: 'ok' };
  }

  // ---------- UI ----------
  if ($('oc_bar')) $('oc_bar').remove();
  const bar = document.createElement('div');
  bar.id = 'oc_bar';
  bar.style.cssText = 'position:sticky;top:0;z-index:99999;background:#87CEFA;color:#000;padding:12px 5%;font:14px sans-serif;direction:ltr;line-height:2';
  bar.innerHTML = `
    <b>Old Tweets Cleaner v2</b><br>
    <input type="file" id="oc_file" multiple accept=".js">
    Delete tweets before: <input type="date" id="oc_date" value="2025-01-01">
    Max this run: <input type="number" id="oc_limit" placeholder="all" style="width:70px"><br>
    Pause after <input type="number" id="oc_batch" value="190" style="width:60px"> deletions for
    <input type="number" id="oc_pause" value="5" style="width:50px"> min
    &nbsp; Resume after id or skip first N: <input type="text" id="oc_resume" placeholder="auto" style="width:170px"><br>
    <button id="oc_preview">Preview</button>
    <button id="oc_start">Start</button>
    <button id="oc_stop">Stop</button>
    <button id="oc_reset">Reset saved progress</button>
    <progress id="oc_prog" value="0" max="1" style="width:100%"></progress>
    <div id="oc_info">Select tweet-headers.js and the tweets*.js files from your archive.</div>
    <div id="oc_log" style="font:12px monospace;white-space:pre-wrap;line-height:1.4;margin-top:6px"></div>`;
  document.body.prepend(bar);

  $('oc_file').onchange = async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    try {
      const set = new Set();
      const used = [], skipped = [];
      for (const f of files) {
        const text = await f.text();
        const eq = text.indexOf('=');
        const head = eq < 0 ? '' : text.slice(0, eq).trim();
        // Only tweet files: window.YTD.tweets.partN / tweet.partN / tweet_headers.partN.
        // Everything else (manifest, likes, deleted tweets, DMs, ...) is skipped, not an error.
        if (!/\.(tweets?|tweet_headers)\.part\d+$/i.test(head)) { skipped.push(f.name); continue; }
        let json;
        try { json = JSON.parse(text.slice(eq + 1)); } catch { throw new Error(`${f.name} looks damaged (not valid JSON). Download the archive again.`); }
        if (!Array.isArray(json)) { skipped.push(f.name); continue; }
        for (const x of json) {
          if (x && x.tweet) {
            const id = x.tweet.tweet_id || x.tweet.id_str;
            if (id && /^\d+$/.test(String(id))) set.add(String(id));
          }
        }
        used.push(f.name);
      }
      if (!used.length) throw new Error('No tweet files found. Select tweet-headers.js or the tweets*.js files.');
      ids = [...set].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
      info(`Loaded ${ids.length} unique tweets from ${used.length} file(s): ${used.join(', ')}.` +
        (skipped.length ? ` Skipped ${skipped.length} other file(s).` : '') + ' Press Preview.');
    } catch (err) { ids = []; info('Could not read the file: ' + err.message); }
  };

  $('oc_preview').onclick = () => {
    if (!ids.length) return info('Load a file first.');
    if (!validDate()) return info('Invalid date.');
    const t = targets();
    const keep = ids.length - t.length;
    const st = load();
    info(`WILL DELETE ${t.length}` + (t.length ? ` (${fmt(t[0])} to ${fmt(t[t.length - 1])})` : '') +
      ` | WILL KEEP ${keep}` + (keep ? ` (${fmt(ids[t.length])} to ${fmt(ids[ids.length - 1])})` : '') +
      ` | saved position ${posOf(t, st.resumeId)} (resume after id ${st.resumeId}), failed to retry ${st.failed.length}` +
      (storageOk() ? '' : ' | WARNING: browser storage is blocked, progress will NOT be saved'));
  };

  $('oc_stop').onclick = () => { stop = true; };
  $('oc_reset').onclick = () => {
    if (running) return info('Stop first.');
    try { localStorage.removeItem(key()); } catch { /* ignore */ }
    info('Saved progress cleared for this X account.');
  };
  $('oc_start').onclick = () => { run().catch((e) => { running = false; info('Error: ' + e.message); console.error(e); }); };

  // ---------- main run ----------
  async function run() {
    if (running) return info('Already running. Press Stop first.');
    if (!ids.length) return info('Load a file first.');
    if (!validDate()) return info('Invalid date.');

    const t = targets();
    const st = load();
    const resRaw = $('oc_resume').value.trim();
    if (resRaw && !/^\d+$/.test(resRaw)) return info('Resume id must be digits only.');
    const hasResume = resRaw !== '' || st.resumeId !== '0';
    // A short number (up to 9 digits) means "skip the first N tweets of the list" (oldest first),
    // handy when the saved progress was lost: N = tweets in the list minus tweets still on the profile.
    const skipN = /^\d{1,9}$/.test(resRaw) ? Math.min(Number(resRaw), t.length) : -1;
    let doneId = skipN > 0 ? t[skipN - 1] : (skipN === 0 ? '0' : (resRaw || st.resumeId));
    let i = posOf(t, doneId);
    const retry = st.failed.slice();
    const limitIn = Number($('oc_limit').value);
    const limit = limitIn > 0 ? limitIn : Infinity;
    const batchN = Math.max(0, Math.floor(Number($('oc_batch').value)) || 0);
    const pauseMin = Number($('oc_pause').value) > 0 ? Number($('oc_pause').value) : (batchN ? 5 : 0);

    const todo = t.length - i + retry.length;
    if (todo <= 0) return info('Nothing left to delete for this cutoff.');
    const planned = Math.min(limit, todo);
    if (!confirm(`Delete up to ${planned} tweets older than ${$('oc_date').value}? This cannot be undone.` +
      (storageOk() ? '' : '\n\nWARNING: browser storage is blocked, progress will NOT be saved. Write down the resume id shown in the bar.'))) return;

    running = true; stop = false; pendingWait = 0;
    log(`Start: position ${i}/${t.length}, ${hasResume ? 'resume id ' + doneId : 'no saved progress'}, ${retry.length} failed ids to retry.`);
    await lock();
    $('oc_prog').max = t.length;

    let ok = 0, gone = 0, failStreak = 0, sinceBatch = 0, limitWaits = 0;
    const failed = [];
    const msgs = {};
    let halted = null; // {msg}
    let lastId = '';   // last tweet id confirmed deleted, for manual verification
    const t0 = Date.now();

    let ri = 0;
    let lastWasGone = false;
    let sinceLog = 0;
    let lastLogT = Date.now();
    let persistWarned = false;
    const persist = () => {
      save({ resumeId: doneId, failed: [...new Set([...retry.slice(ri), ...failed])].slice(0, 50000) });
      if (persistWarned) return;
      let good = false;
      try { const s = JSON.parse(localStorage.getItem(key())); good = !!s && s.resumeId === doneId; } catch { /* ignore */ }
      if (!good) { persistWarned = true; log('WARNING: saving progress failed. Write down the resume id from the bar.'); }
    };
    flush = persist;

    const ui = () => {
      const el = (Date.now() - t0) / 3600000;
      const rate = el > 0.003 ? Math.round((ok + gone) / el) : 0;
      const eta = rate > 0 ? ` | ~${rate}/h, ETA ${fmtDur(((t.length - i) / rate) * 3600)}` : '';
      info(`Position ${i}/${t.length} | deleted ${ok} | already gone ${gone} | failed ${failed.length}${eta}` + (doneId !== '0' ? ` | resume id ${doneId}` : ''));
      $('oc_prog').value = i;
    };

    // Delete one id, waiting out rate limits. Returns 'ok'|'gone'|'fail'|'halt'
    async function attempt(id) {
      let net = 0;
      limitWaits = 0;
      while (!stop && alive()) {
        const o = await del(id);
        if (o.r === 'ok' || o.r === 'gone') return o.r;
        if (o.r === 'fatal' || o.r === 'blocked') { halted = { msg: o.msg }; return 'halt'; }
        if (o.r === 'limit') {
          if (++limitWaits > 6) { halted = { msg: 'Rate limit did not clear after 6 waits. Stopped so the account is not hammered. Try again in a few hours.' }; return 'halt'; }
          let sec = o.reset ? Math.max(30, o.reset - Math.floor(Date.now() / 1000) + 5) : 900;
          sec = Math.min(sec, 3600) + rnd(0, 30);
          log(`Rate limited by X. Waiting ${fmtDur(sec)} (wait ${limitWaits}/6).`);
          await countdown(sec, `Rate limited (wait ${limitWaits}/6).`);
          continue;
        }
        if (o.r === 'neterr') {
          if (++net >= 3) { msgs[o.msg] = (msgs[o.msg] || 0) + 1; return 'fail'; }
          await countdown(5 * net, 'Network error, retrying.');
          continue;
        }
        msgs[o.msg] = (msgs[o.msg] || 0) + 1;
        return 'fail';
      }
      return 'halt'; // stopped by user or superseded
    }

    // Handle one id. Returns 'cont' | 'halt' (id not consumed) | 'haltc' (id consumed, then halt)
    async function step(id) {
      const r = await attempt(id);
      if (r === 'halt') return 'halt';
      lastWasGone = r === 'gone';
      if (r === 'ok') { ok++; failStreak = 0; sinceBatch++; lastId = id; }
      else if (r === 'gone') { gone++; failStreak = 0; }
      else {
        failed.push(id);
        if (++failStreak >= 15) { halted = { msg: '15 failures in a row. Something is wrong, see the error summary in the console.' }; return 'haltc'; }
      }
      return 'cont';
    }

    async function pace() {
      if (pendingWait > 0) {
        const s = pendingWait; pendingWait = 0;
        log(`X says this rate limit window is used up. Waiting ${fmtDur(s)} for it to reset. Total so far: ${ok}.`);
        await countdown(s, 'Rate limit window used up. Resets in');
      }
      else if (batchN && pauseMin && sinceBatch >= batchN) {
        sinceBatch = 0;
        log(`Batch pause of ${pauseMin} min after ${batchN} deletions. Total so far: ${ok}.`);
        await countdown(pauseMin * 60 + rnd(0, 20), 'Batch pause.');
      }
      else await sleep(lastWasGone ? rnd(80, 200) : rnd(150, 500));
    }

    // No saved progress but the oldest tweet is already gone: an earlier run deleted a prefix
    // of the list (oldest first). Binary search for where it stopped instead of re-checking
    // thousands of tweets one by one. A probe that finds a live tweet deletes it, which is fine.
    // A probe that fails (a tweet X refuses to delete) says nothing about the boundary, so the
    // next neighbours are tried before giving up on that position.
    async function findBoundary() {
      let lo = 1, hi = t.length;
      while (lo < hi && !halted && !stop && alive()) {
        const m = (lo + hi) >> 1;
        info(`Finding where the last run stopped... ${hi - lo} tweets left to narrow down`);
        const r = await attempt(t[m]);
        if (r === 'halt') return;
        lastWasGone = r === 'gone';
        if (r === 'gone') { gone++; lo = m + 1; }
        else {
          if (r === 'ok') { ok++; sinceBatch++; lastId = t[m]; } else failed.push(t[m]);
          hi = m;
        }
        await pace();
      }
      if (!halted && !stop && alive()) { i = lo; doneId = t[lo - 1]; }
    }

    try {
      // phase 1: retry ids that failed in earlier runs
      while (ri < retry.length && ok + gone < limit && !stop && alive()) {
        const s = await step(retry[ri]);
        if (s === 'halt') break;
        ri++;
        if (s === 'haltc') break;
        await pace();
      }
      // phase 1b: nothing saved? find out whether an earlier run already deleted the oldest ones
      if (!hasResume && i === 0 && t.length > 1 && !halted && !stop && alive() && ri >= retry.length) {
        info('Checking whether an earlier run already deleted some tweets...');
        const s0 = await step(t[0]);
        if (s0 !== 'halt') {
          doneId = t[0]; i = 1;
          if (s0 === 'cont' && lastWasGone) {
            log('Oldest tweet is already gone. Searching for where the last run stopped.');
            await findBoundary();
            log(`Resuming at position ${i}/${t.length}.`);
          } else log('Oldest tweet still exists. Starting from the beginning.');
        }
      }
      // phase 2: main list
      while (!halted && !stop && alive() && ri >= retry.length && i < t.length && ok + gone < limit) {
        const s = await step(t[i]);
        if (s === 'halt') break;
        doneId = t[i];
        i++;
        if (s === 'haltc') break;
        if (i % 10 === 0) persist();
        if (++sinceLog >= 100) {
          sinceLog = 0;
          const avg = lat.n ? Math.round(lat.sum / lat.n) : 0;
          log(`Progress: ${ok} deleted, ${gone} already gone, resume id ${doneId}. ` +
            `Last 100 took ${Math.round((Date.now() - lastLogT) / 1000)}s, avg request ${avg} ms, tab ${document.visibilityState}.`);
          lat.sum = 0; lat.n = 0; lastLogT = Date.now();
        }
        ui();
        await pace();
      }
    } finally {
      persist();
      flush = null;
      running = false;
      await unlock();
    }
    if (!alive()) return;

    const why = halted ? 'STOPPED: ' + halted.msg
      : stop ? 'Stopped by you.'
      : (i >= t.length && ri >= retry.length ? 'Finished.' : 'Run limit reached.');
    ui();
    log(`${why} Deleted ${ok}, already gone ${gone}, failed ${failed.length}. Position ${i}/${t.length}.`);
    info(`${why} Deleted ${ok}, already gone ${gone}, failed ${failed.length}. Position ${i}/${t.length}.` +
      (lastId ? ` Verify: open x.com/i/status/${lastId} (should say the post does not exist).` : '') +
      (doneId !== '0' ? ` Resume id: ${doneId}` : ''));
    if (lastId) console.log(`Verify a deleted tweet: https://x.com/i/status/${lastId}`);
    if (Object.keys(msgs).length) console.log('Error summary:', msgs);
    if (failed.length) console.log('Failed ids (retried automatically next run):', failed);
  }
})();
