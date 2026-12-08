// pwa-manager.js - Registro de Service Worker e fluxo de instalação PWA (PC, Mobile e Tablet)

let deferredInstallPrompt = null;

function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    window.navigator?.standalone === true
  );
}

function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function updateInstallButtonVisibility() {
  const btn = document.getElementById('installPwaBtn');
  if (!btn) return;

  if (isStandaloneMode()) {
    btn.classList.add('hidden');
    return;
  }

  if (deferredInstallPrompt || isIOSDevice()) {
    btn.classList.remove('hidden');
  } else {
    btn.classList.add('hidden');
  }
}

async function handleInstallClick() {
  if (deferredInstallPrompt) {
    try {
      deferredInstallPrompt.prompt();
      const choiceResult = await deferredInstallPrompt.userChoice;
      if (choiceResult?.outcome === 'accepted') {
        console.log('📲 Usuário aceitou instalar o PWA Gaia Dominium.');
      }
    } catch (err) {
      console.warn('⚠️ Falha ao abrir prompt de instalação PWA:', err);
    } finally {
      deferredInstallPrompt = null;
      updateInstallButtonVisibility();
    }
    return;
  }

  if (isIOSDevice()) {
    const msg = 'No Safari, toque no botão Compartilhar e depois em "Adicionar à Tela de Início" para instalar o Gaia Dominium como aplicativo.';
    if (window.uiManager?.modals?.showAlert) {
      window.uiManager.modals.showAlert('Instalar Gaia Dominium', msg, 'info');
    } else {
      window.alert(msg);
    }
  }
}

export function initPWA() {
  if (typeof window === 'undefined') return;

  // Registrar Service Worker em origens seguras (HTTPS ou localhost)
  if ('serviceWorker' in navigator && (window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const registerSW = () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' })
        .then((reg) => {
          console.log('✅ Service Worker registrado (PWA):', reg.scope);
        })
        .catch((err) => {
          console.warn('⚠️ Falha ao registrar Service Worker:', err);
        });
    };

    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW, { once: true });
    }
  }

  // Capturar evento nativo de instalação (PC Chrome/Edge, Android Chrome/Edge/Samsung)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallButtonVisibility();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallButtonVisibility();
    console.log('🎉 Gaia Dominium instalado como PWA!');
  });

  const installBtn = document.getElementById('installPwaBtn');
  if (installBtn && !installBtn.dataset.pwaBound) {
    installBtn.dataset.pwaBound = '1';
    installBtn.addEventListener('click', handleInstallClick);
  }

  updateInstallButtonVisibility();
}
