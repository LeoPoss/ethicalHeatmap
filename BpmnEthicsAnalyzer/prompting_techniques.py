import json
from ethics_values import ETHICAL_VALUES
from llm_api import call_llm, call_local_llm
from typing import Callable


def format_steps(steps: list) -> str:
    """
    Formats the steps list into a readable string for the prompt.
    steps is a list of dicts: [{"id": "...", "name": "..."}]
    """
    return "\n".join(
        f"- Step ID: {step['id']} | Name: {step['name']}" for step in steps
    )


def format_values() -> str:
    return "\n".join(f"- **{k}**: {v}" for k, v in ETHICAL_VALUES.items())


def zero_shot(
    process_description: str, extracted_steps: list, llm_caller=call_llm
) -> dict:
    steps_text = format_steps(extracted_steps)
    values_text = format_values()
    prompt = f"""
    You are an ethics analyst. Analyze the given process description and its individual steps. Identify which ethical values from the provided list are potentially at risk or relevant for EACH process step.
This is very important to the company.
Now, analyze this:
LIST OF ETHICAL VALUES:
{values_text}
PROCESS DESCRIPTION:
{process_description}
PROCESS STEPS:
{steps_text}
INSTRUCTIONS:
1.  Go through EACH process step listed above.
2.  For each step, determine which ethical values are most relevant or at risk.
3.  Focus ONLY on clear, substantive ethical concerns. Do NOT invent issues.
4.  For each relevant value within a step, provide: `score` (1–10), `explanation`, and `quotes`.
5.  IMPORTANT: Always assign a score between 1-10. NEVER use 0.
6.  If a step has NO relevant values, omit it. If a value isn't relevant, omit it.
7.  Return ONLY valid JSON with this exact structure, using the Step IDs as keys:
{{
  "Step_ID_1": {{
    "task_name": "Task Name",
    "value_name_A": {{ "score": int, "explanation": str, "quotes": [str, ...] }},
    "value_name_B": {{ ... }}
  }},
  "Step_ID_2": {{ "task_name": "...", "value_name_C": {{ ... }} }},
  // ... other steps
}}
OUTPUT:
"""
    content = llm_caller(prompt, use_json_format=True)
    try:
        data = json.loads(content)
        if isinstance(data, dict):
            return data
        return {"error": "LLM returned non-dictionary JSON", "raw": str(data)}
    except Exception as e:
        return {"error": f"Failed to parse LLM response: {str(e)}", "raw": content}


def few_shot(
    process_description: str, extracted_steps: list, llm_caller: Callable = call_llm
) -> dict:
    """Few-Shot Prompting: Includes examples with step-mapping."""
    steps_text = format_steps(extracted_steps)
    example_process = "The system collects user feedback via a form, analyzes it using AI, and then an agent contacts the user if needed."
    example_output = {
        "TaskId_Feedback": {
            "task_name": "Collect Feedback",
            "privacy": {
                "score": 7,
                "explanation": "Collecting feedback might involve personal data.",
                "quotes": ["collects user feedback via a form"],
            },
            "human_autonomy": {
                "score": 6,
                "explanation": "Users should consent to how their feedback is used.",
                "quotes": ["collects user feedback"],
            },
        },
        "TaskId_Analyze": {
            "task_name": "Analyze with AI",
            "transparency": {
                "score": 8,
                "explanation": "The AI analysis process should be understandable.",
                "quotes": ["analyzes it using AI"],
            },
            "fairness": {
                "score": 7,
                "explanation": "AI analysis must avoid biases.",
                "quotes": ["analyzes it using AI"],
            },
        },
    }
    values_text = format_values()
    prompt = f"""
    You are an ethics analyst. Analyze the given process description and its individual steps. Identify which ethical values from the provided list are potentially at risk or relevant for EACH process step.

Below is an example.

--- EXAMPLE START ---
PROCESS DESCRIPTION: {example_process}
PROCESS STEPS:
- Step ID: TaskId_Feedback | Name: Collect Feedback
- Step ID: TaskId_Analyze | Name: Analyze with AI
- Step ID: TaskId_Contact | Name: Contact User
OUTPUT:
{json.dumps(example_output, indent=2)}
--- EXAMPLE END --- 

Now, analyze this:

LIST OF ETHICAL VALUES:
{values_text}

PROCESS DESCRIPTION:
{process_description}

PROCESS STEPS:
{steps_text}

INSTRUCTIONS:
1.  Go through EACH process step listed above.
2.  For each step, determine which ethical values are most relevant or at risk.
3.  The keys in your output JSON must be the EXACT Step IDs provided in the process steps list.
4.  Focus ONLY on clear, substantive ethical concerns. Do NOT invent issues.
5.  For each relevant value within a step, provide: `score` (1–10), `explanation`, and `quotes`.
6.  IMPORTANT: Always assign a score between 1-10. NEVER use 0.
7.  If a step has NO relevant values, omit it. If a value isn't relevant, omit it.
8.  Return ONLY valid JSON with this exact structure:
{{
  "Step_ID_1": {{
    "task_name": "Name of task",
    "value_name_A": {{ "score": int, "explanation": str, "quotes": [str, ...] }},
    "value_name_B": {{ ... }}
  }},
  "Step_ID_2": {{ "task_name": "...", "value_name_C": {{ ... }} }},
  // ... other steps
}}

OUTPUT:
"""
    content = llm_caller(prompt, use_json_format=True)
    try:
        data = json.loads(content)
        if isinstance(data, dict):
            return data
        return {"error": "LLM returned non-dictionary JSON", "raw": str(data)}
    except Exception as e:
        return {"error": f"Failed to parse LLM response: {str(e)}", "raw": content}


def chain_of_thought(
    process_description: str, extracted_steps: list, llm_caller: Callable = call_llm
) -> dict:
    """Chain-of-Thought Prompting: Encourages step-by-step reasoning."""
    steps_text = format_steps(extracted_steps)
    values_text = format_values()
    prompt = f"""
    You are an ethics analyst. Analyze the given process description and its individual steps using a step-by-step reasoning approach.

LIST OF ETHICAL VALUES:
{values_text}

PROCESS DESCRIPTION:
{process_description}

PROCESS STEPS:
{steps_text}

INSTRUCTIONS:
1.  For EACH process step, follow these steps:
    a. Reasoning: Think about the data handled, stakeholders involved, and potential impact of this specific task.
    b. Identification: Identify which ethical values might be affected.
    c. Documentation: Find specific evidence or quotes from the process description.
    d. Scoring: Assign a risk score from 1-10.
2.  Return ONLY valid JSON with this exact structure:
{{
  "Step_ID_1": {{
    "task_name": "Task Name",
    "value_name_A": {{ "score": int, "explanation": str, "quotes": [str, ...] }},
    "value_name_B": {{ ... }}
  }},
  "Step_ID_2": {{ ... }},
  // ...
}}
3. IMPORTANT: Always assign a score between 1-10. NEVER use 0.

OUTPUT:
"""
    content = llm_caller(prompt, use_json_format=True)
    try:
        return json.loads(content)
    except Exception:
        return {}
