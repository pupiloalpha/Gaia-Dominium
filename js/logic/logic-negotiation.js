// logic-negotiation.js - Lógica de Negociação
import { 
  gameState, achievementsState, addActivityLog, getCurrentPlayer,
  addPendingNegotiation, removePendingNegotiation, clearActiveNegotiation,
  updateNegotiationStatus, getNegotiationState, resetNegotiationState,
  validateNegotiationState, getNegotiationValidationErrors, updateRegionController,
  getPendingNegotiationsForPlayer,
  recordPlayerAchievementProgress, checkAndUnlockAchievements, hasAchievement,
  getAIPlayer
} from '../state/game-state.js';

export class NegotiationLogic {
  constructor(gameLogic) {
    this.main = gameLogic;
  }

  handleNegotiate() {
    if (gameState.currentPhase !== 'negociacao') {
      this.main.showFeedback('Negociação permitida apenas na fase de Negociação.', 'warning');
      return;
    }
    
    const player = getCurrentPlayer();
    const fee = this.main.getNegotiationFee(player);
    if (!fee.canPay) {
      this.main.showFeedback(fee.reason || 'Recursos insuficientes para negociar.', 'error');
      return;
    }
    
    if (gameState.actionsLeft <= 0) { 
      this.main.showFeedback('Sem ações restantes.', 'warning'); 
      return; 
    }
    
    if (window.uiManager?.negotiation) {
      window.uiManager.negotiation.openNegotiationModal();
    }
  }

  setupPhase() {
    gameState.currentPhase = 'negociacao';
    gameState.actionsLeft = 1;
    
    // Pequeno delay para garantir que o estado atualizou antes da IA checar
    setTimeout(() => {
      if (window.uiManager?.negotiation?.checkPendingNegotiationsForCurrentPlayer) {
        window.uiManager.negotiation.checkPendingNegotiationsForCurrentPlayer();
      }
    }, 800);

    if (window.uiManager) {
      window.uiManager.updateUI();
      if (window.uiManager.gameManager) {
            window.uiManager.gameManager.updateFooter();
      }
    }
    
    addActivityLog({ 
      type: 'phase', 
      playerName: 'SISTEMA', 
      action: 'Fase alterada', 
      details: 'Ações -> Negociação', 
      turn: gameState.turn 
    });
  }

  async handleSendNegotiation() {
    const player = getCurrentPlayer();
    const negState = getNegotiationState();
    
    // Validação preliminar
    if (!this._validateSendConditions(player, negState)) return false;

    const fee = this.main.getNegotiationFee(player, negState.offer);
    if (!fee.canPay) {
      this.main.showFeedback(fee.reason || 'Recursos insuficientes para pagar a taxa de negociação.', 'error');
      return false;
    }

    const isAI = player.type === 'ai' || player.isAI;
    let confirm = true;
    if (!isAI) {
      const feeText = fee.ouro > 0
        ? ` (taxa: ${fee.ouro} Ouro)`
        : fee.madeira > 0
          ? ` (taxa alternativa: ${fee.madeira} Madeira)`
          : ' (sem taxa de ouro)';
      confirm = await this.main.showConfirm('Enviar Proposta', `Enviar proposta para o jogador selecionado${feeText}?`);
    }

    if (!confirm) return false;
    
    gameState.actionsLeft = Math.max(0, (gameState.actionsLeft || 0) - 1);
    if (fee.ouro > 0) {
      player.resources.ouro = Math.max(0, (player.resources.ouro || 0) - fee.ouro);
    }
    if (fee.madeira > 0) {
      player.resources.madeira = Math.max(0, (player.resources.madeira || 0) - fee.madeira);
    }

    const negotiation = this._buildNegotiationObject(player, negState);
    const target = gameState.players[negotiation.targetId];
    
    // Fechar UI
    if (window.uiManager?.negotiation && typeof window.uiManager.negotiation.closeNegotiationModal === 'function') {
      window.uiManager.negotiation.closeNegotiationModal();
    } else {
      document.getElementById('negotiationModal')?.classList.add('hidden');
    }
    
    resetNegotiationState();

    const targetIsAI = target && (target.type === 'ai' || target.isAI);

    // Alinhado com Android GameViewModel.kt: se o destinatário for IA, avalia e responde imediatamente
    if (targetIsAI) {
      const aiInstance = getAIPlayer(target.id) || window.aiInstances?.find(a => Number(a.playerId) === Number(target.id));
      const accepted = aiInstance?.evaluateNegotiationProposal
        ? aiInstance.evaluateNegotiationProposal(negotiation, gameState)
        : false;

      if (accepted && this._validateExecution(negotiation).valid && this._executeTrade(negotiation)) {
        addActivityLog({
          type: 'negotiate',
          playerName: player.name,
          action: 'negociou com',
          details: `${target.name} (Aceita • +1 PV ambos)`,
          turn: gameState.turn
        });
        this.main.showFeedback(`🤝 ${target.name} aceitou a proposta! (+1 PV para ambos)`, 'success');
      } else {
        addActivityLog({
          type: 'negotiate',
          playerName: player.name,
          action: 'propôs troca a',
          details: `${target.name} (Recusada)`,
          turn: gameState.turn
        });
        this.main.showFeedback(`❌ ${target.name} recusou a proposta.`, 'info');
      }

      if (window.uiManager) {
        window.uiManager.updateUI();
        window.uiManager.gameManager?.updateFooter();
      }
      return true;
    }

    // Alvo humano: enfileira proposta pendente para o turno do alvo
    addPendingNegotiation(negotiation);
    
    if (window.uiManager?.negotiation) {
      setTimeout(() => window.uiManager.negotiation.showNegotiationNotification(negotiation), 300);
    }

    addActivityLog({ 
      type: 'negotiate', 
      playerName: player.name, 
      action: 'enviou proposta para', 
      details: target.name, 
      turn: gameState.turn 
    });
    
    this.main.showFeedback(`Proposta enviada para ${target.name}!`, 'success');
    
    if (window.uiManager && window.uiManager.gameManager) {
      window.uiManager.gameManager.updateFooter();
    }
    
    return true;
  }

