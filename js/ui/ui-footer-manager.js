// ui-footer-manager.js - Gerenciamento do Footer (CORRIGIDO)
import { gameState, getCurrentPlayer, getPendingNegotiationsForPlayer } from '../state/game-state.js';
import { RESOURCE_ICONS, UI_CONSTANTS } from '../state/game-config.js';
import { getIcon } from './icons.js';

const { ACTION_COSTS, PHASE_NAMES } = UI_CONSTANTS;

// Classes utilitárias usadas para indicar botão desabilitado.
// Centralizadas aqui para garantir que TODOS os métodos de update
// removam exatamente as mesmas classes que _disableAllActionsForAI adiciona.
const DISABLED_CLASSES = ['opacity-40', 'opacity-50', 'cursor-not-allowed'];

export class FooterManager {
    constructor(uiGameManager) {
        this.uiGameManager = uiGameManager;
        this.cacheFooterElements();
    }

    cacheFooterElements() {
        this.actionExploreBtn = document.getElementById('actionExplore');
        this.actionCollectBtn = document.getElementById('actionCollect');
        this.actionBuildBtn = document.getElementById('actionBuild');
        this.actionNegotiateBtn = document.getElementById('actionNegotiate');
        this.endTurnBtn = document.getElementById('endTurnBtn');
        this.actionsLeftEl = document.getElementById('actionsLeft');
        this.phaseIndicator = document.getElementById('phaseIndicator');
    }

    _setButtonContent(btn, icon, text) {
        if (!btn) return;
        const iconEl = btn.querySelector('.action-icon');
        const labelEl = btn.querySelector('.action-label');
        if (iconEl && labelEl) {
            iconEl.innerHTML = icon;
            labelEl.textContent = text;
        } else {
            btn.innerHTML = `<span class="action-icon">${icon}</span><span class="action-label">${text}</span>`;
        }
    }

    /**
     * Remove as classes de "desabilitado" de um botão e devolve o estado visual limpo.
     */
    _clearDisabledClasses(btn) {
        if (!btn) return;
        DISABLED_CLASSES.forEach(cls => btn.classList.remove(cls));
    }

    updateFooter() {
        if (this._isGameEnded()) {
            this._disableAllActions();
            return;
        }

        const player = getCurrentPlayer();
        const isEliminated = player?.eliminated;
        
        if (isEliminated) {
            this._handleEliminatedPlayerFooter(player);
            return;
        }

        // CORREÇÃO CRÍTICA:
        // O bloqueio depende SOMENTE do jogador atual ser IA.
        // isBlocked() do modal agora retorna false se o overlay estiver oculto,
        // mas ainda assim só bloqueamos se o jogador atual for IA — não deixamos
        // um estado residual do modal impedir o turno do humano.
        const isAIPlayer = player && (player.type === 'ai' || player.isAI);
        if (isAIPlayer) {
            this._disableAllActionsForAI(player);
            return;
        }
        
        if (!gameState.gameStarted) {
            this._handleGameNotStarted();
            return;
        }
        
        this._updatePhaseIndicator();
        this._updateActionButtons(player);
        this._updateActionsCounter();
        this._updateEndTurnButton(player);
    }

    _disableAllActionsForAI(player) {
        const buttons = [
            this.actionExploreBtn,
            this.actionCollectBtn,
            this.actionBuildBtn,
            this.actionNegotiateBtn,
            this.endTurnBtn
        ];
        buttons.forEach(btn => {
            if (!btn) return;
            btn.disabled = true;
            // Remove qualquer cor de ação que tenha sobrado do turno anterior
            btn.classList.remove(
                'bg-green-600', 'bg-blue-600', 'bg-yellow-600', 'bg-red-600',
                'bg-orange-600', 'bg-purple-600', 'bg-gray-600',
                'hover:bg-green-700', 'hover:bg-blue-700', 'hover:bg-yellow-700',
                'hover:bg-orange-700', 'hover:bg-red-700'
            );
            // PADRONIZADO: usa opacity-50 (não opacity-40) para casar com os
            // métodos de update que removem opacity-50.
            btn.classList.add('opacity-50', 'cursor-not-allowed');
            btn.title = `Turno da IA (${player?.name || 'IA'}). Interações desabilitadas.`;
        });
        
        if (this.phaseIndicator) {
            this.phaseIndicator.textContent = `Turno da IA: ${player?.name || 'IA'}`;
            this.phaseIndicator.classList.add('text-purple-300');
        }

        if (this.actionsLeftEl) {
            this.actionsLeftEl.textContent = `Ações: ${gameState.actionsLeft ?? 2}`;
        }
    }

