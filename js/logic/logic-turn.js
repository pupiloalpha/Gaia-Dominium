// logic-turn.js - Gerenciador de Turnos e Fases (CORRIGIDO)
import { 
  gameState, 
  achievementsState, 
  addActivityLog, 
  getCurrentPlayer, 
  saveGame, 
  deleteSavedGameById,
  getPendingNegotiationsForPlayer,
  checkAndUnlockAchievements,
  checkAllPlayersAchievements,
  hasAchievement,
  getNextActivePlayer,
  getActivePlayers
} from '../state/game-state.js';
import { GAME_CONFIG, BIOME_INCOME, GAME_EVENTS, STRUCTURE_INCOME } from '../state/game-config.js';

export class TurnLogic {
  constructor(gameLogic) {
    this.main = gameLogic;
    this.incomeModalAttempts = 0;
    this.gameEnded = false;
  }

  advancePhase() {
    if (this.gameEnded) {
      this.main.showFeedback('O jogo já terminou!', 'warning');
      return gameState.currentPhase;
    }
    
    const phases = ['renda', 'acoes', 'negociacao'];
    const nextIdx = (phases.indexOf(gameState.currentPhase) + 1) % phases.length;
    gameState.currentPhase = phases[nextIdx];
    
    addActivityLog({ 
      type: 'system', 
      playerName: 'SISTEMA', 
      action: 'Fase alterada', 
      details: gameState.currentPhase, 
      turn: gameState.turn 
    });
    
    if (window.uiManager) { 
      window.uiManager.updateUI(); 
      if (window.uiManager.gameManager) {
            window.uiManager.gameManager.updateFooter();
      }
    }
    
    return gameState.currentPhase;
  }

  // Método auxiliar para verificar se jogador pode realizar ações
  _canPlayerTakeActions(player) {
    if (!player || player.eliminated) return false;
    // Com Coletar gratuito (alinhado com Android), quem controla ao menos 1 região sempre pode agir
    if (player.regions && player.regions.length > 0) return true;
    const hasBasicResources = 
      (player.resources.madeira || 0) >= 1 || 
      (player.resources.pedra || 0) >= 1 || 
      (player.resources.ouro || 0) >= 1 ||
      (player.resources.agua || 0) >= 1;
    return hasBasicResources;
  }
  
  async handleEndTurn() {
    if (this.gameEnded) {
      this.main.showFeedback('O jogo já terminou!', 'warning');
      return;
    }
    
    const currentPlayer = getCurrentPlayer();

    // VERIFICAÇÃO: Se jogador está eliminado ou não pode fazer ações, forçar término
    if (currentPlayer.eliminated || !this._canPlayerTakeActions(currentPlayer)) {
      console.log(`🔄 ${currentPlayer.name} não pode realizar ações, forçando término do turno`);
      this._finalizeTurn(currentPlayer);
      return;
    }
    
    // Lógica para IA é interceptada no AI Coordinator
    // MAS se chegarmos aqui, deixamos o fluxo normal continuar
    // O AI Coordinator já deve ter tratado a IA antes
    
    // Fase de Ações → Ir para Negociação
    if (gameState.currentPhase === 'acoes') {
      this.main.negotiationLogic.setupPhase();
      return;
    }

    // Fase de Negociação
    if (gameState.currentPhase === 'negociacao') {
      // VERIFICAÇÃO DE PROPOSTAS PENDENTES (APENAS PARA HUMANOS)
      // IA não precisa desta verificação
      if (!(currentPlayer.type === 'ai' || currentPlayer.isAI)) {
        const pendingNegotiations = getPendingNegotiationsForPlayer(currentPlayer.id);
        
        if (pendingNegotiations.length > 0) {
          const shouldRespond = await this.main.showConfirm(
            '📨 Propostas Pendentes',
            `Você tem ${pendingNegotiations.length} proposta(s) de negociação pendente(s).\n\nDeseja respondê-las agora antes de terminar seu turno?`
          );
          
          if (shouldRespond) {
            if (window.uiManager && window.uiManager.negotiation && window.uiManager.negotiation.showPendingNegotiationsModal) {
              window.uiManager.negotiation.showPendingNegotiationsModal();
            }
            return; // Não finalizar o turno
          }
        }
      }
      
      // Para IA ou humano sem propostas pendentes → Finalizar turno
      this._finalizeTurn(currentPlayer);
    } else if (gameState.currentPhase === 'renda') {
      // Fallback se travar na renda
      this.main.showFeedback('Finalizando renda...', 'info');
      gameState.currentPhase = 'acoes';
      if (window.uiManager) window.uiManager.updateUI();
    }
  }

