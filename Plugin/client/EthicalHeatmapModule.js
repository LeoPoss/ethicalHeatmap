/**
 * EthicalHeatmapModule - Main Camunda Modeler plugin for ethical analysis visualization
 * 
 * Displays WebGL additive heatmaps on BPMN diagrams showing ethical risk scores per task.
 * Heat flows together when zoomed out to identify weak points in large process models.
 */

import { domify, delegate } from 'min-dom';
import WebGLHeatmap from './WebGLHeatmap';
import { generateFlowHeatPoints, isTaskElement, getElementProcess } from './HeatmapGenerator';
import { TECHNIQUE_DISPLAY_MAPPING } from './DataService';
import { icon, ICONS } from './icons';

// Default selections
const DEFAULTS = {
  PROMPTING_STRATEGY: 'zero_shot',
  ETHICAL_VALUE: 'privacy',
};

// Display name mappings for prompting techniques
const TECHNIQUE_LABELS = {
  'zero_shot': 'Zero-Shot',
  'few_shot': 'Few-Shot',
  'chain_of_thought': 'Chain-of-Thought',
  'local_zero_shot': 'Local Zero-Shot',
  'local_cot': 'Local CoT',
  'contrastive_cot': 'Contrastive CoT',
  'universal_self_consistency': 'Universal Self-Consistency',
  'chain_of_verification': 'Chain of Verification',
  'tree_of_thoughts': 'Tree of Thoughts'
};

// Display name mappings for ethical values
const ETHICAL_LABELS = {
  'transparency': 'Transparency',
  'responsibility': 'Responsibility',
  'accountability': 'Accountability',
  'fairness': 'Fairness',
  'well_being': 'Well-being',
  'human_autonomy': 'Human Autonomy',
  'solidarity': 'Solidarity',
  'diversity_and_inclusion': 'Diversity & Inclusion',
  'privacy': 'Privacy',
  'sustainability': 'Sustainability',
  'security': 'Security',
  'non_maleficence': 'Non-Maleficence',
  'trust': 'Trust'
};



// Heatmap visualization config - classic additive gradient
const HEATMAP_CONFIG = {
  maxOpacity: 0.75,
  minOpacity: 0,
  blur: 0.85,
  baseRadius: 155,
  zoomInfluence: 0.6,
  gradient: {
    0.0: 'rgba(34, 197, 94, 0.0)',   // Transparent baseline
    0.1: 'rgba(34, 197, 94, 0.4)',   // Visible Green (Safe/Zero)
    0.3: 'rgba(34, 197, 94, 0.6)',   // Stronger Green
    0.5: 'rgba(234, 179, 8, 0.7)',   // Yellow (Medium)
    0.7: 'rgba(249, 115, 22, 0.8)',  // Orange (High)
    0.9: 'rgba(239, 68, 68, 0.9)',   // Red (Critical)
    1.0: 'rgba(220, 38, 38, 1.0)'    // Dark Red
  },
};

// Judge score evaluation thresholds (1-5 scale)
const JUDGE_THRESHOLDS = {
  GOOD: { min: 3.6, max: 5, color: '#22c55e', label: 'Good', bgColor: 'rgba(34, 197, 94, 0.15)' },
  ADEQUATE: { min: 2.5, max: 3.5, color: '#eab308', label: 'Adequate', bgColor: 'rgba(234, 179, 8, 0.15)' },
  POOR: { min: 1, max: 2.4, color: '#ef4444', label: 'Poor', bgColor: 'rgba(239, 68, 68, 0.15)' }
};

/**
 * Get traffic light indicator for judge score
 */
function getJudgeIndicator(score) {
  if (typeof score !== 'number' || score < 1 || score > 5) {
    return { color: '#9ca3af', label: 'N/A', bgColor: 'rgba(156, 163, 175, 0.15)', symbol: '○' };
  }

  if (score >= JUDGE_THRESHOLDS.GOOD.min) {
    return { ...JUDGE_THRESHOLDS.GOOD, symbol: '●' };
  } else if (score >= JUDGE_THRESHOLDS.ADEQUATE.min) {
    return { ...JUDGE_THRESHOLDS.ADEQUATE, symbol: '●' };
  } else {
    return { ...JUDGE_THRESHOLDS.POOR, symbol: '●' };
  }
}