    _isGameEnded() {
        return this.uiGameManager.gameEnded || 
            (window.gameLogic && window.gameLogic.turnLogic && window.gameLogic.turnLogic.gameEnded);
    }

    _disableAllActions() {
        [this.actionExploreBtn, this.actionCollectBtn, this.actionBuildBtn, this.actionNegotiateBtn, this.endTurnBtn]
            .forEach(b => {
                if (b) {
                    b.disabled = true;
                    b.classList.add('opacity-30', 'cursor-not-allowed');
                }
            });
        
        if (this.phaseIndicator) {
            this.phaseIndicator.textContent = 'JOGO TERMINADO';
            this.phaseIndicator.classList.add('text-yellow-400', 'font-bold');
        }
    }

    _handleEliminatedPlayerFooter(player) {
        [this.actionExploreBtn, this.actionCollectBtn, this.actionBuildBtn, this.actionNegotiateBtn, this.endTurnBtn]
            .forEach(btn => {
                if (btn) {
                    if (btn === this.actionExploreBtn) {
                        this._configureResurrectionButton(btn, player);
                    } else {
                        btn.disabled = true;
                        btn.classList.add('opacity-30', 'cursor-not-allowed');
                        btn.title = 'Jogador eliminado não pode realizar esta ação';
                    }
                }
            });
        
        if (this.endTurnBtn) {
            this.endTurnBtn.disabled = false;
            this._setButtonContent(this.endTurnBtn, getIcon('endTurn', { size: 18 }), 'Passar Turno');
            this.endTurnBtn.title = 'Jogador eliminado pode passar o turno';
        }
    }

    _configureResurrectionButton(btn, player) {
        this._setButtonContent(btn, getIcon('ressuscitar', { size: 18 }), 'Ressuscitar');
        this._clearDisabledClasses(btn);
        if (gameState.selectedRegionId !== null) {
            const region = gameState.regions[gameState.selectedRegionId];
            if (region && region.controller === null) {
                btn.disabled = false;
                btn.classList.remove('opacity-30', 'cursor-not-allowed');
                btn.classList.add('bg-purple-600');
                btn.title = 'Dominar região neutra para ressuscitar (custo: 2 PV + recursos do bioma)';
            } else {
                btn.disabled = true;
                btn.classList.add('opacity-30', 'cursor-not-allowed');
                btn.title = 'Selecione uma região neutra para ressuscitar';
            }
        } else {
            btn.disabled = true;
            btn.classList.add('opacity-30', 'cursor-not-allowed');
            btn.title = 'Selecione uma região neutra para ressuscitar';
        }
    }

    _handleGameNotStarted() {
        [this.actionExploreBtn, this.actionCollectBtn, this.actionBuildBtn, this.actionNegotiateBtn]
            .forEach(b => {
                if (b) {
                    b.disabled = true;
                    this._clearDisabledClasses(b);
                    b.classList.add('opacity-50', 'cursor-not-allowed');
                }
            });
        
        if (this.endTurnBtn) {
            this.endTurnBtn.disabled = true;
            this._setButtonContent(this.endTurnBtn, getIcon('waiting', { size: 18 }), 'Não iniciado');
            this._clearDisabledClasses(this.endTurnBtn);
            this.endTurnBtn.classList.add('opacity-50', 'cursor-not-allowed');
        }
    }

    _updatePhaseIndicator() {
        if (this.phaseIndicator) {
            const phaseName = PHASE_NAMES[gameState.currentPhase] || 'Renda';
            this.phaseIndicator.innerHTML = `Fase: ${phaseName}`;
            this.phaseIndicator.classList.remove('text-purple-300');
        }
    }

    _updateActionButtons(player) {
        const regionId = gameState.selectedRegionId;
        const currentPhase = gameState.currentPhase || 'renda';
        const isActionPhase = currentPhase === 'acoes';
        const isNegotiationPhase = currentPhase === 'negociacao';
        const baseEnabled = gameState.actionsLeft > 0;
        
        if (regionId === null || regionId === undefined) {
            this._resetExploreButtonAppearance();
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._setButtonContent(this.actionCollectBtn, getIcon('coletar', { size: 18 }), 'Coletar');
            this._setButtonContent(this.actionBuildBtn, getIcon('construir', { size: 18 }), 'Construir');
            [this.actionExploreBtn, this.actionCollectBtn, this.actionBuildBtn]
                .forEach(btn => { 
                    if (btn) {
                        btn.disabled = true;
                        this._clearDisabledClasses(btn);
                        btn.classList.add('opacity-50', 'cursor-not-allowed');
                    }
                });
        } else {
            const region = gameState.regions[regionId];
            if (!region) return;
            
            this._updateExploreButton(region, player, isActionPhase, baseEnabled);
            this._updateCollectButton(region, player, isActionPhase, baseEnabled);
            this._updateBuildButton(region, player, isActionPhase, baseEnabled);
        }
        
        this._updateNegotiateButton(player, isNegotiationPhase, baseEnabled);
    }