  _finalizeTurn(currentPlayer) {
    // Verificar vitória antes de finalizar
    this.checkVictory();
    
    if (this.gameEnded) {
      return;
    }
    
    addActivityLog({ 
      type: 'turn', 
      playerName: 'SISTEMA', 
      action: 'Turno finalizado', 
      details: currentPlayer.name, 
      turn: gameState.turn 
    });
    
    // Resetar bônus de turno (facções)
    if (this.main.factionLogic) {
      this.main.factionLogic.resetTurnBonuses(currentPlayer);
    }

    const prevIndex = gameState.currentPlayerIndex;
    const nextIndex = getNextActivePlayer(prevIndex);
    const activePlayers = getActivePlayers();

    if (activePlayers.length === 1 && gameState.players.length > 1) {
      const rules = gameState.rules || {};
      if (rules.victoryCondition === 'elimination' || rules.victoryCondition === 'all') {
        this._declareVictory(activePlayers[0]);
        return;
      }
    }

    gameState.currentPlayerIndex = nextIndex;

    let eventTriggered = false;
    if (nextIndex <= prevIndex) {
      gameState.turn += 1;
      eventTriggered = this._handleEvents() === true;
    }

    // RESETAR ESTADO PARA NOVO JOGADOR - ORDEM CRÍTICA
    gameState.currentPhase = 'renda'; // 1º: Definir fase como renda
    gameState.actionsLeft = GAME_CONFIG.ACTIONS_PER_TURN;
    gameState.selectedRegionId = null;
    gameState.selectedPlayerForSidebar = gameState.currentPlayerIndex;

    const newPlayer = getCurrentPlayer();
    
    console.log(`🔄 Passando turno para ${newPlayer.name} | Fase: ${gameState.currentPhase}`);
    
    // Se o jogador está eliminado, não aplicar renda
    if (newPlayer.eliminated) {
      this.main.showFeedback(`${newPlayer.name} está eliminado. Pulando turno...`, 'info');
      
      // Avançar novamente após delay
      setTimeout(() => {
        this._finalizeTurn(newPlayer);
      }, 1000);
      return;
    }
    
    // Aplicar renda ao novo jogador (se não estiver eliminado)
    this.applyIncome(newPlayer);

    addActivityLog({ 
      type: 'turn', 
      playerName: 'SISTEMA', 
      action: 'Turno iniciado', 
      details: newPlayer.name, 
      turn: gameState.turn 
    });
    
    // Verificar vitória novamente
    this.checkVictory();
    
    // Atualizar UI
    if (window.uiManager) {
      window.uiManager.updateUI();
      if (window.uiManager.gameManager) {
        window.uiManager.gameManager.updateFooter();
      }
    }
    
    if (!eventTriggered) {
      this.main.showFeedback(`Turno de ${newPlayer.name}`, 'info');
    }

    // GATILHO CRÍTICO PARA IA
    if (!this.gameEnded) {
      setTimeout(() => {
        if (this.gameEnded) return;
        const nextPlayer = getCurrentPlayer();
        
        // Se o próximo jogador for IA, iniciar seu turno (se não estiver eliminado)
        if (nextPlayer && !nextPlayer.eliminated && (nextPlayer.type === 'ai' || nextPlayer.isAI)) {
          console.log(`🤖 Iniciando turno da IA: ${nextPlayer.name}`);
          
          // Ativar modal de feedback e bloqueio para a IA
          window.aiFeedbackModal?.startAITurn(nextPlayer);
          
          // Pequeno delay para UI atualizar
          setTimeout(() => {
            if (this.gameEnded) return;
            if (this.main.aiCoordinator) {
              this.main.aiCoordinator.checkAndExecuteAITurn();
            } else if (window.aiCoordinator) {
              window.aiCoordinator.checkAndExecuteAITurn();
            }
          }, 1500);
        } else {
          // Próximo jogador é humano - desbloquear controles e fechar modal
          window.aiFeedbackModal?.endAITurn(nextPlayer);
        }
      }, 1000);
    }
    
    saveGame();
  }
  
