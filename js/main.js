// main.js - Arquivo principal e inicialização

// ==================== IMPORTAÇÕES DE MÓDULOS ====================
import { UIManager } from './ui/ui-manager.js';
import { GameLogic } from './logic/game-logic.js';
import { Utils } from './utils/utils.js';
import { AIFactory } from './ai/ai-system.js';
import { aiFeedbackModal } from './ui/ui-ai-feedback.js';
import { 
  gameState, 
  achievementsState,
  getGameState,
  setGameState,
  addActivityLog,
  getCurrentPlayer,
  initializeGame,
  setAIPlayers,
  saveGame,
  saveCurrentGame,
  loadGame,
  hasSavedGame,
  getSavedGame,
  deleteSavedGame,
  migrateSaveData,
  getSavedGamesList,
  loadSavedGameById,
  deleteSavedGameById,
  getGameRules,
  setGameRules,
  checkAndUnlockAchievements,
  recordPlayerAchievementProgress,
  ensurePlayerAchievements,
  hasAchievement
} from './state/game-state.js';

// Remove hints de preload de assets pesados assim que o módulo é executado.
// A imagem de fundo é carregada pelo CSS/HTML quando necessária; o vídeo usa metadata.
document.querySelectorAll('link[rel="preload"][as="video"], link[rel="preload"][href*="gaia-mapa"]').forEach(link => link.remove());

// Evita pré-carregar imagens em duplicidade e não cria um segundo elemento de vídeo.
UIManager.prototype.preloadCriticalAssets = function() {
  const introVideo = document.getElementById('introVideo');
  if (introVideo) introVideo.preload = 'metadata';
};

// O botão de debug já existe no HTML. Reutilize-o em vez de criar IDs duplicados.
UIManager.prototype.setupAIDebugButton = function() {
  const debugBtn = document.getElementById('toggleAIDebug');
  const panel = document.getElementById('aiDebugPanel');
  if (!debugBtn || !panel || debugBtn.dataset.debugBound === 'true') return;

  debugBtn.dataset.debugBound = 'true';
  debugBtn.classList.remove('hidden');
  debugBtn.addEventListener('click', () => {
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) this.updateAIDebugPanel();
  });
};

// ==================== INICIALIZAÇÃO GLOBAL ====================
window.GaiaDominium = {
  modules: {},
  state: {},
  utils: null,
  ui: null,
  logic: null,
  aiFeedback: aiFeedbackModal
};
window.aiFeedbackModal = aiFeedbackModal;