/**
 * Format ethical value key for display
 */
function formatEthicalValue(value) {
  return value
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Main HeatmapModule class
 */
function HeatmapModule(eventBus, canvas, elementRegistry, editorActions, dataService) {
  this._eventBus = eventBus;
  this._canvas = canvas;
  this._elementRegistry = elementRegistry;
  this._editorActions = editorActions;
  this._dataService = dataService;

  // State
  this._isOn = false;
  this._heatmap = null;
  this._heatmapLayer = null;
  this._ui = {};
  this._isLoading = false;

  // Data and selections
  this._selectedProcessId = '__all__';
  this._selectedEthical = DEFAULTS.ETHICAL_VALUE;
  this._promptingStrategy = DEFAULTS.PROMPTING_STRATEGY;
  this._ethicalData = null;
  this._judgeData = null;

  // Register editor actions
  editorActions.register('toggleEthicalHeatmap', () => this._toggle());

  // Initialize on diagram import
  eventBus.on('import.done', () => this._init());
}

HeatmapModule.$inject = ['eventBus', 'canvas', 'elementRegistry', 'editorActions', 'dataService'];

/**
 * Initialize the plugin UI
 */
HeatmapModule.prototype._init = function () {
  this._addUI();
  this._bindEvents();
  this._populateProcesses();
  this._updateUIState();
};

/**
 * Create UI elements with inline SVG icons
 */
HeatmapModule.prototype._addUI = function () {
  const container = this._canvas.getContainer();

  // Toggle button with inline SVG icon
  this._ui.toggleButton = domify(`
    <button class="ethical-heatmap-toggle-btn" title="Toggle Ethical Heatmap (Ctrl+Shift+E)">
      ${icon('fire', 'toggle-icon')}
      <span>Ethical Heatmap</span>
    </button>
  `);

  // Control panel with inline SVG icons (selects start empty, populated from data)
  this._ui.panel = domify(`
    <div class="heatmap-panel" style="display: none;">
      <div class="heatmap-panel-header">
        <div class="header-title">
          ${icon('chartScatter', 'header-icon')}
          <h3>Ethical Analysis</h3>
        </div>
        <div class="loader" style="display: none;"></div>
      </div>
      
      <div class="heatmap-panel-section">        
        <div class="heatmap-panel-row">
          <label>
            ${icon('brain', 'label-icon')}
            Prompting Strategy
          </label>
          <div id="strategy-chips-container" class="chips-container">
            <span class="chips-placeholder">Load data first</span>
          </div>
        </div>
        
        <div class="heatmap-panel-row ethical-chips-section">
          <label>
            ${icon('scales', 'label-icon')}
            Ethical Value
          </label>
          <div id="ethical-chips-container" class="chips-container">
            <span class="chips-placeholder">Select method first</span>
          </div>
        </div>
      </div>
      
      <div class="heatmap-panel-section">
        <div class="data-status" id="data-status"></div>
      </div>
      
      <div class="heatmap-panel-section legend-section">
        <div class="legend-label">
          ${icon('thermometer', 'label-icon')}
          Risk Score (1-10)
        </div>
        <div class="legend-bar-container">
          <span class="legend-text">Low</span>
          <div class="legend-gradient-bar"></div>
          <span class="legend-text">High</span>
        </div>
      </div>
      
      <div class="heatmap-panel-section file-section">
        <label class="file-upload-label">
          <input type="file" id="ethical-data-file" accept=".json" style="display: none;">
          <span class="file-upload-btn">
            ${icon('folder')}
            Load Analysis Data
          </span>
        </label>
        <label class="file-upload-label">
          <input type="file" id="judge-data-file" accept=".json" style="display: none;">
          <span class="file-upload-btn secondary">
            ${icon('chartBar')}
            Load Judge Results
          </span>
        </label>
      </div>
    </div>
  `);

  // Tooltip
  this._ui.tooltip = domify('<div class="heatmap-tooltip"></div>');

  // Add to container
  container.appendChild(this._ui.toggleButton);
  container.appendChild(this._ui.panel);
  container.appendChild(this._ui.tooltip);
};

/**
 * Bind event handlers
 */
HeatmapModule.prototype._bindEvents = function () {
  // Toggle button
  this._ui.toggleButton.onclick = () => this._toggle();

  // Selection changes
  /* Process selector event listener removed
  this._ui.panel.querySelector('#process-select').onchange = (e) => {
    this._selectedProcessId = e.target.value;
    this._loadDataForProcess(this._selectedProcessId);
  };
  */


  // Note: Ethical value chips have their own click handlers in _updateEthicalValueOptions

  // File upload handlers
  this._ui.panel.querySelector('#ethical-data-file').onchange = (e) => {
    this._handleFileUpload(e, 'ethical');
  };

  this._ui.panel.querySelector('#judge-data-file').onchange = (e) => {
    this._handleFileUpload(e, 'judge');
  };

  // Tooltip events
  const container = this._canvas.getContainer();
  delegate.bind(container, '.djs-element:not(.djs-connection)', 'mouseover', (e) => {
    if (!this._isOn) return;
    const el = this._elementRegistry.get(e.delegateTarget.dataset.elementId);
    if (el && isTaskElement(el)) this._showTip(el, e);
  });

  delegate.bind(container, '.djs-element:not(.djs-connection)', 'mouseout', () => {
    this._hideTip();
  });

  delegate.bind(container, '.djs-element:not(.djs-connection)', 'mousemove', (e) => {
    if (this._ui.tooltip.style.display === 'block') this._moveTip(e);
  });

  // Debounced render on canvas changes
  let renderTimer;
  const debouncedRender = () => {
    if (!this._isOn) return;
    if (renderTimer) cancelAnimationFrame(renderTimer);
    renderTimer = requestAnimationFrame(() => this._render());
  };

  this._eventBus.on(['elements.changed', 'canvas.viewbox.changed'], debouncedRender);
  this._eventBus.on('import.done', () => this._populateProcesses());
};

/**
 * Handle file upload for data loading
 */
HeatmapModule.prototype._handleFileUpload = async function (event, type) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    // Initial ID from filename (fallback)
    let fileId = file.name
      .replace(/_results\.json$/i, '')
      .replace(/_judge_results\.json$/i, '')
      .replace(/\.json$/i, '');

    // Get all process IDs from the current diagram
    const rootElements = this._canvas.getRootElement().businessObject.$parent.rootElements || [];
    const collaborations = rootElements.filter(root => root.$type === 'bpmn:Collaboration');
    let processes = [];

    if (collaborations.length > 0) {
      processes = collaborations.flatMap(collab =>
        (collab.participants || []).map(p => p.processRef).filter(Boolean)
      );
    } else {
      processes = rootElements.filter(root => root.$type === 'bpmn:Process');
    }

    const processIds = Array.from(new Set(processes.map(p => p.id)));

    // If no processes found (rare), fallback to fileId
    if (processIds.length === 0) {
      processIds.push(fileId);
    }

    // Register data for ALL found processes
    // This supports loading a single "merged" results file that applies to the whole diagram
    if (type === 'ethical') {
      processIds.forEach(id => {
        this._dataService.loadEthicalDataFromFile(id, data);
      });
      // Also register for fileId just in case
      if (!processIds.includes(fileId)) {
        this._dataService.loadEthicalDataFromFile(fileId, data);
      }
      this._updateDataStatus('Loaded for ' + processIds.length + ' processes', 'success');
    } else {
      processIds.forEach(id => {
        this._dataService.loadJudgeDataFromFile(id, data);
      });
      if (!processIds.includes(fileId)) {
        this._dataService.loadJudgeDataFromFile(fileId, data);
      }
      this._updateDataStatus('Judge results loaded for ' + processIds.length + ' processes', 'success');
    }

    // Register globally for "All Processes" view
    if (type === 'ethical') {
      this._dataService.loadEthicalDataFromFile('__all__', data);
    } else {
      this._dataService.loadJudgeDataFromFile('__all__', data);
    }

    this._populateProcesses();
    if (this._selectedProcessId) {
      await this._loadDataForProcess(this._selectedProcessId);
    }
  } catch (error) {
    console.error('Failed to load file:', error);
    this._updateDataStatus('Error: ' + error.message, 'error');
  }

  event.target.value = '';
};