  applyIncome(player) {
    if (this.gameEnded) return;
    
    console.log(`💰 Aplicando renda para ${player.name} | Fase: ${gameState.currentPhase} | Jogador Atual: ${gameState.currentPlayerIndex}`);
    
    const bonuses = { madeira: 0, pedra: 0, ouro: 0, agua: 0, pv: 0 };
    
    // Posições dos Santuários controlados para bônus de adjacência (como no Android)
    const gridSize = GAME_CONFIG.GRID_SIZE || 5;
    const sanctuariesPositions = player.regions
      .map(rid => gameState.regions[rid])
      .filter(r => r && r.structures && r.structures.includes('Santuário'))
      .map(r => ({ row: Math.floor(r.id / gridSize), col: r.id % gridSize, id: r.id }));

    player.regions.forEach(rid => {
      const region = gameState.regions[rid];
      if(!region) return;

      // Base
      let prod = this._calculateBiomeProduction(region);
      
      // Evento: Tempestade de Areia — Savanas não produzem
      if (gameState.eventModifiers?.savanaBloqueada && region.biome === 'Savana') {
        Object.keys(prod).forEach(k => prod[k] = 0);
      }
      
      // Evento: Jazida de Ouro — bônus extra em Savanas
      if (gameState.eventModifiers?.savanaBonus && region.biome === 'Savana') {
        prod.ouro = (prod.ouro || 0) + gameState.eventModifiers.savanaBonus;
      }
      
      // Evento: Enchente — Pântanos produzem o dobro
      if (gameState.eventModifiers?.pantanoBonus && region.biome === 'Pântano') {
        Object.keys(prod).forEach(k => prod[k] = Math.floor(prod[k] * gameState.eventModifiers.pantanoBonus));
      }

      const structuresDisabled = !!gameState.eventModifiers?.structuresDisabled;

      // Bônus de Adjacência do Santuário (+1 Madeira, Pedra, Água para biomas adjacentes, desativado na Tempestade)
      if (!structuresDisabled && sanctuariesPositions.length > 0) {
        const row = Math.floor(region.id / gridSize);
        const col = region.id % gridSize;
        const isAdjacent = sanctuariesPositions.some(s => {
          if (s.id === region.id) return false;
          return Math.abs(s.row - row) <= 1 && Math.abs(s.col - col) <= 1;
        });
        if (isAdjacent) {
          prod.madeira = (prod.madeira || 0) + 1;
          prod.pedra = (prod.pedra || 0) + 1;
          prod.agua = (prod.agua || 0) + 1;
        }
      }

      // Bônus de Nível 2 de Exploração: 20% chance de +1 Ouro na renda
      if (region.explorationLevel === 2 && Math.random() < 0.20) {
        prod.ouro = (prod.ouro || 0) + 1;
      }

      // Bônus de Nível 3 de Exploração: +1 PV a cada 3 turnos (como no Android)
      if (region.explorationLevel >= 3 && gameState.turn > 0 && gameState.turn % 3 === 0) {
        bonuses.pv++;
      }
      
      // Estruturas (desativadas completamente durante Tempestade, alinhado com Android GameEngine.kt)
      if (!structuresDisabled) {
        region.structures.forEach(st => {
          const inc = STRUCTURE_INCOME[st] || {};
          Object.keys(inc).forEach(k => {
            if (k === 'pv') {
              bonuses.pv += inc[k];
            } else {
              prod[k] = (prod[k] || 0) + inc[k];
            }
          });
        });
      }

      // Somar
      Object.keys(prod).forEach(k => bonuses[k] += prod[k]);
    });

    // Calcular bônus de facção (antes dos multiplicadores globais de eventos, alinhado com Android GameEngine.kt)
    if (this.main.factionLogic) {
      const factionBonuses = this.main.factionLogic.applyFactionBonuses(player);
      
      if (factionBonuses && factionBonuses.production) {
        Object.entries(factionBonuses.production).forEach(([res, amount]) => {
          bonuses[res] = (bonuses[res] || 0) + Math.floor(amount);
        });
      }

      // Multiplicadores globais da facção (+15% Verde/Azul/Vermelha, +20% Ouro Amarela)
      if (factionBonuses && factionBonuses.multipliers) {
        Object.entries(factionBonuses.multipliers).forEach(([res, mult]) => {
          if ((bonuses[res] || 0) > 0) {
            bonuses[res] = Math.floor(bonuses[res] * (1 + mult));
          }
        });
      }
    }

    // Aplicar multiplicadores globais de eventos (sobre o total já somado, alinhado com Android GameEngine.kt)
    if (gameState.eventModifiers?.madeiraMultiplier && bonuses.madeira > 0) {
      bonuses.madeira = Math.floor(bonuses.madeira * gameState.eventModifiers.madeiraMultiplier);
    }
    if (gameState.eventModifiers?.pedraMultiplier && bonuses.pedra > 0) {
      bonuses.pedra = Math.floor(bonuses.pedra * gameState.eventModifiers.pedraMultiplier);
    }
    if (gameState.eventModifiers?.aguaMultiplier && bonuses.agua > 0) {
      bonuses.agua = Math.floor(bonuses.agua * gameState.eventModifiers.aguaMultiplier);
    }

    // Aplicar bônus de conquistas na renda
    if (hasAchievement(player.id, 'explorador')) {
      bonuses.pv = (bonuses.pv || 0) + 1;
    }
    if (hasAchievement(player.id, 'magnata')) {
      ['madeira', 'pedra', 'ouro', 'agua'].forEach(res => {
        if (bonuses[res] > 0) {
          bonuses[res] += Math.floor(bonuses[res] * 0.1);
        }
      });
    }

    // Evento: Descoberta Arqueológica (+3 PV para quem tiver mais regiões, como no Android)
    if (gameState.eventModifiers?.arqueologia) {
      const maxRegions = Math.max(...gameState.players.map(p => p.regions ? p.regions.length : 0));
      if (player.regions.length === maxRegions && maxRegions > 0) {
        bonuses.pv = (bonuses.pv || 0) + 3;
      }
    }

    // Regra de bônus de PV baseada em Recursos (como no Android GameEngine.kt)
    // O acúmulo de riqueza acelera o motor de pontuação:
    // Ouro/5, Pedra/10, Madeira/15, Água/20 geram +10% de amplificação no PV por nível de bônus
    if (bonuses.pv > 0) {
      const res = player.resources;
      const goldBonus = Math.floor((res.ouro || 0) / 5);
      const stoneBonus = Math.floor((res.pedra || 0) / 10);
      const woodBonus = Math.floor((res.madeira || 0) / 15);
      const waterBonus = Math.floor((res.agua || 0) / 20);
      const totalResBonus = goldBonus + stoneBonus + woodBonus + waterBonus;
      if (totalResBonus > 0) {
        bonuses.pv = Math.ceil(bonuses.pv * (1.0 + totalResBonus * 0.1));
      }
    }

    // Aplicar
    Object.keys(bonuses).forEach(k => {
      if(k === 'pv') {
        player.victoryPoints += bonuses[k];
      } else {
        player.resources[k] = (player.resources[k] || 0) + bonuses[k];
      }
    });

    checkAndUnlockAchievements(player.id);
    this.checkVictory();

    // Se o jogo terminou durante a renda, cancelar
    if (this.gameEnded) {
      console.log('⏹️ Jogo terminado durante renda - cancelando avanço de fase');
      return;
    }

    // Modal UI ou Auto-Skip para IA
    if (player.id === gameState.currentPlayerIndex && gameState.currentPhase === 'renda') {
      if (player.type === 'ai' || player.isAI) {
        // IA pula modal
        gameState.currentPhase = 'acoes';
        gameState.actionsLeft = GAME_CONFIG.ACTIONS_PER_TURN;

        // Notificar renda no feedback modal da IA
        const resList = [];
        if (bonuses.madeira > 0) resList.push(`+${bonuses.madeira} Madeira`);
        if (bonuses.pedra > 0) resList.push(`+${bonuses.pedra} Pedra`);
        if (bonuses.ouro > 0) resList.push(`+${bonuses.ouro} Ouro`);
        if (bonuses.agua > 0) resList.push(`+${bonuses.agua} Água`);
        if (bonuses.pv > 0) resList.push(`+${bonuses.pv} PV`);

        window.aiFeedbackModal?.addActionNotification({
          title: 'Fase de Renda',
          description: resList.length > 0 ? `Renda recebida: ${resList.join(', ')}` : 'Renda de turno coletada.',
          icon: 'moedas',
          type: 'income'
        });

        if (!this.gameEnded) {
          setTimeout(() => {
            if (this.gameEnded) return;
            if (this.main.aiCoordinator) {
              this.main.aiCoordinator.checkAndExecuteAITurn();
            }
          }, 1000);
        }
      } else {
        // PARA HUMANO: Verificação dupla com delay maior
        setTimeout(() => {
          // VERIFICAÇÃO CRÍTICA DE SEGURANÇA
          const currentPhase = gameState.currentPhase;
          const currentPlayerId = gameState.currentPlayerIndex;
          
          if (currentPhase === 'renda' && currentPlayerId === player.id) {
            console.log(`✅ Abrindo modal de renda para ${player.name}`);
            
            if(window.uiManager && window.uiManager.modals && window.uiManager.modals.showIncomeModal) {
              window.uiManager.modals.showIncomeModal(player, bonuses);
            } else {
              // Fallback
              gameState.currentPhase = 'acoes';
              if(window.uiManager) window.uiManager.updateUI();
            }
          } else {
            console.warn(`⚠️ Modal de renda cancelado: Fase=${currentPhase} (esperado: renda), JogadorID=${player.id}, JogadorAtual=${currentPlayerId}`);
          }
        }, 800); // Delay aumentado para garantir estabilidade
      }
    } else {
      console.log(`⏭️ Renda não aplicada: Player=${player.id}, CurrentPlayer=${gameState.currentPlayerIndex}, Phase=${gameState.currentPhase}`);
    }
  }

