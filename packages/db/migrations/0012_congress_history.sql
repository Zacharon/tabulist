-- Two Congresses side by side (DECISIONS A113, A114).
-- * record_congress: the one Congress whose votes the site summarises by default. The latest
--   with 100 roll calls on file in each chamber, else (sample data) the latest with any vote.
--   The 100 is RECORD_CONGRESS_MIN_ROLLCALLS in packages/core/src/congress.ts; a test holds
--   the two together.
-- * member_vote_record: one row per member and Congress with a vote on file. held = roll calls
--   held in the member's chamber while a term of theirs covered the day; eligible = positions
--   the source lists. missed_rate is null unless status is `rated`:
--     partial  the source lists a position on under 95% of the roll calls held (delegates, who
--              vote only in the Committee of the Whole, and the Speaker, who is not listed when
--              not voting), so a rate would compare a part of one record with the whole of another
--     few      under 100 positions, where one vote moves the rate by more than a point
-- * person_card: votes and DW-NOMINATE come from record_congress or, for someone without a
--   record there, their latest earlier Congress, then a later one.
-- * independent_expenditure: the natural key gains the cycle. Filers reuse transaction ids, so
--   loading a second cycle could overwrite rows of the first.
ALTER TABLE "independent_expenditure" DROP CONSTRAINT "independent_expenditure_natural_key";--> statement-breakpoint
ALTER TABLE "independent_expenditure" ADD CONSTRAINT "independent_expenditure_natural_key" UNIQUE("spender_fec_committee_id","fec_transaction_id","cycle");--> statement-breakpoint
CREATE VIEW "record_congress" AS
WITH counted AS (
  SELECT congress,
    count(*) FILTER (WHERE chamber = 'house') >= 100
      AND count(*) FILTER (WHERE chamber = 'senate') >= 100 AS enough
  FROM "rollcall"
  GROUP BY congress
)
SELECT
  coalesce(max(congress) FILTER (WHERE enough), max(congress)) AS congress,
  coalesce(bool_or(enough), false) AS enough
FROM counted;
--> statement-breakpoint
CREATE VIEW "member_vote_record" AS
WITH positions AS (
  SELECT vp.person_id, r.congress,
    count(*)::int AS eligible,
    (count(*) FILTER (WHERE vp.position = 'not_voting'))::int AS missed
  FROM "vote_position" vp
  JOIN "rollcall" r ON r.id = vp.rollcall_id
  GROUP BY vp.person_id, r.congress
),
vote_days AS (
  SELECT congress, chamber, vote_date, count(*)::int AS rollcalls
  FROM "rollcall"
  GROUP BY congress, chamber, vote_date
),
served_days AS (
  SELECT DISTINCT t.person_id, d.congress, d.chamber, d.vote_date, d.rollcalls
  FROM "term" t
  JOIN "office" o ON o.id = t.office_id
  JOIN vote_days d ON d.chamber = o.chamber
    AND d.vote_date >= t.start_date
    AND (t.end_date IS NULL OR d.vote_date < t.end_date)
),
served AS (
  SELECT person_id, congress, sum(rollcalls)::int AS held
  FROM served_days
  GROUP BY person_id, congress
),
judged AS (
  SELECT p.person_id, p.congress, p.eligible, p.missed,
    -- A vote on a term's recorded last day has no covering term (DECISIONS A98).
    greatest(coalesce(s.held, 0), p.eligible) AS held,
    (SELECT rc.enough FROM "record_congress" rc) AS enough
  FROM positions p
  LEFT JOIN served s ON s.person_id = p.person_id AND s.congress = p.congress
),
stated AS (
  SELECT person_id, congress, held, eligible, missed,
    CASE
      WHEN eligible < 0.95 * held THEN 'partial'
      WHEN enough AND eligible < 100 THEN 'few'
      ELSE 'rated'
    END AS status
  FROM judged
)
SELECT person_id, congress, held, eligible, missed, status,
  CASE WHEN status = 'rated' THEN missed::float8 / eligible END AS missed_rate
