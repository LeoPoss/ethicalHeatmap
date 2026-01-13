from bpmn_parser import parse_bpmn
from ethics_analyzer import EthicsAnalyzer
from llm_judge import run_judge_evaluation

import click
import os
import json
from dotenv import load_dotenv
from rich.console import Console

load_dotenv()

console = Console()


@click.command()
@click.argument("bpmn_file", type=click.Path(exists=True))
@click.option(
    "--output-dir",
    "-o",
    default=".",
    help="Directory to save output JSON files",
    type=click.Path(),
)
def main(bpmn_file: str, output_dir: str) -> None:
    """Analyze BPMN models for ethical concerns."""

    console.print("\n[bold cyan]BPMN Ethics Analyzer[/bold cyan]")
    console.print(f"Analyzing: [yellow]{bpmn_file}[/yellow]\n")

    # 1. Parse BPMN
    console.print("[bold]Stage 0:[/bold] Parsing BPMN file...")
    processes, root_id = parse_bpmn(bpmn_file)

    if not processes:
        console.print(
            "[bold red]Error:[/bold red] No valid processes found in the BPMN file."
        )
        return

    console.print(
        f"[green]✓[/green] Found {len(processes)} processes. Root ID: {root_id}\n"
    )

    analyzer = EthicsAnalyzer()
    # Aggregate results across all processes
    all_ethics_results = {"ethicalAnalysis": {}, "errors": {}}
    all_judge_results = []

    # Use Root ID (or filename fallback) for output naming
    base_name = root_id if root_id else os.path.splitext(os.path.basename(bpmn_file))[0]
    out_dir = output_dir
    os.makedirs(out_dir, exist_ok=True)

    for proc in processes:
        process_name = proc["process_name"]
        process_id = proc["process_id"]
        process_steps = proc["steps"]

        console.print(
            f"[bold]Processing:[/bold] {process_name} [dim](ID: {process_id})[/dim]"
        )
        console.print(f"  Steps: {len(process_steps)}")

        process_description = f"Business process named '{process_name}' containing {len(process_steps)} steps."

        # 2. Extract Ethics (Stage 1)
        console.print("\n[bold]Stage 1:[/bold] Ethical Analysis extraction...")

        # Function to save results incrementally
        def save_incremental(tech_name: str, tech_data: dict):
            # Update the master dictionary
            if tech_name not in all_ethics_results["ethicalAnalysis"]:
                all_ethics_results["ethicalAnalysis"][tech_name] = {}
            all_ethics_results["ethicalAnalysis"][tech_name].update(tech_data)

            # Save the current state of all_ethics_results
            temp_results_file = os.path.join(out_dir, f"{base_name}_results.json")
            with open(temp_results_file, "w", encoding="utf-8") as f:
                json.dump(all_ethics_results, f, indent=2)
            console.print(f"  [green]✓[/green] {tech_name} completed and saved")

        full_results = analyzer.analyze_all(
            process_description, process_steps, callback=save_incremental
        )

        # Merge errors into master dict
        if "errors" in full_results:
            all_ethics_results["errors"].update(full_results["errors"])
            if full_results["errors"]:
                console.print(
                    f"  [yellow]⚠[/yellow] {len(full_results['errors'])} error(s) encountered"
                )

        raw_ethics_results = full_results

        # 3. LLM Judge (Stage 2)
        console.print("\n[bold]Stage 2:[/bold] LLM-as-Judge evaluation...")
        judge_results = run_judge_evaluation(
            process_name,
            process_description,
            process_steps,
            raw_ethics_results,
        )
        all_judge_results.extend(judge_results)
        console.print("  [green]✓[/green] Evaluation complete")

    # Save Consolidated Results
    console.print("\n[bold]Saving results...[/bold]")
    results_file = os.path.join(out_dir, f"{base_name}_results.json")
    with open(results_file, "w", encoding="utf-8") as f:
        json.dump(all_ethics_results, f, indent=2)
    console.print(f"  [green]✓[/green] Stage 1 results: [cyan]{results_file}[/cyan]")

    judge_file = os.path.join(out_dir, f"{base_name}_judge_results.json")
    with open(judge_file, "w", encoding="utf-8") as f:
        json.dump(all_judge_results, f, indent=2)
    console.print(f"  [green]✓[/green] Stage 2 results: [cyan]{judge_file}[/cyan]")

    console.print("\n[bold green]✓ Analysis complete![/bold green]\n")


if __name__ == "__main__":
    main()
