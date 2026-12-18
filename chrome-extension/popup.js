(function () {
  var statusPill = document.getElementById('statusPill');
  var toggleBtn = document.getElementById('toggleBtn');
  var reloadBtn = document.getElementById('reloadBtn');
  var currentEnabled = true;

  function renderState(enabled) {
    currentEnabled = enabled !== false;
    if (currentEnabled) {
      statusPill.textContent = 'Yeni A4 Editör Aktif';
      statusPill.classList.remove('is-off');
      toggleBtn.textContent = 'Geçici Olarak Devre Dışı Bırak';
      toggleBtn.classList.remove('is-off');
    } else {
      statusPill.textContent = 'Eski CKEditor Aktif';
      statusPill.classList.add('is-off');
      toggleBtn.textContent = 'Yeni A4 Editörü Etkinleştir';
      toggleBtn.classList.add('is-off');
    }
  }

  chrome.runtime.sendMessage({ type: 'GET_STATE' }, function (res) {
    if (res && res.ok) {
      renderState(res.enabled);
    }
  });

  toggleBtn.addEventListener('click', function () {
    toggleBtn.disabled = true;
    chrome.runtime.sendMessage(
      { type: 'SET_ENABLED', enabled: !currentEnabled },
      function (res) {
        toggleBtn.disabled = false;
        if (res && res.ok) {
          renderState(res.enabled);
        }
      }
    );
  });

  reloadBtn.addEventListener('click', function () {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs && tabs[0] && tabs[0].id !== undefined) {
        chrome.tabs.reload(tabs[0].id, { bypassCache: true });
        window.close();
      }
    });
  });
})();
