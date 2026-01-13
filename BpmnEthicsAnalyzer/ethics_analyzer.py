from rich.console import Console
import prompting_techniques

console = Console()


class EthicsAnalyzer:
    def __init__(self):
        self.techniques: list = [
            (
                "Zero-Shot",
                prompting_techniques.zero_shot,
                prompting_techniques.call_llm,
            ),
            ("Few-Shot", prompting_techniques.few_shot, prompting_techniques.call_llm),
            (
                "Chain-of-Thought",
                prompting_techniques.chain_of_thought,
                prompting_techniques.call_llm,
            ),
            # Local Variations (the "bad" model comparison)
            # (
            #     "Local-Zero-Shot",
            #     prompting_techniques.zero_shot,
            #     prompting_techniques.call_local_llm,
            # ),
            # (
            #     "Local-CoT",
            #     prompting_techniques.chain_of_thought,
            #     prompting_techniques.call_local_llm,
            # ),
        ]

    def analyze_all(
        self, process_description: str, extracted_steps: list, callback=None
    ):
        """
        Runs analysis for all configured techniques across both Gemini and Local models.

        Args:
            process_description (str): Description of the process.
            extracted_steps (list): List of steps.
            callback (callable): Optional callback(tech_name, tech_result) called after each tech.

        Returns:
            dict: {
                "ethicalAnalysis": {
                    "Zero-Shot": { ... },
                    "Local-Zero-Shot": { ... },
                    ...
                }
            }
        """
        results: dict = {}
        errors: dict = {}
        for tech_name, tech_func, llm_caller in self.techniques:
            console.print(f"  Running technique: [cyan]{tech_name}[/cyan]...")
            try:
                tech_result = tech_func(
                    process_description, extracted_steps, llm_caller=llm_caller
                )

                # Check for technique-level error returned in dictated response
                if isinstance(tech_result, dict) and "error" in tech_result:
                    errors[tech_name] = tech_result.pop("error")

                results[tech_name] = tech_result
            except Exception as e:
                console.print(f"  [red]Error running technique {tech_name}:[/red] {e}")
                errors[tech_name] = str(e)
                results[tech_name] = {}

            # Apply filling to this specific technique before returning/callback
            tech_filled = self._fill_missing_values_single(
                results[tech_name], extracted_steps
            )
            results[tech_name] = tech_filled

            if callback:
                callback(tech_name, tech_filled)

        return {"ethicalAnalysis": results, "errors": errors}

    def _fill_missing_values_single(self, tech_data: dict, extracted_steps: list):
        """Ensures every step has at least a task_name in the technique data."""
        filled_tech_data = tech_data.copy()
        for step in extracted_steps:
            step_id = step["id"]
            step_name = step["name"]

            if step_id not in filled_tech_data:
                filled_tech_data[step_id] = {"task_name": step_name}

            if "task_name" not in filled_tech_data[step_id]:
                filled_tech_data[step_id]["task_name"] = step_name

        return filled_tech_data

    def _fill_missing_values(self, results: dict, extracted_steps: list):
        """
        Post-processes the results to ensure every step has scores for all ethical values.
        Missing values are filled with a default 'safe' score of 0.
        """
        filled_results: dict = {}
        for tech_name, tech_data in results.items():
            filled_tech_data = tech_data.copy()
            # extracted_steps is a list of {'id': ..., 'name': ...}
            for step in extracted_steps:
                step_id = step["id"]
                step_name = step["name"]

                if step_id not in filled_tech_data:
                    filled_tech_data[step_id] = {"task_name": step_name}

                # Ensure task_name is present
                if "task_name" not in filled_tech_data[step_id]:
                    filled_tech_data[step_id]["task_name"] = step_name

                # for val_key in ETHICAL_VALUES:
                #     if val_key not in filled_tech_data[step_id]:
                #         filled_tech_data[step_id][val_key] = {
                #             "score": 0,
                #             "explanation": "No significant ethical risk detected by the model.",
                #             "quotes": [],
                #         }
            filled_results[tech_name] = filled_tech_data
        return filled_results