/**
 * Update data status indicator
 */
HeatmapModule.prototype._updateDataStatus = function (message, type = '') {
  const statusElement = this._ui.panel.querySelector('#data-status');
  if (statusElement) {
    statusElement.textContent = message;
    statusElement.className = 'data-status' + (type ? ' ' + type : '');
  }
};

/**
 * Set loading state
 */
HeatmapModule.prototype._setLoading = function (loading) {
  this._isLoading = loading;
  const loader = this._ui.panel.querySelector('.loader');
  if (loader) {
    loader.style.display = loading ? 'inline-block' : 'none';
  }
};

/**
 * Load data for a process
 */
HeatmapModule.prototype._loadDataForProcess = async function (processId) {
  if (!processId) {
    this._ethicalData = null;
    this._judgeData = null;
    this._updateEthicalValueOptions();
    this._updatePromptingTechniqueOptions();
    this._updateDataStatus('No process selected');
    this._render();
    return;
  }

  this._setLoading(true);

  try {
    this._ethicalData = await this._dataService.getEthicalDataForModel(processId);
    this._judgeData = await this._dataService.getJudgeDataForModel(processId);

    const hasData = this._ethicalData?.ethicalAnalysis &&
      Object.keys(this._ethicalData.ethicalAnalysis).length > 0;

    if (hasData) {
      const techniques = Object.keys(this._ethicalData.ethicalAnalysis);
    } else {
      this._updateDataStatus('No data available');
    }
  } catch (error) {
    console.error('Failed to load data:', error);
    this._updateDataStatus('Error loading data', 'error');
    this._ethicalData = null;
    this._judgeData = null;
  } finally {
    this._updateEthicalValueOptions();
    this._updatePromptingTechniqueOptions();
    this._render();
    this._setLoading(false);
  }
};