  _calculateBiomeProduction(region) {
    let prod = { madeira:0, pedra:0, ouro:0, agua:0 };
    
    if(region.biome === 'Floresta Tropical') { 
      prod.madeira=1; 
      prod.agua=1; 
    }
    else if(region.biome === 'Floresta Temperada') { 
      prod.madeira=1;
      prod.agua=1; // FIX: Floresta Temperada também produz água (consistente com BIOME_INCOME)
    }
    else if(region.biome === 'Savana') { 
      prod.ouro=1; 
    }
    else if(region.biome === 'Pântano') { 
      prod.agua=2; 
      prod.pedra=1; 
    }
    
    // FIX: Multiplicador de Exploração corrigido — Nível 3 agora dá 2.0× (era 1.5× igual ao nível 2)
    let mult = 1;
    if (region.explorationLevel === 1) mult = 1.25;
    else if (region.explorationLevel === 2) mult = 1.5;
    else if (region.explorationLevel >= 3) mult = 2.0;
    Object.keys(prod).forEach(k => prod[k] = Math.floor(prod[k] * mult));
    return prod;
  }

  _handleEvents() {
    if (this.gameEnded) return false;
    
    const isEveryRound = gameState.rules?.eventFrequency === 'every_round';
    let triggered = false;
    
    if (isEveryRound) {
      // Um evento a cada rodada: limpa o anterior e dispara novo evento para esta rodada
      if (gameState.currentEvent) {
        if (gameState.currentEvent.remove) gameState.currentEvent.remove(gameState);
        gameState.currentEvent = null;
        gameState.eventModifiers = {};
      }
      triggered = this.triggerRandomEvent(1);
    } else {
      // Reduz duração evento atual
      if (gameState.currentEvent) {
        gameState.eventTurnsLeft--;
        if (gameState.eventTurnsLeft <= 0) {
          if (gameState.currentEvent.remove) gameState.currentEvent.remove(gameState);
          gameState.currentEvent = null;
          gameState.eventModifiers = {};
          window.uiManager?.modals?.updateEventBanner?.();
        }
      }
      // Novo evento no ritmo normal (a cada 4 rodadas)
      if (!gameState.currentEvent) {
        gameState.turnsUntilNextEvent--;
        if (gameState.turnsUntilNextEvent <= 0) {
          triggered = this.triggerRandomEvent();
          gameState.turnsUntilNextEvent = 4;
        }
      }
    }

    return triggered;
  }