  async handleResponse(accepted) {
    const negotiation = gameState.activeNegotiation;
    if (!negotiation) {
        console.warn("Tentativa de responder sem negociação ativa");
        return;
    }

    const target = gameState.players[negotiation.targetId];
    const currentPlayer = getCurrentPlayer();
    const initiator = gameState.players[negotiation.initiatorId];

    // CORREÇÃO: Converter ambos para Number para comparação consistente
    const currentPlayerId = Number(currentPlayer.id);
    const targetId = Number(target.id);
    const negotiationTargetId = Number(negotiation.targetId);

    if (currentPlayerId !== negotiationTargetId) {
        console.error(`Erro de permissão: Current(${currentPlayerId}) !== NegotiationTarget(${negotiationTargetId})`);
        console.log('Detalhes da negociação:', {
          negotiationId: negotiation.id,
          initiatorId: negotiation.initiatorId,
          targetId: negotiation.targetId,
          currentPlayer: {
            id: currentPlayer.id,
            name: currentPlayer.name,
            type: currentPlayer.type
          },
          targetPlayer: {
            id: target.id,
            name: target.name,
            type: target.type
          }
        });
        this.main.showFeedback('Apenas o destinatário pode responder.', 'error');
        return;
    }

    if (accepted) {
        const validation = this._validateExecution(negotiation);
        if (!validation.valid) {
            this.main.showFeedback(validation.message, 'error');
            return;
        }

        if (this._executeTrade(negotiation)) {
            updateNegotiationStatus(negotiation.id, 'accepted');
            
      // FEEDBACK VISUAL MELHORADO
    const feedbackMsg = `🤝 ${target.name} aceitou a proposta de ${initiator.name}!`;
    this.main.showFeedback(feedbackMsg, 'success');
    
    // Log detalhado no console
    console.log(`✅ NEGOCIAÇÃO ACEITA: ${initiator.name} ↔ ${target.name}`);
    console.log(`📤 Oferecido:`, negotiation.offer);
    console.log(`📥 Recebido:`, negotiation.request);
            
            addActivityLog({ 
              type: 'negotiate', 
              playerName: target.name, 
              action: 'aceitou proposta de', 
              details: initiator.name, 
              turn: gameState.turn 
            });
            
            // Verificar vitória após negociação bem-sucedida
            this.main.turnLogic.checkVictory();
        }
    } else {
        updateNegotiationStatus(negotiation.id, 'rejected');
        // FEEDBACK VISUAL MELHORADO
    const feedbackMsg = `❌ ${target.name} recusou a proposta de ${initiator.name}.`;
    this.main.showFeedback(feedbackMsg, 'info');
    
    console.log(`❌ NEGOCIAÇÃO RECUSADA: ${initiator.name} → ${target.name}`);
        
        addActivityLog({ 
          type: 'negotiate', 
          playerName: target.name, 
          action: 'recusou proposta de', 
          details: initiator.name, 
          turn: gameState.turn 
        });
    }

    if (window.uiManager?.negotiation) window.uiManager.negotiation.closeNegResponseModal();
    
    removePendingNegotiation(negotiation.id);
    clearActiveNegotiation();
    
    if (window.uiManager) {
        setTimeout(() => window.uiManager.updateUI(), 300);
    }
  }