/**
 * Populate process selector from BPMN diagram
 */
HeatmapModule.prototype._populateProcesses = async function () {
  // Simplified: Always use "All Processes"
  this._selectedProcessId = '__all__';

  // Attempt auto-load based on matching IDs
  const rootElements = this._canvas.getRootElement().businessObject.$parent.rootElements || [];
  const collaborations = rootElements.filter(root => root.$type === 'bpmn:Collaboration');
  const processes = rootElements.filter(root => root.$type === 'bpmn:Process');

  const diagramIds = new Set();

  // Add Collaboration IDs
  collaborations.forEach(c => diagramIds.add(c.id));

  // Add Process IDs
  processes.forEach(p => diagramIds.add(p.id));
  collaborations.forEach(c => {
    if (c.participants) {
      c.participants.forEach(p => {
        if (p.processRef) diagramIds.add(p.processRef.id);
      });
    }
  });

  const availableKeys = this._dataService.getAvailableProcessIds();
  let matchKey = null;

  // Find a match between available data keys and diagram IDs (or known mappings)
  for (const key of availableKeys) {
    if (diagramIds.has(key)) {
      matchKey = key;
      break;
    }
  }



  /* DEBUG */
  console.log('Auto-load check:', { diagramIds: Array.from(diagramIds), availableKeys, matchKey });

  if (matchKey && !this._dataService.hasDataForProcess('__all__')) {
    /* DEBUG */
    console.log('Auto-loading data for:', matchKey);

    try {
      await this._dataService.copyData(matchKey, '__all__');
      this._updateDataStatus('Auto-loaded data for ' + matchKey, 'success');
    } catch (err) {
      console.error('Auto-load failed:', err);
    }
  }

  this._loadDataForProcess(this._selectedProcessId);
};

