// ui-manager.js - Core da Interface do Usuário (Coordenador)
import {
    gameState,
    achievementsState,
    getCurrentPlayer,
    activityLogHistory,
    setAIPlayers,
    getAIPlayer,
    isPlayerAI,
    aiInstances,
    getPendingNegotiationsForPlayer
} from '../state/game-state.js';
import { GAME_CONFIG, RESOURCE_ICONS, ACHIEVEMENTS_CONFIG, FACTION_ABILITIES } from '../state/game-config.js';
import { AIFactory, AI_DIFFICULTY_SETTINGS } from '../ai/ai-system.js';
import { ModalManager } from '../ui/ui-modals.js';
import { NegotiationUI } from '../ui/ui-negotiation.js';
import { UIPlayersManager } from '../ui/ui-players.js';
import { UIGameManager } from '../ui/ui-game.js';
import { DisputeUI } from '../ui/ui-dispute.js';
import { getIcon, renderPlayerIcon } from './icons.js';

class UIManager {
    constructor() {
        this.modals = new ModalManager(this);
        this.negotiation = new NegotiationUI(this);
        this.playersManager = new UIPlayersManager(this);
        this.gameManager = new UIGameManager(this);
        this.disputeUI = new DisputeUI(this);
        
        this.cacheElements();
        
        // Preload de recursos críticos
        this.preloadCriticalAssets();
        
        // Inicializar após um pequeno delay
        setTimeout(() => {
            this.initUI();
        }, 100);
    }

    preloadCriticalAssets() {
        // Preload de imagens críticas
        const criticalImages = [
            './assets/images/gaia-inicio.png',
            './assets/images/gaia_mapa.webp'
        ];
        
        criticalImages.forEach(src => {
            const img = new Image();
            img.src = src;
        });
    }

    cacheElements() {
        console.log("🔄 Cacheando elementos principais...");
        
        // Elementos principais
        this.startGameBtn = document.getElementById('startGameBtn');
        this.initialScreen = document.getElementById('initialScreen');
        this.gameNavbar = document.getElementById('gameNavbar');
        this.gameContainer = document.getElementById('gameContainer');
        this.sidebar = document.getElementById('sidebar');
        this.gameMap = document.getElementById('gameMap');
        this.rightPanel = document.getElementById('rightPanel');
        this.gameFooter = document.getElementById('gameFooter');
        
        console.log("✅ Elementos principais cacheados");
    }

    initUI() {
        this.playersManager.init();
        this.gameManager.init();
        this.setupGlobalEventListeners();

        // GARANTIR que o footer seja atualizado inicialmente
        setTimeout(() => {
            if (this.gameManager && this.gameManager.footerManager) {
                this.gameManager.footerManager.updateFooter();
            }
        }, 500);
    }

    // ==================== INICIALIZAÇÃO DO JOGO ====================

    handleStartGame() {
        if (gameState.players.length < 2) {
            this.modals.showFeedback('São necessários ao menos 2 jogadores.', 'error');
            return;
        }

        // Inicializar sistema de eliminação
        if (!gameState.eliminatedPlayers) {
            gameState.eliminatedPlayers = [];
        }
        
        // Garantir que nenhum jogador comece eliminado
        gameState.players.forEach(player => {
            player.eliminated = false;
            player.eliminatedTurn = null;
        });
        
        console.log('🚀 Iniciando jogo - Escondendo tela inicial...');
        
        // 1. FORÇAR que a tela inicial fique completamente invisível
        if (this.initialScreen) {
            this.initialScreen.classList.add('hidden');
            this.initialScreen.style.display = 'none';
            this.initialScreen.style.visibility = 'hidden';
            this.initialScreen.style.opacity = '0';
            this.initialScreen.style.pointerEvents = 'none';
            this.initialScreen.style.position = 'absolute'; // Remove do fluxo
            this.initialScreen.style.zIndex = '-1000'; // Coloca atrás de tudo
            this.initialScreen.setAttribute('data-game-started', 'true');
        }
        
        // 2. Garantir que elementos do jogo fiquem visíveis
        document.body.classList.add('game-active');
        const gameElements = [
            this.gameNavbar,
            this.gameContainer,
            this.sidebar,
            this.gameMap,
            this.rightPanel,
            this.gameFooter
        ];
        
        gameElements.forEach(el => {
            if (el) {
                el.classList.remove('hidden');
                el.style.display = ''; // Reseta para CSS padrão
                el.style.visibility = 'visible';
                el.style.opacity = '1';
                el.style.pointerEvents = 'auto';
            }
        });
        this.gameManager?.syncResponsiveLayoutSlots?.();
        
        // 3. Ocultar ícone manual da barra de navegação
        document.getElementById('manualIcon')?.classList.add('hidden');
        
        // Garantir inicialização do touch engine do mapa
        window.utils?.setupMapZoom?.();
        
        // 4. Inicializar jogo com pequeno delay para garantir renderização
        setTimeout(() => {
            if (window.gameLogic && window.gameLogic.initializeGame) {
                window.gameLogic.initializeGame();
            }
            
            // 5. Inicializar sistema de IA
            this.initializeAISystem();
            
            this.updateUI();
            
            // 7. Verificação final - garantir que tela inicial não volte
            setTimeout(() => {
                if (this.initialScreen && !this.initialScreen.classList.contains('hidden')) {
                    console.warn('⚠️ Tela inicial reapareceu! Forçando ocultação...');
                    this.initialScreen.classList.add('hidden');
                    this.initialScreen.style.display = 'none';
                }
            }, 1000);
            
        }, 100);
        
        console.log('✅ Jogo iniciado com sucesso');
    }

