/**
 * HeatmapGenerator - Generates heatmap data from ethical analysis scores
 * 
 * Produces rectangle-based data for WebGL additive heatmap rendering.
 * Each task becomes a heat zone matching the task element bounds.
 */

const TASK_ELEMENT_TYPES = [
  'bpmn:Task',
  'bpmn:UserTask',
  'bpmn:ServiceTask',
  'bpmn:BusinessRuleTask',
  'bpmn:ManualTask',
  'bpmn:ScriptTask',
  'bpmn:SendTask',
  'bpmn:ReceiveTask',
];

/**
 * Check if an element is a BPMN task
 */
function isTaskElement(element) {
  return TASK_ELEMENT_TYPES.includes(element.type);
}

/**
 * Get the parent process of an element
 */
function getElementProcess(element) {
  let current = element;
  while (current.parent) {
    if (current.parent.type === 'bpmn:Process') {
      return current.parent;
    }
    if (current.parent.type === 'bpmn:Participant' && current.parent.businessObject.processRef) {
      return current.parent.businessObject.processRef;
    }
    current = current.parent;
  }
  return null;
}

/**
 * Generate heatmap data from ethical analysis
 * 
 * @param {Object} elementRegistry - Camunda element registry
 * @param {Object} config - Configuration with canvas, data, and selections
 * @returns {Object} Heatmap data { data: [{x, y, width, height, value}], max, min, zoomScale }
 */
export function generateFlowHeatPoints(elementRegistry, config) {
  const {
    canvas,
    promptingStrategy,
    selectedEthical,
    selectedProcessId,
    ethicalData
  } = config;

  if (!selectedProcessId || !ethicalData?.ethicalAnalysis) {
    return { data: [], max: 10, min: 0, zoomScale: 1.0 };
  }

  const viewbox = canvas.viewbox();
  const zoomScale = Math.max(0.1, Math.min(3.0, viewbox.scale));

  // Get analysis for selected technique
  const techniqueAnalysis = ethicalData.ethicalAnalysis[promptingStrategy];
  if (!techniqueAnalysis) {
    return { data: [], max: 10, min: 0, zoomScale };
  }

  const points = [];

  elementRegistry.forEach((element) => {
    if (!isTaskElement(element)) return;

    // Check element belongs to selected process (unless viewing all)
    const process = getElementProcess(element);
    if (!process) return;
    if (selectedProcessId !== '__all__' && process.id !== selectedProcessId) return;

    // Get task ID and name
    const taskId = element.id;
    const taskName = element.businessObject.name || taskId;

    // Find ethical data for this task by ID
    const taskEthics = techniqueAnalysis[taskId];
    if (!taskEthics) return;

    // Get score for selected ethical value
    const valueData = taskEthics[selectedEthical];
    if (!valueData || typeof valueData.score !== 'number') return;

    // Calculate screen position and size of the task
    const { x, y, width, height } = element;
    const screenX = (x - viewbox.x) * viewbox.scale;
    const screenY = (y - viewbox.y) * viewbox.scale;
    const screenWidth = width * viewbox.scale;
    const screenHeight = height * viewbox.scale;

    // Map score to visual intensity
    // 0 score (Safe) -> 1.5 intensity (Green in gradient)
    // 1-10 score -> 2.0-10.0 intensity
    let score = valueData.score;
    if (score === 0) {
      score = 1.5;
    } else {
      score = Math.max(2.0, Math.min(10, score));
    }

    points.push({
      x: screenX,
      y: screenY,
      width: screenWidth,
      height: screenHeight,
      value: score,
      taskName: taskName,
      explanation: valueData.explanation
    });
  });

  return {
    data: points,
    max: 10,
    min: 0,
    zoomScale: zoomScale
  };
}

export { isTaskElement, getElementProcess };