/**
 * Update ethical value chips - rebuilds chips from available data
 */
HeatmapModule.prototype._updateEthicalValueOptions = function () {
  const container = this._ui.panel.querySelector('#ethical-chips-container');
  if (!container) return;

  const availableValues = this._dataService.getAvailableEthicalValues(this._ethicalData, this._promptingStrategy);

  // Clear existing chips
  container.innerHTML = '';

  if (availableValues.size === 0) {
    container.innerHTML = '<span class="chips-placeholder">No data available</span>';
    this._selectedEthical = null;
    return;
  }

  // Build chips from available values
  for (const value of availableValues) {
    const label = ETHICAL_LABELS[value] || formatEthicalValue(value);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip ethical-chip';
    chip.dataset.value = value;
    chip.textContent = label;

    // Mark as selected if matches current selection
    if (value === this._selectedEthical) {
      chip.classList.add('selected');
    }

    // Click handler
    chip.onclick = () => {
      // Remove selected from all chips
      container.querySelectorAll('.chip').forEach(c => c.classList.remove('selected'));
      // Add selected to clicked chip
      chip.classList.add('selected');
      // Update selection and render
      this._selectedEthical = value;
      this._render();
    };

    container.appendChild(chip);
  }

  // If no selection, clear it
  if (!availableValues.has(this._selectedEthical)) {
    this._selectedEthical = Array.from(availableValues)[0]; // Fallback to first if current invalid
  }
};

/**
 * Update prompting technique chips - rebuilds chips from available data
 */
HeatmapModule.prototype._updatePromptingTechniqueOptions = function () {
  const container = this._ui.panel.querySelector('#strategy-chips-container');
  if (!container) return;

  container.innerHTML = '';

  const techniques = this._ethicalData?.ethicalAnalysis ?
    Object.keys(this._ethicalData.ethicalAnalysis) : [];

  if (techniques.length === 0) {
    container.innerHTML = '<span class="chips-placeholder">No data loaded</span>';
    return;
  }

  // Ensure current selection is valid
  if (!techniques.includes(this._promptingStrategy) && techniques.length > 0) {
    this._promptingStrategy = techniques[0];
  }

  techniques.forEach(tech => {
    const label = TECHNIQUE_LABELS[tech] || tech;
    const isSelected = this._promptingStrategy === tech;

    const chip = domify(`
      <button type="button" class="chip strategy-chip ${isSelected ? 'selected' : ''}" data-strategy="${tech}">
        ${label}
      </button>
    `);

    chip.onclick = () => {
      this._promptingStrategy = tech;
      this._updatePromptingTechniqueOptions();
      this._updateEthicalValueOptions();
      this._render();
    };

    container.appendChild(chip);
  });
};

/**
 * Toggle heatmap visibility
 */
HeatmapModule.prototype._toggle = function () {
  this._isOn = !this._isOn;
  this._updateUIState();

  if (this._isOn) {
    this._ensureHeatmap();
    this._populateProcesses();
    this._render();
  } else {
    this._destroyHeatmap();
  }
};

/**
 * Update UI state based on toggle
 */
HeatmapModule.prototype._updateUIState = function () {
  this._ui.toggleButton.classList.toggle('active', this._isOn);
  this._ui.panel.style.display = this._isOn ? 'block' : 'none';
};

/**
 * Create WebGL heatmap renderer
 */
HeatmapModule.prototype._ensureHeatmap = function () {
  if (this._heatmap) return;

  this._heatmapLayer = domify('<div class="ethical-heatmap-layer"></div>');
  this._canvas.getContainer().appendChild(this._heatmapLayer);

  this._heatmap = new WebGLHeatmap({
    container: this._heatmapLayer,
    ...HEATMAP_CONFIG,
  });
};

