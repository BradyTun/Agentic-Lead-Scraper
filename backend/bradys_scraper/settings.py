import os
from decimal import Decimal


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./bradys_scraper.sqlite")
MODEL = os.getenv("OPENROUTER_MODEL", "qwen/qwen3.5-flash-02-23")
MODEL_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
MODEL_INPUT_PRICE = Decimal(os.getenv("OPENROUTER_INPUT_USD_PER_M", "0.065"))
MODEL_OUTPUT_PRICE = Decimal(os.getenv("OPENROUTER_OUTPUT_USD_PER_M", "0.26"))
GOOGLE_KEY = os.getenv("GOOGLE_PLACES_API_KEY", "").strip()
GOOGLE_APPROVED = os.getenv("GOOGLE_PLACES_PREVIEW_APPROVED", "").lower() == "true"
GEOAPIFY_KEY = os.getenv("GEOAPIFY_API_KEY", "").strip()
LINKEDIN_TOKEN = os.getenv("LINKEDIN_ACCESS_TOKEN", "").strip()
LINKEDIN_VERSION = os.getenv("LINKEDIN_API_VERSION", "202611")
BRAVE_SEARCH_KEY = os.getenv("BRAVE_SEARCH_API_KEY", "").strip()
FSA_INTERVAL = max(1.0, float(os.getenv("BRADYS_SCRAPER_FSA_INTERVAL", "1")))
MODEL_INPUT_BYTES = 20_000
MODEL_ICP_INPUT_BYTES = 112_000
MODEL_OUTPUT_TOKENS = 1_800
PROVIDER_TIMEOUT = 15
WORK_LEASE_SECONDS = 55

