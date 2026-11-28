/* ES5-compatible Fire remote — XMLHttpRequest polling, no WebSocket required */
(function () {
  var token = null;
  var lastRevision = -1;
  var wpm = 140;
  var stale = true;
  var pollMs = 1000;
  var statusEl = document.getElementById('status');
  var grid = document.getElementById('grid');
  var xhrTimeout = 8000;

  function setButtonsEnabled(on) {
    var buttons = grid.getElementsByTagName('button');
    var i;
    for (i = 0; i < buttons.length; i++) {
      buttons[i].disabled = !on;
    }
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function xhr(method, url, body, cb) {
    var req = new XMLHttpRequest();
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      req.abort();
      cb(new Error('timeout'), null);
    }, xhrTimeout);
    req.onreadystatechange = function () {
      if (req.readyState !== 4) return;
      clearTimeout(timer);
      if (timedOut) return;
      if (req.status >= 200 && req.status < 300) {
        var data = null;
        try {
          data = req.responseText ? JSON.parse(req.responseText) : null;
        } catch (e) {
          cb(e, null);
          return;
        }
        cb(null, data);
      } else {
        cb(new Error('http ' + req.status), null);
      }
    };
    req.open(method, url, true);
    if (token) req.setRequestHeader('Authorization', 'Bearer ' + token);
    if (body) req.setRequestHeader('Content-Type', 'application/json');
    req.send(body || null);
  }

  function refreshStatus(snap) {
    if (!snap) return;
    if (typeof snap.revision === 'number' && snap.revision < lastRevision) return;
    lastRevision = snap.revision || 0;
    stale = !(snap.obs && snap.obs.connected) || !!(snap.obs && snap.obs.stale);
    wpm = (snap.prompter && snap.prompter.wpm) || wpm;
    statusEl.innerHTML =
      'rev ' +
      lastRevision +
      ' · ' +
      (stale ? 'STALE' : 'ok') +
      ' · section ' +
      ((snap.session && snap.session.sectionId) || '—') +
      ' · ' +
      (snap.prompter && snap.prompter.playing ? 'playing' : 'paused') +
      ' · ' +
      wpm +
      ' wpm';
    document.body.className = stale ? 'stale' : '';
    setButtonsEnabled(!!token && !stale);
  }

  function poll() {
    if (!token) return;
    xhr('GET', '/api/state', null, function (err, snap) {
      if (err) {
        stale = true;
        statusEl.innerHTML = 'Poll error: ' + err.message;
        setButtonsEnabled(false);
      } else {
        refreshStatus(snap);
      }
    });
  }

  document.getElementById('btn-pair').onclick = function () {
    var code = document.getElementById('code').value;
    xhr('POST', '/api/pair', JSON.stringify({ code: code }), function (err, data) {
      if (err || !data || !data.token) {
        statusEl.innerHTML = 'Pair failed';
        return;
      }
      token = data.token;
      statusEl.innerHTML = 'Paired as ' + data.role;
      poll();
    });
  };

  grid.onclick = function (ev) {
    var t = ev.target || ev.srcElement;
    if (!t || !t.getAttribute || !t.getAttribute('data-cmd')) return;
    if (stale || !token) return;
    var type = t.getAttribute('data-cmd');
    var payload = {};
    if (type === 'prompter.setSpeed') {
      var delta = parseInt(t.getAttribute('data-delta'), 10) || 0;
      var next = wpm + delta;
      if (next < 60) next = 60;
      if (next > 240) next = 240;
      payload.wpm = next;
    }
    if (type === 'scene.set') {
      payload.sceneKey = t.getAttribute('data-scene');
    }
    // Explicit play/pause only — never blind toggle
    xhr(
      'POST',
      '/api/commands',
      JSON.stringify({ commandId: uuid(), type: type, payload: payload, expectedRevision: lastRevision }),
      function (err, result) {
        if (err) {
          statusEl.innerHTML = 'Command error';
          return;
        }
        if (result && result.status === 'rejected') {
          statusEl.innerHTML = 'Rejected: ' + (result.errorCode || '');
        }
        poll();
      }
    );
  };

  function onVis() {
    var hidden = document.hidden;
    pollMs = hidden ? 5000 : 1000;
  }
  if (document.addEventListener) {
    document.addEventListener('visibilitychange', onVis, false);
  }

  setInterval(function () {
    poll();
  }, 1000);
})();