/**
 * Destroy heatmap renderer
 */
HeatmapModule.prototype._destroyHeatmap = function () {
  if (this._heatmapLayer) {
    this._heatmapLayer.remove();
    this._heatmapLayer = null;
    this._heatmap = null;
  }
};

/**
 * Render heatmap with current data
 */
HeatmapModule.prototype._render = function () {
  if (!this._isOn || !this._heatmap || this._isLoading) {
    if (this._heatmap) {
      this._heatmap.setData({ data: [], max: 10, min: 0, zoomScale: 1.0 });
    }
    return;
  }

  const { width, height } = this._canvas.getContainer().getBoundingClientRect();

  if (this._heatmap.canvas.width !== width || this._heatmap.canvas.height !== height) {
    this._heatmapLayer.style.width = `${width}px`;
    this._heatmapLayer.style.height = `${height}px`;
    this._heatmap.setDimensions(width, height);
  }

  const heatData = generateFlowHeatPoints(this._elementRegistry, {
    canvas: this._canvas,
    promptingStrategy: this._promptingStrategy,
    selectedEthical: this._selectedEthical,
    selectedProcessId: this._selectedProcessId,
    ethicalData: this._ethicalData,
  });

  this._heatmap.setData(heatData);
};

/**
 * Show tooltip for a task
 */
