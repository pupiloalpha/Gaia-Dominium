// game-logic.js - Fachada Principal (REFATORADO)
import { ActionLogic } from './logic-actions.js';
import { FactionLogic } from './logic-factions.js';
import { NegotiationLogic } from './logic-negotiation.js';
import { DisputeLogic } from './logic-dispute.js';
import { TurnLogic } from './logic-turn.js';
import { AICoordinator } from './logic-ai-coordinator.js';
import { gameState, addActivityLog, getCurrentPlayer, saveGame, getPlayerById, hasAchievement, recordPlayerAchievementProgress, ELIMINATION_CONFIG } from '../state/game-state.js';
import { GAME_CONFIG, UI_CONSTANTS, STRUCTURE_COSTS, BIOME_INITIAL_RESOURCES } from '../state/game-config.js';

// Desestruturação das constantes de UI
const { ACTION_COSTS } = UI_CONSTANTS;

class GameLogic {
  constructor() {
    // Inicializar submódulos
    this.actionsLogic = new ActionLogic(this);
    this.negotiationLogic = new NegotiationLogic(this);
    this.turnLogic = new TurnLogic(this);
    this.aiCoordinator = new AICoordinator(this);
    this.factionLogic = new FactionLogic(this);
    this.disputeLogic = new DisputeLogic(this);
    
    this.feedbackHistory = [];
    this.disputeUI = null; // Será injetado pela UI
    
    // Expor métodos importantes globalmente
    this._exposeToGlobal();
  }

  // Expor métodos necessários para a UI
  _exposeToGlobal() {
    if (typeof window !== 'undefined') {
      window.gameLogic = this;
      window.handleDispute = this.handleDispute.bind(this);
    }
  }

  // ==================== MÉTODOS DE VALIDAÇÃO REFATORADOS ====================

  // Validação centralizada de ações - REFATORADO
  getActionValidation(actionType, playerId = null, context = {}) {
    const player = (playerId !== null && playerId !== undefined) ? getPlayerById(playerId) : getCurrentPlayer();
    if (!player) return { valid: false, reason: 'Jogador não encontrado' };
    
    const isEliminated = player.eliminated;
    const currentPhase = gameState.currentPhase;
    const hasActions = gameState.actionsLeft > 0;
    const regionId = (context.regionId !== null && context.regionId !== undefined) ? context.regionId : gameState.selectedRegionId;
    const region = (regionId !== null && regionId !== undefined) ? gameState.regions[regionId] : null;
    
    // Mapeamento de tipos de ação - CORRIGIDO: 'collect' → 'coletar'
    const actionMap = {
      'explore': 'explorar',
      'collect': 'coletar',  // CORREÇÃO: 'coletar' (era 'recolher')
      'build': 'construir',
      'negotiate': 'negociar',
      'dispute': 'disputar',
      'dominate': 'dominar'
    };
    
    // Normalizar ação
    const normalizedAction = actionMap[actionType] || actionType;
    
    // Validações baseadas no tipo de ação
    switch(normalizedAction) {
      case 'explorar':
        return this._validateExploreAction(player, region, isEliminated, hasActions, currentPhase);
        
      case 'coletar':  // CORREÇÃO: Usar 'coletar' consistentemente
        return this._validateCollectAction(player, region, isEliminated, hasActions, currentPhase);
        
      case 'construir':
        return this._validateBuildAction(player, region, isEliminated, hasActions, currentPhase, context);
        
      case 'negociar':
        return this._validateNegotiateAction(player, isEliminated, hasActions, currentPhase);
        
      case 'disputar':
        return this._validateDisputeAction(player, region, isEliminated, hasActions, currentPhase);
        
      case 'dominar':
        return this._validateDominateAction(player, region, isEliminated, hasActions, currentPhase);
        
      default:
        console.error(`❌ Ação não reconhecida: ${actionType} (normalizada: ${normalizedAction})`);
        return { valid: false, reason: `Ação '${actionType}' não reconhecida pelo sistema` };
    }
  }

  // ==================== CÁLCULOS CENTRALIZADOS DE CUSTO (ALINHADO COM ANDROID) ====================