    preventInitialScreenReturn() {
        // Monitora continuamente para prevenir reaparecimento
        if (!gameState.gameStarted) return;
        
        const initialScreen = document.getElementById('initialScreen');
        if (initialScreen && !initialScreen.classList.contains('hidden')) {
            console.warn('🛡️ Prevenindo retorno da tela inicial...');
            initialScreen.classList.add('hidden');
            initialScreen.style.display = 'none';
            initialScreen.style.visibility = 'hidden';
        }
        
        // Garantir que elementos do jogo permaneçam visíveis
        const requiredElements = [
            'gameNavbar', 'gameContainer', 'sidebar', 
            'gameMap', 'rightPanel', 'gameFooter', 'boardContainer'
        ];
        
        requiredElements.forEach(id => {
            const el = document.getElementById(id);
            if (el && el.classList.contains('hidden')) {
                console.warn(`⚠️ Elemento ${id} está oculto! Reexibindo...`);
                el.classList.remove('hidden');
            }
        });
    }

    // ==================== SISTEMA DE IA ====================

    initializeAISystem() {
        console.log('🤖 Inicializando sistema de IA...');
        
        // Log de todos os jogadores
        console.log('👥 Lista completa de jogadores:', gameState.players.map(p => ({
            id: p.id,
            name: p.name,
            type: p.type,
            isAI: p.isAI,
            aiDifficulty: p.aiDifficulty,
            eliminated: p.eliminated
        })));
        
        const aiPlayers = gameState.players
            .map((player, index) => {
                // Ignorar jogadores eliminados
                if (player.eliminated) {
                    console.log(`🚫 Ignorando jogador eliminado: ${player.name}`);
                    return null;
                }
                
                console.log(`🔍 Verificando jogador ${index}: ${player.name}`, {
                    type: player.type,
                    isAI: player.isAI,
                    aiDifficulty: player.aiDifficulty
                });
                
                if (player.type === 'ai' || player.isAI === true) {
                    return { 
                        index: player.id,
                        difficulty: player.aiDifficulty || 'medium',
                        name: player.name,
                        playerObject: player
                    };
                }
                return null;
            })
            .filter(Boolean);
        
        console.log(`🎯 ${aiPlayers.length} jogador(es) IA ativos identificados:`, aiPlayers);
        
        if (aiPlayers.length === 0) {
            console.log('🤖 Nenhum jogador IA ativo encontrado.');
            return;
        }
        
        try {
            const aiInstances = aiPlayers.map(({ index, difficulty }) => {
                console.log(`🤖 Criando IA para jogador ID: ${index} (${difficulty})...`);
                
                // Verificar se o índice é válido
                if (index === undefined || index === null) {
                    console.error(`❌ Índice inválido para IA: ${index}`);
                    return null;
                }
                
                const ai = AIFactory.createAI(index, difficulty);
                console.log(`✅ IA criada: ${ai.personality.name} (ID: ${ai.playerId}, Dif: ${difficulty})`);
                return ai;
            }).filter(Boolean); // Filtrar nulos
            
            console.log(`✅ ${aiInstances.length} instância(s) de IA criadas`);
            
            // Log detalhado de cada IA
            aiInstances.forEach((ai, idx) => {
                console.log(`   ${idx + 1}. ${ai.personality.name} - Jogador ID: ${ai.playerId}`);
            });
            
            // Registrar IAs no estado do jogo
            setAIPlayers(aiInstances);
            
            // Expor globalmente
            window.aiInstances = aiInstances;
            
            // Adicionar ao gameState para acesso fácil
            gameState.aiInstances = aiInstances;
            
            console.log('🤖 IAs registradas e expostas globalmente');
            
            // Verificar se o primeiro jogador é IA
            const firstPlayer = gameState.players[gameState.currentPlayerIndex];
            const isFirstPlayerAI = firstPlayer && (firstPlayer.type === 'ai' || firstPlayer.isAI);
            
            if (isFirstPlayerAI) {
                console.log(`🤖 Primeiro jogador é IA: ${firstPlayer.name}, iniciando em 3 segundos...`);
                window.aiFeedbackModal?.startAITurn(firstPlayer);
                
                setTimeout(() => {
                    if (window.gameLogic && window.gameLogic.checkAndExecuteAITurn) {
                        console.log('🤖 Iniciando turno da primeira IA...');
                        window.gameLogic.checkAndExecuteAITurn();
                    } else {
                        console.error('❌ gameLogic ou checkAndExecuteAITurn não disponível');
                    }
                }, 3000);
            } else {
                console.log(`🤖 Primeiro jogador é humano: ${firstPlayer?.name}`);
            }
            
            this.modals.showFeedback(`Sistema de IA inicializado com ${aiInstances.length} jogador(es)`, 'info');
            
        } catch (error) {
            console.error('🤖 Erro ao inicializar IA:', error);
            this.modals.showFeedback('Erro ao inicializar sistema de IA', 'error');
        }
    }

