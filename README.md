# Automated Ethical Risk Assessment Framework

A modular framework for detecting, evaluating, and visualizing ethical risks in business processes. This repository accompanies the research paper *"Operationalizing the Ethical Risk Handover: An LLM-Based Framework for Automated Risk Detection in BPMN Models"* and provides an end-to-end pipeline from unstructured process documentation to interactive risk visualization.

The framework connects abstract policy requirements and technical implementation by converting latent ethical concerns (risks) into quantifiable, actionable metrics directly within the engineering environment.

## Overview

Traditional Business Process Management (BPM) methodologies often obscure normative values during the handover from design to technical implementation. This framework addresses the **Ethical Risk Handover** challenge by:

- **Extracting** implicit ethical indicators from unstructured text and BPMN documentation
- **Translating** qualitative signals into normalized risk scores using LLM-based reasoning
- **Validating** outputs through an LLM-as-Judge architecture to balance recall and precision
- **Visualizing** risk scores as interactive heatmaps directly on BPMN diagrams

The system consists of three main components, each documented in detail below.

## Architecture

```mermaid
flowchart TB
    subgraph Input["Input Layer"]
        A[BPMN 2.0 XML] 
        B[Policy Documents]
    end

    subgraph Stage1["1. Context Ingestion"]
        C["Direct embedding of raw XML into context window
        Preserves structural integrity and semantic relationships"]
    end

    subgraph Stage2["2. Semantic Reasoning Engine"]
        D["Multi-strategy prompting: Zero-Shot, Few-Shot, Chain-of-Thought
        Supports cloud (Gemini) and edge (local LLM) deployment"]
    end

    subgraph Stage3["3. Judge Validation Loop"]
        E["Secondary LLM audits initial analysis for precision
        Evaluates: Comprehensiveness, Accuracy, Specificity, Relevance, Actionability"]
    end

    subgraph Stage4["4. Interactive Visualization"]
        F["Camunda Modeler Plugin with Heatmap Overlay
        Context-aware filtering by strategy and ethical dimension"]
    end

    Input --> Stage1
    Stage1 --> Stage2
    Stage2 -->|Raw Risks| Stage3
    Stage3 -->|Validated Scores| Stage4
    Stage3 -.->|Feedback Loop| Stage1
```

## Part 1: Ethics Analyzer Pipeline

The **BpmnEthicsAnalyzer** is a Python-based pipeline that performs automated ethical risk extraction from BPMN process models using Large Language Models.

### Features

- **Direct Context Embedding**: Processes raw BPMN 2.0 XML without intermediate parsing, preserving structural integrity and semantic relationships
- **Multi-Strategy Prompting**: Implements Zero-Shot, Few-Shot, and Chain-of-Thought (CoT) reasoning strategies
- **Dual Deployment Modes**: Supports cloud-based inference (Google Gemini) and edge deployment (local LLMs via OpenAI-compatible APIs)
- **LLM-as-Judge Validation**: Secondary model audits initial analysis across five quality dimensions
- **Incremental Output**: Results are saved progressively, providing resilience against interruptions

### Ethical Values Framework

The pipeline evaluates processes against 11 ethical dimensions:

| Value | Description |
|-------|-------------|
| **Transparency** | Intelligibility and accessibility of process logic, data flows, and decision criteria |
| **Responsibility** | Duty to act with integrity, anticipating side effects and protecting societal interests |
| **Accountability** | Clear liability, oversight mechanisms, and the ability to challenge decisions |
| **Fairness** | Prevention of bias through diversity, inclusion, and distributive justice |
| **Well-being** | Promotion of human flourishing beyond mere efficiency metrics |
| **Human Autonomy** | Protection of self-determination, freedom from manipulation and surveillance |
| **Solidarity** | Social cohesion, protection of vulnerable groups, equitable benefit distribution |
| **Diversity & Inclusion** | Representation of diverse voices to prevent marginalization |
| **Privacy** | Safeguarding personal data through confidentiality and data minimization |
| **Sustainability** | Environmental protection, economic stability, and technical maintainability |
| **Trust** | Reliability through predictable, secure, and honest operations |

### Installation

```bash
# Using uv
uv sync

# Or using pip
pip install -r requirements.txt
```

### Configuration

Create a `.env` file in the `BpmnEthicsAnalyzer` directory:

```env
GEMINI_API_KEY=your_api_key_here
```

For local LLM deployment, configure the endpoint in `config.py`:

```python
LOCAL_MODEL_ENDPOINT = "http://localhost:1234/v1/chat/completions"
LOCAL_MODEL_NAME = "ministral-3b"
```

### Usage

```bash
python main.py path/to/process.bpmn --output-dir ./results
```

### Output Format

The pipeline generates two JSON files per process:

#### `{process_id}_results.json` - Ethical Analysis Results

```json
{
  "ethicalAnalysis": {
    "zero_shot": {
      "Activity_123": {
        "task_name": "Fetch Credit Score",
        "fairness": {
          "score": 9,
          "explanation": "The use of geospatial clustering may introduce proxy discrimination...",
          "quotes": ["geospatial_clustering", "Fair Lending Policy"]
        },
        "privacy": {
          "score": 7,
          "explanation": "Collection of location data raises privacy concerns..."
        }
      }
    },
    "few_shot": { ... },
    "chain_of_thought": { ... }
  }
}
```

