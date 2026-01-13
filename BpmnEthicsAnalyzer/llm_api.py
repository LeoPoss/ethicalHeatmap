import os
import json
from rich.console import Console
from google import genai
from google.genai import types
import requests
from config import DEFAULT_MODEL, LOCAL_MODEL_ENDPOINT, LOCAL_MODEL_NAME

console = Console()


def call_llm(
    prompt: str, model: str = DEFAULT_MODEL, use_json_format: bool = False
) -> str:
    """
    Calls the Google Gemini API with a given prompt using a streaming client.

    Args:
        prompt: The text prompt to send to the model.
        model: The model to use (e.g., "gemini-2.5-flash").
        use_json_format: If True, the function will attempt to parse a JSON object
                         from the response. If False, it will return the raw text.

    Returns:
        A string containing either the JSON response, the plain text response,
        or a JSON string with an error message if something fails.
    """
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY environment variable not set.")

    console.print(
        f"    [dim]API Call: Gemini | Model: {model} | JSON: {use_json_format}[/dim]"
    )

    try:
        client = genai.Client(api_key=api_key)

        contents = [
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=prompt)],
            ),
        ]

        # Config for JSON vs Text
        if use_json_format:
            config = types.GenerateContentConfig(
                response_mime_type="application/json",
            )
        else:
            config = types.GenerateContentConfig(
                response_mime_type="text/plain",
            )

        response_text = ""

        # Stream the response from the model
        # Note: Using stream=True (implied by generate_content_stream) often helps with timeouts/interactivity
        for chunk in client.models.generate_content_stream(
            model=model,
            contents=contents[0],
            config=config,
        ):
            if chunk.text is not None:
                response_text += chunk.text

        # If we asked for JSON but didn't use response_mime_type="application/json" strictly,
        # or if we want to double check parsing:
        if use_json_format:
            if not response_text:
                return json.dumps(
                    {"error": "Empty response from Gemini", "response": ""}
                )
            try:
                # Sometimes models wrap JSON in markdown blocks even with mime type set
                cleaned_text = response_text
                if "```json" in cleaned_text:
                    cleaned_text = (
                        cleaned_text.split("```json")[1].split("```")[0].strip()
                    )
                elif "```" in cleaned_text:
                    # fallback if it just said ```
                    cleaned_text = cleaned_text.split("```")[1].split("```")[0].strip()

                # Verify it parses
                json.loads(cleaned_text)
                return cleaned_text
            except json.JSONDecodeError as e:
                console.print(
                    f"    [yellow]Warning:[/yellow] Failed to parse LLM response as JSON: {e}"
                )
                return json.dumps(
                    {
                        "error": f"Failed to parse LLM response as JSON: {str(e)}",
                        "response": response_text,
                    }
                )

        return response_text or "No content returned from Gemini."

    except Exception as e:
        console.print(f"    [red]Error calling Google Gemini:[/red] {e}")
        return json.dumps({"error": f"API call to Google Gemini failed: {e}"})


def call_local_llm(
    prompt: str, endpoint: str = LOCAL_MODEL_ENDPOINT, use_json_format: bool = False
) -> str:
    """
    Calls a local OpenAI-compatible API (e.g., LM Studio).

    Args:
        prompt: The text prompt.
        endpoint: The local API endpoint (e.g., http://localhost:1234/v1/chat/completions).
        use_json_format: Request JSON response.

    Returns:
        The text response or JSON error.
    """
    console.print(f"    [dim]API Call: Local LLM | Endpoint: {endpoint}[/dim]")

    payload = {
        "model": LOCAL_MODEL_NAME,
        "messages": [{"role": "user", "content": prompt}],
    }

    try:
        response = requests.post(endpoint, json=payload, timeout=300)
        response.raise_for_status()
        data = response.json()

        # Standard OpenAI chat completion format
        content = data["choices"][0]["message"]["content"]

        if use_json_format:
            if not content:
                return json.dumps({"error": "Empty response from local LLM", "raw": ""})
            try:
                # Clean up if the model still wraps in markdown
                cleaned_text = content
                if "```json" in cleaned_text:
                    cleaned_text = (
                        cleaned_text.split("```json")[1].split("```")[0].strip()
                    )
                elif "```" in cleaned_text:
                    cleaned_text = cleaned_text.split("```")[1].split("```")[0].strip()

                json.loads(cleaned_text)
                return cleaned_text
            except json.JSONDecodeError as e:
                console.print(
                    f"    [yellow]Warning:[/yellow] Local LLM failed to return valid JSON: {e}"
                )
                return json.dumps(
                    {"error": f"Invalid JSON from local LLM: {str(e)}", "raw": content}
                )

        return content or "No content returned from local LLM."

    except Exception as e:
        console.print(f"    [red]Error calling local LLM:[/red] {e}")
        return json.dumps({"error": f"Local API call failed: {e}"})
