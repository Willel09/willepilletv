// Lumen boot loader for the TV package: runs the newest build. Falls back to the bundled copy when offline.
// (The two upper-case placeholders below are filled in by scripts/build-web.mjs; tools/boot.test.ts runs this file with a fake page.)
(function () {
  var LOCAL = __LOCAL__;
  var REMOTE = __REMOTE__;
  var CACHE = 'lumen:boot';
  function newer(a, b) {
    var x = a.split('.'), y = b.split('.');
    for (var i = 0; i < 3; i++) if ((+x[i] || 0) !== (+y[i] || 0)) return (+x[i] || 0) > (+y[i] || 0);
    return false;
  }
  var started = false;
  var fetched = false;
  var fresh = null; // the manifest fetched this time
  function start(base, m) {
    if (started) return;
    started = true;
    window.__LUMEN_BOOT__ = { manifestUrl: REMOTE + 'manifest.json', running: m.version, base: base };
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = base + m.css;
    document.head.appendChild(l);
    var s = document.createElement('script');
    // classic script (IIFE bundle): type=module is blocked on file:// TV apps
    s.src = base + m.js;
    s.onerror = function () {
      if (base === './') return;
      // that build is gone from the server (a newer one replaced it): the freshly fetched one, else the bundled one
      started = false;
      if (fresh && fresh.js !== m.js && newer(fresh.version, LOCAL.version)) start(REMOTE, fresh);
      else if (fetched) start('./', LOCAL);
      else setTimeout(function () { start('./', LOCAL); }, 4000);
    };
    document.body.appendChild(s);
  }
  // The web app itself is served from REMOTE: nothing to check
  if (location.href.indexOf(REMOTE) === 0 || !window.fetch) return start('./', LOCAL);
  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE)); } catch (e) { cached = null; }
  // The build seen last time runs at once. Waiting for the network at every start meant that a slow TV gave up after
  // 4 seconds and ran the old bundled build, update after update.
  if (cached && cached.js && cached.css && newer(cached.version, LOCAL.version)) start(REMOTE, cached);
  else setTimeout(function () { start('./', LOCAL); }, 4000);
  fetch(REMOTE + 'manifest.json?t=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (m) {
      fetched = true;
      fresh = m;
      try { localStorage.setItem(CACHE, JSON.stringify(m)); } catch (e) { /* storage full: next start waits for the network again */ }
      var up = newer(m.version, LOCAL.version);
      start(up ? REMOTE : './', up ? m : LOCAL);
    })
    .catch(function () { fetched = true; });
})();