  triggerRandomEvent(customDuration = null) {
    if (this.gameEnded) return false;
    
    if (!GAME_EVENTS || !GAME_EVENTS.length) return false;
    const ev = GAME_EVENTS[Math.floor(Math.random() * GAME_EVENTS.length)];
    const duration = customDuration !== null ? customDuration : (ev.duration || 2);
    
    gameState.currentEvent = ev;
    gameState.eventTurnsLeft = duration;
    gameState.eventModifiers = {};
    if (ev.apply) ev.apply(gameState);
    
    addActivityLog({ 
      type: 'event', 
      playerName: 'GAIA', 
      action: 'evento', 
      details: `${ev.name} (${ev.effect})`, 
      turn: gameState.turn 
    });

    if (window.uiManager?.modals) {
      window.uiManager.modals.updateEventBanner?.();
      window.uiManager.modals.openEventModal?.(ev);
    } else {
      this.main.showFeedback(`Evento: ${ev.name} — ${ev.effect}`, 'info');
    }

    return true;
  }

  checkVictory() {
    if (this.gameEnded) return;
    
    const rules = gameState.rules || {
      victoryCondition: 'pv',
      targetVictoryPoints: GAME_CONFIG.VICTORY_POINTS || 25,
      eventFrequency: 'normal'
    };
    const condition = rules.victoryCondition || 'pv';
    const targetPV = Number(rules.targetVictoryPoints) || 25;

    // 1. Condição: Pontos de Vitória (se 'pv' ou 'all')
    if (condition === 'pv' || condition === 'all') {
      const winner = gameState.players.find(p => !p.eliminated && p.victoryPoints >= targetPV);
      if (winner) {
        console.log(`🎉 Vitória por Pontos de Vitória: ${winner.name} com ${winner.victoryPoints} PV (Meta: ${targetPV})`);
        this._declareVictory(winner, `${winner.name} alcançou a meta de ${winner.victoryPoints} PV!`);
        this._stopGameAfterVictory();
        return;
      }
    }

    // 2. Condição: Dominação Total do Mapa (se 'domination' ou 'all')
    if (condition === 'domination' || condition === 'all') {
      const totalRegions = gameState.regions?.length || 0;
      const isAllDominated = totalRegions > 0 && gameState.regions.every(r => r.controller !== null);
      
      if (isAllDominated) {
        const ranked = [...gameState.players.filter(p => !p.eliminated)].sort((a, b) => {
          const regA = a.regions ? a.regions.length : 0;
          const regB = b.regions ? b.regions.length : 0;
          if (regB !== regA) return regB - regA;
          return b.victoryPoints - a.victoryPoints;
        });

        const winner = ranked[0];
        if (winner) {
          console.log(`🎉 Vitória por Dominação Total: ${winner.name} domina com ${winner.regions.length} regiões`);
          this._declareVictory(winner, `Todas as 25 regiões de Gaia foram dominadas! ${winner.name} conquistou o maior domínio com ${winner.regions.length} territórios!`);
          this._stopGameAfterVictory();
          return;
        }
      }
    }

    // 3. Condição: Eliminação (Sobrevivência)
    if (condition === 'elimination' || condition === 'all') {
      const activePlayers = getActivePlayers();
      
      if (activePlayers.length === 1 && gameState.players.length > 1) {
        const eliminationWinner = activePlayers[0];
        console.log(`🎉 Vitória por eliminação: ${eliminationWinner.name} é o único jogador ativo`);
        this._declareVictory(eliminationWinner, `${eliminationWinner.name} sobreviveu e eliminou todas as facções adversárias!`);
        this._stopGameAfterVictory();
        return;
      }
      
      if (activePlayers.length === 0) {
        console.log('💀 Todos os jogadores foram eliminados!');
        this.gameEnded = true;
        gameState.gameEnded = true;
        gameState.gameStarted = false;
        if (gameState.saveId) {
          deleteSavedGameById(gameState.saveId);
        }
        
        if (window.uiManager?.modals?.showNoWinnerModal) {
          window.uiManager.modals.showNoWinnerModal();
        } else {
          this.main.showFeedback('Todos os jogadores foram eliminados! Jogo terminou sem vencedor.', 'warning');
        }
        
        this._disableGameActions();
        return;
      }
    }
  }

