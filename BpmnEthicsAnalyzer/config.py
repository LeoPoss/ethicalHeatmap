"""
Central configuration for the BpmnEthicsAnalyzer.
"""

# The default LLM model to use for analysis and judging
DEFAULT_MODEL: str = "gemini-2.0-flash-lite"

# Local model endpoint (LM Studio default)
LOCAL_MODEL_ENDPOINT: str = "http://localhost:1234/v1/chat/completions"
LOCAL_MODEL_NAME: str = "mistralai/ministral-3-3b"
