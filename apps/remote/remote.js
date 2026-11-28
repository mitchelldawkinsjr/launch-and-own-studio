/* ES5 presenter remote: iOS 12 Safari and Fire Silk; same-origin XHR only. */
(function () {
  'use strict';
  var token = null, snapshot = null, busy = false, paired = false, timer = null;
  var notice = '', lastSuccess = 0, timeoutMs = 4000;
  var status = document.getElementById('status');
  var grid = document.getElementById('grid');
  var pair = document.getElementById('pair');
  var pairButton = document.getElementById('btn-pair');
  var play = document.getElementById('btn-play');
  var buttons = grid.getElementsByTagName('button');
  function hidden() { return !!(document.hidden || document.webkitHidden); }
  function fresh() { return snapshot && Date.now() - lastSuccess < 6000 && !hidden(); }
  function render() {
    var s = snapshot, i, cmd, ready = paired && !busy && fresh();
    var obs = s && s.obs, p = s && s.prompter, session = s && s.session;
    var connected = obs && obs.connected && !obs.stale;
    pair.style.display = paired ? 'none' : '';
    pairButton.disabled = busy;
    play.textContent = p && p.playing ? 'Pause' : 'Play';
    for (i = 0; i < buttons.length; i++) {
      cmd = buttons[i].getAttribute('data-cmd');
      buttons[i].disabled = !ready || !session || !session.sectionId ||
        ((cmd === 'scene.set' || cmd === 'retake.add') && !connected) ||
        (cmd === 'retake.add' && !obs.recordingActive);
    }
    status.textContent = (notice ? notice + ' | ' : '') +
      (!paired ? 'Pair this device' : !fresh() ? 'Disconnected / refreshing' :
      (obs && obs.recordingActive ? 'REC' + (obs.recordingPaused ? ' PAUSED' : '') : 'Standby') +
      ' · ' + (session && session.sectionId || 'No section') +
      ' · ' + (p && p.playing ? 'Playing' : 'Paused') + ' · ' + (p && p.wpm || 140) + ' WPM');
  }
  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var n = (Math.random() * 16) | 0;
      return (c === 'x' ? n : (n & 3) | 8).toString(16);
    });
  }
  function request(method, url, body, cb) {
    var req = new XMLHttpRequest(), done = false, alarm;
    function finish(code, data) {
      if (done) return;
      done = true; clearTimeout(alarm); cb(code, data);
    }
    try {
      req.open(method, url, true);
      if (token) req.setRequestHeader('Authorization', 'Bearer ' + token);
      if (body) req.setRequestHeader('Content-Type', 'application/json');
      req.onreadystatechange = function () {
        if (req.readyState !== 4 || done) return;
        var data = null;
        try { data = req.responseText ? JSON.parse(req.responseText) : null; }
        catch (e) { finish(0, null); return; }
        finish(req.status, data);
      };
      alarm = setTimeout(function () {
        if (done) return;
        done = true; req.abort(); cb(0, null);
      }, timeoutMs);
      req.send(body ? JSON.stringify(body) : null);
    } catch (e) { finish(0, null); }
  }
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(poll, delay);
  }
  function clearPair() {
    token = null; paired = false; snapshot = null; lastSuccess = 0;
  }
  function poll() {
    clearTimeout(timer);
    if (busy) return;
    busy = true; render();
    request('GET', '/api/state', null, function (code, data) {
      busy = false;
      if (code === 200 && data && data.obs && data.prompter && data.session) {
        paired = true; snapshot = data; lastSuccess = Date.now();
      } else if (code === 401 || code === 403) {
        clearPair();
      } else {
        snapshot = null;
      }
      render();
      schedule(hidden() ? 5000 : 1000);
    });
  }
  pairButton.onclick = function () {
    if (busy) return;
    var code = document.getElementById('code').value.replace(/^\s+|\s+$/g, '');
    if (!/^\d{6}$/.test(code)) { notice = 'Enter six-digit code'; render(); return; }
    clearTimeout(timer); busy = true; notice = ''; render();
    request('POST', '/api/pair', { code: code }, function (http, data) {
      busy = false;
      if (http === 200 && data && data.token && data.role === 'remote') {
        token = data.token; paired = true; document.getElementById('code').value = '';
        notice = ''; poll();
      } else {
        clearPair(); notice = 'Pair failed: use a remote-role code'; render(); schedule(1000);
      }
    });
  };
  grid.onclick = function (ev) {
    var el = ev.target || ev.srcElement, type, payload = {}, p;
    while (el && el !== grid && !el.getAttribute('data-cmd')) el = el.parentNode;
    if (!el || el === grid || el.disabled || busy || !paired || !fresh()) return;
    type = el.getAttribute('data-cmd'); p = snapshot.prompter;
    if (type === 'play-pause') type = p.playing ? 'prompter.pause' : 'prompter.play';
    if (type === 'prompter.setSpeed') {
      payload.wpm = Math.max(60, Math.min(240, p.wpm + Number(el.getAttribute('data-delta'))));
    }
    if (type === 'scene.set') payload.sceneKey = el.getAttribute('data-scene');
    clearTimeout(timer); busy = true; notice = ''; render();
    request('POST', '/api/commands', {
      commandId: uuid(), expectedRevision: snapshot.revision, type: type, payload: payload
    }, function (http, result) {
      busy = false;
      if (http === 401 || http === 403) { clearPair(); notice = 'Pair again'; }
      else if (!result || result.status === 'unknown' || http === 0) {
        notice = 'Outcome unknown: check studio; not retried';
      } else if (result.status !== 'applied') {
        notice = result.errorCode || 'Command not applied';
      }
      snapshot = null; render(); poll();
    });
  };
  function visibility() {
    snapshot = null; render();
    if (!busy) schedule(hidden() ? 5000 : 0);
  }
  document.addEventListener('visibilitychange', visibility, false);
  document.addEventListener('webkitvisibilitychange', visibility, false);
  window.addEventListener('pageshow', visibility, false);
  window.addEventListener('offline', function () { snapshot = null; render(); }, false);
  // Same-origin HttpOnly session cookie is sent by XHR after reload; no token in localStorage.
  poll();
})();
