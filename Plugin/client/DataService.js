/**
 * DataService - Handles loading and managing ethical analysis data
 * 
 * Loads data from two sources:
 * 1. Build-time bundled JSON files (from resources folder)
 * 2. Runtime file selection (user-provided JSON files)
 * 
 * Data Formats:
 * - Ethical Analysis: { ethicalAnalysis: { "Method": { "TaskName": { "value": { score, explanation } } } } }
 * - Judge Results: [{ method, step_name, score, strengths, weaknesses, missed_concerns, ... }]
 */

// Load bundled JSON files at build time
function importAll(r, suffix) {
  const dataMap = new Map();
  const regex = new RegExp(`\\.\\/(.+)${suffix}$`);
  r.keys().forEach(key => {
    const match = key.match(regex);
    if (match && match[1]) {
      const processId = match[1];
      dataMap.set(processId, r(key));
    }
  });
  return dataMap;
}

const valueExtractionMap = importAll(
  require.context('./resources/prompt-results/', false, /_results\.json$/),
  '_results\\.json'
);

const judgeDataMap = importAll(
  require.context('./resources/prompt-results/', false, /_judge_results\.json$/),
  '_judge_results\\.json'
);

// Normalize technique names between display format and API format
const TECHNIQUE_NAME_MAPPING = {
  'Zero-Shot': 'zero_shot',
  'Few-Shot': 'few_shot',
  'Chain-of-Thought': 'chain_of_thought',
  'Local-Zero-Shot': 'local_zero_shot',
  'Local-CoT': 'local_cot',
  'Contrastive CoT': 'contrastive_cot',
  'Universal Self-Consistency': 'universal_self_consistency',
  'Chain of Verification': 'chain_of_verification',
  'Tree of Thoughts': 'tree_of_thoughts'
};