    _updateExploreButton(region, player, isActionPhase, baseEnabled) {
        if (!this.actionExploreBtn) return;
        
        this._resetExploreButtonAppearance();
        
        if (!region) {
            this.actionExploreBtn.disabled = true;
            this.actionExploreBtn.title = 'Selecione uma região primeiro';
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._clearDisabledClasses(this.actionExploreBtn);
            this.actionExploreBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        const validation = window.gameLogic?.getActionValidation?.('explore');
        
        if (!isActionPhase) {
            this.actionExploreBtn.disabled = true;
            this.actionExploreBtn.title = 'Ação permitida apenas na fase de Ações.';
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._clearDisabledClasses(this.actionExploreBtn);
            this.actionExploreBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        if (!validation) {
            this.actionExploreBtn.disabled = true;
            this.actionExploreBtn.title = 'Validação não disponível';
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._clearDisabledClasses(this.actionExploreBtn);
            this.actionExploreBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        if (gameState.actionsLeft <= 0) {
            this.actionExploreBtn.disabled = true;
            this.actionExploreBtn.title = 'Sem ações disponíveis';
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._clearDisabledClasses(this.actionExploreBtn);
            this.actionExploreBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        this.actionExploreBtn.disabled = !validation.valid;
        
        if (!validation.valid) {
            this.actionExploreBtn.title = validation.reason || 'Ação não disponível';
            this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
            this._clearDisabledClasses(this.actionExploreBtn);
            this.actionExploreBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        switch(validation.type) {
            case 'resurrect':
                this._setButtonContent(this.actionExploreBtn, getIcon('ressuscitar', { size: 18 }), 'Ressuscitar');
                this.actionExploreBtn.classList.add('bg-purple-600');
                this.actionExploreBtn.title = 'Dominar região neutra para ressuscitar (custo: 2 PV + recursos do bioma)';
                break;
            case 'dominate':
                this._setButtonContent(this.actionExploreBtn, getIcon('dominar', { size: 18 }), 'Dominar');
                this.actionExploreBtn.classList.add('bg-yellow-600');
                this.actionExploreBtn.title = 'Dominar região neutra (sem custo de PV — apenas recursos da região)';
                break;
            case 'explore':
                this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
                this.actionExploreBtn.classList.add('bg-green-600');
                this.actionExploreBtn.title = 'Explorar região própria (eleva o nível até 3⭐)';
                break;
            case 'dispute':
                const enemyPlayer = gameState.players[region.controller];
                const disputeData = validation.data;
                let costInfo = `Custo: ${disputeData.finalCost.pv} PV, `;
                Object.entries(disputeData.finalCost).forEach(([res, amt]) => {
                    if (res !== 'pv' && amt > 0) {
                        costInfo += `${amt}${RESOURCE_ICONS[res]} ${res}, `;
                    }
                });
                costInfo = costInfo.slice(0, -2);
                
                this._setButtonContent(this.actionExploreBtn, getIcon('disputar', { size: 18 }), 'Disputar');
                this.actionExploreBtn.classList.add('bg-red-600');
                this.actionExploreBtn.title = `Disputar ${region.name} de ${enemyPlayer.name}\n${costInfo}\nConquista garantida ao pagar o custo`;
                break;
            default:
                this._setButtonContent(this.actionExploreBtn, getIcon('explorar', { size: 18 }), 'Explorar');
                this.actionExploreBtn.classList.add('bg-gray-600');
                this.actionExploreBtn.title = 'Ação não disponível';
        }
        
        if (!this.actionExploreBtn.disabled) {
            this._clearDisabledClasses(this.actionExploreBtn);
        }
    }

    _resetExploreButtonAppearance() {
        if (!this.actionExploreBtn) return;
        const colorClasses = [
            'bg-green-600', 'bg-yellow-600', 'bg-red-600', 'bg-purple-600', 'bg-gray-600',
            'hover:bg-green-700', 'hover:bg-yellow-700', 'hover:bg-red-700'
        ];
        colorClasses.forEach(cls => this.actionExploreBtn.classList.remove(cls));
        // Garante que qualquer resíduo de desabilitação seja removido
        this._clearDisabledClasses(this.actionExploreBtn);
    }

    _updateCollectButton(region, player, isActionPhase, baseEnabled) {
        if (!this.actionCollectBtn) return;
        this._setButtonContent(this.actionCollectBtn, getIcon('coletar', { size: 18 }), 'Coletar');
        
        const validation = window.gameLogic?.getActionValidation?.('collect');
        const isOwnRegion = region.controller === player.id;
        const hasExploration = region.explorationLevel > 0;
        
        if (!isActionPhase) {
            this.actionCollectBtn.disabled = true;
            this.actionCollectBtn.title = 'Ação permitida apenas na fase de Ações.';
            this._clearDisabledClasses(this.actionCollectBtn);
            this.actionCollectBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        if (validation && validation.valid) {
            this.actionCollectBtn.disabled = false;
            this.actionCollectBtn.title = `Coletar recursos (Grátis — isento de inflação)\nNível de exploração: ${region.explorationLevel}`;
            this.actionCollectBtn.classList.remove('bg-gray-600');
            this._clearDisabledClasses(this.actionCollectBtn);
            this.actionCollectBtn.classList.add('bg-blue-600', 'hover:bg-blue-700');
        } else {
            this.actionCollectBtn.disabled = true;
            
            if (!isOwnRegion) {
                this.actionCollectBtn.title = 'Você não controla esta região';
            } else if (!hasExploration) {
                this.actionCollectBtn.title = 'Explore a região primeiro (nível > 0)';
            } else if (validation && validation.reason) {
                this.actionCollectBtn.title = validation.reason;
            } else {
                this.actionCollectBtn.title = 'Não é possível coletar nesta região';
            }
            
            this.actionCollectBtn.classList.remove('bg-blue-600', 'hover:bg-blue-700');
            this._clearDisabledClasses(this.actionCollectBtn);
            this.actionCollectBtn.classList.add('bg-gray-600', 'opacity-50', 'cursor-not-allowed');
        }
    }

    _updateBuildButton(region, player, isActionPhase, baseEnabled) {
        if (!this.actionBuildBtn) return;
        this._setButtonContent(this.actionBuildBtn, getIcon('construir', { size: 18 }), 'Construir');
        
        const validation = window.gameLogic?.getActionValidation?.('build');
        const isOwnRegion = region.controller === player.id;
        
        if (!isActionPhase) {
            this.actionBuildBtn.disabled = true;
            this.actionBuildBtn.title = 'Ação permitida apenas na fase de Ações.';
            this._clearDisabledClasses(this.actionBuildBtn);
            this.actionBuildBtn.classList.add('opacity-50', 'cursor-not-allowed');
            return;
        }
        
        this.actionBuildBtn.disabled = !baseEnabled || !isOwnRegion || !validation?.valid;
        this.actionBuildBtn.title = validation?.reason || 'Construir estrutura';
        
        if (this.actionBuildBtn.disabled) {
            this.actionBuildBtn.classList.remove('bg-orange-600', 'hover:bg-orange-700');
            this._clearDisabledClasses(this.actionBuildBtn);
            this.actionBuildBtn.classList.add('bg-gray-600', 'opacity-50', 'cursor-not-allowed');
        } else {
            this._clearDisabledClasses(this.actionBuildBtn);
            this.actionBuildBtn.classList.add('bg-orange-600', 'hover:bg-orange-700');
        }
    }

    _updateNegotiateButton(player, isNegotiationPhase, baseEnabled) {
        if (!this.actionNegotiateBtn) return;
        this._setButtonContent(this.actionNegotiateBtn, getIcon('negociar', { size: 18 }), 'Negociar');
        
        if (isNegotiationPhase) {
            const validation = window.gameLogic?.getActionValidation?.('negotiate');
            this.actionNegotiateBtn.disabled = !validation?.valid;
            
            if (!validation?.valid) {
                this.actionNegotiateBtn.title = validation?.reason || 'Negociação não disponível';
                this.actionNegotiateBtn.classList.remove('bg-green-600', 'hover:bg-green-700');
                this._clearDisabledClasses(this.actionNegotiateBtn);
                this.actionNegotiateBtn.classList.add('bg-gray-600', 'opacity-50', 'cursor-not-allowed');
            } else {
                const fee = window.gameLogic?.getNegotiationFee?.(player);
                const feeDesc = fee
                  ? (fee.ouro > 0 ? `custo: ${fee.ouro} Ouro` : fee.madeira > 0 ? `custo alternativo: ${fee.madeira} Madeira` : 'Grátis')
                  : 'custo: 1 Ouro';
                this.actionNegotiateBtn.title = `Abrir negociação (${feeDesc})`;
                this._clearDisabledClasses(this.actionNegotiateBtn);
                this.actionNegotiateBtn.classList.add('bg-green-600', 'hover:bg-green-700');
            }
        } else {
            this.actionNegotiateBtn.disabled = true;
            this.actionNegotiateBtn.classList.remove('bg-green-600', 'hover:bg-green-700');
            this._clearDisabledClasses(this.actionNegotiateBtn);
            this.actionNegotiateBtn.classList.add('bg-gray-600', 'opacity-50', 'cursor-not-allowed');
            this.actionNegotiateBtn.title = 'Disponível apenas na fase de negociação';
        }
    }

    _updateActionsCounter() {
        if (this.actionsLeftEl) {
            this.actionsLeftEl.textContent = `Ações restantes: ${gameState.actionsLeft}`;
            
            if (gameState.actionsLeft === 1) {
                this.actionsLeftEl.classList.add('text-yellow-300', 'font-bold', 'animate-pulse');
            } else if (gameState.actionsLeft === 0) {
                this.actionsLeftEl.classList.add('text-red-400', 'font-bold');
                this.actionsLeftEl.classList.remove('text-yellow-300', 'animate-pulse');
            } else {
                this.actionsLeftEl.classList.remove('text-yellow-300', 'text-red-400', 'font-bold', 'animate-pulse');
            }
        }
    }

    _updateEndTurnButton(player) {
        if (!this.endTurnBtn) return;
        
        const pendingNegotiations = getPendingNegotiationsForPlayer(player.id);
        const hasPending = pendingNegotiations.length > 0;
        
        // Remove TODAS as classes dinâmicas — incluindo opacity-40/opacity-50
        // (antes só opacity-50 era removido, deixando resíduo de opacity-40)
        const colorClasses = [
            'bg-blue-600', 'bg-yellow-600', 'bg-green-600', 'bg-gray-600', 'bg-rose-600',
            'hover:bg-blue-700', 'hover:bg-yellow-700', 'hover:bg-green-700',
            'animate-pulse', 'cursor-not-allowed', 'opacity-40', 'opacity-50'
        ];
        colorClasses.forEach(cls => this.endTurnBtn.classList.remove(cls));
        
        switch(gameState.currentPhase) {
            case 'acoes':
                this.endTurnBtn.disabled = false;
                this._setButtonContent(this.endTurnBtn, getIcon('lightning', { size: 18 }), 'Ir para Negociação');
                this.endTurnBtn.classList.add('bg-blue-600', 'hover:bg-blue-700');
                this.endTurnBtn.title = 'Avançar para fase de negociação';
                break;
            case 'negociacao':
                this.endTurnBtn.disabled = false;
                
                if (hasPending) {
                    this._setButtonContent(this.endTurnBtn, getIcon('pending', { size: 18 }), `Terminar Turno (${pendingNegotiations.length})`);
                    this.endTurnBtn.classList.add('bg-yellow-600', 'hover:bg-yellow-700', 'animate-pulse');
                    this.endTurnBtn.title = `Você tem ${pendingNegotiations.length} proposta(s) de negociação pendente(s). Clique para verificar antes de terminar o turno.`;
                } else {
                    this._setButtonContent(this.endTurnBtn, getIcon('endTurn', { size: 18 }), 'Terminar Turno');
                    this.endTurnBtn.classList.add('bg-green-600', 'hover:bg-green-700');
                    this.endTurnBtn.title = 'Finalizar seu turno e passar para o próximo jogador';
                }
                break;
            case 'renda':
                this.endTurnBtn.disabled = true;
                this._setButtonContent(this.endTurnBtn, getIcon('waiting', { size: 18 }), 'Aguardando...');
                this.endTurnBtn.classList.add('bg-gray-600', 'cursor-not-allowed');
                this.endTurnBtn.title = 'Aguardando aplicação da renda';
                break;
            default:
                this.endTurnBtn.disabled = false;
                this._setButtonContent(this.endTurnBtn, getIcon('endTurn', { size: 18 }), 'Terminar Turno');
                this.endTurnBtn.classList.add('bg-blue-600', 'hover:bg-blue-700');
                this.endTurnBtn.title = 'Finalizar fase atual';
        }
    }
}