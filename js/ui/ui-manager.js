    preloadCriticalAssets() {
        // Esta página já recebe gaia-inicio via HTML. Não crie segundo elemento de vídeo.
        const introVideo = document.getElementById('introVideo');
        if (introVideo) introVideo.preload = 'metadata';
    }