FROM stated;
--> statement-breakpoint
DROP MATERIALIZED VIEW "person_card";
--> statement-breakpoint
CREATE MATERIALIZED VIEW "person_card" AS
WITH latest_term AS (
  SELECT DISTINCT ON (t.person_id)
    t.person_id, t.party, t.start_date, t.end_date, o.state, o.chamber, o.district
  FROM "term" t
  JOIN "office" o ON o.id = t.office_id
  ORDER BY t.person_id, t.start_date DESC
),
first_term AS (
  SELECT person_id, min(start_date) AS first_start
  FROM "term"
  GROUP BY person_id
),
served AS (
  SELECT person_id, sum(upper(span) - lower(span)) AS days
  FROM (
    SELECT person_id,
      unnest(range_agg(daterange(start_date, least(coalesce(end_date, current_date), current_date)))) AS span
    FROM "term"
    WHERE start_date < least(coalesce(end_date, current_date), current_date)
    GROUP BY person_id
  ) spans
  GROUP BY person_id
),
latest_ideology AS (
  SELECT DISTINCT ON (person_id) person_id, congress, dim1, dim2
  FROM "ideology_score"
  WHERE method = 'dw-nominate'
  ORDER BY person_id,
    coalesce(congress <= (SELECT rc.congress FROM "record_congress" rc), true) DESC,
    congress DESC
),
latest_totals AS (
  SELECT DISTINCT ON (person_id)
    person_id, cycle, total_receipts_cents, other_committee_cents
  FROM "candidate_cycle_totals"
  WHERE person_id IS NOT NULL
  ORDER BY person_id, cycle DESC
),
pac_by_industry AS (
  SELECT cc.person_id, ci.industry_id,
    sum(cc.amount_cents)::bigint AS net_cents,
    coalesce(sum(cc.amount_cents) FILTER (WHERE cc.amount_cents > 0), 0)::bigint AS gross_cents
  FROM "committee_contribution" cc
  JOIN latest_totals lt ON lt.person_id = cc.person_id AND lt.cycle = cc.cycle
  LEFT JOIN "committee_industry" ci ON ci.committee_id = cc.committee_id
  GROUP BY cc.person_id, ci.industry_id
),
industry_coverage AS (
  SELECT person_id,
    coalesce(sum(gross_cents) FILTER (WHERE industry_id IS NOT NULL), 0)::float8
      / nullif(sum(gross_cents), 0) AS coverage
  FROM pac_by_industry
  GROUP BY person_id
),
top_industries AS (
  SELECT person_id,
    jsonb_agg(
      jsonb_build_object('id', industry_id, 'name', name, 'amountCents', net_cents)
      ORDER BY net_cents DESC, industry_id
    ) AS items
  FROM (
    SELECT p.person_id, p.industry_id, i.name, p.net_cents,
      row_number() OVER (PARTITION BY p.person_id ORDER BY p.net_cents DESC, p.industry_id) AS rank
    FROM pac_by_industry p
    JOIN "industry" i ON i.id = p.industry_id
    WHERE p.net_cents > 0
  ) ranked
  WHERE rank <= 3
  GROUP BY person_id
),
outside AS (
  SELECT ie.person_id,
    coalesce(sum(ie.amount_cents) FILTER (WHERE ie.support_oppose = 'support'), 0)::bigint AS support_cents,
    coalesce(sum(ie.amount_cents) FILTER (WHERE ie.support_oppose = 'oppose'), 0)::bigint AS oppose_cents
  FROM "independent_expenditure" ie
  JOIN latest_totals lt ON lt.person_id = ie.person_id AND lt.cycle = ie.cycle
  GROUP BY ie.person_id
),
votes AS (
  SELECT DISTINCT ON (m.person_id) m.*
  FROM "member_vote_record" m
  ORDER BY m.person_id,
    coalesce(m.congress <= (SELECT rc.congress FROM "record_congress" rc), true) DESC,
    m.congress DESC
),
latest_rating AS (
  SELECT DISTINCT ON (pr.promise_id) pr.promise_id, pr.status
  FROM "promise_rating" pr
  ORDER BY pr.promise_id, pr.rated_on DESC, pr.rater
),
promises AS (
  SELECT p.person_id,
    (count(*) FILTER (WHERE lr.status IN ('kept', 'compromise', 'broken')))::int AS rated,
    (count(*) FILTER (WHERE lr.status = 'kept'))::int AS kept
  FROM "promise" p
  JOIN latest_rating lr ON lr.promise_id = p.id
  GROUP BY p.person_id
)
SELECT
  p.id AS person_id,
  p.slug,
  p.full_name,
  p.last_name || ', ' || p.first_name AS sort_name,
  lt.party,
  lt.state,
  lt.chamber,
  lt.district,
  lt.start_date AS term_start,
  lt.end_date AS term_end,
  ft.first_start AS service_start,
  round((coalesce(sv.days, 0) / 365.25)::numeric, 1)::float8 AS tenure_years,
  li.congress AS ideology_congress,
  li.dim1 AS dw_nominate_dim1,
  li.dim2 AS dw_nominate_dim2,
  tot.cycle AS money_cycle,
  tot.total_receipts_cents,
  CASE WHEN tot.total_receipts_cents > 0
    AND tot.other_committee_cents BETWEEN 0 AND tot.total_receipts_cents
    THEN tot.other_committee_cents::float8 / tot.total_receipts_cents END AS pac_share,
  CASE WHEN cs.total_receipts_cents > 0
    AND cs.unitemized_individual_cents BETWEEN 0 AND cs.total_receipts_cents
    THEN cs.unitemized_individual_cents::float8 / cs.total_receipts_cents END AS small_dollar_share,
  cs.coverage_end_date AS small_dollar_as_of,
  coalesce(ti.items, '[]'::jsonb) AS top_industries,
  ic.coverage AS industry_coding_coverage,
  CASE WHEN tot.person_id IS NULL THEN NULL ELSE coalesce(o.support_cents, 0) END AS outside_support_cents,
  CASE WHEN tot.person_id IS NULL THEN NULL ELSE coalesce(o.oppose_cents, 0) END AS outside_oppose_cents,
  v.congress AS votes_congress,
  v.held AS votes_held,
  v.eligible AS votes_eligible,
  v.missed AS votes_missed,
  coalesce(v.status, 'none') AS missed_rate_status,
  v.missed_rate AS missed_vote_rate,
  pr.rated AS promises_rated,
  pr.kept::float8 / nullif(pr.rated, 0) AS promise_kept_rate,
  statement_timestamp() AS refreshed_at
