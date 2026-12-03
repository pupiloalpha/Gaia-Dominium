// logic-ai-coordinator.js - Coordenador de IA alinhado com Android GameViewModel.kt

import { 
  gameState, getCurrentPlayer, getAIPlayer, 
  getPendingNegotiationsForPlayer, addActivityLog,
  getAllAIPlayers
} from '../state/game-state.js';
import { GAME_CONFIG } from '../state/game-config.js';

export class AICoordinator {
  constructor(gameLogic) {
    this.main = gameLogic;
    this.inProgress = false;
    this.healthMonitor = null;
    this.feedbackHistory = [];
  }

  _isAI(player) {
    return !!(player && (player.type === 'ai' || player.isAI));
  }

  _isGameOver() {
    return !!(this.main?.turnLogic?.gameEnded || (typeof gameState !== 'undefined' && gameState.gameStarted === false));
  }

  stop() {
    this.inProgress = false;
    if (this.healthMonitor) {
      clearInterval(this.healthMonitor);
      this.healthMonitor = null;
    }
  }

  startHealthMonitor() {
    if (this.healthMonitor) clearInterval(this.healthMonitor);
    this.healthMonitor = setInterval(() => this._checkHealth(), 5000);
  }

  _checkHealth() {
    if (!this.inProgress) return;
    const player = getCurrentPlayer();
    if (!this._isAI(player)) return;

    const errors = this.feedbackHistory.filter(f => f.type === 'error' && (Date.now() - f.timestamp) < 5000);
    if (errors.length > 3) {
      console.warn('⚠️ IA travada com erros. Forçando fim de turno.');
      this.forceAIEndTurn();
    }
  }

  _getAIPlayerForCurrentPlayer() {
    const currentPlayer = getCurrentPlayer();
    if (!currentPlayer) return null;

    let allAIs = [];
    if (typeof getAllAIPlayers === 'function') {
      allAIs = getAllAIPlayers();
    } else if (window.aiInstances) {
      allAIs = window.aiInstances;
    }

    return allAIs.find(aiInstance => Number(aiInstance.playerId) === Number(currentPlayer.id)) ||
           getAIPlayer?.(currentPlayer.id) ||
           null;
  }

  async checkAndExecuteAITurn() {
    if (this._isGameOver()) return;
    if (this.inProgress) return;

    const player = getCurrentPlayer();
    if (!player || player.eliminated) {
      setTimeout(() => {
        if (!this._isGameOver()) {
          this.main?.turnLogic?.handleEndTurn?.();
        }
      }, 600);
      return;
    }

    if (!this._isAI(player)) return;

    this.inProgress = true;
    window.aiFeedbackModal?.startAITurn(player);

    try {
      const ai = this._getAIPlayerForCurrentPlayer();
      if (!ai) {
        console.error(`🤖 IA não encontrada para ${player.name}`);
        this.forceAIEndTurn();
        return;
      }

      await this._runAILoop(ai);
    } catch (e) {
      if (!this._isGameOver()) {
        console.error('Erro crítico IA:', e);
        this.forceAIEndTurn();
      }
    } finally {
      this.inProgress = false;
    }
  }

  async _runAILoop(ai) {
    if (this._isGameOver()) return;
    const currentPlayer = getCurrentPlayer();
    if (!currentPlayer) return;

    try {
      if (gameState.currentPhase === 'renda') {
        window.aiFeedbackModal?.updatePhase('Renda');
        gameState.currentPhase = 'acoes';
        gameState.actionsLeft = GAME_CONFIG.ACTIONS_PER_TURN;
        await this._delay(800);
      }

      if (this._isGameOver()) return;

      if (gameState.currentPhase === 'acoes') {
        window.aiFeedbackModal?.updatePhase('Ações');
        await this._executeActions(ai);
        if (this._isGameOver()) return;

        if (getCurrentPlayer()?.id === currentPlayer.id) {
          this.main.negotiationLogic?.setupPhase();
          await this._delay(800);
        }
      }

      if (this._isGameOver()) return;

      if (gameState.currentPhase === 'negociacao' && getCurrentPlayer()?.id === currentPlayer.id) {
        window.aiFeedbackModal?.updatePhase('Negociação');
        await this._executeNegotiationPhaseForAI(ai);
      }
    } catch (error) {
      if (!this._isGameOver()) {
        console.error(`🤖 Erro no loop da IA ${currentPlayer.name}:`, error);
        this.forceAIEndTurn();
      }
    }
  }

  async _executeActions(ai) {
    const maxIterations = 8;
    let iterations = 0;

    while (gameState.actionsLeft > 0 && iterations < maxIterations && !this._isGameOver()) {
      iterations++;
      const currentPlayer = getCurrentPlayer();
      if (!this._isAI(currentPlayer) || currentPlayer.eliminated) break;

      const delayMs = ai.settings?.reactionDelay || 800;
      await this._delay(delayMs);
      if (this._isGameOver()) break;

      const actionsBefore = gameState.actionsLeft;

      try {
        const decision = ai.decideSingleAction(gameState);
        await this._executeSingleAction(ai, currentPlayer, decision);
      } catch (e) {
        console.error('Erro ação IA:', e);
      }

      // Garantia anti-loop: se a ação não consumiu actionsLeft, consome manualmente
      if (gameState.actionsLeft >= actionsBefore && gameState.actionsLeft > 0) {
        gameState.actionsLeft--;
      }

      if (this._isGameOver()) break;

      if (window.uiManager) {
        window.uiManager.updateUI({ skipBoard: true, regionId: gameState.selectedRegionId });
        window.uiManager.gameManager?.updateFooter();
      }
    }

    if (!this._isGameOver() && gameState.actionsLeft > 0) {
      gameState.actionsLeft = 0;
    }
  }