HeatmapModule.prototype._showTip = function (el, event) {
  /* DEBUG: Log lookup attempts */
  const process = getElementProcess(el);
  console.log('Tooltip Hover:', el.id, process?.id, this._selectedProcessId);

  // Allow "All Processes" view to show tooltips for any process
  const processMatch = this._selectedProcessId === '__all__' || (process && process.id === this._selectedProcessId);

  if (!processMatch || !this._ethicalData) {
    console.log('Filtered out:', processMatch, !!this._ethicalData);
    return this._hideTip();
  }

  const taskId = el.id;
  const taskName = el.businessObject.name || taskId;

  const taskEthics = this._ethicalData?.ethicalAnalysis?.[this._promptingStrategy]?.[taskId];
  if (!taskEthics) {
    console.log('No ethics data for task:', taskId, this._promptingStrategy);
    return this._hideTip();
  }

  const valueData = taskEthics[this._selectedEthical];
  if (!valueData) {
    console.log('No value data:', this._selectedEthical);
    return this._hideTip();
  }

  const score = valueData.score;
  const explanation = valueData.explanation || 'No explanation available.';
  const scoreClass = score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';

  // Build tooltip HTML with academic structure
  let html = `
    <div class="tooltip-header">
      ${ICONS.cube}
      <h4>${taskName}</h4>
    </div>
    <div class="tooltip-body">
      <div class="tooltip-metadata-section">
        <div class="tooltip-row">
          <span class="tooltip-label">
            Method
          </span>
          <span class="tooltip-value">${TECHNIQUE_DISPLAY_MAPPING[this._promptingStrategy] || this._promptingStrategy}</span>
        </div>
        <div class="tooltip-row">
          <span class="tooltip-label">
            ${formatEthicalValue(this._selectedEthical)}
          </span>
          <span class="tooltip-score ${scoreClass}">${score.toFixed(1)}</span>
        </div>
      </div>

      <div class="tooltip-divider"></div>

      <div class="tooltip-explanation-section">
        <div class="tooltip-explanation">
          ${explanation}
        </div>
      </div>
  `;

  // Add judge evaluation if available
  if (this._judgeData?.[this._promptingStrategy]) {
    const stepEval = this._judgeData[this._promptingStrategy].step_evaluations?.find(
      e => e.step_id === taskId
    );

    if (stepEval) {
      // Use average_score for the summary indicator
      const avgScore = stepEval.average_score ?? stepEval.score ?? 0;
      const indicator = getJudgeIndicator(avgScore);

      // Build score dimensions display
      const scoreDimensions = [
        { key: 'comprehensiveness', label: 'Comprehensiveness' },
        { key: 'accuracy', label: 'Accuracy' },
        { key: 'specificity', label: 'Specificity' },
        { key: 'relevance', label: 'Relevance' },
        { key: 'actionability', label: 'Actionability' }
      ];

      let dimensionsHtml = '';
      if (stepEval.scores && Object.keys(stepEval.scores).length > 0) {
        dimensionsHtml = `
          <div class="tooltip-score-dimensions">
            ${scoreDimensions.map(dim => {
          const dimScore = stepEval.scores[dim.key];
          if (typeof dimScore !== 'number') return '';
          const dimIndicator = getJudgeIndicator(dimScore);
          const percentage = (dimScore / 5) * 100;
          return `
                <div class="tooltip-dimension-row">
                  <span class="dimension-label">${dim.label}</span>
                  <div class="dimension-bar-container">
                    <div class="dimension-bar" style="width: ${percentage}%; background: ${dimIndicator.color};"></div>
                  </div>
                  <span class="dimension-value" style="color: ${dimIndicator.color};">${dimScore.toFixed(1)}</span>
                </div>
              `;
        }).join('')}
          </div>
        `;
      }

      html += `
        <div class="tooltip-divider"></div>
        <div class="tooltip-judge-section">
          <div class="tooltip-section-title">
            Judge Assessment
          </div>
          <div class="tooltip-judge-metrics">
            <div class="tooltip-row">
              <span class="tooltip-label">Quality Score</span>
              <span class="tooltip-score judge" style="color: ${indicator.color}; background: ${indicator.bgColor}; border-color: ${indicator.color}33;">
                ${indicator.symbol} ${avgScore.toFixed(1)} — ${indicator.label}
              </span>
            </div>
          </div>
          ${dimensionsHtml}
      `;

      if (stepEval.strengths?.length > 0) {
        html += `
          <div class="tooltip-list strengths">
            <span class="tooltip-list-label">Strengths</span>
            <ul>${stepEval.strengths.map(s => `<li>${s}</li>`).join('')}</ul>
          </div>
        `;
      }

      if (stepEval.weaknesses?.length > 0) {
        html += `
          <div class="tooltip-list weaknesses">
            <span class="tooltip-list-label">Weaknesses</span>
            <ul>${stepEval.weaknesses.map(w => `<li>${w}</li>`).join('')}</ul>
          </div>
        `;
      }

      if (stepEval.missed_concerns?.length > 0) {
        html += `
          <div class="tooltip-list missed">
            <span class="tooltip-list-label">Omissions</span>
            <ul>${stepEval.missed_concerns.map(m => `<li>${m}</li>`).join('')}</ul>
          </div>
        `;
      }

      html += `</div>`;
    }
  }

  html += `</div>`;

  this._ui.tooltip.innerHTML = html;
  this._ui.tooltip.style.display = 'block';
  this._moveTip(event);
};

/**
 * Hide tooltip
 */
HeatmapModule.prototype._hideTip = function () {
  this._ui.tooltip.style.display = 'none';
};

/**
 * Move tooltip to follow cursor
 */
HeatmapModule.prototype._moveTip = function (evt) {
  const containerBounds = this._canvas.getContainer().getBoundingClientRect();
  const tooltipWidth = this._ui.tooltip.offsetWidth;
  const tooltipHeight = this._ui.tooltip.offsetHeight;

  let left = evt.clientX - containerBounds.left + 15;
  let top = evt.clientY - containerBounds.top + 15;

  if (left + tooltipWidth > containerBounds.width - 10) {
    left = evt.clientX - containerBounds.left - tooltipWidth - 15;
  }
  if (top + tooltipHeight > containerBounds.height - 10) {
    top = evt.clientY - containerBounds.top - tooltipHeight - 15;
  }

  this._ui.tooltip.style.left = `${Math.max(10, left)}px`;
  this._ui.tooltip.style.top = `${Math.max(10, top)}px`;
};

export default {
  __init__: ['heatmapModule'],
  heatmapModule: ['type', HeatmapModule],
};