FROM "person" p
LEFT JOIN latest_term lt ON lt.person_id = p.id
LEFT JOIN first_term ft ON ft.person_id = p.id
LEFT JOIN served sv ON sv.person_id = p.id
LEFT JOIN latest_ideology li ON li.person_id = p.id
LEFT JOIN latest_totals tot ON tot.person_id = p.id
LEFT JOIN "candidate_cycle_summary" cs
  ON cs.person_id = p.id AND cs.cycle = tot.cycle
LEFT JOIN industry_coverage ic ON ic.person_id = p.id
LEFT JOIN top_industries ti ON ti.person_id = p.id
LEFT JOIN outside o ON o.person_id = p.id
LEFT JOIN votes v ON v.person_id = p.id
LEFT JOIN promises pr ON pr.person_id = p.id;
--> statement-breakpoint
CREATE UNIQUE INDEX "person_card_person_id_idx" ON "person_card" ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "person_card_slug_idx" ON "person_card" ("slug");--> statement-breakpoint
CREATE INDEX "person_card_state_sort_name_idx" ON "person_card" ("state", "sort_name");--> statement-breakpoint
CREATE INDEX "person_card_sort_name_idx" ON "person_card" ("sort_name");--> statement-breakpoint
CREATE INDEX "person_card_party_idx" ON "person_card" ("party");--> statement-breakpoint
CREATE INDEX "person_card_chamber_idx" ON "person_card" ("chamber");--> statement-breakpoint
CREATE INDEX "person_card_district_idx" ON "person_card" ("district");--> statement-breakpoint
CREATE INDEX "person_card_term_end_idx" ON "person_card" ("term_end");--> statement-breakpoint
CREATE INDEX "person_card_tenure_years_idx" ON "person_card" ("tenure_years");--> statement-breakpoint
CREATE INDEX "person_card_dw_nominate_dim1_idx" ON "person_card" ("dw_nominate_dim1");--> statement-breakpoint
CREATE INDEX "person_card_dw_nominate_dim2_idx" ON "person_card" ("dw_nominate_dim2");--> statement-breakpoint
CREATE INDEX "person_card_total_receipts_cents_idx" ON "person_card" ("total_receipts_cents");--> statement-breakpoint
CREATE INDEX "person_card_pac_share_idx" ON "person_card" ("pac_share");--> statement-breakpoint
CREATE INDEX "person_card_small_dollar_share_idx" ON "person_card" ("small_dollar_share");--> statement-breakpoint
CREATE INDEX "person_card_industry_coding_coverage_idx" ON "person_card" ("industry_coding_coverage");--> statement-breakpoint
CREATE INDEX "person_card_outside_support_cents_idx" ON "person_card" ("outside_support_cents");--> statement-breakpoint
CREATE INDEX "person_card_outside_oppose_cents_idx" ON "person_card" ("outside_oppose_cents");--> statement-breakpoint
CREATE INDEX "person_card_missed_vote_rate_idx" ON "person_card" ("missed_vote_rate");--> statement-breakpoint
CREATE INDEX "person_card_promise_kept_rate_idx" ON "person_card" ("promise_kept_rate");