// ==================== FUNÇÃO PRINCIPAL DE INICIALIZAÇÃO ====================
document.addEventListener('DOMContentLoaded', () => {
  console.log('🚀 Gaia Dominium - Inicializando...');
  
  // Lógica para o vídeo de intro
  const introVideo = document.getElementById('introVideo');
  if (introVideo) {
    introVideo.preload = 'metadata';
    document.body.style.overflow = 'hidden'; // Impede scroll durante intro
    let introFinished = false;
    let introFallbackTimer = null;

    const finishIntro = () => {
      if (introFinished) return;
      introFinished = true;
      if (introFallbackTimer) clearTimeout(introFallbackTimer);

      introVideo.classList.add('hidden');
      setTimeout(() => {
        introVideo.pause();
        introVideo.removeAttribute('src');
        introVideo.querySelectorAll('source').forEach(source => source.remove());
        introVideo.load(); // Libera os buffers e recursos de mídia decodificados.
        introVideo.style.display = 'none';
        document.body.style.overflow = '';
      }, 500);

      setTimeout(() => {
        const initialScreen = document.getElementById('initialScreen');
        if (initialScreen) initialScreen.style.display = 'flex';
        checkForSavedGame();
      }, 100);
    };

    introVideo.addEventListener('ended', finishIntro, { once: true });
    introVideo.addEventListener('error', finishIntro, { once: true });

    // Fallback: vídeo indisponível ou não finalizado após 6 segundos.
    introFallbackTimer = setTimeout(() => {
      if (!introFinished) {
        console.warn('Vídeo de intro não terminou; forçando skip.');
        finishIntro();
      }
    }, 6000);
  }

  // 1. Inicializar sistema de utilidades
  window.utils = Utils;
  window.GaiaDominium.utils = Utils;
  
  // 2. Inicializar gerenciador de UI (agora inclui modais e negociação)
  window.uiManager = new UIManager();
  window.GaiaDominium.ui = window.uiManager;
  
  // 3. Inicializar lógica do jogo
  window.gameLogic = new GameLogic();
  window.GaiaDominium.logic = window.gameLogic;
  
  // Expor método advancePhase globalmente
  window.advancePhase = () => window.gameLogic.advancePhase();

  // 4. Expor estado do jogo globalmente
  window.gameState = gameState;
  window.GaiaDominium.state.game = gameState;
  window.GaiaDominium.state.achievements = achievementsState;
  
  // 5. Expor funções de estado úteis
  window.getGameState = getGameState;
  window.setGameState = setGameState;
  window.addActivityLog = addActivityLog;
  window.getCurrentPlayer = getCurrentPlayer;
  window.initializeGame = initializeGame;
  window.saveGame = saveGame;
  window.saveCurrentGame = saveCurrentGame;
  window.loadGame = loadGame;
  window.getSavedGamesList = getSavedGamesList;
  window.loadSavedGameById = loadSavedGameById;
  window.deleteSavedGameById = deleteSavedGameById;
  window.getGameRules = getGameRules;
  window.setGameRules = setGameRules;
  window.checkAndUnlockAchievements = checkAndUnlockAchievements;
  window.recordPlayerAchievementProgress = recordPlayerAchievementProgress;
  window.ensurePlayerAchievements = ensurePlayerAchievements;
  window.hasAchievement = hasAchievement;
  
  // Autosave por interação, com debounce para agrupar ações próximas.
  // Os checkpoints de fim de turno/vitória continuam salvando imediatamente.
  let autosaveTimeout = null;
  const scheduleAutosave = () => {
    if (autosaveTimeout) clearTimeout(autosaveTimeout);
    autosaveTimeout = setTimeout(() => {
      autosaveTimeout = null;
      if (window.gameState?.gameStarted) saveGame();
    }, 1500);
  };
  const flushAutosave = () => {
    if (autosaveTimeout) {
      clearTimeout(autosaveTimeout);
      autosaveTimeout = null;
    }
    if (window.gameState?.gameStarted) saveGame();
  };
  document.addEventListener('click', scheduleAutosave, true);
  document.addEventListener('keydown', scheduleAutosave, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAutosave();
  });
  window.addEventListener('pagehide', flushAutosave);
  
  // 6. Configurar elementos da interface
  setupInitialUI();
  
  // 7. Configurar eventos globais
  setupGlobalEventListeners();
  
  // 8. Configurar sistemas auxiliares
  setupAuxiliarySystems();
  
  // 9. Configurar modal de vitória
  setupVictoryModal();
  
  console.log('✅ Gaia Dominium - Inicialização completa!');
});

// ==================== FUNÇÕES DE CONFIGURAÇÃO ====================

function setupInitialUI() {
  if (window.uiManager) {
    if (window.uiManager.playersManager) {
      window.uiManager.playersManager.renderIconSelection();
    }
    // Inicializar seleção de facções
    setTimeout(() => {
      if (window.uiManager.renderFactionSelection) {
        window.uiManager.renderFactionSelection();
      }
    }, 100);

    // Conectar botões de Ajustes e Jogos Salvos
    const rulesBtn = document.getElementById('openGameRulesBtn');
    if (rulesBtn) {
      rulesBtn.addEventListener('click', () => {
        window.uiManager?.modals?.openGameRules();
      });
    }

    const savesBtn = document.getElementById('openSavedGamesBtn');
    if (savesBtn) {
      savesBtn.addEventListener('click', () => {
        window.uiManager?.modals?.openSavedGames();
      });
    }

    // Inicializar badges na tela de setup
    setTimeout(() => {
      window.uiManager?.modals?.gameRules?.updateBadge();
      window.uiManager?.modals?.savedGames?.updateSavesCountBadge();
    }, 150);
  }
}