  getExploreCost(player, region) {
    if (!player || !region) return { madeira: 0, pedra: 0, ouro: 0, agua: 0, pv: 0 };
    const isNeutral = region.controller === null;
    const base = isNeutral
      ? { madeira: 0, pedra: 0, ouro: 0, agua: 0, ...(BIOME_INITIAL_RESOURCES[region.biome] || region.resources || {}) }
      : { madeira: 2, pedra: 0, ouro: 0, agua: 1 };

    if (gameState.eventModifiers?.explorarDesconto) {
      base.madeira = Math.max(0, (base.madeira || 0) - gameState.eventModifiers.explorarDesconto);
    }

    const modified = this.factionLogic ? this.factionLogic.modifyExploreCost(player, base, region) : base;
    const inflationMult = gameState.eventModifiers?.inflacaoExplore || (gameState.currentEvent?.id === 'inflacao' ? 1.2 : 1.0);

    return {
      madeira: Math.max(0, Math.floor((modified.madeira || 0) * inflationMult)),
      pedra: Math.max(0, Math.floor((modified.pedra || 0) * inflationMult)),
      ouro: Math.max(0, Math.floor((modified.ouro || 0) * inflationMult)),
      agua: Math.max(0, Math.floor((modified.agua || 0) * inflationMult)),
      pv: isNeutral && player.eliminated ? (ELIMINATION_CONFIG?.RESURRECTION_COST_PV || 2) : 0
    };
  }

  getCollectCost(player, region) {
    // Alinhado com Android GameEngine.kt: Recolher é gratuito e isento de inflação
    return { madeira: 0, pedra: 0, ouro: 0, agua: 0 };
  }

  getBuildCost(player, structureType) {
    const raw = STRUCTURE_COSTS[structureType];
    if (!raw || !player) return null;

    let cost = { madeira: 0, pedra: 0, ouro: 0, agua: 0, ...raw };

    // Conquista Construtor: -1 de custo em recursos (alinhado com Android GameEngine.kt)
    if (hasAchievement(player.id, 'construtor')) {
      Object.keys(cost).forEach(k => {
        if (cost[k] > 0) cost[k] = Math.max(0, cost[k] - 1);
      });
    }

    // Descontos de facção (Protetorado -1 pedra, Barões 50% Mercado)
    if (this.factionLogic) {
      cost = this.factionLogic.modifyBuildCost(player, cost, structureType);
    }

    const inflationMult = gameState.eventModifiers?.inflacaoBuild || (gameState.currentEvent?.id === 'inflacao' ? 1.5 : 1.0);
    return {
      madeira: Math.max(0, Math.floor((cost.madeira || 0) * inflationMult)),
      pedra: Math.max(0, Math.floor((cost.pedra || 0) * inflationMult)),
      ouro: Math.max(0, Math.floor((cost.ouro || 0) * inflationMult)),
      agua: Math.max(0, Math.floor((cost.agua || 0) * inflationMult))
    };
  }

  getNegotiationFee(player, offeredResources = {}) {
    if (this.factionLogic?.getNegotiationFee) {
      return this.factionLogic.getNegotiationFee(player, offeredResources);
    }
    const ouro = (gameState.eventModifiers?.negociacaoGratis) ? 0 : (1 + (gameState.eventModifiers?.custoOuroExtra ? 1 : 0));
    return { ouro, madeira: 0, canPay: (player?.resources?.ouro || 0) >= ((offeredResources?.ouro || 0) + ouro), reason: `Necessário ${ouro} Ouro` };
  }

  canAffordCost(player, cost) {
    if (!player || !cost) return false;
    return Object.entries(cost).every(([k, v]) => {
      if (!v || v <= 0) return true;
      if (k === 'pv') return (player.victoryPoints || 0) >= v;
      return (player.resources?.[k] || 0) >= v;
    });
  }

  // ==================== MÉTODOS DE VALIDAÇÃO PRIVADOS ====================