  _executeTrade(negotiation) {
    try {
        const initiator = gameState.players[negotiation.initiatorId];
        const target = gameState.players[negotiation.targetId];

        // CORREÇÃO: Garantir que os IDs são números
        const initiatorId = Number(initiator.id);
        const targetId = Number(target.id);

        console.log(`Executando troca: ${initiator.name} (${initiatorId}) ↔ ${target.name} (${targetId})`);

        ['madeira', 'pedra', 'ouro', 'agua'].forEach(k => {
            const offer = negotiation.offer[k] || 0;
            const req = negotiation.request[k] || 0;
            
            // Transferência segura
            initiator.resources[k] = Math.max(0, (initiator.resources[k] || 0) - offer);
            target.resources[k] = (target.resources[k] || 0) + offer;
            
            target.resources[k] = Math.max(0, (target.resources[k] || 0) - req);
            initiator.resources[k] = (initiator.resources[k] || 0) + req;
        });

        const transferRegion = (list, from, to) => {
            if (!list || !Array.isArray(list)) return;
            list.forEach(rid => {
                from.regions = from.regions.filter(id => id !== rid);
                if (!to.regions.includes(rid)) to.regions.push(rid);
                updateRegionController(rid, to.id);
            });
        };

        transferRegion(negotiation.offer.regions, initiator, target);
        transferRegion(negotiation.request.regions, target, initiator);

        initiator.victoryPoints++;
        target.victoryPoints++;
        recordPlayerAchievementProgress(initiator.id, 'negotiate');
        recordPlayerAchievementProgress(target.id, 'negotiate');
        checkAndUnlockAchievements(initiator.id);
        checkAndUnlockAchievements(target.id);

        console.log('Troca concluída com sucesso');
      // Verificar vitória IMEDIATAMENTE após negociação
      setTimeout(() => {
          if (window.gameLogic?.turnLogic?.checkVictory) {
              window.gameLogic.turnLogic.checkVictory();
          }
      }, 500);
        return true;
    } catch (e) {
        console.error("Erro na troca:", e);
        return false;
    }
  }

  _validateSendConditions(player, negState) {
    if (gameState.currentPhase !== 'negociacao') return false;
    if (gameState.actionsLeft <= 0) return false;

    const targetId = Number(negState.targetPlayerId);
    if (isNaN(targetId) || negState.targetPlayerId === null || negState.targetPlayerId === undefined) { 
      this.main.showFeedback('Selecione um alvo.', 'error'); 
      return false; 
    }
    
    if (!validateNegotiationState()) {
      const errors = getNegotiationValidationErrors();
      if (errors.length > 0) {
        this.main.showFeedback(errors[0] || 'Proposta inválida', 'error');
        return false;
      }
    }
    return true;
  }

  _buildNegotiationObject(player, negState) {
    // CORREÇÃO: Garantir que todos os IDs são números
    const negotiation = {
        id: 'neg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
        initiatorId: Number(player.id),
        targetId: Number(negState.targetPlayerId),
        offer: { ...negState.offer, regions: [...(negState.offerRegions || [])] },
        request: { ...negState.request, regions: [...(negState.requestRegions || [])] },
        timestamp: Date.now(),
        turn: gameState.turn,
        status: 'pending'
    };
    
    console.log('Negociação criada:', negotiation);
    return negotiation;
  }

  _validateExecution(negotiation) {
    const initiator = gameState.players[negotiation.initiatorId];
    const target = gameState.players[negotiation.targetId];
    
    const checkRes = (p, list) => ['madeira','pedra','ouro','agua'].every(k => (list[k]||0) <= (p.resources[k]||0));
    
    // Verificação segura de regiões
    const checkReg = (p, list) => {
        if (!list || !list.length) return true;
        return list.every(rid => p.regions.includes(rid));
    };

    if (!checkRes(initiator, negotiation.offer)) {
      return { valid: false, message: 'Iniciador não possui recursos suficientes.' };
    }
    if (!checkReg(initiator, negotiation.offer.regions)) {
      return { valid: false, message: 'Iniciador perdeu controle da região.' };
    }
    if (!checkRes(target, negotiation.request)) {
      return { valid: false, message: 'Alvo não possui recursos suficientes.' };
    }
    if (!checkReg(target, negotiation.request.regions)) {
      return { valid: false, message: 'Alvo perdeu controle da região.' };
    }

    return { valid: true };
  }
}
