"""Disposable PostgreSQL tests for company business queue/publication. No production access."""
import importlib.util,json,pathlib,uuid,time,concurrent.futures
path=pathlib.Path(__file__).with_name('verify-market-cause-budget.py');spec=importlib.util.spec_from_file_location('base',path);b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
sql,check,run=b.sql,b.check,b.run
q=lambda v:"'"+str(v).replace("'","''")+"'"
j=lambda v:q(json.dumps(v))+'::jsonb'
# TypeScript fixtures: the engine's own hash()/evidenceHash() over strings that stress JSON escaping.
FIXTURE_JS=r"""
const {load}=require(process.argv[1]);const path=require('node:path');const root=process.argv[2];
const v=load(path.join(root,'src/lib/companyBusiness/validation.ts')),t=load(path.join(root,'src/lib/companyBusiness/types.ts'));
const [symbol,checkedAt]=[process.argv[3],process.argv[4]];
const p1='Our customers use "quoted" software \\ services\twith tabs\nnew lines, 한국어 문장, emoji \u{1F600}, control \u0001\u001f\u007f, line separator   and </tags> to manage business operations every day.';
const p2='We provide products and services to business customers through annual subscriptions and enterprise support contracts.';
const evidence={identity:{symbol,name:'Test Corporation',market:'US',provider:'sec',issuerId:'0000000123',verifiedAt:checkedAt,identityUrl:'https://data.sec.gov/submissions/CIK0000000123.json'},
 documentId:'0000000123-26-000001',url:'https://www.sec.gov/Archives/edgar/data/123/000000012326000001/report.htm',title:'Test · 10-K',
 publishedAt:'2026-02-01T00:00:00.000Z',retrievedAt:checkedAt,sourceCheckedAt:checkedAt,bodyHash:v.hash('html'),contentHash:v.hash('content'),
 passages:[{id:'p1',text:p1,hash:v.hash(p1),role:'overview'},{id:'p2',text:p2,hash:v.hash(p2),role:'detail'}]};
const sections=Object.fromEntries(t.BUSINESS_FIELDS.map((f,i)=>[f,{text:'기업 고객이 쓰는 소프트웨어 서비스를 설명하는 문장이에요. 항목 '+f+'.',citations:[{passageId:i?'p2':'p1',quote:i?p2.slice(0,60):p1.slice(0,80)}]}]));
const draft={policy:t.BUSINESS_POLICY,symbol,evidenceHash:v.evidenceHash(evidence),sections};
const review={policy:t.BUSINESS_POLICY,draftHash:v.hash(draft),evidenceHash:v.evidenceHash(evidence),identityMatches:true,noUnsupportedClaims:true,
 checks:t.BUSINESS_FIELDS.map(field=>({field,supported:true,complete:true,beginnerFriendly:true,issue:''}))};
const record={kind:'ai-review',symbol,evidenceHash:v.evidenceHash(evidence),draftHash:v.hash(draft),drafter:'claude-code:drafter:a1',reviewer:'claude-code:reviewer:b2',policyDate:'2026-12-09',engineChecks:{draft:true,review:true}};
process.stdout.write(JSON.stringify({snapshot:{evidence,draft,review},record}));
"""
def fixture(symbol,checked_at):
 r=run(['node','-e',FIXTURE_JS,str(b.ROOT/'scripts/company-business-engine.cjs'),str(b.ROOT),symbol,checked_at]);assert r.returncode==0,r.stderr
 return json.loads(r.stdout)
def fails(value,message,role='service_role'):
 r=run(['docker','exec','-i',b.NAME,'psql','-U','postgres','-X','-qAt','-v','ON_ERROR_STOP=1'],input=f'SET ROLE {role};'+value)
 return r.returncode!=0 and message in r.stderr
