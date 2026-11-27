SELECT coalesce(json_agg(t),'[]')
FROM (
    SELECT p.name, p.domain, p.url AS "canonicalUrl", p.detail->'aliases' AS aliases,
           p.detail->>'tagline' AS tagline, p.detail->>'description' AS summary,
           p.detail->'features' AS features, p.detail->'useCases' AS "useCases",
           max(l.saved_at) AS "collectedAt"
    FROM products p JOIN library l ON l.product_id=p.id
    GROUP BY p.id ORDER BY max(l.saved_at) DESC, p.id
) t;