function setupGlobalEventListeners() {
  document.addEventListener('keydown', (e) => {
    // Fechar modais com ESC
    if (e.key === 'Escape') {
      const activeModals = document.querySelectorAll('.modal:not(.hidden)');
      activeModals.forEach(modal => {
        if (modal.id !== 'initialScreen') {
          modal.classList.add('hidden');
        }
      });
    }
    
    // Bloquear atalhos durante o turno da IA
    const currentP = getCurrentPlayer();
    const isAITurn = (currentP && (currentP.type === 'ai' || currentP.isAI)) || window.aiFeedbackModal?.isBlocked();
    if (isAITurn) return;

    // Atalhos numéricos para ações (1-5)
    if (e.key >= '1' && e.key <= '5' && window.gameState?.gameStarted) {
      const index = parseInt(e.key) - 1;
      
      if (window.gameState.actionsLeft <= 0) {
        window.utils?.showFeedback('Sem ações restantes neste turno.', 'warning');
        return;
      }
      
      switch(index) {
        case 0:
          if (window.gameLogic && typeof window.gameLogic.handleExplore === 'function') window.gameLogic.handleExplore();
          break;
        case 1:
          if (window.gameLogic && typeof window.gameLogic.handleCollect === 'function') window.gameLogic.handleCollect();
          break;
        case 2:
          if (window.uiManager?.modals && typeof window.uiManager.modals.openStructureModal === 'function') window.uiManager.modals.openStructureModal();
          break;
        case 3:
          if (window.uiManager?.negotiation && typeof window.uiManager.negotiation.openNegotiationModal === 'function') window.uiManager.negotiation.openNegotiationModal();
          break;
        case 4:
          if (window.gameLogic && typeof window.gameLogic.handleDispute === 'function') window.gameLogic.handleDispute();
          break;
      }
    }
  });
}

function setupVictoryModal() {
  const victoryModal = document.getElementById('victoryModal');
  if (!victoryModal) return;
  
  const newGameBtn = document.getElementById('victoryNewGameBtn');
  if (newGameBtn) {
    newGameBtn.addEventListener('click', () => {
      victoryModal.classList.add('hidden');
      setTimeout(() => window.location.reload(), 300);
    });
  }
  
  const closeBtn = document.getElementById('victoryCloseBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => victoryModal.classList.add('hidden'));
  }
  
  victoryModal.addEventListener('click', (e) => {
    if (e.target === victoryModal) victoryModal.classList.add('hidden');
  });
}

function setupAuxiliarySystems() {
  // Configurar zoom do mapa
  setTimeout(() => Utils.setupMapZoom(), 1000);

  // Configurar sistema de IA após jogo iniciado
  window.addEventListener('gameStarted', () => initializeAISystem());

  // Adicionar função global para obter todas as IAs
  window.getAllAIPlayers = () => {
    if (window.gameState && window.gameState.aiInstances) return window.gameState.aiInstances;
    if (window.aiInstances) return window.aiInstances;
    return [];
  };
}

// Função para inicializar IA após início do jogo
function initializeAISystem() {
  console.log('🤖 Inicializando sistema de IA avançado...');
  
  const aiPlayers = gameState.players
    .map((player, index) => {
      if (player.type === 'ai' || player.isAI) {
        return { 
          index, 
          difficulty: player.aiDifficulty || 'medium',
          name: player.name,
          personality: player.aiPersonality || null
        };
      }
      return null;
    })
    .filter(Boolean);
  
  if (aiPlayers.length === 0) return;
  
  try {
    const aiInstances = aiPlayers.map(({ index, difficulty }) => AIFactory.createAI(index, difficulty));
    setAIPlayers(aiInstances);
    gameState.aiInstances = aiInstances;
    window.aiInstances = aiInstances;
    aiInstances.forEach(ai => { window[`ai_${ai.playerId}`] = ai; });
    setupAILearningSystem(aiInstances);
    
    const currentPlayer = getCurrentPlayer();
    if (currentPlayer && (currentPlayer.type === 'ai' || currentPlayer.isAI)) {
      setTimeout(() => window.gameLogic?.handleAITurn?.(), 3000);
    }
    window.uiManager?.modals?.showFeedback(`Sistema de IA inicializado com ${aiInstances.length} jogadores`, 'info');
  } catch (error) {
    console.error('🤖 Erro ao inicializar IA:', error);
    window.uiManager?.modals?.showFeedback('Erro ao inicializar sistema de IA', 'error');
  }
}