#### `{process_id}_judge_results.json` - Validation Results

```json
[
  {
    "method": "zero_shot",
    "step_id": "Activity_123",
    "step_name": "Fetch Credit Score",
    "scores": {
      "comprehensiveness": 4.0,
      "accuracy": 4.5,
      "specificity": 3.5,
      "relevance": 4.0,
      "actionability": 3.0
    },
    "average_score": 3.8,
    "strengths": ["Correctly identified fairness risk from location data"],
    "weaknesses": ["Could specify affected demographic groups"],
    "missed_concerns": [],
    "invalid_concerns": [],
    "overall_feedback": "The analysis provides substantive coverage...",
    "improvement_suggestions": ["Consider regulatory frameworks..."]
  }
]
```


## Part 2: Camunda Modeler Plugin

The **Ethical Heatmap Plugin** integrates risk analysis directly into the Camunda Modeler development environment, providing interactive visualization of ethical risks on BPMN diagrams.

### Features

- **Interactive Heatmap Visualization**: Overlay configurable heatmaps using additive blending to highlight process hotspots
- **Multi-Strategy Toggling**: Switch between Zero-Shot, Few-Shot, and CoT analysis results
- **Dimension Filtering**: View the process through different ethical lenses (Fairness, Privacy, etc.)
- **Judge Score Integration**: Traffic light indicators show validation quality alongside risk scores
- **Contextual Tooltips**: Hover for detailed explanations, quotes, and judge assessments

### Visual Encoding

| Element | Encoding |
|---------|----------|
| **Risk Score** | Color gradient: Green (low) → Yellow (medium) → Orange (elevated) → Red (high) |
| **Score Range** | 1–10 scale where 1 = minimal risk, 10 = critical risk |
| **Judge Quality** | Traffic lights: ● Green (≥4.0) / ● Yellow (2.5–4.0) / ● Red (<2.5) |
| **Hotspots** | WebGL additive blending causes overlapping risks to visually accumulate |

### Installation

1. **Clone and build the plugin:**

   ```bash
   cd Plugin
   npm install
   npm run build
   ```

2. **Deploy to Camunda Modeler:**

   Copy the `build/plugin` directory to your plugins folder:

   | Platform | Path |
   |----------|------|
   | **Windows** | `%APPDATA%/camunda-modeler/resources/plugins/` |
   | **macOS** | `~/Library/Application Support/camunda-modeler/resources/plugins/` |
   | **Linux** | `~/.config/camunda-modeler/resources/plugins/` |

3. **Restart Camunda Modeler**

### Data Integration

Place analysis results in the plugin's resources directory:

```
Plugin/client/resources/prompt-results/
├── {process_id}_results.json
└── {process_id}_judge_results.json
```

The `process_id` should match the root collaboration or process ID from the BPMN file.

## Part 3: Evaluation Dataset

The `/data` directory contains a curated collection of 15 BPMN process models derived from the MaD dataset, transformed and augmented for ethical risk evaluation.

### Dataset Composition

| Domain | Process Models |
|--------|---------------|
| **Finance** | Loan Application, Accounts Receivable, Accounts Payable, Budget Preparation |
| **HR** | Employee Onboarding, Final Grades Submission |
| **Operations** | Order Fulfillment, Purchase Order Workflow, Project Management |
| **Customer Relations** | Customer Support Ticketing, Client Onboarding, Churn Prevention |
| **Specialized** | Startup Due Diligence, Content Promotion, Process Optimization |

### Data Preparation

The original MaD dataset Graphviz files were:

1. **Transformed** to BPMN 2.0 XML format
2. **Augmented** with realistic task descriptions in `<bpmn:documentation>` tags

---

## Getting Started

### Prerequisites

- **Python 3.14+** (for the Ethics Analyzer)
- **Node.js 14+** (for the Camunda Plugin)
- **Camunda Modeler** (latest version)
- **Google Gemini API Key** or local LLM endpoint

### Quick Start

```bash
# 2. Set up the Ethics Analyzer
cd BpmnEthicsAnalyzer
uv sync
cp .env.example .env  # Add your GEMINI_API_KEY

# 3. Run analysis on a sample process
python main.py ../data/loan_application_process_113.bpmn --output-dir ./results

# 4. Copy results and process model from python pipeline to correct plugin folder (see above)
!!

# 5. Build and install the Camunda Plugin
cd ../Plugin
npm install
npm run build
npm run deploy  # Copies to Camunda Modeler plugins folder

# 6. Open Camunda Modeler and load the analyzed BPMN file from the plugin directory   
```

---

## License

This project is licensed under the GPL License. See the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

- Process models derived from the [MaD Dataset](https://doi.org/10.1007/978-3-031-34674-3) (Li et al., 2023)
- Built with [Camunda Modeler Plugin Helpers](https://github.com/camunda/camunda-modeler-plugin-helpers)