const TECHNIQUE_DISPLAY_MAPPING = {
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

/**
 * Normalize ethical analysis data to use consistent technique keys (snake_case)
 * Handles both formats: { "Zero-Shot": {...} } and { "zero_shot": {...} }
 */
function normalizeEthicalData(data) {
  if (!data || !data.ethicalAnalysis) {
    return { ethicalAnalysis: {} };
  }

  const normalized = {};

  for (const technique in data.ethicalAnalysis) {
    // Convert display names to snake_case if needed
    const normalizedTechnique = TECHNIQUE_NAME_MAPPING[technique] || technique;
    normalized[normalizedTechnique] = data.ethicalAnalysis[technique];
  }

  return { ethicalAnalysis: normalized };
}

/**
 * Transform judge results array into structured format by technique
 * Input: [{ method: "zero_shot", step_name: "Task", scores: {...}, average_score: 4, ... }]
 * Output: { zero_shot: { step_evaluations: [...] } }
 * 
 * Supports both new format (scores + average_score) and legacy format (score)
 */
function transformJudgeData(results) {
  if (!Array.isArray(results)) {
    return null;
  }

  const judgeData = {};

  results.forEach(r => {
    const technique = r.method;
    if (!judgeData[technique]) {
      judgeData[technique] = { step_evaluations: [] };
    }

    // Handle both new (scores dict) and legacy (score field) formats
    let scores = r.scores || {};
    let averageScore = r.average_score;

    // Legacy format fallback
    if (Object.keys(scores).length === 0 && typeof r.score === 'number') {
      scores = {
        comprehensiveness: r.score,
        accuracy: r.score,
        specificity: r.score,
        relevance: r.score,
        actionability: r.score
      };
      averageScore = r.score;
    }

    // Calculate average if not provided
    if (typeof averageScore !== 'number') {
      const scoreValues = Object.values(scores).filter(v => typeof v === 'number');
      averageScore = scoreValues.length > 0
        ? scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length
        : 0;
    }

    judgeData[technique].step_evaluations.push({
      step_id: r.step_id || '',
      step_name: r.step_name,
      scores: scores,
      average_score: averageScore,
      strengths: r.strengths || [],
      weaknesses: r.weaknesses || [],
      missed_concerns: r.missed_concerns || [],
      invalid_concerns: r.invalid_concerns || [],
      overall_feedback: r.overall_feedback || '',
      improvement_suggestions: r.improvement_suggestions || []
    });
  });

  return judgeData;
}

/**
 * DataService class - manages ethical analysis and judge data
 */
class DataService {
  constructor() {
    // Bundled data loaded at build time
    this._bundledEthicalData = valueExtractionMap;
    this._bundledJudgeData = judgeDataMap;

    // Runtime-loaded data from user file selection
    this._runtimeEthicalData = new Map();
    this._runtimeJudgeData = new Map();

    // Combined available process IDs
    this._availableProcessIds = Array.from(valueExtractionMap.keys());
  }

  /**
   * Get ethical analysis data for a process
   * Prioritizes runtime data over bundled data
   */
  getEthicalDataForModel(modelId) {
    // Check runtime data first (user-loaded)
    if (this._runtimeEthicalData.has(modelId)) {
      return Promise.resolve(this._runtimeEthicalData.get(modelId));
    }

    // Fall back to bundled data
    if (this._bundledEthicalData.has(modelId)) {
      const rawData = this._bundledEthicalData.get(modelId);
      const normalizedData = normalizeEthicalData(rawData);
      return Promise.resolve(normalizedData);
    }

    return Promise.resolve({ ethicalAnalysis: {} });
  }

  /**
   * Get judge evaluation data for a process
   * Prioritizes runtime data over bundled data
   */
  getJudgeDataForModel(modelId) {
    // Check runtime data first (user-loaded)
    if (this._runtimeJudgeData.has(modelId)) {
      return Promise.resolve(this._runtimeJudgeData.get(modelId));
    }

    // Fall back to bundled data
    if (this._bundledJudgeData.has(modelId)) {
      const rawData = this._bundledJudgeData.get(modelId);
      const transformedData = transformJudgeData(rawData);
      return Promise.resolve(transformedData);
    }

    return Promise.resolve(null);
  }

  /**
   * Load ethical analysis data from a user-provided file
   * @param {string} processId - Process identifier
   * @param {Object} data - Parsed JSON data with ethicalAnalysis
   */
  loadEthicalDataFromFile(processId, data) {
    const normalizedData = normalizeEthicalData(data);
    this._runtimeEthicalData.set(processId, normalizedData);

    // Add to available processes if new
    if (!this._availableProcessIds.includes(processId)) {
      this._availableProcessIds.push(processId);
    }

    return normalizedData;
  }

  /**
   * Load judge results data from a user-provided file
   * @param {string} processId - Process identifier  
   * @param {Array} data - Array of judge result objects
   */
  loadJudgeDataFromFile(processId, data) {
    const transformedData = transformJudgeData(data);
    this._runtimeJudgeData.set(processId, transformedData);
    return transformedData;
  }

  /**
   * Clear runtime-loaded data for a process
   */
  clearRuntimeData(processId) {
    this._runtimeEthicalData.delete(processId);
    this._runtimeJudgeData.delete(processId);
  }

  /**
   * Get list of all available process IDs
   */
  getAvailableProcessIds() {
    return this._availableProcessIds;
  }

  /**
   * Check if a process has any data available
   */
  hasDataForProcess(processId) {
    return this._bundledEthicalData.has(processId) ||
      this._runtimeEthicalData.has(processId);
  }

  /**
   * Get technique display name from normalized key
   */
  getTechniqueDisplayName(technique) {
    return TECHNIQUE_DISPLAY_MAPPING[technique] || technique;
  }

  /**
   * Get all available techniques for a process
   */
  getAvailableTechniques(ethicalData) {
    if (!ethicalData || !ethicalData.ethicalAnalysis) {
      return [];
    }
    return Object.keys(ethicalData.ethicalAnalysis);
  }

  /**
   * Get all ethical values available for a technique
   */
  getAvailableEthicalValues(ethicalData, technique) {
    if (!ethicalData?.ethicalAnalysis?.[technique]) {
      return new Set();
    }

    const values = new Set();
    const analysis = ethicalData.ethicalAnalysis[technique];

    for (const taskName in analysis) {
      for (const value in analysis[taskName]) {
        if (value !== 'task_name' && value !== 'step_id' && value !== 'step_name') {
          values.add(value);
        }
      }
    }

    return values;
  }
  /**
   * Copy data from one process ID to another (e.g. for creating an alias)
   */
  async copyData(sourceId, targetId) {
    const ethicalData = await this.getEthicalDataForModel(sourceId);
    if (ethicalData && ethicalData.ethicalAnalysis && Object.keys(ethicalData.ethicalAnalysis).length > 0) {
      this._runtimeEthicalData.set(targetId, ethicalData);
    }

    const judgeData = await this.getJudgeDataForModel(sourceId);
    if (judgeData) {
      this._runtimeJudgeData.set(targetId, judgeData);
    }

    return { ethical: !!ethicalData, judge: !!judgeData };
  }
}

export default {
  __init__: ['dataService'],
  dataService: ['type', DataService],
};

export { TECHNIQUE_NAME_MAPPING, TECHNIQUE_DISPLAY_MAPPING };
