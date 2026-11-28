(function () {
  var token = null;
  var statusEl = document.getElementById('auth-status');
  var stateEl = document.getElementById('state');
  var btnBootstrap = document.getElementById('btn-bootstrap');
  var btnState = document.getElementById('btn-state');
  var btnPause = document.getElementById('btn-pause');
  var btnPlay = document.getElementById('btn-play');

  function headers(json) {
    var h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }

  function setAuthed(ok) {
    btnState.disabled = !ok;
    btnPause.disabled = !ok;
    btnPlay.disabled = !ok;
  }

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return '11111111-1111-4111-8111-111111111111';
  }

  btnBootstrap.addEventListener('click', function () {
    fetch('/api/bootstrap')
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        token = data.token;
        statusEl.textContent = 'Authenticated as ' + data.role + ' (' + data.deviceId.slice(0, 8) + '…)';
        setAuthed(true);
        return refresh();
      })
      .catch(function (err) {
        statusEl.textContent = 'Bootstrap failed: ' + err.message;
      });
  });

  function refresh() {
    return fetch('/api/state', { headers: headers() })
      .then(function (r) {
        if (!r.ok) throw new Error('state ' + r.status);
        return r.json();
      })
      .then(function (snap) {
        stateEl.textContent = JSON.stringify(snap, null, 2);
      });
  }

  function command(type, payload) {
    return fetch('/api/commands', {
      method: 'POST',
      headers: headers(true),
      body: JSON.stringify({
        commandId: uuid(),
        type: type,
        payload: payload || {},
      }),
    })
      .then(function (r) {
        return r.json();
      })
      .then(function () {
        return refresh();
      });
  }

  btnState.addEventListener('click', function () {
    refresh().catch(function (err) {
      stateEl.textContent = String(err);
    });
  });
  btnPause.addEventListener('click', function () {
    command('prompter.pause');
  });
  btnPlay.addEventListener('click', function () {
    command('prompter.play');
  });
})();
