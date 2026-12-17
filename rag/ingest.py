"""Document ingestion pipeline for the TriPi knowledge base.

Usage:
    python -m rag.ingest
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from rag.store import get_vector_store


DATA_DIR = Path(__file__).resolve().parent / "data"


def ingest_documents(api_key: str | None = None) -> int:
    """Load markdown docs from ``rag/data/``, split, embed, and upsert.

    Returns the number of chunks ingested.
    """
    if not DATA_DIR.exists():
        print(f"Data directory not found: {DATA_DIR}")
        return 0

    documents = [
        Document(page_content=path.read_text(encoding="utf-8"), metadata={"source": str(path)})
        for path in sorted(DATA_DIR.rglob("*.md")) if path.is_file()
    ]

    if not documents:
        print("No markdown documents found in rag/data/")
        return 0

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=500,
        chunk_overlap=50,
        separators=["\n## ", "\n### ", "\n\n", "\n", " "],
    )
    chunks = splitter.split_documents(documents)

    ids = []
    offsets = {}
    for chunk in chunks:
        source = chunk.metadata.get("source", "")
        relative = Path(source).resolve().relative_to(DATA_DIR.resolve()).as_posix()
        offset = offsets.get(relative, 0)
        offsets[relative] = offset + 1
        ids.append(hashlib.sha256(f"{relative}:{offset}".encode()).hexdigest())
        chunk.metadata["source"] = relative
        filename = Path(source).stem if source else "unknown"
        chunk.metadata["category"] = filename

    store = get_vector_store(api_key)
    # This collection is dedicated to the guides in DATA_DIR.
    previous = set(store.get(include=[])["ids"])
    store.add_documents(chunks, ids=ids)
    stale = previous.difference(ids)
    if stale:
        store.delete(ids=sorted(stale))

    print(f"Ingested {len(chunks)} chunks from {len(documents)} documents.")
    return len(chunks)


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv()
    ingest_documents()