  _getNextActivePlayer(startIndex) {
    const players = gameState.players;
    let nextIndex = (startIndex + 1) % players.length;
    let attempts = 0;
    
    // Procurar próximo jogador não eliminado
    while (attempts < players.length) {
      if (!players[nextIndex].eliminated) {
        return nextIndex;
      }
      nextIndex = (nextIndex + 1) % players.length;
      attempts++;
    }
    
    // Se todos eliminados, retornar -1
    return -1;
  }
  
  _declareVictory(winner, customReason = null) {
    this.gameEnded = true;
    gameState.gameEnded = true;
    gameState.gameStarted = false;
    
    // Parar coordenação de IA imediatamente
    if (this.main?.aiCoordinator) {
      this.main.aiCoordinator.stop();
    }
    
    // Fechar imediatamente modal de feedback da IA e quaisquer outros modais abertos
    if (window.aiFeedbackModal) {
      window.aiFeedbackModal.forceClose();
    }
    if (window.uiManager?.modals?.closeAllModals) {
      window.uiManager.modals.closeAllModals('victoryModal');
    }

    const victoryMessage = customReason || `${winner.name} venceu o jogo com ${winner.victoryPoints} PV!`;
    this.main.showFeedback(victoryMessage, 'success');
    
    addActivityLog({ 
      type: 'victory', 
      playerName: winner.name, 
      action: '🏆 VENCEU O JOGO 🏆', 
      details: victoryMessage, 
      turn: gameState.turn 
    });
    
    if (achievementsState && achievementsState.wins !== undefined) {
      achievementsState.wins++;
    }
    checkAndUnlockAchievements(winner.id, { isVictory: true });
    
    setTimeout(() => {
      // Garantir novamente que o modal da IA e modais concorrentes estejam fechados antes de abrir o de vitória
      if (window.aiFeedbackModal) {
        window.aiFeedbackModal.forceClose();
      }
      if (window.uiManager?.modals?.closeAllModals) {
        window.uiManager.modals.closeAllModals('victoryModal');
      }
      if (window.uiManager && window.uiManager.modals && window.uiManager.modals.openVictoryModal) {
        window.uiManager.modals.openVictoryModal(winner, victoryMessage);
      } else {
        this.main.showFeedback(victoryMessage, 'success');
      }
    }, 1000);
    
    this._disableGameActions();
    this._stopGameAfterVictory();
    if (gameState.saveId) {
      deleteSavedGameById(gameState.saveId);
    }
  }

  _stopGameAfterVictory() {
    gameState.gameStarted = false;
    this.gameEnded = true;
    
    if (this.main?.aiCoordinator) {
      this.main.aiCoordinator.stop();
    }
    if (window.aiFeedbackModal) {
      window.aiFeedbackModal.forceClose();
    }

    if (window.uiManager) {
      window.uiManager.updateUI();
      if (window.uiManager.gameManager) {
        window.uiManager.gameManager.updateFooter();
      }
    }
  }
  
  _disableGameActions() {
    if (window.uiManager) {
      const actionButtons = [
        'actionExplore', 'actionCollect', 'actionBuild', 
        'actionNegotiate', 'endTurnBtn'
      ];
      
      actionButtons.forEach(btnId => {
        const btn = document.getElementById(btnId);
        if (btn) {
          btn.disabled = true;
          btn.classList.add('opacity-50', 'cursor-not-allowed');
        }
      });
      
      const phaseIndicator = document.getElementById('phaseIndicator');
      if (phaseIndicator) {
        phaseIndicator.textContent = '🎉 JOGO TERMINADO! 🎉';
        phaseIndicator.classList.add('text-yellow-400', 'font-bold');
      }
      
      window.uiManager.updateUI();
    }
  }
}