  async _executeSingleAction(ai, player, decision) {
    if (!decision) return;

    const titles = {
      assume_control: 'Domínio Territorial',
      explore: 'Exploração',
      build: 'Construção',
      collect: 'Coleta de Recursos',
      dispute: 'Disputa Territorial',
      emergency_collect: 'Coleta de Emergência',
      wait: 'Aguardar'
    };
    const icons = {
      assume_control: 'dominar',
      explore: 'explorar',
      build: 'construir',
      collect: 'coletar',
      dispute: 'disputar',
      emergency_collect: 'coletar',
      wait: 'waiting'
    };

    // Para disputas, _handleSuccessfulDispute emite a notificação completa (vencedor e derrotado)
    if (decision.type !== 'dispute') {
      window.aiFeedbackModal?.addActionNotification({
        title: titles[decision.type] || 'Ação da IA',
        description: decision.description || `${player.name} executando ação`,
        icon: icons[decision.type] || 'robo',
        type: decision.type
      });
    }

    if (decision.regionId !== undefined && decision.regionId !== null) {
      gameState.selectedRegionId = decision.regionId;
    }

    switch (decision.type) {
      case 'assume_control':
      case 'explore':
        await this.main.handleExplore();
        break;
      case 'collect':
        this.main.handleCollect();
        break;
      case 'build':
        this.main.handleBuild(decision.structure);
        break;
      case 'dispute': {
        const region = gameState.regions[decision.regionId];
        if (region) {
          const defenderName = gameState.players[region.controller]?.name || 'rival';
          const ok = await this.main.handleDispute(region, player, true);
          if (!ok) {
            window.aiFeedbackModal?.addActionNotification({
              title: 'Disputa Frustrada',
              description: `${player.name} não conseguiu conquistar ${region.name} contra ${defenderName}.`,
              icon: 'disputar',
              type: 'dispute'
            });
          }
        }
        break;
      }
      case 'emergency_collect': {
        player.resources.madeira = (player.resources.madeira || 0) + 2;
        player.resources.pedra = (player.resources.pedra || 0) + 1;
        player.resources.ouro = (player.resources.ouro || 0) + 1;
        player.resources.agua = (player.resources.agua || 0) + 1;
        gameState.actionsLeft = Math.max(0, gameState.actionsLeft - 1);
        addActivityLog({
          type: 'collect',
          playerName: player.name,
          action: 'fez coleta de emergência',
          details: '+2 Madeira, +1 Pedra, +1 Ouro, +1 Água',
          turn: gameState.turn
        });
        break;
      }
      case 'wait':
      default:
        gameState.actionsLeft = Math.max(0, gameState.actionsLeft - 1);
        addActivityLog({
          type: 'action',
          playerName: player.name,
          action: 'passou a ação',
          details: '',
          turn: gameState.turn
        });
        break;
    }

    ai.recordAction({
      turn: gameState.turn,
      action: decision.type,
      regionId: decision.regionId,
      success: true
    });
  }

  async _executeNegotiationPhaseForAI(ai) {
    if (this._isGameOver()) return;
    const currentPlayer = getCurrentPlayer();
    if (!currentPlayer || currentPlayer.eliminated) {
      this.forceAIEndTurn();
      return;
    }

    try {
      // 1. Processar propostas pendentes recebidas
      const pending = getPendingNegotiationsForPlayer(currentPlayer.id);
      if (pending.length > 0 && ai.processPendingNegotiations) {
        await ai.processPendingNegotiations(gameState);
      }

      if (this._isGameOver()) return;

      // 2. Avaliar envio de proposta proativa conforme dificuldade (Android GameViewModel.kt)
      const tradeChance = ai.settings?.tradeChance ?? 0.35;
      if (gameState.actionsLeft > 0 && Math.random() < tradeChance) {
        const fee = this.main.getNegotiationFee(currentPlayer);
        if (fee.canPay) {
          await this._delay(600);
          if (this._isGameOver()) return;
          const sent = await ai.createAndSendProposal(gameState);
          if (sent) {
            window.aiFeedbackModal?.addActionNotification({
              title: 'Negociação',
              description: `${currentPlayer.name} propôs uma troca de recursos.`,
              icon: 'negociar',
              type: 'negotiation'
            });
          }
        }
      }

      if (this._isGameOver()) return;

      window.aiFeedbackModal?.addActionNotification({
        title: 'Turno Concluído',
        description: `${currentPlayer.name} finalizou todas as suas ações nesta rodada.`,
        icon: 'endTurn',
        type: 'endTurn'
      });

      if (window.uiManager) {
        window.uiManager.updateUI({ skipBoard: true });
      }

      await this._delay(800);
      if (this._isGameOver()) return;

      await this.main.turnLogic?.handleEndTurn();
    } catch (error) {
      if (!this._isGameOver()) {
        console.error('🤖 Erro na negociação da IA:', error);
        this.forceAIEndTurn();
      }
    }
  }

  captureFeedback(message, type) {
    this.feedbackHistory.push({ message, type, timestamp: Date.now() });
    if (this.feedbackHistory.length > 10) this.feedbackHistory.shift();

    if (type === 'error' && this.inProgress) {
      if (message.includes('Selecione')) gameState.selectedRegionId = null;
    }
  }

  forceAIEndTurn() {
    this.inProgress = false;
    if (this._isGameOver()) {
      window.aiFeedbackModal?.forceClose();
      return;
    }
    this.main.turnLogic?.handleEndTurn();
  }

  _delay(ms) { return new Promise(r => setTimeout(r, ms)); }
}
