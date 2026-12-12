-- 2026-12-12: daily recheck for Korean (OpenDART) explanations.
-- Publication needs source_fresh(): a confirmed source check within 14 days. Until now only US (SEC) jobs were
-- listed for the daily recheck, so a Korean explanation would be withheld 14 days after it was published.
-- The cron (src/app/api/cron/company-business-recheck) now also asks OpenDART list.json whether the stored
-- 사업보고서 (접수번호, 14 digits) is still the issuer's latest final annual report.
--
-- Changes (additive; the US path behaves exactly as before):
--  1. New list_company_business_dart_rechecks(p_limit): published DART jobs, oldest check first.
--  2. record_company_business_recheck accepts a 14-digit DART 접수번호 as well as an SEC accession.
--     The outcome rules are unchanged; a newer report id must have the same format as the stored one.

CREATE OR REPLACE FUNCTION public.list_company_business_dart_rechecks(p_limit integer) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('symbol',s.symbol,'issuerId',s.issuer,'documentId',s.document,'checkedAt',s.checked) ORDER BY s.checked,s.symbol),'[]'::jsonb)
 FROM (SELECT symbol,snapshot#>>'{evidence,identity,issuerId}' issuer,snapshot#>>'{evidence,documentId}' document,source_checked_at(snapshot) checked
  FROM jobs WHERE state='published' AND approval IS NOT NULL AND snapshot#>>'{evidence,identity,provider}'='dart'
   AND symbol ~ '^([A-Z0-9]{6}[.](KS|KQ)|[0-9][A-Z0-9]{5})$'
  ORDER BY source_checked_at(snapshot),symbol LIMIT least(greatest(coalesce(p_limit,0),1),200)) s;
$$;

-- Same body as 20261209000100 except the document id formats.
CREATE OR REPLACE FUNCTION public.record_company_business_recheck(p_symbol text,p_document_id text,p_outcome text,p_latest_document_id text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,company_business_private AS $$
DECLARE j jobs%ROWTYPE; id_format text;
BEGIN
 id_format=CASE WHEN p_document_id ~ '^\d{10}-\d{2}-\d{6}$' THEN '^\d{10}-\d{2}-\d{6}$' WHEN p_document_id ~ '^\d{14}$' THEN '^\d{14}$' END;
 IF p_symbol IS NULL OR p_symbol !~ '^[A-Z0-9^.=-]{1,32}$' OR p_document_id IS NULL OR id_format IS NULL
  OR p_outcome IS NULL OR p_outcome NOT IN ('current','newer_annual_report','issuer_mapping_changed')
  OR (p_outcome='newer_annual_report' AND (p_latest_document_id IS NULL OR p_latest_document_id !~ id_format OR p_latest_document_id=p_document_id))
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

REVOKE ALL ON FUNCTION public.list_company_business_dart_rechecks(integer),public.record_company_business_recheck(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_company_business_dart_rechecks(integer),public.record_company_business_recheck(text,text,text,text) TO service_role;
