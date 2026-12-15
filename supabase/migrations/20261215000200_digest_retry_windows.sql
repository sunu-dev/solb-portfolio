-- 아침·마감 요약 재전송 확인을 요약을 보내는 시간대에만 돌린다 (2026-12-15, Supabase 무료 서버 메모리·디스크 부담 줄이기).
--
-- 측정(2026-12-15 13:30 KST, Supabase 측정 주소 두 표본 90초 간격): 메모리 0.43GB 서버에서 스왑 539MB 사용,
-- OS 디스크 읽기 7.6MB/s(무료 기준선 약 5MB/s 초과). cron 실행은 하루 446번이고 그중 288번이 이 작업(5분마다)이었다.
-- 대기 중인 전송이 없으면 HTTP 호출 없이 끝나지만, 실행마다 작업 프로세스를 깨우고 cron.job_run_details를 기록한다.
--
-- 전송 행은 morning-brief(07:00 KST = 22 UTC)와 morning-brief-close(16:00 KST = 07 UTC)만 만든다(queueDigest).
-- 재시도는 요약 직후 2시간 안에서만 5분마다 확인한다: 22·23·07·08시 UTC = 하루 48번.
-- 6시간 기한이 지난 전송의 실패 처리·보고는 다음 시간대에 된다(기한 지난 전송은 보내지 않는 검사는 그대로).
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'joobi-digest-retry'),
  schedule := '*/5 22,23,7,8 * * *'
);