def ai_publication_checks(claim):
 now=sql("select to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"');")
 f=fixture('AIPUB',now);snap,rec=f['snapshot'],f['record']
 publish=lambda s=None,r=None,symbol='AIPUB':f"select public.publish_company_business_ai({q(symbol)},{j(s or snap)},{j(r or rec)});"
 for role in ['anon','authenticated']:
  sql(publish(),role,True);sql('select public.list_company_business_rechecks(10);',role,True)
  sql("select public.record_company_business_recheck('AIPUB','0000000123-26-000001','current','0000000123-26-000001');",role,True)
 check('browser roles cannot publish or recheck',True)
 check('SQL evidence fingerprint equals TypeScript evidenceHash',sql(f"select company_business_private.evidence_hash({j(snap['evidence'])});")==rec['evidenceHash'])
 check('SQL draft fingerprint equals TypeScript hash',sql(f"select company_business_private.content_hash({j(snap['draft'])});")==rec['draftHash'])
 check('SQL fingerprint survives JSONB key reordering',sql(f"select company_business_private.content_hash(({j(snap['draft'])}::text)::jsonb);")==rec['draftHash'])
 check('publication refuses a company outside the queue',fails(publish(),'company business job not found'))
 sql(f"select public.seed_company_business({j([{'symbol':'AIPUB','priority':0},{'symbol':'654321.KS','priority':0}])});",'service_role')
 tampered=json.loads(json.dumps(snap));tampered['draft']['sections']['watch']['text']+=' 바뀌었어요.'
 check('publication refuses a draft changed after review',fails(publish(tampered),'ai review binding mismatch'))
 check('publication refuses a record bound to another evidence version',fails(publish(r={**rec,'evidenceHash':'c'*64}),'ai review binding mismatch'))
 check('publication refuses an editorial kind on the AI path',fails(publish(r={**rec,'kind':'editorial'}),'invalid ai review record'))
 check('publication refuses a self-review',fails(publish(r={**rec,'reviewer':'Claude-Code:Drafter:A1'}),'invalid ai review record'))
 check('publication refuses extra approval flags',fails(publish(r={**rec,'claimsChecked':True}),'invalid ai review record'))
 failed=json.loads(json.dumps(snap));failed['review']['checks'][2]['supported']=False
 check('publication refuses a review that did not pass every field',fails(publish(failed),'ai review not passed'))
 quote=json.loads(json.dumps(snap));quote['draft']['sections']['revenue']['citations'][0]['quote']='a quote that is not in the passage text'
 check('publication refuses a citation missing from its passage',fails(publish(quote),'draft citation mismatch'))
 stale=json.loads(json.dumps(snap));old=sql("select to_char((clock_timestamp()-interval '2 days') AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"');")
 stale['evidence']['sourceCheckedAt']=old;stale['evidence']['retrievedAt']=old
 check('publication requires a source check made just before it',fails(publish(stale),'company business source stale'))
 sql("update company_business_private.jobs set lease_until=clock_timestamp()+interval '1 minute' where symbol='AIPUB';")
 check('publication refuses a job held by a worker',fails(publish(),'company business job leased'))
 sql("update company_business_private.jobs set lease_until=NULL where symbol='AIPUB';")
 check('model-reviewed but unpublished company stays hidden',sql("select public.read_company_business('AIPUB');",'service_role')=='')
 out=json.loads(sql(publish(),'service_role'))
 check('bound AI review publishes with database-computed fingerprints',out['draftHash']==rec['draftHash'] and out['evidenceHash']==rec['evidenceHash'])
 read=json.loads(sql("select public.read_company_business('AIPUB');",'service_role'))
 check('published AI review is readable and labeled as an AI review, not editorial',read['approval']['kind']=='ai-review' and read['approval']['reviewer']=='claude-code:reviewer:b2' and read['approval']['policyDate']=='2026-12-09')
 check('AI publication is audited separately from editorial approval',sql("select count(*) from company_business_private.audit where symbol='AIPUB' and action='ai_review_published';")=='1')
 status=json.loads(sql('select public.company_business_status();','service_role'))['coverage']
 check('status separates AI-review and editorial approvals',status['aiReviewApproved']==1)
 sql("update company_business_private.jobs set snapshot=jsonb_set(jsonb_set(snapshot,'{evidence,sourceCheckedAt}',to_jsonb(to_char((clock_timestamp()-interval '15 days') AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))),'{evidence,retrievedAt}',to_jsonb(to_char((clock_timestamp()-interval '20 days') AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))) where symbol='AIPUB';")
 check('a source not rechecked for 14 days is withheld',json.loads(sql("select public.read_company_business('AIPUB');",'service_role'))=={'withheld':True})
 listed=json.loads(sql('select public.list_company_business_rechecks(100);','service_role'))
 check('recheck lists the published US job with the oldest check first',listed[0]['symbol']=='AIPUB' and listed[0]['documentId']=='0000000123-26-000001' and all(x['symbol']!='654321.KS' for x in listed))
 check('recheck ignores a stale listing for another document',sql("select public.record_company_business_recheck('AIPUB','0000000123-25-000001','current','0000000123-25-000001');",'service_role')=='changed')
 check('confirmed latest annual report refreshes the check time',sql("select public.record_company_business_recheck('AIPUB','0000000123-26-000001','current','0000000123-26-000001');",'service_role')=='confirmed')
 read=json.loads(sql("select public.read_company_business('AIPUB');",'service_role'))
 check('a confirmed check keeps the fingerprint and restores the explanation',read['approval']['draftHash']==rec['draftHash'] and sql("select evidence_hash from company_business_private.jobs where symbol='AIPUB';")==rec['evidenceHash'])
 check('recheck refuses a newer-report outcome without the newer document',fails("select public.record_company_business_recheck('AIPUB','0000000123-26-000001','newer_annual_report',NULL);",'invalid recheck'))
 check('newer annual report withdraws publication',sql("select public.record_company_business_recheck('AIPUB','0000000123-26-000001','newer_annual_report','0000000123-26-000002');",'service_role')=='withdrawn')
 check('withdrawn job is requeued without approval',sql("select state||':'||reason||':'||(approval is null)::text from company_business_private.jobs where symbol='AIPUB';")=='queued:newer_annual_report:true')
 check('withdrawn explanation is withheld, not revived',json.loads(sql("select public.read_company_business('AIPUB');",'service_role'))=={'withheld':True})
 check('withdrawal is audited',sql("select count(*) from company_business_private.audit where symbol='AIPUB' and action='recheck:newer_annual_report';")=='1')
 check('a withdrawn job is not rechecked again',sql("select public.record_company_business_recheck('AIPUB','0000000123-26-000001','current','0000000123-26-000001');",'service_role')=='not_published')
 sql("update company_business_private.jobs set snapshot=jsonb_set(snapshot,'{evidence,publishedAt}','\"2026-11-20T00:00:00.000Z\"') where symbol='AIPUB';")
 check('publication refuses an older annual report than the one stored',fails(publish(),'company business older annual report'))
 sql("update company_business_private.jobs set snapshot=jsonb_set(snapshot,'{evidence,publishedAt}','\"2026-02-01T00:00:00.000Z\"') where symbol='AIPUB';")
 check('the AI path can republish after a withdrawal',json.loads(sql(publish(),'service_role'))['draftHash']==rec['draftHash'])
 dart_recheck_checks()
def dart_recheck_checks():
 # A published Korean (OpenDART) job: 14-digit 접수번호, 8-digit 고유번호 (migration 20261212000100).
 sql("update company_business_private.jobs set state='published',approval='{\"kind\":\"ai-review\"}'::jsonb,ever_approved=true,snapshot=jsonb_build_object('evidence',jsonb_build_object("
  "'identity',jsonb_build_object('symbol','654321.KS','provider','dart','market','KR','issuerId','00123456'),'documentId','20260315000123',"
  "'publishedAt','2026-03-15T00:00:00+09:00','retrievedAt',to_char((clock_timestamp()-interval '13 days') AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))) where symbol='654321.KS';")
 for role in ['anon','authenticated']:sql('select public.list_company_business_dart_rechecks(10);',role,True)
 check('browser roles cannot list Korean rechecks',True)
 listed=json.loads(sql('select public.list_company_business_dart_rechecks(100);','service_role'))
 check('Korean recheck lists only the published DART job',[x['symbol'] for x in listed]==['654321.KS'] and listed[0]['documentId']=='20260315000123' and listed[0]['issuerId']=='00123456')
 check('US recheck still excludes the Korean job',all(x['symbol']!='654321.KS' for x in json.loads(sql('select public.list_company_business_rechecks(100);','service_role'))))
 check('Korean recheck refuses a newer report in the SEC format',fails("select public.record_company_business_recheck('654321.KS','20260315000123','newer_annual_report','0000000123-26-000002');",'invalid recheck'))
 check('Korean recheck refuses a malformed report id',fails("select public.record_company_business_recheck('654321.KS','2026031500012','current','2026031500012');",'invalid recheck'))
 check('confirmed Korean annual report refreshes the check time',sql("select public.record_company_business_recheck('654321.KS','20260315000123','current','20260315000123');",'service_role')=='confirmed'
  and sql("select (snapshot#>>'{evidence,sourceCheckedAt}')::timestamptz>clock_timestamp()-interval '1 minute' from company_business_private.jobs where symbol='654321.KS';")=='t')
 check('newer Korean annual report withdraws publication',sql("select public.record_company_business_recheck('654321.KS','20260315000123','newer_annual_report','20270316000456');",'service_role')=='withdrawn'
  and sql("select state||':'||(approval is null)::text from company_business_private.jobs where symbol='654321.KS';")=='queued:true')
def main():
 r=run(['docker','run','--detach','--rm','--name',b.NAME,'--network','none','--memory','512m','--cpus','1.5','--tmpfs','/var/lib/postgresql/data:rw,nosuid,size=256m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine']);assert r.returncode==0,r.stderr
 try:
  for _ in range(100):
   logs=run(['docker','logs',b.NAME]);ready='init process complete; ready for start up' in logs.stdout+logs.stderr
   if ready and run(['docker','exec',b.NAME,'pg_isready','-U','postgres']).returncode==0:break
   time.sleep(.2)
  else:raise RuntimeError('database not ready')
  sql('CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE ROLE service_role NOLOGIN BYPASSRLS;GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;')
  for name in ['20261101_company_business_engine.sql','20261101_company_business_improvement.sql','20261209000100_company_business_ai_publication.sql','20261212000100_company_business_dart_recheck.sql']:
   sql((b.ROOT/'supabase/migrations'/name).read_text())
  owner=str(uuid.uuid4());other=str(uuid.uuid4());h='a'*64;dh='b'*64
  seed=[{'symbol':'TEST','priority':0},{'symbol':'123456.KS','priority':0},{'symbol':'OTHER','priority':1},{'symbol':'0001A0.KQ','priority':0}]
  def claim(o=owner,symbol='TEST',market='US'):return json.loads(sql(f'select public.claim_company_business({q(o)},{q(market)},{q(symbol)});','service_role') or 'null')
  check('worker disabled by default',claim() is None)
  check('inventory inserted once',sql(f'select public.seed_company_business({j(seed)});','service_role')=='4')
  check('repeated inventory seed performs no updates',sql(f'select public.seed_company_business({j(seed)});','service_role')=='0')
  for role in ['anon','authenticated']:
   sql('select public.company_business_status();',role,True)
   sql(f'select public.seed_company_business({j(seed)});',role,True)
   sql("select public.read_company_business('TEST');",role,True)
   sql('select * from company_business_private.jobs;',role,True)
  check('browser roles cannot read or enqueue private work',True)
  sql("update company_business_private.control set worker_enabled=true,daily_jobs=10,model_until=clock_timestamp()+interval '1 day';")
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:results=list(pool.map(lambda _:claim(),range(8)))
  check('concurrent worker claims only one job',sum(r is not None for r in results)==1)
  first=next(r for r in results if r);check('global source concurrency is bounded',claim(other,'OTHER') is None)
  sql("update company_business_private.jobs set lease_until=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second' where symbol='TEST';")
  second=claim(other);check('expired worker gets fenced',second['fence']==first['fence']+1)
  current=sql('select clock_timestamp()::text;');snapshot={'evidence':{'retrievedAt':current,'publishedAt':current},'draft':{'symbol':'TEST','evidenceHash':h},'review':{'draftHash':dh,'evidenceHash':h,'identityMatches':True,'noUnsupportedClaims':True}}
  def save(o,f,state='approval_pending',source=h,drafth=dh,snap=snapshot,reason='editorial_review_required'):
   return sql(f'select public.checkpoint_company_business(\'TEST\',{q(o)},{f},{j(snap)},{q(state)},{q(reason)},{q(source)},{q(drafth)});','service_role')=='t'
  check('stale worker cannot overwrite',not save(owner,first['fence']))
  check('current worker checkpoints review',save(other,second['fence']))
  sql('update company_business_private.control set publication_enabled=true;')
  status=json.loads(sql('select public.company_business_status();','service_role'))
  check('source and review counts do not count as publication',status['coverage']=={'sourceCollected':1,'drafted':1,'modelReviewed':1,'editoriallyApproved':0,'aiReviewApproved':0,'publishedFresh':0,'recheckOverdue':0})
  check('model-reviewed drafts are not public',sql("select public.read_company_business('TEST');",'service_role')=='')
  approval={'kind':'editorial','identityChecked':True,'claimsChecked':True,'beginnerChecked':True,'note':'Checked issuer identity, every claim and source context independently.'}
  def approve(source=h):return sql(f'select public.approve_company_business(\'TEST\',{q(source)},{q(dh)},{j(approval)});','service_role')=='t'
  check('approval rejects wrong source fingerprint',not approve('c'*64))
  check('explicit bound editorial approval accepted',approve())
  check('approved snapshot can be read',json.loads(sql("select public.read_company_business('TEST');",'service_role'))['approval']['draftHash']==dh)
  sql('update company_business_private.control set publication_enabled=false;')
  check('publication kill switch reports zero published coverage',json.loads(sql('select public.company_business_status();','service_role'))['coverage']['publishedFresh']==0)
  check('publication kill switch withholds prior publication without reviving legacy content',json.loads(sql("select public.read_company_business('TEST');",'service_role'))=={'withheld':True})
  sql("update company_business_private.control set publication_enabled=true;update company_business_private.jobs set next_attempt_at=clock_timestamp()-interval '1 second' where symbol='TEST';")
  third=claim();changed={'evidence':snapshot['evidence'],'draft':None,'review':None}
  # Store a new evidence revision before spending on draft generation.
  changed_sql=f"select public.checkpoint_company_business('TEST',{q(owner)},{third['fence']},{j(changed)},'collecting','source_checked',{q('c'*64)},NULL);"
  check('new source checkpoint stored',sql(changed_sql,'service_role')=='t')
  check('source changes revoke approval immediately',json.loads(sql("select public.read_company_business('TEST');",'service_role'))=={'withheld':True})
  check('old approval cannot be replayed',not approve())
  sql("update company_business_private.jobs set attempts=2,lease_until=NULL,owner=NULL,next_attempt_at=clock_timestamp()-interval '1 second' where symbol='TEST';")
  retry=claim()
  sql(f"select public.checkpoint_company_business('TEST',{q(owner)},{retry['fence']},{j(changed)},'blocked','network_timeout',{q('c'*64)},NULL);",'service_role')
  check('repeated failures stop daily paid retry loops',sql("select next_attempt_at>clock_timestamp()+interval '29 days' from company_business_private.jobs where symbol='TEST';")=='t')
  sql("update company_business_private.jobs set attempts=2,next_attempt_at=clock_timestamp()-interval '1 second' where symbol='TEST';")
  retry=claim()
  sql(f"select public.checkpoint_company_business('TEST',{q(owner)},{retry['fence']},{j(changed)},'blocked','business_model_blocked_limit_reached',{q('c'*64)},NULL);",'service_role')
  check('budget holds resume on next UTC day without exhausting retry allowance',sql("select attempts=2 and (next_attempt_at AT TIME ZONE 'UTC')::date=(clock_timestamp() AT TIME ZONE 'UTC')::date+1 from company_business_private.jobs where symbol='TEST';")=='t')
  sql("update company_business_private.jobs set lease_until=NULL,owner=NULL where symbol='TEST';update company_business_private.control set daily_jobs=1;")
  check('day limit blocks further attempts',claim(symbol='OTHER') is None)
  sql("update company_business_private.control set daily_jobs=10;")
  check('US collector does not claim unconfigured domestic work',claim(symbol='123456.KS',market='US') is None)
  check('US collector does not misroute alphanumeric Korean codes',claim(symbol='0001A0.KQ',market='US') is None)
  check('KR collector can claim alphanumeric Korean codes',claim(symbol='0001A0.KQ',market='KR')['symbol']=='0001A0.KQ')
  check('domestic work remains in inventory',sql("select count(*) from company_business_private.jobs where symbol='123456.KS';")=='1')
  ai_publication_checks(claim)
  out=b.ROOT/'artifacts/company-business-engine-20261101';out.mkdir(exist_ok=True);(out/'database-checks.json').write_text(json.dumps({'checks':b.checks,'productionChanged':False},indent=2));print(len(b.checks),'isolated database checks passed')
 finally:run(['docker','rm','-f',b.NAME])
if __name__=='__main__':main()
