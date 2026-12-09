-- 2026-12-09 policy: an explanation may be published after the engine's automated checks
-- (validateDraft, validateReview with exact draft/evidence binding) and an independent AI strict
-- review written by a separate agent. The approval record says kind 'ai-review'; it is never
-- recorded as a human editorial approval.
--
-- Freshness: an explanation stays valid while its annual report is still the issuer's latest
-- annual filing, confirmed at least every 14 days (evidence.sourceCheckedAt, falling back to
-- evidence.retrievedAt), and never past publishedAt + 550 days.
-- control.model_until is deliberately left alone: the old daily model worker stays idle.

-- Last confirmation that the stored report is still the latest annual filing.
CREATE OR REPLACE FUNCTION company_business_private.source_checked_at(p_snapshot jsonb) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(p_snapshot#>>'{evidence,sourceCheckedAt}',p_snapshot#>>'{evidence,retrievedAt}')::timestamptz;
$$;

CREATE OR REPLACE FUNCTION company_business_private.source_fresh(p_snapshot jsonb) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
 SELECT company_business_private.source_checked_at(p_snapshot)>clock_timestamp()-interval '14 days'
  AND (p_snapshot#>>'{evidence,publishedAt}')::timestamptz>clock_timestamp()-interval '550 days';
$$;

-- Same canonical form as validation.ts hash(): object keys sorted (ASCII), no whitespace,
-- arrays in order, JSON string escaping. Engine content is strings, booleans and nulls only.
CREATE OR REPLACE FUNCTION company_business_private.canonical_json(p jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
BEGIN
 CASE jsonb_typeof(p)
  WHEN 'object' THEN RETURN '{'||coalesce((SELECT string_agg(to_jsonb(k)::text||':'||company_business_private.canonical_json(p->k),',' ORDER BY k COLLATE "C") FROM jsonb_object_keys(p) k),'')||'}';
  WHEN 'array' THEN RETURN '['||coalesce((SELECT string_agg(company_business_private.canonical_json(a.e),',' ORDER BY a.i) FROM jsonb_array_elements(p) WITH ORDINALITY a(e,i)),'')||']';
  WHEN 'number' THEN RAISE EXCEPTION 'numbers are not part of business content hashes';
  ELSE RETURN p::text;
 END CASE;
END $$;

CREATE OR REPLACE FUNCTION company_business_private.content_hash(p jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(company_business_private.canonical_json(p),'UTF8')),'hex');
$$;

-- validation.ts evidenceHash(): [policy, symbol, issuerId, documentId, url, publishedAt, contentHash ?? bodyHash, passages].
-- retrievedAt, verifiedAt and sourceCheckedAt are excluded, so a recheck never changes the fingerprint.
CREATE OR REPLACE FUNCTION company_business_private.evidence_hash(e jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
 SELECT company_business_private.content_hash(jsonb_build_array('business-v2',e#>'{identity,symbol}',e#>'{identity,issuerId}',
  e->'documentId',e->'url',e->'publishedAt',coalesce(nullif(e->'contentHash','null'::jsonb),e->'bodyHash'),e->'passages'));
$$;

REVOKE ALL ON FUNCTION company_business_private.source_checked_at(jsonb),company_business_private.source_fresh(jsonb),
 company_business_private.canonical_json(jsonb),company_business_private.content_hash(jsonb),company_business_private.evidence_hash(jsonb)
 FROM PUBLIC,anon,authenticated,service_role;

-- Editorial approval path: unchanged except for the freshness rule.
CREATE OR REPLACE FUNCTION public.approve_company_business(p_symbol text,p_evidence_hash text,p_draft_hash text,p_review jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
DECLARE j jobs%ROWTYPE;
BEGIN
 SELECT * INTO j FROM jobs WHERE symbol=p_symbol FOR UPDATE;
 IF NOT FOUND OR j.state<>'approval_pending' OR j.lease_until>clock_timestamp() OR j.evidence_hash IS DISTINCT FROM p_evidence_hash OR j.draft_hash IS DISTINCT FROM p_draft_hash
  OR j.snapshot#>>'{review,draftHash}' IS DISTINCT FROM p_draft_hash OR j.snapshot#>>'{review,evidenceHash}' IS DISTINCT FROM p_evidence_hash
  OR j.snapshot#>>'{review,identityMatches}' IS DISTINCT FROM 'true' OR j.snapshot#>>'{review,noUnsupportedClaims}' IS DISTINCT FROM 'true'
  OR source_fresh(j.snapshot) IS NOT TRUE THEN RETURN false; END IF;
 IF jsonb_typeof(p_review)<>'object' OR octet_length(p_review::text)>4000 OR p_review->>'kind' IS DISTINCT FROM 'editorial'
  OR p_review->>'identityChecked' IS DISTINCT FROM 'true' OR p_review->>'claimsChecked' IS DISTINCT FROM 'true'
  OR p_review->>'beginnerChecked' IS DISTINCT FROM 'true' OR length(coalesce(p_review->>'note',''))<20 THEN RAISE EXCEPTION 'editorial review required'; END IF;
 UPDATE jobs SET ever_approved=true,approval=p_review||jsonb_build_object('evidenceHash',p_evidence_hash,'draftHash',p_draft_hash,'approvedAt',clock_timestamp()),state='published',reason='editorially_approved' WHERE symbol=p_symbol;
 INSERT INTO audit(symbol,fence,action,evidence_hash,draft_hash) VALUES(p_symbol,j.fence,'editorially_approved',p_evidence_hash,p_draft_hash);
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.read_company_business(p_symbol text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
 SELECT (SELECT CASE WHEN c.publication_enabled AND j.approval IS NOT NULL
 AND j.approval->>'kind' IN ('editorial','ai-review')
 AND j.approval->>'evidenceHash'=j.evidence_hash AND j.approval->>'draftHash'=j.draft_hash
 AND source_fresh(j.snapshot) IS TRUE
 THEN jsonb_build_object('snapshot',j.snapshot,'approval',j.approval)
 WHEN j.ever_approved THEN jsonb_build_object('withheld',true) ELSE NULL END
 FROM jobs j WHERE j.symbol=p_symbol)
 FROM control c WHERE id=true;
$$;

CREATE OR REPLACE FUNCTION public.company_business_status() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
 SELECT jsonb_build_object('workerEnabled',c.worker_enabled,'publicationEnabled',c.publication_enabled,'dailyJobs',c.daily_jobs,'modelUntil',c.model_until,
 'total',(SELECT count(*) FROM jobs),'states',(SELECT coalesce(jsonb_object_agg(state,n),'{}'::jsonb) FROM(SELECT state,count(*) n FROM jobs GROUP BY state)s),
 'todayJobs',(SELECT coalesce(sum(jobs),0) FROM days WHERE day=(clock_timestamp() AT TIME ZONE 'UTC')::date),
 'coverage',(SELECT jsonb_build_object('sourceCollected',count(*) FILTER(WHERE snapshot->'evidence'<>'null'::jsonb),
  'drafted',count(*) FILTER(WHERE snapshot->'draft'<>'null'::jsonb),'modelReviewed',count(*) FILTER(WHERE snapshot->'review'<>'null'::jsonb),
  'editoriallyApproved',count(*) FILTER(WHERE approval->>'kind'='editorial'),
  'aiReviewApproved',count(*) FILTER(WHERE approval->>'kind'='ai-review'),
  'publishedFresh',count(*) FILTER(WHERE c.publication_enabled AND approval IS NOT NULL AND approval->>'kind' IN ('editorial','ai-review')
    AND approval->>'evidenceHash'=evidence_hash AND approval->>'draftHash'=draft_hash AND source_fresh(snapshot) IS TRUE),
  'recheckOverdue',count(*) FILTER(WHERE state='published' AND approval IS NOT NULL AND source_fresh(snapshot) IS NOT TRUE)) FROM jobs),
 'recent',(SELECT coalesce(jsonb_agg(r),'[]'::jsonb) FROM(SELECT symbol,state,reason,updated_at FROM jobs WHERE fence>0 ORDER BY updated_at DESC LIMIT 12)r)) FROM control c WHERE id=true;
$$;

-- CLI batch publication. Called with the service role by scripts/company-business-batch.cjs only after
-- validateDraft/validateReview passed in TypeScript and a separate reviewer agent's strict review was bound.
-- The database recomputes both fingerprints and refuses on any mismatch; it never trusts the record's hashes.
CREATE OR REPLACE FUNCTION public.publish_company_business_ai(p_symbol text,p_snapshot jsonb,p_review_record jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
DECLARE j jobs%ROWTYPE; e jsonb; d jsonb; r jsonb; ev text; dr text; checked timestamptz; approved jsonb;
 id_pattern constant text='^[A-Za-z0-9][A-Za-z0-9 _.:@/+-]{2,119}$';
BEGIN
 IF p_symbol IS NULL OR p_symbol !~ '^[A-Z0-9^.=-]{1,32}$' OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' OR octet_length(p_snapshot::text)>170000
  OR jsonb_typeof(p_review_record) IS DISTINCT FROM 'object' OR octet_length(p_review_record::text)>2000 THEN RAISE EXCEPTION 'invalid ai publication'; END IF;
 e=p_snapshot->'evidence'; d=p_snapshot->'draft'; r=p_snapshot->'review';
 IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(d) IS DISTINCT FROM 'object' OR jsonb_typeof(r) IS DISTINCT FROM 'object'
  OR e#>>'{identity,symbol}' IS DISTINCT FROM p_symbol OR d->>'symbol' IS DISTINCT FROM p_symbol
  OR d->>'policy' IS DISTINCT FROM 'business-v2' OR r->>'policy' IS DISTINCT FROM 'business-v2' THEN RAISE EXCEPTION 'invalid ai publication'; END IF;
 -- Exactly the AI review record fields; a human-editorial kind or extra flags cannot ride along.
 IF NOT p_review_record ?& ARRAY['kind','symbol','evidenceHash','draftHash','drafter','reviewer','policyDate','engineChecks']
  OR (SELECT count(*) FROM jsonb_object_keys(p_review_record))<>8
  OR p_review_record->>'kind' IS DISTINCT FROM 'ai-review' OR p_review_record->>'symbol' IS DISTINCT FROM p_symbol
  OR p_review_record->>'policyDate' IS DISTINCT FROM '2026-12-09'
  OR p_review_record->'engineChecks' IS DISTINCT FROM '{"draft":true,"review":true}'::jsonb
  OR jsonb_typeof(p_review_record->'drafter') IS DISTINCT FROM 'string' OR jsonb_typeof(p_review_record->'reviewer') IS DISTINCT FROM 'string'
  OR p_review_record->>'drafter' !~ id_pattern OR p_review_record->>'reviewer' !~ id_pattern
  OR lower(p_review_record->>'drafter')=lower(p_review_record->>'reviewer')
  OR coalesce(p_review_record->>'evidenceHash','') !~ '^[a-f0-9]{64}$' OR coalesce(p_review_record->>'draftHash','') !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'invalid ai review record'; END IF;
 -- The bound model review must be a full pass on all four fields.
 IF r->'identityMatches' IS DISTINCT FROM 'true'::jsonb OR r->'noUnsupportedClaims' IS DISTINCT FROM 'true'::jsonb
  OR jsonb_typeof(r->'checks') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'checks')<>4
  OR (SELECT count(DISTINCT c->>'field') FROM jsonb_array_elements(r->'checks') c WHERE c->>'field' IN ('summary','customers','revenue','watch'))<>4
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'checks') c WHERE c->'supported' IS DISTINCT FROM 'true'::jsonb
   OR c->'complete' IS DISTINCT FROM 'true'::jsonb OR c->'beginnerFriendly' IS DISTINCT FROM 'true'::jsonb OR c->'issue' IS DISTINCT FROM '""'::jsonb)
 THEN RAISE EXCEPTION 'ai review not passed'; END IF;
 -- Every citation quotes its passage verbatim (the full draft rules are re-run by TypeScript on every read).
 IF jsonb_typeof(d->'sections') IS DISTINCT FROM 'object' OR jsonb_typeof(e->'passages') IS DISTINCT FROM 'array'
  OR EXISTS(SELECT 1 FROM jsonb_each(d->'sections') s, jsonb_array_elements(CASE WHEN jsonb_typeof(s.value->'citations')='array' THEN s.value->'citations' ELSE '[null]'::jsonb END) c
   WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(e->'passages') p WHERE p->>'id'=c->>'passageId' AND length(c->>'quote')>=20 AND strpos(p->>'text',c->>'quote')>0))
 THEN RAISE EXCEPTION 'draft citation mismatch'; END IF;
 ev=evidence_hash(e); dr=content_hash(d);
 IF p_review_record->>'evidenceHash' IS DISTINCT FROM ev OR p_review_record->>'draftHash' IS DISTINCT FROM dr
  OR d->>'evidenceHash' IS DISTINCT FROM ev OR r->>'evidenceHash' IS DISTINCT FROM ev OR r->>'draftHash' IS DISTINCT FROM dr
 THEN RAISE EXCEPTION 'ai review binding mismatch'; END IF;
 -- Publication needs a source check made just before it, not only a still-valid one.
 checked=source_checked_at(p_snapshot);
 IF checked IS NULL OR checked>clock_timestamp()+interval '5 minutes' OR checked<clock_timestamp()-interval '1 day' OR source_fresh(p_snapshot) IS NOT TRUE
  OR coalesce((e->>'retrievedAt')::timestamptz>checked,true) THEN RAISE EXCEPTION 'company business source stale'; END IF;
 SELECT * INTO j FROM jobs WHERE symbol=p_symbol FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'company business job not found'; END IF;
 IF j.lease_until>clock_timestamp() THEN RAISE EXCEPTION 'company business job leased'; END IF;
 IF j.snapshot#>>'{evidence,publishedAt}' IS NOT NULL AND (j.snapshot#>>'{evidence,publishedAt}')::timestamptz>(e->>'publishedAt')::timestamptz
 THEN RAISE EXCEPTION 'company business older annual report'; END IF;
 approved=p_review_record||jsonb_build_object('approvedAt',clock_timestamp());
 UPDATE jobs SET snapshot=jsonb_build_object('evidence',e,'draft',d,'review',r),evidence_hash=ev,draft_hash=dr,approval=approved,ever_approved=true,
  state='published',reason='ai_review_published',attempts=0,owner=NULL,lease_until=NULL,next_attempt_at=clock_timestamp()+interval '14 days',updated_at=clock_timestamp()
  WHERE symbol=p_symbol;
 INSERT INTO audit(symbol,fence,action,evidence_hash,draft_hash) VALUES(p_symbol,j.fence,'ai_review_published',ev,dr);
 RETURN jsonb_build_object('symbol',p_symbol,'evidenceHash',ev,'draftHash',dr,'approvedAt',approved->'approvedAt');
END $$;

-- Daily recheck: published US jobs whose source check is oldest. Korean (DART) jobs are not listed yet.
CREATE OR REPLACE FUNCTION public.list_company_business_rechecks(p_limit integer) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('symbol',s.symbol,'issuerId',s.issuer,'documentId',s.document,'checkedAt',s.checked) ORDER BY s.checked,s.symbol),'[]'::jsonb)
 FROM (SELECT symbol,snapshot#>>'{evidence,identity,issuerId}' issuer,snapshot#>>'{evidence,documentId}' document,source_checked_at(snapshot) checked
  FROM jobs WHERE state='published' AND approval IS NOT NULL AND snapshot#>>'{evidence,identity,provider}'='sec'
   AND symbol !~ '^([A-Z0-9]{6}[.](KS|KQ)|[0-9][A-Z0-9]{5})$'
  ORDER BY source_checked_at(snapshot),symbol LIMIT least(greatest(coalesce(p_limit,0),1),200)) s;
