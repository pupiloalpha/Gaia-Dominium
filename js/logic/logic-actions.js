// logic-actions.js - Gerenciador de Ações Físicas (REFATORADO)
import { 
  gameState, achievementsState, addActivityLog, 
  getCurrentPlayer, clearRegionSelection,
  recordPlayerAchievementProgress, checkAndUnlockAchievements, hasAchievement
} from '../state/game-state.js';
import { GAME_CONFIG, RESOURCE_ICONS, STRUCTURE_COSTS, STRUCTURE_EFFECTS, STRUCTURE_INCOME } from '../state/game-config.js';

export class ActionLogic {
  constructor(gameLogic) {
    this.main = gameLogic;
  }

  // Validação centralizada de fase
  validateAction(actionType) {
    // Usar validação centralizada do GameLogic
    const validation = this.main.getActionValidation(actionType);
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return false;
    }
    return true;
  }

  consumeAction() {
    gameState.actionsLeft--;
    if (window.uiManager && window.uiManager.gameManager) {
      setTimeout(() => window.uiManager.gameManager.updateFooter(), 10);
    }
    
    return true;
  }

  // Método handleExplore refatorado para usar validação centralizada
  async handleExplore() {
    if (this.main.preventActionIfModalOpen()) return;
    
    // Usar validação centralizada
    const validation = this.main.getActionValidation('explore');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    // Executar baseado no tipo de ação validado
    switch(validation.type) {
      case 'resurrect':
        await this._handleResurrection(region, player);
        break;
      case 'dominate':
        await this._assumeControl(region, player);
        break;
      case 'explore':
        await this._exploreRegion(region, player);
        break;
      case 'dispute':
        // Abrir modal de disputa com dados pré-calculados
        if (this.main.disputeUI) {
          this.main.disputeUI.openDisputeModal(region.id, validation.data);
        } else if (window.uiManager?.disputeUI) {
          window.uiManager.disputeUI.openDisputeModal(region.id, validation.data);
        }
        break;
      default:
        this.main.showFeedback('Tipo de ação não reconhecido', 'error');
    }
  }
  
  // Novo método para dominar região
  async handleDominate() {
    if (this.main.preventActionIfModalOpen()) return;
    
    // Usar validação centralizada
    const validation = this.main.getActionValidation('dominate');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    await this._assumeControl(region, player);
  }

  async _assumeControl(region, player) {
    // Verificar se jogador está eliminado
    const isEliminated = player.eliminated || window.gameState?.isPlayerEliminated?.(player.id);
    
    if (isEliminated) {
      // Jogador eliminado tentando ressuscitar
      return await this._handleResurrection(region, player);
    }
    
    // Código para jogadores não eliminados (Sem custo de PV para expandir, alinhado com a mecânica moderna)
    const canPay = Object.entries(region.resources).every(([k, v]) => (player.resources[k] || 0) >= v);
    if (!canPay) {
      this.main.showFeedback(`Recursos insuficientes.`, 'error');
      return;
    }
    
    const confirm = await this.main.showConfirm('Assumir Domínio', `Gastar recursos da região para dominar ${region.name}?`);
    if (!confirm || !this.consumeAction()) return;
    
    Object.entries(region.resources).forEach(([k, v]) => {
      player.resources[k] = Math.max(0, (player.resources[k] || 0) - v);
    });
    
    region.controller = player.id;
    if (region.explorationLevel === 0) {
      region.explorationLevel = 1;
    }
    player.regions.push(region.id);
    
    this.main.showFeedback(`${region.name} dominada!`, 'success');
    addActivityLog({ 
      type: 'explore', 
      playerName: player.name, 
      action: 'assumiu domínio de', 
      details: region.name, 
      turn: gameState.turn 
    });
    
    this._finalizeAction();
  }

  async _handleResurrection(region, player) {
    const resurrectionCostPV = window.gameState?.ELIMINATION_CONFIG?.RESURRECTION_COST_PV || 2;
    
    // Verificar requisitos para ressuscitação
    if (player.victoryPoints < resurrectionCostPV) {
      this.main.showFeedback(
        `Precisa de ${resurrectionCostPV} PV para ressuscitar dominando uma região.`,
        'error'
      );
      return;
    }
    
    const canPay = Object.entries(region.resources).every(([k, v]) => (player.resources[k] || 0) >= v);
    if (!canPay) {
      this.main.showFeedback('Recursos insuficientes para ressuscitar.', 'error');
      return;
    }
    
    const confirm = await this.main.showConfirm(
      '💀 Ressuscitar', 
      `Gastar ${resurrectionCostPV} PV e recursos para dominar ${region.name} e voltar ao jogo?`
    );
    
    if (!confirm || !this.consumeAction()) return;
    
    // Tentar ressuscitar usando a função do game-state
    const resurrected = window.gameState?.resurrectPlayer?.(player.id, region.id);
    
    if (resurrected) {
      // Pagar custos (a função resurrectPlayer já faz isso, mas mantemos por segurança)
      player.victoryPoints -= resurrectionCostPV;
      Object.entries(region.resources).forEach(([k, v]) => {
        player.resources[k] = Math.max(0, (player.resources[k] || 0) - v);
      });
      
      this.main.showFeedback(`${player.name} ressuscitou dominando ${region.name}!`, 'success');
      addActivityLog({ 
        type: 'resurrection', 
        playerName: player.name, 
        action: 'ressuscitou dominando', 
        details: region.name, 
        turn: gameState.turn 
      });
      
      // Atualizar UI
      this._finalizeAction();
    } else {
      this.main.showFeedback('Não foi possível ressuscitar. Verifique os requisitos.', 'error');
    }
  }

  async _exploreRegion(region, player) {
    // 1. Obter custo base e aplicar descontos de facção (ex: Druidas)
    let cost = { ...GAME_CONFIG.ACTION_DETAILS.explorar.cost };
    
    // Evento: Era da Exploração — custo de explorar reduzido
    if (gameState.eventModifiers?.explorarDesconto) {
      cost.madeira = Math.max(0, (cost.madeira || 0) - gameState.eventModifiers.explorarDesconto);
    }
    
    if (this.main.factionLogic) {
      cost = this.main.factionLogic.modifyExploreCost(player, cost);
    }
    
    // 2. Verificar se pode pagar o custo DESCONTADO
    const canPay = Object.entries(cost).every(([k, v]) => (player.resources[k] || 0) >= v);

    if (!canPay) {
      this.main.showFeedback('Recursos insuficientes.', 'error');
      return;
    }
    
    if (!this.consumeAction()) return;
    
    // 3. Pagar o custo descontado
    Object.entries(cost).forEach(([k, v]) => player.resources[k] -= v);
    
    region.explorationLevel = Math.min(3, region.explorationLevel + 1);
    // Ajuste: Explorar é investimento de recursos, sem bônus de PV imediato (como no Android)
    recordPlayerAchievementProgress(player.id, 'explore');
    checkAndUnlockAchievements(player.id);
    
    // 4. Lógica de Bônus de Facção (Ex: Chance extra de ouro ou madeira em floresta)
    let bonusMsg = '';
    if (this.main.factionLogic) {
      const factionBonus = this.main.factionLogic.applyExploreBonus(player, region);
      if (factionBonus) {
        Object.entries(factionBonus).forEach(([k, v]) => {
          player.resources[k] = (player.resources[k] || 0) + v;
          bonusMsg += ` (+${v} ${k} Facção)`;
        });
      }
    }

    const rareFind = Math.random() < 0.10;
    if (rareFind) { 
      player.resources.ouro += 1; 
      this.main.showFeedback(`Descoberta Rara! +1 Ouro${bonusMsg}`, 'success'); 
    } else { 
      this.main.showFeedback(`${region.name} explorada. Nível: ${region.explorationLevel}⭐${bonusMsg}`, 'success'); 
    }
    
    addActivityLog({ 
      type: 'explore', 
      playerName: player.name, 
      action: rareFind ? 'explorou (Raro!)' : 'explorou', 
      details: `${region.name}${bonusMsg}`, 
      turn: gameState.turn 
    });
    
    this._finalizeAction();
  }

  // Método handleCollect refatorado - CORREÇÃO APLICADA
  handleCollect() {
    if (this.main.preventActionIfModalOpen()) return;
    
    // Usar validação centralizada com nome correto
    const validation = this.main.getActionValidation('collect');
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }

    if (gameState.selectedRegionId === null) { 
      this.main.showFeedback('Selecione uma região.', 'error'); 
      return; 
    }

    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();

    if (region.controller !== player.id) { 
      this.main.showFeedback('Você não controla essa região.', 'error'); 
      return; 
    }
    if (region.explorationLevel === 0) { 
      this.main.showFeedback('Necessário explorar antes.', 'warning'); 
      return; 
    }
    
    if (!this.consumeAction()) return;

    // CORREÇÃO CRÍTICA: Usar 'coletar' em vez de 'recolher'
    const cost = GAME_CONFIG.ACTION_DETAILS.coletar.cost;
    Object.entries(cost).forEach(([k, v]) => player.resources[k] -= v);

    // Lógica Base de Coleta
    let harvestPercent = region.explorationLevel === 3 ? 0.75 : 0.5;
    
    // Bônus Padrão (Eventos e Nível)
    if (region.explorationLevel >= 1) {
      const types = Object.keys(region.resources).filter(k => region.resources[k] > 0);
      if (types.length) player.resources[types[Math.floor(Math.random() * types.length)]] += 1;
    }

    // Coleta dos recursos da região
    Object.keys(region.resources).forEach(k => {
      const amount = Math.max(0, Math.floor(region.resources[k] * harvestPercent));
      player.resources[k] += amount;
      region.resources[k] = Math.max(0, region.resources[k] - amount);
    });

    // Evento: Inverno Rigoroso — +1 Madeira ao Coletar
    if (gameState.eventModifiers?.coletaBonus) {
      Object.entries(gameState.eventModifiers.coletaBonus).forEach(([res, val]) => {
        player.resources[res] = (player.resources[res] || 0) + val;
      });
    }
    
    // Evento: Festival da Colheita — +2 recursos aleatórios bônus
    if (gameState.eventModifiers?.festivalBonus) {
      const resKeys = Object.keys(region.resources).filter(k => region.resources[k] > 0);
      if (resKeys.length > 0) {
        for (let i = 0; i < 2; i++) {
          const r = resKeys[Math.floor(Math.random() * resKeys.length)];
          player.resources[r] = (player.resources[r] || 0) + 1;
        }
      }
    }
    
    // Conquista Colecionador: +1 recurso extra ao coletar
    if (hasAchievement(player.id, 'colecionador')) {
      const resKeys = Object.keys(region.resources).filter(k => region.resources[k] > 0);
      if (resKeys.length > 0) {
        const r = resKeys[Math.floor(Math.random() * resKeys.length)];
        player.resources[r] = (player.resources[r] || 0) + 1;
      }
    }

    // 1. Aplicar Bônus de Facção (Ex: Navegadores em Pântano)
    let factionMsg = '';
    if (this.main.factionLogic) {
      const factionLoot = this.main.factionLogic.applyCollectBonus(player, region);
      if (factionLoot) {
        Object.entries(factionLoot).forEach(([k, v]) => {
          player.resources[k] = (player.resources[k] || 0) + v;
          factionMsg += ` +${v} ${k} (Facção)`;
        });
      }
    }

    // Ajuste: Recolher/coletar recursos não gera PV imediato (como no Android)
    recordPlayerAchievementProgress(player.id, 'collect', { regionId: region.id });
    checkAndUnlockAchievements(player.id);
    this.main.showFeedback(`Recursos coletados com sucesso!${factionMsg}`, 'success');
    addActivityLog({ 
      type: 'collect', 
      playerName: player.name, 
      action: 'coletou recursos', 
      details: `${region.name}${factionMsg}`, 
      turn: gameState.turn 
    });
    
    this._finalizeAction();
  }

  // Método handleBuild refatorado
  handleBuild(structureType = 'Abrigo') {
    // Usar validação centralizada com contexto
    const validation = this.main.getActionValidation('build', null, { structureType });
    if (!validation.valid) {
      this.main.showFeedback(validation.reason, 'error');
      return;
    }
    
    if (gameState.selectedRegionId === null) { 
      this.main.showFeedback('Selecione uma região.', 'error'); 
      return; 
    }
    
    const region = gameState.regions[gameState.selectedRegionId];
    const player = getCurrentPlayer();
    
    if (region.controller !== player.id) { 
      this.main.showFeedback('Região não controlada.', 'error'); 
      return; 
    }
    if (region.structures.includes(structureType)) { 
      this.main.showFeedback('Estrutura já existe.', 'error'); 
      return; 
    }
    
    // 1. Calcular Custo com Desconto de Facção (Ex: Construtores da Montanha, Mercado Amarela)
    let cost = { ...STRUCTURE_COSTS[structureType] }; // Cópia segura
    if (this.main.factionLogic) {
      cost = this.main.factionLogic.modifyBuildCost(player, cost, structureType);
    }
    
    // Conquista Construtor: -1 em todos os custos de construção
    if (hasAchievement(player.id, 'construtor')) {
      Object.keys(cost).forEach(k => { cost[k] = Math.max(0, cost[k] - 1); });
    }
    
    // 2. Verificar pagamento com custo descontado
    const canPay = Object.entries(cost).every(([k, v]) => (player.resources[k] || 0) >= v);
    
    if (!canPay) { 
      this.main.showFeedback('Recursos insuficientes.', 'error'); 
      return; 
    }
    if (!this.consumeAction()) return;
    
    // 3. Pagar
    Object.entries(cost).forEach(([k, v]) => player.resources[k] -= v);
    region.structures.push(structureType);
    
    // 4. Calcular PV (Base + Eventos + Facção)
    let pvBonus = 0;
    if (this.main.factionLogic) {
      pvBonus = this.main.factionLogic.applyBuildBonus(player, structureType).pv || 0;
    }

    // Ajuste: Estruturas padrão não geram PV imediato (renda contínua). Eventos ou facções especiais podem conceder bônus.
    const pvGain = (STRUCTURE_EFFECTS[structureType]?.pv || 0) + 
                   (gameState.eventModifiers?.construirBonus || 0) + 
                   pvBonus;

    if (pvGain > 0) {
      player.victoryPoints += pvGain;
    }
    recordPlayerAchievementProgress(player.id, 'build');
    checkAndUnlockAchievements(player.id);
    
    const feedbackMsg = pvGain > 0 
      ? `Construído ${structureType}. +${pvGain} PV.` 
      : `Construído ${structureType}. Estrutura ativa para fase de renda.`;
    this.main.showFeedback(feedbackMsg, 'success');
    addActivityLog({ 
      type: 'build', 
      playerName: player.name, 
      action: `construiu ${structureType}`, 
      details: region.name, 
      turn: gameState.turn 
    });
    
    this._finalizeAction();
  }

  _finalizeAction(regionId = null) {
    const targetRegionId = regionId ?? gameState.selectedRegionId;
    const currentPlayer = getCurrentPlayer();
    const isAI = !!(currentPlayer && (currentPlayer.type === 'ai' || currentPlayer.isAI));

    clearRegionSelection();
    this.main.turnLogic.checkVictory();
    if (window.uiManager) {
      if (isAI) {
        window.uiManager.updateUI({ skipBoard: true, regionId: targetRegionId });
      } else {
        window.uiManager.updateUI();
      }
      if (window.uiManager.gameManager) {
        setTimeout(() => window.uiManager.gameManager.updateFooter(), 100);
      }    
    }
  }
}