// Um único intervalo compartilhado para o aprendizado adaptativo, encerrado ao fim da partida.
let aiLearningInterval = null;
function setupAILearningSystem(aiInstances) {
  if (aiLearningInterval) {
    clearInterval(aiLearningInterval);
    aiLearningInterval = null;
  }
  const adaptivePlayers = aiInstances.filter(ai => ai.settings?.adaptiveLearning);
  if (adaptivePlayers.length === 0) return;

  aiLearningInterval = setInterval(() => {
    if (!gameState.gameStarted) {
      clearInterval(aiLearningInterval);
      aiLearningInterval = null;
      return;
    }
    adaptivePlayers.forEach(adaptAIDifficulty);
  }, 10000);
}

function adaptAIDifficulty(ai) {
  const recentActions = ai.memory?.lastActions?.slice(-5) || [];
  if (recentActions.length === 0) return;
  const successRate = recentActions.filter(action => action.success).length / recentActions.length;
  
  if (successRate < 0.3 && ai.settings.decisionAccuracy > 0.3) {
    ai.settings.decisionAccuracy = Math.min(1.0, ai.settings.decisionAccuracy + 0.1);
    console.log(`🤖 Aumentando dificuldade de ${ai.personality?.name || 'IA'} para ${ai.settings.decisionAccuracy}`);
  }
}

async function checkForSavedGame() {
  if (window.gameState?.gameStarted) return;
  if (window._isCheckingSavedGame) return;
  window._isCheckingSavedGame = true;
  
  await new Promise(resolve => setTimeout(resolve, 1500));
  
  if (!window.utils || !window.utils.checkAndOfferLoad) {
    console.warn('Utils não disponível ainda, tentando novamente...');
    window._isCheckingSavedGame = false;
    setTimeout(checkForSavedGame, 500);
    return;
  }
  
  try {
    const result = await window.utils.checkAndOfferLoad();
    if (window.gameState?.gameStarted) {
      window._isCheckingSavedGame = false;
      return;
    }
    
    if (result.hasSave && result.load && result.data) {
      const migratedData = migrateSaveData(result.data);
      loadGame(migratedData);
      window._gameWasLoaded = true;
      hideInitialScreenAndShowGameUI();
      setTimeout(() => {
        window.uiManager?.updateUI();
        window.uiManager?.gameManager?.updateFooter();
        window.uiManager?.modals?.showFeedback?.('Jogo carregado com sucesso!', 'success');
        window._isCheckingSavedGame = false;
      }, 300);
    } else if (result.hasSave && !result.load) {
      window._gameWasLoaded = false;
      window.uiManager?.modals?.gameRules?.updateBadge();
      window.uiManager?.modals?.savedGames?.updateSavesCountBadge();
      if (!result.viewAll) {
        setTimeout(() => {
          window.uiManager?.modals?.showFeedback?.('Defina as regras e jogadores para a partida!', 'info');
          window._isCheckingSavedGame = false;
        }, 500);
      } else {
        window._isCheckingSavedGame = false;
      }
    } else {
      window.uiManager?.modals?.savedGames?.updateSavesCountBadge();
      window._isCheckingSavedGame = false;
    }
  } catch (error) {
    console.error('Erro ao verificar save:', error);
    window._isCheckingSavedGame = false;
  }
}

function hideInitialScreenAndShowGameUI() {
  const initialScreen = document.getElementById('initialScreen');
  const gameNavbar = document.getElementById('gameNavbar');
  const gameContainer = document.getElementById('gameContainer');
  const sidebar = document.getElementById('sidebar');
  const gameMap = document.getElementById('gameMap');
  const gameFooter = document.getElementById('gameFooter');
  const manualIcon = document.getElementById('manualIcon');
  
  if (initialScreen) initialScreen.style.display = 'none';
  if (gameNavbar) gameNavbar.classList.remove('hidden');
  if (gameContainer) gameContainer.classList.remove('hidden');
  if (sidebar) sidebar.classList.remove('hidden');
  if (gameMap) gameMap.classList.remove('hidden');
  if (gameFooter) gameFooter.classList.remove('hidden');
  if (manualIcon) manualIcon.classList.add('hidden');
  console.log('✅ Interface do jogo carregada após save');
}

window.showGameInterface = () => {
  hideInitialScreenAndShowGameUI();
  window.uiManager?.updateUI();
  window.uiManager?.gameManager?.updateFooter();
};