    // ==================== MÉTODOS PRINCIPAIS ====================

    updateUI(options = {}) {
        if (this.gameManager) {
            this.gameManager.updateUI(options);
        }
    }

    setModalMode(enabled) {
        if (enabled) {
            document.body.classList.add('modal-active');
            if (this.gameManager.boardContainer) {
                this.gameManager.boardContainer.style.pointerEvents = 'none';
            }
        } else {
            document.body.classList.remove('modal-active');
            if (this.gameManager.boardContainer) {
                this.gameManager.boardContainer.style.pointerEvents = 'auto';
            }
            // Pequeno delay para garantir que a UI seja atualizada
            setTimeout(() => {
                if (this.gameManager && this.gameManager.updateFooter) {
                    this.gameManager.updateFooter();
                }
            }, 50);
        }
    }

    // ==================== EVENT LISTENERS GLOBAIS ====================

    setupGlobalEventListeners() {
        // Botão iniciar jogo
        if (this.startGameBtn) {
            this.startGameBtn.addEventListener('click', () => this.handleStartGame());
        }

        // Registrar monitoramento de resize apenas uma vez
        if (!this._resizeListenerBound) {
            this._boundPreventInitialScreenReturn = () => this.preventInitialScreenReturn();
            window.addEventListener('resize', this._boundPreventInitialScreenReturn);
            this._resizeListenerBound = true;
        }
    }

    // ==================== UTILITÁRIOS ====================

    initializeSafely() {
        try {
            // Verificar se achievementsState existe
            if (typeof achievementsState === 'undefined') {
                console.warn('achievementsState não definida, inicializando...');
                // Podemos tentar carregar do localStorage ou usar fallback
                if (window.getAchievementsState) {
                    const state = window.getAchievementsState();
                    if (state) {
                        window.achievementsState = state;
                    }
                }
            }
            
            // Verificar se ACHIEVEMENTS_CONFIG existe
            if (typeof ACHIEVEMENTS_CONFIG === 'undefined') {
                console.error('ACHIEVEMENTS_CONFIG não está disponível');
                return false;
            }
            
            return true;
        } catch (error) {
            console.error('Erro na inicialização segura:', error);
            return false;
        }
    }
}

export { UIManager };