  _validateExploreAction(player, region, isEliminated, hasActions, currentPhase) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'acoes') return { valid: false, reason: 'Ação permitida apenas na fase de Ações' };
    if (!region) return { valid: false, reason: 'Selecione uma região primeiro' };
    
    if (isEliminated) {
      // Jogador eliminado só pode dominar regiões neutras
      return this._validateEliminatedPlayerExplore(player, region);
    }
    
    // Jogador ativo
    if (region.controller === null) {
      return this._validateDominateAction(player, region, false, hasActions, currentPhase);
    } else if (region.controller === player.id) {
      return this._validateOwnRegionExplore(player, region);
    } else {
      return this._validateEnemyRegionDispute(player, region);
    }
  }

  _validateEliminatedPlayerExplore(player, region) {
    if (region.controller !== null) {
      return { valid: false, reason: 'Jogador eliminado só pode dominar regiões neutras' };
    }
    
    const cost = this.getExploreCost(player, region);
    if ((player.victoryPoints || 0) < cost.pv) {
      return { valid: false, reason: `Necessário ${cost.pv} PV para ressuscitar` };
    }
    if (!this.canAffordCost(player, cost)) {
      return { valid: false, reason: 'Recursos insuficientes para ressuscitar' };
    }
    
    return { valid: true, type: 'resurrect', action: 'explorar', cost };
  }

  _validateOwnRegionExplore(player, region) {
    if ((region.explorationLevel || 0) >= 3) {
      return { valid: false, reason: 'Nível máximo de exploração (3⭐) atingido' };
    }
    const cost = this.getExploreCost(player, region);
    if (!this.canAffordCost(player, cost)) {
      return { valid: false, reason: 'Recursos insuficientes para explorar' };
    }
    return { valid: true, type: 'explore', action: 'explorar', cost };
  }

  _validateEnemyRegionDispute(player, region) {
    if (!this.disputeLogic) {
      return { valid: false, reason: 'Sistema de disputa não disponível' };
    }
    if (gameState.turn <= 1) {
      return { valid: false, reason: 'Disputas territoriais não são permitidas na 1ª rodada' };
    }
    
    const disputeData = this.disputeLogic.calculateDisputeCosts(player, region);
    if (!disputeData || !this.canAffordCost(player, disputeData.finalCost)) {
      return { valid: false, reason: 'Recursos ou PV insuficientes para disputar' };
    }
    return { valid: true, type: 'dispute', action: 'explorar', data: disputeData };
  }

  _validateCollectAction(player, region, isEliminated, hasActions, currentPhase) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'acoes') return { valid: false, reason: 'Ação permitida apenas na fase de Ações' };
    if (!region) return { valid: false, reason: 'Selecione uma região primeiro' };
    if (isEliminated) return { valid: false, reason: 'Jogador eliminado não pode coletar' };
    if (region.controller !== player.id) return { valid: false, reason: 'Você não controla esta região' };
    
    return { valid: true, type: 'collect', action: 'coletar' };
  }

  _validateBuildAction(player, region, isEliminated, hasActions, currentPhase, context) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'acoes') return { valid: false, reason: 'Ação permitida apenas na fase de Ações' };
    if (!region) return { valid: false, reason: 'Selecione uma região primeiro' };
    if (isEliminated) return { valid: false, reason: 'Jogador eliminado não pode construir' };
    if (region.controller !== player.id) return { valid: false, reason: 'Você não controla esta região' };
    
    if (context.structureType) {
      if (region.structures?.includes(context.structureType)) {
        return { valid: false, reason: 'Estrutura já existe nesta região' };
      }
      const structureCost = this.getBuildCost(player, context.structureType);
      if (!structureCost) return { valid: false, reason: `Estrutura '${context.structureType}' não reconhecida` };
      
      if (!this.canAffordCost(player, structureCost)) {
        return { valid: false, reason: 'Recursos insuficientes para construir' };
      }
      return { valid: true, type: 'build', action: 'construir', cost: structureCost };
    }
    
    return { valid: true, type: 'build', action: 'construir' };
  }

  _validateNegotiateAction(player, isEliminated, hasActions, currentPhase) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'negociacao') return { valid: false, reason: 'Negociação permitida apenas na fase de Negociação' };
    if (isEliminated) return { valid: false, reason: 'Jogador eliminado não pode negociar' };
    
    const fee = this.getNegotiationFee(player);
    if (!fee.canPay) return { valid: false, reason: fee.reason };
    
    return { valid: true, type: 'negotiate', action: 'negociar', fee };
  }

  _validateDisputeAction(player, region, isEliminated, hasActions, currentPhase) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'acoes') return { valid: false, reason: 'Disputa permitida apenas na fase de Ações' };
    if (!region) return { valid: false, reason: 'Selecione uma região primeiro' };
    if (isEliminated) return { valid: false, reason: 'Jogador eliminado não pode disputar' };
    if (gameState.turn <= 1) return { valid: false, reason: 'Disputas territoriais não são permitidas na 1ª rodada' };
    if (region.controller === null) return { valid: false, reason: 'Região neutra (use Dominar)' };
    if (region.controller === player.id) return { valid: false, reason: 'Você já controla esta região' };
    
    if (!this.disputeLogic) {
      return { valid: false, reason: 'Sistema de disputa não disponível' };
    }
    
    const disputeData = this.disputeLogic.calculateDisputeCosts(player, region);
    if (!disputeData || !this.canAffordCost(player, disputeData.finalCost)) {
      return { valid: false, reason: 'Recursos ou PV insuficientes para disputar' };
    }
    return { valid: true, type: 'dispute', action: 'disputar', data: disputeData };
  }

  _validateDominateAction(player, region, isEliminated, hasActions, currentPhase) {
    if (!hasActions) return { valid: false, reason: 'Sem ações restantes' };
    if (currentPhase !== 'acoes') return { valid: false, reason: 'Ação permitida apenas na fase de Ações' };
    if (!region) return { valid: false, reason: 'Selecione uma região primeiro' };
    if (region.controller !== null) return { valid: false, reason: 'Região já está controlada' };
    
    const cost = this.getExploreCost(player, region);
    if (isEliminated && (player.victoryPoints || 0) < cost.pv) {
      return { valid: false, reason: `Necessário ${cost.pv} PV para ressuscitar` };
    }
    
    if (!this.canAffordCost(player, cost)) {
      return { valid: false, reason: 'Recursos insuficientes para dominar' };
    }
    
    return { valid: true, type: 'dominate', action: 'dominar', cost };
  }

  // ==================== INICIALIZAÇÃO DO JOGO ====================

  initializeGame() {
    console.log("🎮 Inicializando lógica do jogo...");
    
    // 1. Configurar o Mapa
    this.setupRegions();
    
    // 2. Distribuir Regiões Iniciais
    this.distributeInitialRegions();
    
    // 3. Configurar Estado Inicial
    gameState.gameStarted = true;
    gameState.turn = 1;
    gameState.actionsLeft = GAME_CONFIG.ACTIONS_PER_TURN;
    gameState.currentPhase = 'renda';
    gameState.saveId = gameState.saveId || `save_${Date.now()}`;
    
    const isEveryRound = gameState.rules?.eventFrequency === 'every_round';
    gameState.turnsUntilNextEvent = isEveryRound ? 1 : 3;
    
    addActivityLog({
      type: 'system',
      playerName: 'SISTEMA',
      action: 'Jogo iniciado',
      details: `Regras: ${gameState.rules?.victoryCondition || 'PV'} (${gameState.rules?.targetVictoryPoints || 25} PV)`,
      turn: gameState.turn
    });
    
    if (isEveryRound) {
      setTimeout(() => {
        if (this.turnLogic && !this.turnLogic.gameEnded) {
          this.turnLogic.triggerRandomEvent(1);
        }
      }, 500);
    }
    
    // 4. Iniciar Monitor de IA
    this.aiCoordinator.startHealthMonitor();
    
    // 5. Aplicar Renda Inicial
    const currentPlayer = getCurrentPlayer();
    
    // Pequeno delay para garantir que a UI carregou o DOM novo
    setTimeout(() => {
      this.turnLogic.applyIncome(currentPlayer);
      
      // Fallback de segurança
      setTimeout(() => {
        if (gameState.currentPhase === 'renda') {
          gameState.currentPhase = 'acoes';
          gameState.actionsLeft = GAME_CONFIG.ACTIONS_PER_TURN;
          if (window.uiManager) {
            window.uiManager.updateUI();
            if (window.uiManager.gameManager) {
              window.uiManager.gameManager.updateFooter();
            }
          }
        }
      }, 5000);
    }, 1500);
  }

  // ==================== GERAÇÃO DO MAPA ====================

  setupRegions() {
    gameState.regions = [];
    const total = GAME_CONFIG.GRID_SIZE * GAME_CONFIG.GRID_SIZE;
    
    // Distribuição equilibrada de biomas pelo grid 5x5 (como no Android GameViewModel.kt)
    const biomes = GAME_CONFIG.BIOMES;
    const balancedBiomes = [];
    for (let i = 0; i < total; i++) {
      balancedBiomes.push(biomes[i % biomes.length]);
    }
    for (let i = balancedBiomes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [balancedBiomes[i], balancedBiomes[j]] = [balancedBiomes[j], balancedBiomes[i]];
    }
    
    for (let i = 0; i < total; i++) {
      const biome = balancedBiomes[i];
      const resources = this.generateResourcesForBiome(biome);
      
      gameState.regions.push({
        id: i,
        name: GAME_CONFIG.REGION_NAMES[i] || `Região ${String.fromCharCode(65 + i)}`,
        biome,
        explorationLevel: 0,
        resources,
        controller: null,
        structures: []
      });
    }
    console.log(`🗺️ ${total} regiões geradas com distribuição equilibrada de biomas.`);
  }

  generateResourcesForBiome(biome) {
    switch(biome) {
      case 'Floresta Tropical': return { madeira:6, pedra:1, ouro:0, agua:3 };
      case 'Floresta Temperada': return { madeira:5, pedra:2, ouro:0, agua:2 };
      case 'Savana': return { madeira:2, pedra:1, ouro:3, agua:1 };
      case 'Pântano': return { madeira:1, pedra:3, ouro:0, agua:4 };
      default: return { madeira:2, pedra:2, ouro:1, agua:1 };
    }
  }

  distributeInitialRegions() {
    const total = gameState.regions.length;
    const indices = [...Array(total).keys()].sort(() => Math.random() - 0.5);
    let idx = 0;
    
    // Limpar regiões anteriores dos jogadores
    gameState.players.forEach(p => {
      p.regions = [];
    });
    
    // Alinhado com Android GameViewModel.kt: cada jogador começa com 1 região inicial no Nível 1
    for (let p = 0; p < gameState.players.length; p++) {
      if (idx < indices.length) {
        const regionId = indices[idx++];
        const region = gameState.regions[regionId];
        region.controller = p;
        region.explorationLevel = 1;
        gameState.players[p].regions.push(regionId);
        recordPlayerAchievementProgress(gameState.players[p].id, 'explore');
      }
    }
    console.log("🗺️ Regiões iniciais distribuídas (1 região nível 1 por jogador).");
  }

  // ==================== DELEGAÇÃO (FACHADA) ====================

  // Ações Físicas
  handleExplore() { this.actionsLogic.handleExplore(); }
  handleCollect() { this.actionsLogic.handleCollect(); }
  handleBuild(type) { this.actionsLogic.handleBuild(type); }

  // MÉTODO DE DISPUTA REFATORADO
  async handleDispute(region, attacker, skipValidation = false) {
    console.log('🎮 GameLogic.handleDispute chamado', { 
      regionId: region?.id, 
      attackerId: attacker?.id,
      skipValidation 
    });
    
    if (!this.disputeLogic) {
      const errorMsg = 'Sistema de disputa não inicializado.';
      console.error('❌', errorMsg);
      this.showFeedback(errorMsg, 'error');
      return null;
    }
    
    // Verificar se já temos a região
    if (!region && gameState.selectedRegionId !== null) {
      region = gameState.regions[gameState.selectedRegionId];
      console.log('🎮 Região obtida do selectedRegionId:', region?.id);
    }
    
    // Obter atacante se não fornecido
    if (!attacker) {
      attacker = getCurrentPlayer();
      console.log('🎮 Atacante obtido do currentPlayer:', attacker?.id);
    }
    
    if (!region || !attacker) {
      const errorMsg = 'Dados insuficientes para disputa.';
      console.error('❌', errorMsg, { region, attacker });
      this.showFeedback(errorMsg, 'error');
      return null;
    }
    
    try {
      console.log('🎮 Chamando DisputeLogic.handleDispute...');
      const result = await this.disputeLogic.handleDispute(region, attacker, skipValidation);
      console.log('🎮 Disputa executada com sucesso:', result);
      
      // ATUALIZAR FOOTER APÓS DISPUTA
      setTimeout(() => {
        if (window.uiManager && window.uiManager.gameManager && window.uiManager.gameManager.footerManager) {
          window.uiManager.gameManager.footerManager.updateFooter();
        }
      }, 100);
      
      return result;
    } catch (error) {
      console.error('❌ Erro em GameLogic.handleDispute:', error);
      this.showFeedback(`Erro na disputa: ${error.message}`, 'error');
      return null;
    }
  }
  
  handleDominate() {
    return this.actionsLogic.handleDominate();
  }
  
  performAction(type) { return this.actionsLogic.consumeAction(); }
  
  // Negociação
  handleNegotiate() { this.negotiationLogic.handleNegotiate(); }
  handleSendNegotiation() { return this.negotiationLogic.handleSendNegotiation(); }
  handleNegResponse(accepted) { this.negotiationLogic.handleResponse(accepted); }
  executeNegotiation(neg) { return this.negotiationLogic._executeTrade(neg); }

  // Turno e Fases
  handleEndTurn() { this.turnLogic.handleEndTurn(); }
  advancePhase() { return this.turnLogic.advancePhase(); }
  applyIncomeForPlayer(player) { this.turnLogic.applyIncome(player); }
  
  // IA Bridge
  handleAITurn() { this.aiCoordinator.checkAndExecuteAITurn(); }
  checkAndExecuteAITurn() { this.aiCoordinator.checkAndExecuteAITurn(); }
  forceAIEndTurn() { this.aiCoordinator.forceAIEndTurn(); }
  
  // Utils de Feedback (Centralizado)
  showFeedback(message, type = 'info') {
    this.feedbackHistory.push({ message, type, timestamp: Date.now() });
    this.aiCoordinator.captureFeedback(message, type);

    const player = getCurrentPlayer();
    const isAI = (player && (player.type === 'ai' || player.isAI)) || (window.aiFeedbackModal?.isBlocked());

    if (isAI) {
      if (window.aiFeedbackModal) {
        window.aiFeedbackModal.addActionNotification({
          title: type === 'error' ? 'Aviso da IA' : 'Ação da IA',
          description: message,
          type: type
        });
      }
      return;
    }

    if (window.uiManager?.modals?.showFeedback) {
      window.uiManager.modals.showFeedback(message, type);
    } else {
      console.log(`[${type.toUpperCase()}] ${message}`);
    }
  }

  async showConfirm(title, message) {
    const player = getCurrentPlayer();
    if (player && (player.type === 'ai' || player.isAI)) {
      return true; // Auto-confirmar para IA sem travar em modais interativos
    }

    if (window.uiManager?.modals?.showConfirm) {
      return await window.uiManager.modals.showConfirm(title, message);
    }
    return confirm(message);
  }
  
  canAffordAction(actionType) {
    const player = getCurrentPlayer();

    // Usar validação centralizada
    const validation = this.getActionValidation(actionType);
    return validation.valid;
  }

  preventActionIfModalOpen() {
    const modal = document.getElementById('negotiationModal');
    const responseModal = document.getElementById('negResponseModal');
    const disputeModal = document.getElementById('disputeModal');
    return (modal && !modal.classList.contains('hidden')) || 
           (responseModal && !responseModal.classList.contains('hidden')) ||
           (disputeModal && !disputeModal.classList.contains('hidden'));
  }
  
  // Auto-save wrapper
  autoSave() {
    if (gameState?.gameStarted) saveGame();
  }

  // Injetar referência da UI de disputa - MÉTODO CRÍTICO
  setDisputeUI(disputeUI) {
    console.log('🎮 DisputeUI injetado no GameLogic');
    this.disputeUI = disputeUI;
    
    // Expor o disputeUI globalmente para acesso direto
    if (typeof window !== 'undefined') {
      window.disputeUI = disputeUI;
    }
  }
  
  // Método auxiliar para UI acessar o disputeLogic
  getDisputeLogic() {
    return this.disputeLogic;
  }
}

export { GameLogic };