$$;

-- 'current' refreshes the check time only (no fingerprint change, no updated_at churn).
-- 'newer_annual_report' / 'issuer_mapping_changed' withdraw publication and requeue the job.
CREATE OR REPLACE FUNCTION public.record_company_business_recheck(p_symbol text,p_document_id text,p_outcome text,p_latest_document_id text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
DECLARE j jobs%ROWTYPE;
BEGIN
 IF p_symbol IS NULL OR p_symbol !~ '^[A-Z0-9^.=-]{1,32}$' OR p_document_id IS NULL OR p_document_id !~ '^\d{10}-\d{2}-\d{6}$'
  OR p_outcome IS NULL OR p_outcome NOT IN ('current','newer_annual_report','issuer_mapping_changed')
  OR (p_outcome='newer_annual_report' AND (p_latest_document_id IS NULL OR p_latest_document_id !~ '^\d{10}-\d{2}-\d{6}$' OR p_latest_document_id=p_document_id))
  OR (p_outcome='current' AND p_latest_document_id IS DISTINCT FROM p_document_id)
 THEN RAISE EXCEPTION 'invalid recheck'; END IF;
 SELECT * INTO j FROM jobs WHERE symbol=p_symbol FOR UPDATE;
 IF NOT FOUND THEN RETURN 'missing'; END IF;
 IF j.state<>'published' OR j.approval IS NULL THEN RETURN 'not_published'; END IF;
 IF j.lease_until>clock_timestamp() THEN RETURN 'leased'; END IF;
 IF j.snapshot#>>'{evidence,documentId}' IS DISTINCT FROM p_document_id THEN RETURN 'changed'; END IF;
 IF p_outcome='current' THEN
  UPDATE jobs SET snapshot=jsonb_set(snapshot,'{evidence,sourceCheckedAt}',to_jsonb(to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
   WHERE symbol=p_symbol;
  RETURN 'confirmed';
 END IF;
 UPDATE jobs SET approval=NULL,state='queued',reason=p_outcome,attempts=0,next_attempt_at=clock_timestamp(),updated_at=clock_timestamp() WHERE symbol=p_symbol;
 INSERT INTO audit(symbol,fence,action,evidence_hash,draft_hash) VALUES(p_symbol,j.fence,'recheck:'||p_outcome,j.evidence_hash,j.draft_hash);
 RETURN 'withdrawn';
END $$;

REVOKE ALL ON FUNCTION public.approve_company_business(text,text,text,jsonb),public.read_company_business(text),public.company_business_status(),
 public.publish_company_business_ai(text,jsonb,jsonb),public.list_company_business_rechecks(integer),public.record_company_business_recheck(text,text,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.approve_company_business(text,text,text,jsonb),public.read_company_business(text),public.company_business_status(),
 public.publish_company_business_ai(text,jsonb,jsonb),public.list_company_business_rechecks(integer),public.record_company_business_recheck(text,text,text,text)
 TO service_role;
