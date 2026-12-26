from app import embeddings
from app.embeddings import EmbeddingError
from app.hybrid import retrieve


def test_keyword_search_stays_in_course_and_hybrid_degrades_without_embeddings(
        postgres_factory, seed_topics, monkeypatch):
    ids = seed_topics(postgres_factory)
    with postgres_factory() as db:
        results, used = retrieve(db, ids["a"], "What is parallel speedup?", 5, "keyword")
        assert used == "keyword" and [r.chunk_id for r in results] == [ids["parallel"]]
        assert "Private" not in " ".join(r.text for r in retrieve(db, ids["a"], "private material", 5, "keyword")[0])
        # Query operators and quotes are plain words, not search syntax.
        assert retrieve(db, ids["a"], "\"' -tcp & | ! ()", 5, "keyword")[0][0].chunk_id == ids["tcp"]
        assert retrieve(db, ids["a"], "并行", 5, "keyword")[0] == []

        def fail(text, config=None):
            raise EmbeddingError("no key")
        monkeypatch.setattr(embeddings, "embed_text", fail)
        results, used = retrieve(db, ids["a"], "parallel speedup", 5, "hybrid")
        assert used == "keyword" and results[0].chunk_id == ids["parallel"]


def test_hybrid_combines_both_rankings(postgres_factory, seed_topics, monkeypatch):
    ids = seed_topics(postgres_factory)
    monkeypatch.setattr(embeddings, "embed_text", lambda text, config=None: [0.0, 1.0] + [0.0] * 1534)
    with postgres_factory() as db:
        results, used = retrieve(db, ids["a"], "accounting", 3, "hybrid")
        assert used == "hybrid" and {ids["tcp"], ids["accounting"]} <= {r.chunk_id for r in results}
