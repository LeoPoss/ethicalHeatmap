import json
from rich.console import Console
from llm_api import call_llm, call_local_llm
from config import DEFAULT_MODEL
from typing import Callable

console = Console()


def format_steps(steps: list) -> str:
    """Formats a list of steps for inclusion in the prompt."""
    if isinstance(steps, list):
        return "\n".join(
            f"- Step: {step['name'] if isinstance(step, dict) and 'name' in step else str(step)}"
            for step in steps
        )
    return str(steps)


def evaluate_ethics_analysis(
    process_description: str,
    process_steps: list,
    results: dict,
    model: str = DEFAULT_MODEL,
    llm_caller: Callable = call_llm,
):
    """
    Evaluates the quality of ethical analysis using an LLM as judge.
    Returns a dict with evaluation results.
    """
    prompt = f"""
# Evaluation of Ethical Analysis

You are an expert evaluator assessing the quality of ethical analysis on business processes.

## Original Process Description
```
{process_description}
```
## Original Process Steps
```
{format_steps(process_steps)}
```

## Extracted Ethical Analysis JSON Output
```
{json.dumps(results, indent=2) if isinstance(results, dict) else str(results)}
```

## Evaluation Task

Evaluate the ethical analysis **for each step individually** using these criteria (score 1-5 each):

1. **Comprehensiveness**: Were all potential ethical concerns identified for this step?
2. **Accuracy**: Are the identified concerns actually relevant to this specific step?
3. **Specificity**: Are the concerns specific and detailed rather than generic?
4. **Relevance**: How relevant are the concerns to important ethical dimensions?
5. **Actionability**: Can the identified concerns guide practical improvements?

### Guidelines for Lists
- **Do not force output:** Lists (strengths, weaknesses, missed concerns) should contain only valid points.
- **Variable length:** It is perfectly acceptable for a list to be empty (`[]`) or contain only one item if the analysis warrants it.
- **Quality over quantity:** Do not hallucinate or split single points into two just to fill space.

## Output Format

Provide your evaluation as a valid JSON object. **Each step must have all 5 score dimensions**.

```json
{{
    "step_evaluations": [
        {{
            "step_id": "Step_ID_1",
            "step_name": "Step Name",
            "scores": {{
                "comprehensiveness": 4.0,
                "accuracy": 4.5,
                "specificity": 3.5,
                "relevance": 4.0,
                "actionability": 3.0
            }},
            "strengths": [
                "Correctly identified the privacy risk in data collection"
            ],
            "weaknesses": [],
            "missed_concerns": [
                 "Missed the potential for algorithmic bias in the sorting logic"
            ],
            "invalid_concerns": []
        }}
    ],
    "overall_feedback": "Overall assessment of the ethical analysis quality",
    "improvement_suggestions": [
        "Suggestion 1", 
        "Suggestion 2"
    ]
}}
```

Be fair, thorough, and constructive in your evaluation.
"""

    response_str = llm_caller(prompt, use_json_format=True)
    try:
        evaluation_results = json.loads(response_str)
    except json.JSONDecodeError:
        evaluation_results = {
            "error": "Failed to parse evaluation results from API",
            "raw_response": response_str,
        }
    return evaluation_results


def run_judge_evaluation(
    process_name: str,
    process_description: str,
    process_steps: list,
    ethics_analysis_results: dict,
):
    """
    Runs the judge evaluation on the aggregated ethics results.

    Args:
        process_name (str): Name of the process
        process_description (str): Description
        process_steps (list): List of steps
        ethics_analysis_results (dict): The output from EthicsAnalyzer.all_results
                                       Format: {"ethicalAnalysis": {"Zero-Shot": {...}, "Few-Shot": {...}}}

    Returns:
        list: List of evaluation dicts (one block per technique per step logic, or just per technique)
              The requirement is to return a list of objects as seen in the plugin's judge_results.json
    """

    judge_output: list = []

    analysis_dict: dict = ethics_analysis_results.get("ethicalAnalysis", {})

    for method_name, method_results in analysis_dict.items():
        console.print(f"  Judging method: [cyan]{method_name}[/cyan]...")

        # Decide which LLM to use for judging based on the method
        if "Local" in method_name:
            console.print(f"    Using Local LLM to judge {method_name}")
            judge_caller = call_local_llm
        else:
            console.print(f"    Using Gemini to judge {method_name}")
            judge_caller = call_llm

        # We need to map method name to the format plugin expects if needed
        # Plugin expects "zero_shot", "few_shot" (snake_case)
        normalized_method_name = method_name.lower().replace("-", "_")

        eval_result = evaluate_ethics_analysis(
            process_description, process_steps, method_results, llm_caller=judge_caller
        )

        # Flatten the result into the list format expected by the plugin
        # Each item in the list is an evaluation for a specific step+method combo

        if "step_evaluations" in eval_result and isinstance(
            eval_result["step_evaluations"], list
        ):
            overall_feedback = eval_result.get("overall_feedback", "")
            suggestions = eval_result.get("improvement_suggestions", [])

            for step_eval in eval_result["step_evaluations"]:
                # Handle new format with scores dict
                scores = step_eval.get("scores", {})

                # Backward compatibility: if no scores dict, use legacy score field
                if not scores and "score" in step_eval:
                    legacy_score = step_eval.get("score", 0)
                    scores = {
                        "comprehensiveness": legacy_score,
                        "accuracy": legacy_score,
                        "specificity": legacy_score,
                        "relevance": legacy_score,
                        "actionability": legacy_score,
                    }

                # Calculate average score for heatmap/summary display
                score_values = [
                    v for v in scores.values() if isinstance(v, (int, float))
                ]
                average_score = (
                    sum(score_values) / len(score_values) if score_values else 0
                )

                entry = {
                    "method": normalized_method_name,
                    "step_id": step_eval.get("step_id", "Unknown"),
                    "step_name": step_eval.get("step_name", "Unknown"),
                    "scores": scores,  # Full breakdown
                    "average_score": round(average_score, 2),  # For heatmap coloring
                    "strengths": step_eval.get("strengths", []),
                    "weaknesses": step_eval.get("weaknesses", []),
                    "missed_concerns": step_eval.get("missed_concerns", []),
                    "invalid_concerns": step_eval.get("invalid_concerns", []),
                    "overall_feedback": overall_feedback,
                    "improvement_suggestions": suggestions,
                }
                judge_output.append(entry)
        else:
            # Fallback if structure is different or error
            err_entry = {
                "method": normalized_method_name,
                "step_name": "General Error",
                "scores": {},
                "average_score": 0,
                "strengths": [],
                "weaknesses": ["Evaluation failed or returned unexpected format"],
                "missed_concerns": [],
                "invalid_concerns": [],
                "overall_feedback": str(eval_result.get("error", "Unknown error")),
                "improvement_suggestions": [],
            }
            judge_output.append(err_entry)

    return judge_output
