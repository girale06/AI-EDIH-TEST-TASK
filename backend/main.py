import asyncio
import io
import json
import logging
import os
import re
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types as genai_types
from pydantic import BaseModel, Field
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / ".env.local")

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("graphmind.api")

GEMINI_MODEL = os.environ.get("GEMINI_GRAPH_MODEL", "gemini-2.5-flash")

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    """Avoid a bare 404 when someone opens http://localhost:3000 — the SPA runs on Vite (port 5173)."""
    return {
        "service": "GraphMind API",
        "docs": "/docs",
        "hint": "The React UI is served by Vite. Run `npm run dev` and open http://localhost:5173.",
    }


@app.post("/api/extract-text")
async def extract_text(pdf: UploadFile = File(..., description="PDF file")):
    fname = pdf.filename or "(no filename)"
    log.info("extract-text: received upload filename=%s content_type=%s", fname, pdf.content_type)

    content = await pdf.read()
    log.info("extract-text: read %s bytes", len(content))

    if not content:
        raise HTTPException(status_code=400, detail="No file uploaded")
    try:
        reader = PdfReader(io.BytesIO(content))
        parts: list[str] = []
        for page in reader.pages:
            t = page.extract_text()
            if t:
                parts.append(t)
        text = "\n".join(parts)
        log.info(
            "extract-text: ok pages=%s non_empty_parts=%s text_chars=%s",
            len(reader.pages),
            len(parts),
            len(text),
        )
    except Exception as e:
        log.exception("extract-text: PdfReader failed filename=%s", fname)
        raise HTTPException(
            status_code=500, detail=str(e) or "Failed to extract text from PDF"
        ) from e
    if not text.strip():
        log.warning("extract-text: no readable text filename=%s", fname)
        raise HTTPException(status_code=400, detail="PDF contains no readable text")
    preview = text.strip()[:160].replace("\n", " ")
    log.info('extract-text: success preview="%s%s"', preview, "..." if len(text) > 160 else "")
    return {"text": text}


class BuildGraphBody(BaseModel):
    text: str = Field(..., min_length=1)


def parse_model_json_blob(raw_text: str) -> dict[str, object]:
    s = raw_text.strip()
    m = re.search(r"```(?:json)?\s*\r?\n?", s, re.IGNORECASE)
    if m is not None:
        after_open = re.sub(r"^```(?:json)?\s*\r?\n?", "", s[m.start() :], flags=re.IGNORECASE)
        end_m = re.search(r"\r?\n?```", after_open)
        if end_m is not None:
            log.info("build-graph: stripped markdown fence")
            s = after_open[: end_m.start()].strip()
    parsed: object = json.loads(s)
    if not isinstance(parsed, dict):
        raise TypeError(f"Expected JSON object, got {type(parsed).__name__}")
    return parsed


def _gemini_graph_sync(text: str) -> str:
    key = (
        os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or ""
    ).strip()
    if not key:
        raise ValueError(
            "GEMINI_API_KEY is missing. Add it to the project-root .env and restart npm run dev:api."
        )

    truncated = text.strip()[:15000]
    body = (
        "Analyze the following text and extract a knowledge graph.\n"
        'Return exclusively valid JSON with a "nodes" array (objects with string fields id, label, type)\n'
        'and an "edges" array (objects with string fields source, target, label).\n\n'
        f"Text:\n{truncated}"
    )

    client = genai.Client(api_key=key)
    cfg = genai_types.GenerateContentConfig(
        systemInstruction=(
            "You extract structured knowledge graphs from text: entities as nodes "
            "(id must be stable string ids) and pairwise relationships as edges "
            "(source/target must reference node ids). Output valid JSON only."
        ),
        responseMimeType="application/json",
    )
    resp = client.models.generate_content(model=GEMINI_MODEL, contents=body, config=cfg)
    out = getattr(resp, "text", None) or ""
    if not str(out).strip():
        hint = getattr(resp, "candidates", None)
        raise ValueError(f"Gemini returned no text (model={GEMINI_MODEL} candidates={hint!r})")
    return str(out).strip()


@app.post("/api/build-graph")
async def build_graph(body: BuildGraphBody):
    log.info(
        "build-graph: Gemini request model=%s text_chars=%s",
        GEMINI_MODEL,
        min(len(body.text), 15000),
    )

    try:
        raw_json = await asyncio.to_thread(_gemini_graph_sync, body.text)
    except ValueError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except Exception as e:
        log.exception("build-graph: Gemini call failed")
        raise HTTPException(status_code=502, detail=str(e) or "Gemini request failed") from e

    log.info("build-graph: Gemini response chars=%s", len(raw_json))

    try:
        data = parse_model_json_blob(raw_json)
    except Exception:
        head = raw_json[:800]
        log.exception("build-graph: JSON parse failed model output head=%r", head)
        raise HTTPException(
            status_code=502,
            detail="Gemini JSON could not be parsed. See Python logs for excerpts.",
        ) from None

    if not isinstance(data, dict):
        raise HTTPException(
            status_code=502,
            detail=f'Expected JSON object root, got {type(data).__name__}',
        )

    nodes = data.get("nodes")
    edges = data.get("edges")
    nn = len(nodes) if isinstance(nodes, list) else 0
    ne = len(edges) if isinstance(edges, list) else 0
    log.info("build-graph: parsed keys=%s raw node_count=%s edge_count=%s", list(data.keys()), nn, ne)

    # Return verbatim object for frontend normalizer (keeps coercion / edge pruning there).
    return data
