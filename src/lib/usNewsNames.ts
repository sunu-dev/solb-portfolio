/** Server-side only: 거래소 종목 목록 전체를 읽는다. 브라우저 묶음에 넣지 않는다. */
import snapshot from '../../public/stock-catalog.json';
import { STOCK_KR } from '@/config/constants';
import { COMPANY_NEWS_ALIASES, ENGLISH_ARTICLE_NAMES } from './companyNewsIdentity';
import { getStoredIndustry } from './storedIndustry';

/**
 * 우리말 기사가 미국 회사를 부르는 이름. 첫 이름에 '주가'를 붙여 검색하고, 나머지는 기사를 알아볼 때 쓴다. 띄어 쓴 이름은 붙여 쓴 것도 찾는다.
 * 앞에 ~가 붙은 이름은 흔한 낱말이거나 다른 회사·사람의 이름이기도 해서(블록, 서클, 델) 제목에서 회사 이름이 올 자리에 있을 때만 센다.
 * 2026-12-25에 모은 이레치 우리말 제목 1만 5천여 개에서 594곳 가운데 304곳은 적어 둔 이름이 쓰인 것을 보았다. 나머지는 흔히 쓰는 표기를 적은 것이라 틀릴 수 있다. 그러면 영어 검색으로 넘어간다.
 */
const PRESS: Record<string, string[]> = {
  // 반도체·장비
  AMD: ['AMD'], ARM: ['ARM', '암 홀딩스'], TXN: ['텍사스 인스트루먼트', '텍사스 인스트루먼츠'], AMAT: ['어플라이드 머티리얼즈', '어플라이드 머티어리얼즈', '어플라이드 머티리얼스'], LRCX: ['램 리서치'], ASML: ['ASML'], TSM: ['TSMC'],
  SMCI: ['슈퍼 마이크로', '슈퍼 마이크로 컴퓨터'], NXPI: ['NXP', 'NXP 반도체', 'NXP 세미컨덕터스'], MPWR: ['모놀리식 파워', '모놀리식 파워 시스템즈'], SWKS: ['스카이웍스', '스카이웍스 솔루션즈'], MRVL: ['마벨', '마벨 테크놀로지'],
  ADI: ['아날로그 디바이스', '아날로그 디바이시스'], ON: ['온 세미컨덕터', '온세미', 'onsemi'], MCHP: ['마이크로칩 테크놀로지', '~마이크로칩'], COHR: ['코히어런트', '코히런트'], LITE: ['루멘텀'], CIEN: ['~시에나', '씨에나'], CRDO: ['크레도', '크리도'],
  ANET: ['아리스타 네트웍스', '아리스타'], GFS: ['글로벌 파운드리', '글로벌 파운드리스'], KEYS: ['키사이트', '키사이트 테크놀로지스'], FN: ['패브리넷', '파브리넷'], AAOI: ['어플라이드 옵토일렉트로닉스', '어플라이드 옵토'], VIAV: ['비아비', '비아비 솔루션스'],
  STM: ['ST 마이크로일렉트로닉스', 'ST마이크로'], UMC: ['UMC'], ASX: ['ASE', 'ASE 테크놀로지'], TEL: ['TE 커넥티비티'], FLEX: ['~플렉스', '플렉스트로닉스'], GLW: ['코닝'], NVTS: ['나비타스', '나비타스 세미컨덕터'],
  LSCC: ['래티스 반도체', '래티스 세미컨덕터', '~래티스'], AMKR: ['앰코테크놀로지', '앰코'], MTSI: ['메이컴'],
  // 컴퓨터·저장장치·네트워크
  DELL: ['델 테크놀로지스', '~델'], HPE: ['HPE', '휴렛 팩커드 엔터프라이즈'], IBM: ['IBM'], STX: ['시게이트', '씨게이트'], P: ['에버퓨어', '퓨어 스토리지'], CSCO: ['시스코', '시스코 시스템즈'], ZBRA: ['지브라 테크놀로지스'], LOGI: ['로지텍'],
  // 소프트웨어·보안
  ACN: ['액센츄어', '액센추어'], CTSH: ['코그니전트'], PANW: ['팔로 알토 네트웍스', '팔로 알토', '팰로앨토'], CRWD: ['크라우드스트라이크'], AI: ['C3.ai', 'C3 AI', 'C3AI'], SOUN: ['사운드하운드', '사운드하운드 AI', 'SoundHound'],
  BBAI: ['빅베어AI', '빅베어 AI', '빅베어'], TEM: ['템퍼스AI', '템퍼스 AI', '템퍼스', '~Tempus'], DOCU: ['도큐사인', '도큐싸인'], ZM: ['줌 커뮤니케이션스', '줌 비디오', '~줌'], TEAM: ['아틀라시안', '아틀라시언'], CDNS: ['케이던스', '케이던스 디자인'],
  U: ['유니티 소프트웨어', '유니티'], XYZ: ['~블록', '블록 Inc'], TTWO: ['테이크 투', '테이크 투 인터랙티브'], MSTR: ['스트래티지', '마이크로스트래티지', '마이크로 스트래티지'], SAP: ['SAP'], ESTC: ['~엘라스틱'], RBRK: ['~루브릭'],
  DBX: ['드롭박스', '드랍박스'], BOX: ['~박스'], DOCN: ['디지털오션'], AKAM: ['아카마이', '아카마이 테크놀로지스'], EPAM: ['EPAM', 'EPAM 시스템즈'], SNOW: ['스노우플레이크', '스노플레이크'], IOT: ['삼사라'],
  // 인터넷·콘텐츠
  GOOGL: ['구글', '알파벳'], GOOG: ['구글', '알파벳'], SPOT: ['스포티파이'], MTCH: ['매치 그룹'], TTD: ['트레이드 데스크', '더 트레이드 데스크'], APP: ['앱러빈', '앱로빈'], BKNG: ['부킹 홀딩스', '부킹닷컴'], EXPE: ['익스피디아', '익스피디아 그룹'],
  CART: ['인스타카트', 'Instacart'], GRAB: ['그랩', '~Grab'], SE: ['씨 리미티드', '씨그룹'], MELI: ['메르카도 리브레', '메르카도리브레'], LI: ['리 오토'], TCOM: ['트립닷컴', '트립닷컴 그룹'], BABA: ['알리바바', '알리바바 그룹'], JD: ['징둥닷컴', '징동닷컴', '징둥'],
  CPNG: ['쿠팡'], BEKE: ['KE 홀딩스', '베이커자오팡'], VIPS: ['웨이핀후이', '비프샵'], TIGR: ['업핀테크', '타이거 브로커스'], KC: ['킹소프트 클라우드'], TME: ['텐센트 뮤직'], FUTU: ['푸투', '푸투 홀딩스'], PONY: ['포니AI', '포니 AI', '포니닷에이아이'],
  WRD: ['위라이드'], WB: ['~웨이보'], EH: ['이항 홀딩스', '~이항'], HSAI: ['허사이', '허사이 테크놀로지', '허싸이'], NWSA: ['뉴스코프', '뉴스 코퍼레이션', 'News Corp'], NWS: ['뉴스코프', '뉴스 코퍼레이션', 'News Corp'], SIRI: ['시리우스XM', '시리우스 XM'], IMAX: ['아이맥스'], WMG: ['워너 뮤직', '워너뮤직 그룹'],
  TKO: ['TKO 그룹', '~TKO'], DIS: ['디즈니', '월트 디즈니'], FOXA: ['폭스 코퍼레이션', '~폭스'], FOX: ['폭스 코퍼레이션', '~폭스'], LYV: ['라이브 네이션'], WBTN: ['네이버웹툰', '웹툰 엔터테인먼트', '웹툰엔터'], DJT: ['트럼프 미디어', '트럼프 미디어 앤드 테크놀로지'],
  GRND: ['~그라인더'], Z: ['질로우', '질로우 그룹'], ZG: ['질로우', '질로우 그룹'], OPEN: ['오픈도어', '오픈도어 테크놀로지스'], LMND: ['~레모네이드'], ROOT: ['~루트'],
  // 양자·우주·항공 신사업
  QBTS: ['디웨이브', '디웨이브 퀀텀', 'D-웨이브', 'D-Wave'], RGTI: ['리게티', '리게티 컴퓨팅'], QUBT: ['퀀텀 컴퓨팅', '퀀텀컴퓨팅'], INFQ: ['~인플렉션'], QNT: ['퀀티넘', '퀀티뉴엄'], ARQQ: ['아르킷 퀀텀', '아르킷', '아킷 퀀텀', 'Arqit'], LAES: ['실SQ', 'SEALSQ'],
  RKLB: ['로켓 랩'], LUNR: ['인튜이티브 머신스', '인튜이티브 머신즈', '인튜이티브 머신'], RDW: ['레드와이어'], BKSY: ['블랙스카이'], SPCE: ['버진 갤럭틱'], SPCX: ['스페이스X', '스페이스엑스', 'SpaceX'], FLY: ['파이어플라이 에어로스페이스', '~파이어플라이', '~Firefly'],
  JOBY: ['조비 에비에이션', '~조비', 'Joby'], ACHR: ['아처 에비에이션', '~아처'], VSAT: ['비아샛', '바이아샛'], RCAT: ['레드캣', '레드캣 홀딩스'],
  // 에너지·원전·전력
  SMR: ['뉴스케일', '뉴스케일 파워'], LEU: ['센트러스 에너지', '센트러스'], NNE: ['나노 뉴클리어', '나노 뉴클리어 에너지'], BWXT: ['BWXT', 'BWX 테크놀로지스'], FRMI: ['페르미 아메리카', '~페르미'], VST: ['비스트라', '비스트라 에너지'],
  CEG: ['콘스텔레이션 에너지', '컨스텔레이션 에너지', '~콘스텔레이션', '~컨스텔레이션', '~Constellation'], GEV: ['GE 버노바', 'GE 베르노바'], NRG: ['NRG 에너지', '~NRG'], TLN: ['탈렌 에너지', '탈렌'], PWR: ['콴타 서비스', '콴타 서비시스'], VRT: ['버티브', '버티브 홀딩스'],
  ETN: ['~이튼', '이튼 코퍼레이션', '~이턴'], PLUG: ['플러그 파워'], FCEL: ['퓨얼셀 에너지', '퓨얼셀'], ENPH: ['엔페이즈', '엔페이즈 에너지', '인페이즈'], SEDG: ['솔라엣지', '솔라엣지 테크놀로지스'], EOSE: ['이오스 에너지'], NEE: ['넥스트에라 에너지', '넥스트에라'],
  SO: ['서던 컴퍼니'], ED: ['콘솔리데이티드 에디슨', '콘에디슨', 'Con Edison'], BE: ['블룸 에너지'], XOM: ['엑슨 모빌', '엑손 모빌', 'Exxon'], OXY: ['옥시덴털 페트롤리엄', '옥시덴탈 페트롤리움', '옥시덴털', '옥시덴탈'], DVN: ['데본 에너지', '데번 에너지'],
  SLB: ['SLB', '슐럼버거', '슐룸베르거'], HAL: ['핼리버튼', '할리버튼', '할리버턴'], VLO: ['발레로 에너지', '발레로'], MPC: ['마라톤 페트롤리엄', '매러선 페트롤리엄'], LNG: ['셰니에르 에너지', '셰니에르', 'Cheniere'], FANG: ['다이아몬드백 에너지', '다이아몬드백'],
  SHEL: ['~쉘', '~셸'], BP: ['BP'], TTE: ['토탈에너지스', '토탈 에너지'], EQT: ['EQT 코퍼레이션', 'EQT Corp', 'EQT Corporation'], APA: ['~APA', 'APA 코퍼레이션'], EPD: ['엔터프라이즈 프로덕츠'],
  // 가상자산
  NBIS: ['네비우스', '네비우스 그룹'], CIFR: ['사이퍼 마이닝', '사이퍼 디지털', '~사이퍼'], HUT: ['허트8', '허트 8', '헛8'], BMNR: ['비트마인', '비트마인 이머전', 'BitMine'], MARA: ['마라 홀딩스', '마라톤 디지털', '~마라'], RIOT: ['라이엇 플랫폼스', '라이엇 플랫폼'],
  SBET: ['샤프링크', '샤프링크 게이밍'], CRCL: ['~서클', '서클 인터넷', '서클 인터넷 그룹', '써클 인터넷', '~Circle'], BTDR: ['비트디어', '비트디어 테크놀로지스'], HIVE: ['하이브 디지털'], BLSH: ['불리시', '불리쉬'], GEMI: ['제미니 스페이스 스테이션', '~제미니'],
  ETOR: ['이토로'],
  // 자동차
  F: ['포드', '포드 모터', '포드 자동차'], GM: ['GM', '제너럴 모터스'], TM: ['도요타', '토요타'], HMC: ['혼다', '혼다 모터'], LCID: ['루시드', '루시드 그룹', '루시드 모터스', '~Lucid'], PSNY: ['폴스타', 'Polestar'], FFAI: ['패러데이 퓨처', 'Faraday Future'], MBLY: ['모빌아이'], NIO: ['니오', 'Nio'],
  AUR: ['오로라 이노베이션'], CVNA: ['~카바나'], ORLY: ['오라일리 오토모티브', '오릴리 오토모티브'], HOG: ['할리 데이비슨', '할리 데이비드슨'], CHPT: ['차지포인트'],
  // 산업재·방산·운송
  GE: ['GE 에어로스페이스', '~GE'], RTX: ['~RTX', '레이시온'], LMT: ['록히드 마틴', 'Lockheed'], NOC: ['노스롭 그루먼', '노스럽 그러먼', '노스롭 그루만', '노스럽 그루먼', 'Northrop'], LHX: ['L3해리스', 'L3 해리스'], HII: ['헌팅턴 잉걸스'], AVAV: ['에어로바이런먼트', '에어로바이론먼트'],
  KTOS: ['크라토스 디펜스', '~크라토스', '~Kratos'], AXON: ['액손', '액슨', '액손 엔터프라이즈', '~Axon'], LDOS: ['레이도스'], SAIC: ['~SAIC'], BAH: ['부즈 앨런', '부즈 앨런 해밀턴', 'Booz Allen'], CACI: ['CACI'], PSN: ['~파슨스'], HWM: ['하우멧', '하우멧 에어로스페이스'],
  TDG: ['트랜스다임'], HON: ['허니웰', '하니웰', 'Honeywell'], CAT: ['캐터필러', '캐터필라'], DE: ['존 디어', '디어 앤 컴퍼니', '디어 앤드 컴퍼니', '~디어', 'John Deere'], MMM: ['3M', '쓰리엠'], EMR: ['에머슨 일렉트릭', '에머슨', '~Emerson'], PH: ['파커 하니핀'],
  ROK: ['로크웰 오토메이션', '록웰 오토메이션', '~Rockwell'], PCAR: ['팩카', '~파카'], GWW: ['WW 그레인저', '~그레인저', '~Grainger'], FAST: ['패스널', '패스테널'], JCI: ['존슨 콘트롤즈', '존슨 컨트롤즈', '존슨 컨트롤스'], OTIS: ['오티스 월드와이드', '~오티스'],
  IR: ['잉거솔 랜드', '잉가솔 랜드'], DOV: ['~도버'], SWK: ['스탠리 블랙 앤 데커', '스탠리 블랙앤드데커'], PPG: ['~PPG', 'PPG 인더스트리스'], UPS: ['UPS'], UNP: ['유니언 퍼시픽', '유니온 퍼시픽'], CSX: ['CSX'],
  UAL: ['유나이티드항공', '유나이티드 항공', '유나이티드 에어라인스'], DAL: ['델타항공', '델타 항공', '델타 에어라인스'], AAL: ['아메리칸항공', '아메리칸 항공', '아메리칸 에어라인스'], LUV: ['사우스웨스트항공', '사우스웨스트 항공', '~Southwest'],
  ALK: ['알래스카항공', '알래스카 항공', '알래스카 에어', 'Alaska Airlines'], JBLU: ['제트블루', 'JetBlue'], RYAAY: ['라이언에어'], EXPD: ['익스피다이터스', 'Expeditors'], CHRW: ['CH 로빈슨', 'C.H. 로빈슨'], JBHT: ['JB 헌트', 'J.B. Hunt'], ODFL: ['올드 도미니언', '~Old Dominion'], KNX: ['나이트 스위프트'],
  XPO: ['XPO'], HTZ: ['허츠', '허츠 글로벌'], CAR: ['에이비스', '에이비스 버짓'], MLM: ['마틴 마리에타'], VMC: ['벌칸 머티리얼즈', '벌컨 머티리얼즈'], DHI: ['DR 호튼', 'D.R. 호튼'], LEN: ['레나 코퍼레이션', '~레나', '레나르'],
  PHM: ['풀티그룹', '풀트그룹'], NVR: ['~NVR'],
  // 제약·바이오·의료
  LLY: ['일라이 릴리', '~릴리', '~Lilly'], JNJ: ['존슨 앤드 존슨', '존슨 앤 존슨', '존슨앤존슨', 'J&J'], MRK: ['머크', 'MSD'], BMY: ['브리스톨 마이어스 스큅', '브리스톨 마이어스', '~BMS'], AMGN: ['암젠', '앰젠'],
  GILD: ['길리어드', '길리어드 사이언스', '길리어드 사이언시스'], REGN: ['리제네론'], VRTX: ['버텍스', '버텍스 파마슈티컬스'], BNTX: ['바이오엔텍', '바이오앤텍'], GSK: ['GSK', '글락소스미스클라인'], TEVA: ['테바', '테바 제약', 'Teva'],
  TMO: ['써모 피셔', '서모 피셔', '써모피셔 사이언티픽', 'Thermo Fisher'], ABT: ['애보트', '~애벗', '애보트 래버러토리스'], SYK: ['~스트라이커'], EW: ['에드워즈 라이프사이언스', '에드워즈 라이프사이언시스'], BDX: ['벡톤 디킨슨', 'Becton Dickinson'], BAX: ['박스터 인터내셔널', '~박스터'],
  GEHC: ['GE 헬스케어'], ZBH: ['짐머 바이오메트'], DXCM: ['덱스콤', '덱스컴'], IDXX: ['아이덱스', '아이덱스 래버러토리스'], WAT: ['~워터스'], A: ['애질런트', '애질런트 테크놀로지스'], BIO: ['바이오라드', '바이오 래드'], IQV: ['아이큐비아'],
  PACB: ['퍼시픽 바이오사이언스', '팩바이오', 'PacBio'], UNH: ['유나이티드헬스', '유나이티드헬스 그룹', '유나이티드 헬스'], CVS: ['CVS 헬스', 'CVS'], CI: ['시그나', '시그나 그룹'], ELV: ['엘리밴스 헬스', '엘레반스 헬스'], CNC: ['센틴', '센텐'],
  MCK: ['매케슨', '맥케슨'], HCA: ['HCA 헬스케어'], LH: ['랩콥', '랩코프'], DGX: ['퀘스트 다이아그노스틱스', '퀘스트 진단'], HIMS: ['힘스 앤 허스', '힘스 앤드 허스'], TDOC: ['텔라닥', '텔라독', '텔라닥 헬스'], GH: ['가던트 헬스'],
  NTLA: ['인텔리아', '인텔리아 테라퓨틱스'], RXRX: ['리커전', '리커전 파마슈티컬스'], ALNY: ['앨나일람', '앨라일람', '알닐람'], INCY: ['인사이트 코퍼레이션', '~인사이트'], ONC: ['비원 메디슨', '비원메디슨스', '베이진'], SRPT: ['사렙타', '사렙타 테라퓨틱스'],
  MDGL: ['마드리갈', '마드리갈 파마슈티컬스', '매드리걸'], DNA: ['긴코 바이오웍스', '깅코 바이오웍스'], ZLAB: ['자이랩', '자이 랩'], TLRY: ['틸레이', '틸레이 브랜즈'],
  // 금융
  JPM: ['JP모건', 'JP 모건', 'JP모건체이스', 'JP모간'], BAC: ['뱅크오브아메리카', '뱅크 오브 아메리카', 'BofA'], WFC: ['웰스파고', '웰스 파고'], C: ['씨티그룹', '씨티'], GS: ['골드만삭스', '골드만 삭스', 'Goldman'], MS: ['모건스탠리', '모간스탠리', '모건 스탠리'],
  SCHW: ['찰스 슈왑', '슈왑', '~Schwab'], KKR: ['KKR'], APO: ['아폴로 글로벌', '아폴로 글로벌 매니지먼트', '~아폴로', '~Apollo'], ARES: ['아레스 매니지먼트', '~아레스', '~Ares'], AXP: ['아메리칸 익스프레스', '아멕스'], COF: ['캐피털 원', '캐피탈 원'], PNC: ['PNC', 'PNC 파이낸셜'],
  TFC: ['트루이스트', '트루이스트 파이낸셜'], BNY: ['BNY', 'BNY 멜론', '뱅크 오브 뉴욕 멜론'], 'BRK.B': ['버크셔 해서웨이', '버크셔', '~Berkshire'], MSCI: ['~MSCI'], CME: ['CME 그룹', '~CME'], ICE: ['인터컨티넨털 익스체인지', '인터컨티넨탈 익스체인지'], NDAQ: ['나스닥 Inc', 'Nasdaq Inc', 'Nasdaq, Inc'],
  CBOE: ['Cboe Global', '~CBOE', '~시카고옵션거래소'], CB: ['처브', '처브 그룹'], PGR: ['~프로그레시브'], PRU: ['푸르덴셜 파이낸셜', '프루덴셜 파이낸셜', '~푸르덴셜'], AIG: ['AIG'], AFL: ['애플랙', '아플락'],
  TRV: ['트래블러스', '트래블러스 컴퍼니스'], UBS: ['UBS'], HSBC: ['HSBC'], DB: ['도이체방크', '도이치뱅크', '도이치방크', '도이체뱅크', 'Deutsche Bank'], NU: ['누뱅크', '누 홀딩스', 'Nubank'], ITUB: ['이타우 우니방쿠', '이타우'], BBD: ['방쿠 브라데스쿠', '브라데스코'],
  SOFI: ['소파이', '소파이 테크놀로지스', '~SoFi'], AFRM: ['어펌', '어펌 홀딩스'], UPST: ['업스타트', '업스타트 홀딩스'], KLAR: ['클라르나'], CHYM: ['~차임', '차임 파이낸셜'], FIS: ['피델리티 내셔널 인포메이션 서비시스', '~FIS'], TOST: ['토스트 Inc', '~토스트'],
  BILL: ['빌 홀딩스', '빌닷컴'], WEX: ['WEX'], ADP: ['~ADP', '오토매틱 데이터'], WU: ['웨스턴 유니언', '웨스턴 유니온'], FIGR: ['피겨 테크놀로지', '피겨 테크놀로지 솔루션스'], BULL: ['위불', '웨불'], LPLA: ['LPL 파이낸셜'],
  IBKR: ['인터랙티브 브로커스', '인터랙티브 브로커즈'], RJF: ['레이먼드 제임스', '레이먼드 제임스 파이낸셜'], TROW: ['티 로우 프라이스', '티로프라이스', 'T. 로우 프라이스'], AMP: ['아메리프라이즈', '아메리프라이즈 파이낸셜'], FICO: ['페어 아이작', 'FICO'],
  EFX: ['에퀴팩스', '에퀴팩스'], VRSK: ['베리스크', '베리스크 애널리틱스'], CFG: ['시티즌스 파이낸셜', '시티즌스 파이낸셜 그룹'], HBAN: ['헌팅턴 뱅크셰어스', '헌팅턴 뱅코프', 'Huntington Bank'], FITB: ['피프스 서드', '피프스 서드 뱅코프'],
  // 소비·유통·식품
  SYY: ['Sysco'], TGT: ['~타깃', '~타겟'], LOW: ['로우스', '로우즈'], TJX: ['TJX', 'TJX 컴퍼니스'], ROST: ['로스 스토어스', '로스 스토어'], KSS: ['~콜스'], GAP: ['~갭'], CHWY: ['츄이'], GME: ['게임스톱', '게임스탑'],
  LULU: ['룰루레몬', '룰루레몬 애슬레티카'], DECK: ['데커스', '덱커스', '데커스 아웃도어'], ONON: ['온 홀딩', '온러닝'], TPR: ['~태피스트리'], VFC: ['VF 코퍼레이션', 'VF 코프', 'VF Corp'], LEVI: ['리바이 스트라우스', '리바이스', "Levi's"], UAA: ['언더아머'],
  PTON: ['펠로톤', '펠로턴'], CMG: ['치폴레', '치폴레 멕시칸 그릴', '치포틀레', '~Chipotle'], YUM: ['얌 브랜즈', '얌! 브랜즈', '얌 브랜드'], YUMC: ['얌 차이나', '얌차이나'], WEN: ['웬디스'], QSR: ['레스토랑 브랜즈', '레스토랑 브랜즈 인터내셔널'],
  CAVA: ['카바 그룹', '~카바', '~Cava'], PZZA: ['파파존스'], KO: ['코카콜라', '코카-콜라', 'Coca-Cola'], PEP: ['펩시코', '펩시'], KDP: ['큐리그 닥터 페퍼'], MNST: ['몬스터 베버리지', '몬스터 비버리지'], CELH: ['셀시어스', '셀시어스 홀딩스'],
  PG: ['P&G', '프록터 앤드 갬블', '프록터 앤 갬블'], CL: ['콜게이트 팜올리브', '콜게이트-팜올리브', '콜게이트'], CLX: ['클로락스', '크로락스'], MDLZ: ['몬델리즈', '몬델레즈'], CAG: ['콘아그라', '코나그라'], CPB: ['캠벨 수프', '캠벨스', '~캠벨'],
  TSN: ['타이슨 푸드', '타이슨 푸즈'], BG: ['번지 글로벌', '~번지'], ADM: ['ADM', '아처 대니얼스 미들랜드'], PM: ['필립모리스', '필립 모리스'], MO: ['알트리아', '알트리아 그룹'], BTI: ['~BAT', '브리티시 아메리칸 토바코'],
  STZ: ['컨스텔레이션 브랜즈', '콘스텔레이션 브랜즈'], BUD: ['AB인베브', 'AB 인베브', '앤하이저부시', '안호이저부시', 'Anheuser-Busch', 'AB InBev'], KVUE: ['켄뷰'], COTY: ['~코티'], MAR: ['메리어트 인터내셔널', '~메리어트', '~Marriott'], HLT: ['힐튼 월드와이드', '~힐튼', '~Hilton'],
  RCL: ['로열 캐리비안', '로얄 캐리비안', '로열캐리비언'], CCL: ['카니발 코퍼레이션', '~카니발'], NCLH: ['노르웨이지안 크루즈', '노르웨이지안 크루즈 라인'], MGM: ['MGM 리조트', 'MGM 리조츠'], WYNN: ['윈 리조트', '윈 리조츠'], AMC: ['~AMC', 'AMC 엔터테인먼트'],
  // 소재·통신·부동산
  FCX: ['프리포트 맥모란', '프리포트-맥모란'], NUE: ['뉴코어', '뉴코', '누코'], APD: ['에어 프로덕츠', 'Air Products'], DOW: ['다우 케미칼', '다우 Inc', 'Dow Inc', 'Dow Chemical'], ALB: ['앨버말', '앨버마를', '알버말'], MP: ['MP 머티리얼즈', 'MP 머티리얼스', '~MP'], SQM: ['SQM'],
  B: ['배릭 마이닝', '배릭 골드', '배릭', 'Barrick'], VALE: ['~발레'], BHP: ['BHP'], MOS: ['~모자이크'], CF: ['CF 인더스트리스'], BALL: ['볼 코퍼레이션'], KGC: ['킨로스', '킨로스 골드', 'Kinross'], WPM: ['휘튼 프레셔스 메탈스', '휘튼 프레셔스'],
  USAR: ['USA 레어 어스', 'USAR'], TMC: ['더 메탈스 컴퍼니', '~TMC'], UAMY: ['유나이티드 스테이츠 안티모니', 'US 안티모니'], T: ['AT&T'], VZ: ['버라이즌', '버라이존'], TMUS: ['T모바일', 'T-모바일', '티모바일', 'T-Mobile'], ERIC: ['에릭슨', 'Ericsson'],
  LUMN: ['루멘 테크놀로지스', '~루멘'], SONY: ['소니', '소니 그룹', 'Sony'], EQIX: ['에퀴닉스', '이퀴닉스'], DLR: ['디지털 리얼티', '디지털 리얼티 트러스트'], SPG: ['사이먼 프로퍼티', '사이먼 프로퍼티 그룹', '사이먼 프라퍼티'], VICI: ['VICI 프로퍼티스', '비치 프로퍼티스'],
  RELX: ['RELX'], PBR: ['페트로브라스', 'Petrobras'], DD: ['듀폰', 'DuPont'], AU: ['앵글로골드 아샨티', 'AngloGold'], NOK: ['노키아', 'Nokia'], EL: ['에스티 로더', 'Estee Lauder'], ULTA: ['울타 뷰티', 'Ulta'],
  DPZ: ['도미노 피자', "Domino's"], SJM: ['스머커', 'J.M. Smucker', '~Smucker'], ANT: ['앤트로픽', '앤스로픽', 'Anthropic'], CBRS: ['세레브라스', '세레브라스 시스템즈'], SERV: ['서브 로보틱스'], RR: ['리치테크 로보틱스', '리치텍 로보틱스'], GRRR: ['고릴라 테크놀로지'], NICE: ['NICE 시스템즈', 'NICE Ltd'],
  // 그 밖에 우리말 기사가 나오는 회사
  CG: ['칼라일', '칼라일 그룹'], TPG: ['TPG'], BN: ['브룩필드'], BAM: ['브룩필드 자산운용', '브룩필드 에셋 매니지먼트', '~브룩필드'], OWL: ['블루아울', '블루 아울 캐피털', '블루아울 캐피탈'], MUFG: ['미쓰비시 UFJ', '미쓰비시 UFJ 파이낸셜'],
  SMFG: ['미쓰이스미토모 파이낸셜', '스미토모 미쓰이', '스미토모 미쓰이 파이낸셜'], MFG: ['미즈호 파이낸셜', '미즈호'], NMR: ['노무라 홀딩스', '~노무라'], BCS: ['바클레이스', '바클레이즈'], SAN: ['산탄데르', '방코 산탄데르'], ING: ['ING 그룹'],
  HDB: ['HDFC 은행', 'HDFC 뱅크'], IBN: ['ICICI 은행', 'ICICI 뱅크'], RELY: ['레미틀리'], FOUR: ['시프트4 페이먼츠', '시프트4'], KLIC: ['쿨리케 앤 소파', '쿨리크 앤 소파', '쿨리크 앤드 소파'], ACLS: ['액셀리스', '액셀리스 테크놀로지스'],
  AEHR: ['에어 테스트 시스템즈', '에이어 테스트 시스템즈'], FORM: ['~폼팩터'], NVMI: ['~노바'], SLAB: ['실리콘 랩스', '실리콘 래버러토리스'], SITM: ['사이타임'], VSH: ['비셰이', '비쉐이', '비샤이'], MKSI: ['MKS 인스트루먼트', '~MKS'],
  IRDM: ['이리듐 커뮤니케이션스', '~이리듐', '~이리디움'], UMAC: ['언유주얼 머신스', '언유주얼 머신'], DPRO: ['드라간플라이', '드래건플라이'], FTI: ['테크닙 FMC', '테크닙'], NXT: ['넥스트파워', '넥스트래커', '넥스트트래커'], CSIQ: ['캐나디안 솔라', '캐네디언 솔라'],
  JKS: ['진코솔라', '징코솔라'], DQ: ['다코 뉴에너지', '다초 뉴에너지'], BLDP: ['발라드 파워', '발라드 파워 시스템즈'], AMSC: ['아메리칸 슈퍼컨덕터'], ASPI: ['ASP 아이소토프스', 'ASP 아이소토프'], POWL: ['파월 인더스트리스', '파웰 인더스트리스'],
  E: ['ENI', '~에니'], TRP: ['TC 에너지', '트랜스캐나다'], SU: ['선코어 에너지', '선코어'], PCG: ['PG&E', '퍼시픽 가스 앤드 일렉트릭'], HALO: ['할로자임', '할로자임 테라퓨틱스'], ARGX: ['아르젠엑스', '아르제넥스'], LEGN: ['레전드 바이오텍', '레전드 바이오'],
  EDIT: ['에디타스 메디신', '에디타스'], ARWR: ['애로우헤드', '애로헤드', '애로우헤드 파마슈티컬스'], IONS: ['아이오니스', '아이오니스 파마슈티컬스'], ABCL: ['앱셀레라', '압셀레라'], GPCR: ['스트럭처 테라퓨틱스', '스트럭쳐 테라퓨틱스'], ROIV: ['로이반트', '로이반트 사이언스'],
  BIOA: ['바이오에이지', '바이오에이지 랩스'], INO: ['이노비오', '이노비오 파마슈티컬스'], GRAL: ['~그레일'], BMRN: ['바이오마린'], EXEL: ['엑셀릭시스', '엑셀리시스'], RVMD: ['레볼루션 메디신', '레볼루션 메디슨'], JAZZ: ['재즈 파마슈티컬스', '재즈 파마'],
  NBIX: ['뉴로크린', '뉴로크린 바이오사이언스'], TAK: ['다케다제약', '다케다 약품', '다케다'], IOVA: ['아이오반스', '아이오밴스', '이오밴스'], SDGR: ['~슈뢰딩거', '~슈로딩거'], TMDX: ['트랜스메딕스'], RPRX: ['로열티 파마'], ELAN: ['엘란코'],
  FIVE: ['파이브 빌로우', '파이브 빌로'], DKS: ['딕스 스포팅 굿즈', '딕스 스포팅 구즈'], BBWI: ['배스 앤 바디웍스', '배스 앤드 바디웍스'], ANF: ['애버크롬비 앤 피치', '애버크롬비', '아베크롬비'], AEO: ['아메리칸 이글', '아메리칸 이글 아웃피터스'], WSM: ['윌리엄스 소노마', '윌리엄스-소노마'],
  BURL: ['벌링턴 스토어스', '벌링턴 스토어'], CAKE: ['치즈케이크 팩토리', '치즈케익 팩토리'], DRI: ['다든 레스토랑', '다든 레스토랑스'], H: ['하얏트 호텔', '~하얏트'], WH: ['윈덤 호텔', '윈덤 호텔스 앤 리조트'], UL: ['유니레버'], PHG: ['필립스', 'Philips'], BIRK: ['버켄스탁'], AS: ['아머 스포츠'],
  MKC: ['~맥코믹', '~매코믹'], LW: ['램 웨스턴'], TAP: ['몰슨 쿠어스'], GT: ['굿이어', '굿이어 타이어', 'Goodyear'], MGA: ['마그나 인터내셔널', '~마그나'], FUBO: ['푸보TV', '푸보티비'], WOOF: ['펫코', 'Petco'], REAL: ['더 리얼리얼', '리얼리얼'], WIX: ['윅스닷컴', '~윅스'], CHKP: ['체크포인트 소프트웨어', '~체크포인트'],
  ASAN: ['~아사나'], FSLY: ['패스틀리', '패슬리'], PD: ['페이저듀티', '페이져듀티'], BRZE: ['~브레이즈'], KVYO: ['클라비요', '클래비오'], MSI: ['모토로라 솔루션즈', '모토로라 솔루션스'], PAYC: ['페이컴', '페이컴 소프트웨어'], GNRC: ['제너락', '제네락'], J: ['제이콥스 솔루션스', '~제이콥스'],
  FLR: ['플루어', '플루오르'], ACM: ['에이컴', '애이콤'], FIX: ['컴포트 시스템즈', '컴포트 시스템스 USA'], EME: ['엠코 그룹', '~엠코'], STRL: ['스털링 인프라스트럭처', '스털링 인프라'], DY: ['다이컴 인더스트리스', '다이컴'], HEI: ['하이코', '헤이코'], TDY: ['텔레다인', '텔레다인 테크놀로지스'],
  TT: ['트레인 테크놀로지스', '트레인 테크놀로지'], WAB: ['왑텍', '웨스팅하우스 에어브레이크'], LII: ['레녹스 인터내셔널', '~레녹스'], SNA: ['스냅온'], SCCO: ['서던 코퍼'], TECK: ['텍 리소시스', '텍 리소스', '텍 리소시즈'], MT: ['아르셀로미탈'], SGML: ['시그마 리튬'], AG: ['퍼스트 마제스틱', '퍼스트 마제스틱 실버'],
  CDE: ['코어 마이닝', '쾨르 마이닝'], LYB: ['라이온델바젤', '라이온델바젤 인더스트리스'], EMN: ['이스트만 케미칼', '이스트먼 케미컬', '이스트만 케미컬'], CE: ['셀라니즈'], WY: ['웨어하우저', '와이어하우저'], SLI: ['스탠다드 리튬', '스탠더드 리튬'], ABAT: ['아메리칸 배터리 테크놀로지', '아메리칸 배터리'],
  AMPX: ['앰프리어스', '앰프리우스'], MVST: ['마이크로바스트', '마이크로배스트'], QMCO: ['퀀텀 코퍼레이션'], AEVA: ['아에바', '에바 테크놀로지스'], EVGO: ['EVgo', 'EV고'], WKHS: ['워크호스 그룹', '~워크호스'], EDU: ['신둥팡', '뉴 오리엔탈'], TAL: ['TAL 에듀케이션', '탈 에듀케이션'], MNSO: ['미니소'],
  HTHT: ['화주그룹', 'H월드 그룹'], YMM: ['만방그룹', '풀트럭 얼라이언스'], CBRE: ['CBRE 그룹', 'CBRE'], VOD: ['보다폰'], OMC: ['옴니콤'], TD: ['TD 은행', '토론토 도미니언 은행', 'TD 뱅크'], RY: ['캐나다왕립은행', '로열 뱅크 오브 캐나다'], EIX: ['에디슨 인터내셔널'], VG: ['벤처 글로벌'],
};
/** 널리 알려진 회사 가운데 종목 목록의 우리말 이름을 언론도 그대로 쓴다고 본 곳(310곳 가운데 139곳은 2026-12-25에 모은 제목에서 확인). 나머지 회사의 우리말 이름은 소리대로 옮긴 것이라 기사와 다를 때가 많다. */
const AS_LISTED = new Set([
  'TER ENTG ALAB ONTO RMBS APH CGNX CLS JBL WOLF AMBA SMTC ACMR CAMT WDC SNDK NTAP XRX GPRO GRMN SONO ADBE INTU NOW FTNT ZS OKTA S PATH WDAY ADSK SNPS INFY WIT MNDY HUBS GTLB DT SAIL VRSN GDDY',
  'FIG IT GLOB TTAN NTNX PINS RDDT DUOL ROKU TRIP BIDU XPEV NTES BILI ZTO IQ NYT CMCSA YELP CHGG BMBL ASTS PL GSAT ECHO ONDS OKLO CCJ UEC UUUU DNN NXE FSLR RUN FLNC QS ENVX SLDP DUK D AEP EXC',
  'XEL SRE PEG COP EOG KMI WMB OKE PSX BKR CNX RRC AR TPL ET CRWV IREN CLSK CORZ WULF APLD GLXY BTBT CAN ABTC STLA RACE KMX AZO GD TXT HONA ITW CMI WM RSG URI CARR ROP WHR FDX NSC BLDR TOL',
  'KBH SHW NVO ABBV BIIB AZN NVS SNY NVAX VTRS OGN PRGO DHR MDT BSX ISRG ALGN RMD PODD ZTS ILMN TXG HUM COR THC MOH UHS DVA OSCR NTRA VKTX SMMT CRSP BEAM TWST IBRX INSM BLK BX USB STT SPGI MCO',
  'ALL MET RKT FISV GPN PAYX MKTX ALLY SYF BEN IVZ TRU KEY RF MTB NTRS HD DG DLTR BBY KR M EBAY ETSY W CROX RL MAT HAS MCD SHAK SG BROS DNUT KMB CHD GIS KHC HSY HRL DEO BYND',
  'ELF HLF LVS DKNG NEM AA CLF STLD LIN ECL LAC AEM RIO NTR CTVA IP CENX PAAS HL FNV CRML GOLD CHTR LBTYA AMT CCI PLD O PSA WELL IRM VLN OUST SES TMQ CRUS TSEM',
  'SYNA MXL VECO EVTL SPIR EXE RIG ARRY LTBR HUBB MTZ CW ENB EQNR ETR DTE LYG BMO ALT NVCR SANA OCGN AXSM CYTK UTHR SOLV PEN FATE CAH CLOV DOCS TSCO URBN WING TXRH PLNT PENN CZR FLUT BWA APTV SFIX UPWK FRSH GEN TRMB XYL AME PNR LAR EXK RZLV VUZI KOPN MVIS BLNK STNE CTAS CPRT MHK SPHR',
].flatMap(line => line.split(' ')));
/** 종목 목록이나 등록 이름에서 나왔지만 언론에서는 다른 것을 뜻하는 이름: SYY(시스코)는 식자재 회사 Sysco이고 언론의 시스코는 Cisco다. 나스닥·다우·S&P는 지수다. News Corporation에서 남는 News, Popular, Inc.에서 남는 Popular는 이름이 아니고, 언론의 Quantum은 저장장치 회사가 아니라 양자컴퓨터다. */
const NOT_A_NAME = new Set(['시스코', '나이스', '나스닥', 'nasdaq', 'dow', 's&p', 'news', 'quantum', 'popular']);
/** 등록 이름을 줄이면 나오지만 언론에서는 사람·대학·다른 회사나 흔한 낱말인 영어 이름: Trump Media의 Trump, Duke Energy의 Duke("Duke's Mayo Bowl"), Motorola Solutions의 Motorola(휴대전화는 레노버). */
const NOT_SHORT = new Set('trump duke motorola quanta figure crispr match marathon oscar ross williams devon southern regions bit expand structure gorilla royalty serve solid tower enterprise vertical restaurant venture'.split(' '));
/**
 * 등록 이름이 통째로 흔한 낱말이거나 사람·지명·다른 단체의 이름인 회사: Fox, Ball, Popular, Dave, Waters, Dover, Reliance(인도 회사).
 * 이 이름은 회사 이름이 올 자리에 있을 때만 세고, 영어로는 Inc·Corp까지 붙여 찾는다(이름만으로도 이 회사 기사가 많이 나오는 Stryker·Tapestry·Lemonade는 ENGLISH_SEARCH). Visa·Target처럼 우리말 제목에 영문으로 적으면 늘 회사인 이름은 companyNewsRule.ts ENGLISH_WORDS에 있다.
 */
const ORDINARY_NAME = new Set([
  'FLEX FOX FOXA BALL QMCO COHR BLSH OUST CAN FRMI ALLT AMPL API ASST AWRE BAND BANR BNKK BPOP BPYPM BRZE CDZI CLFD CLMT CULP DAVE EXPO FLNT GAIA GRAL GRVY HAPN HLIT HROW HWKN IMMR INTZ LGO LINE MRBK MRLN',
  'NAKA NNBR NVMI PLXS POOL RGS ROOT SABR SCHL SEER SNAL SVIA SWRD TILE TORO TRON TROO VERX WWD AGX ALIT ALX ASH AYI BC BRC CBT CIA COMP CRI DLX DOV EBF FTS GFF GGG GHM HUN KEX KN LEA LMND LNN LRN MMS NEU',
  'NRDY OLN OSK PII PSN REF ROG ROL RS SR STEM SYK TDW TISI TPR UVV VATE WAT WHD WLK LODE REED SEB VNTG',
].flatMap(line => line.split(' ')));
/** 종목 코드와 이름이 같은 다른 회사가 언론에 더 자주 나오는 곳: 스웨덴 사모펀드 EQT, 국내 NICE그룹. */
const TICKER_IS_ANOTHER = new Set(['EQT', 'NICE']);
/** 등록 이름에서 뽑은 한 낱말 영어 이름을 제목 어디에서나 이 회사로 세는 곳. 나머지(Lilly, Tyson, SoFi, Ferrari)는 사람·경기장·흔한 낱말이기도 해서 회사 이름이 올 자리에서만 센다. */
const PLAIN_ENGLISH = new Set([
  'SWKS MRVL LITE KEYS VIAV STM NVTS AMKR MTSI STX LOGI ACN CRWD BBAI TTWO DOCN AKAM SPOT EXPE TCOM VIPS EH HSAI Z ZG OPEN BKSY SMR LEU VRT ENPH SEDG NEE HAL VLO LNG TTE NBIS BTDR ETOR TM HMC MBLY CHPT LHX LDOS HWM TDG HON DE',
  'FAST RYAAY GILD REGN IDXX A BIO IQV CI ELV LH TDOC NTLA ALNY SRPT TLRY AFL KLAR AMP LOW LULU CMG WEN CL CLX MDLZ CAG ADM MO CBRS RR XRX INFY WIT GLOB STLA SHW AZN NVS PRGO MDT INSM MKTX KR HRL DEO VZ',
  'BCS UL TAK EQNR HALO NVCR ARGX EXEL NBIX SYNA VSH MXL ACLS FTI RIG CSIQ BIRK DOCS UPWK FRSH TRMB LYB HUBB VOD TMDX MT WIX WY SNA PNR APTV CYTK LIN OGN JKS MNSO OMC SU TDY PAYC',
].flatMap(line => line.split(' ')));
/** 두 낱말이어도 다른 것을 뜻하는 이름: 도시, 대학, 경기장, 업종. */
const LOOSE_ENGLISH = new Set(['palo alto', 'red cat', 'american international', 'american electric', 'public service', 'space exploration', 'citizens financial', 'capital one', 'old dominion', 'raymond james', 'hewlett packard', 'new york times', 'brookfield asset', 'daqo new', 'american battery', 'iron mountain']);
/**
 * 영어로는 등록 이름으로 찾는 곳. 날마다 쓰는 상표와 사람·지명이기도 한 이름은 그 이름만으로 찾으면 다른 글에 회사 소식이 묻힌다.
 * 2026-12-25 이레치에서 "Lowe's"의 앞쪽 기사는 조명·할인·폐점 시각·야구 선수 이야기였고, "Lowe's Companies"는 상표 소송·실적·목표주가였다(Best Buy·PayPal·Spotify·Zillow·Honda·Verizon도 같았다).
 */
const REGISTERED_SEARCH = new Set([
  'SPOT EXPE SIRI WMG DIS LYV Z ZG TM HMC RIVN CHPT UAL AAL LUV ALK RYAAY RCL NCLH AXP MA PYPL HOOD COIN WU LOW LULU ANF BIRK EL HD BBY TSCO COST KR HRL WEN QSR CAKE KO PM UL',
  'UBER VZ LOGI GS WFC FITB DE GILD LIN HUBB',
].flatMap(line => line.split(' ')));
/** 영어로 찾을 때 등록 이름보다 맞는 이름. 언론은 'Advanced Micro Devices'나 'Maplebear'라고 쓰지 않는다. */
const ENGLISH_SEARCH: Record<string, string> = {
  AMD: 'AMD', IBM: 'IBM', MMM: '3M Company', BP: 'BP', TSM: 'TSMC', SPCX: 'SpaceX', NDAQ: 'Nasdaq Inc', DOW: 'Dow Inc', NWSA: 'News Corp', NWS: 'News Corp', BNY: 'BNY',
  TTD: 'The Trade Desk', TMC: 'The Metals Company', PBR: 'Petrobras', ERIC: 'Ericsson', DD: 'DuPont', NOK: 'Nokia', DB: 'Deutsche Bank', BDX: 'Becton Dickinson', SJM: 'J.M. Smucker', SQM: 'SQM', PHG: 'Koninklijke Philips',
  'BRK.B': 'Berkshire Hathaway', CART: 'Instacart', FOXA: 'Fox Corp', FOX: 'Fox Corp', BALL: 'Ball Corp', FLEX: 'Flex Ltd', COHR: 'Coherent Corp', QMCO: 'Quantum Corp', BN: 'Brookfield Corporation', VFC: 'VF Corp', PSNY: 'Polestar Automotive', FFAI: 'Faraday Future', PACB: 'PacBio',
  EXPD: 'Expeditors International', GT: 'Goodyear Tire', DQ: 'Daqo New Energy', BAM: 'Brookfield Asset Management', WOOF: 'Petco Health and Wellness', NYT: 'The New York Times Company', DELL: 'Dell Technologies', HPQ: 'HP Inc', ETN: 'Eaton Corporation',
  ZM: 'Zoom Communications', CHKP: 'Check Point Software', GSK: 'GSK', SAP: 'SAP', SLB: 'SLB', KKR: 'KKR', CSX: 'CSX', XPO: 'XPO', NIO: 'NIO', IREN: 'IREN', RELX: 'RELX', BWXT: 'BWXT',
  JPM: 'JPMorgan Chase', BCS: 'Barclays PLC', UNH: 'UnitedHealth Group', STX: 'Seagate Technology', TCOM: 'Trip.com Group', TAK: 'Takeda Pharmaceutical', MNSO: 'MINISO Group', HTHT: 'H World Group', VOD: 'Vodafone Group', EPD: 'Enterprise Products Partners',
  SYK: 'Stryker', TPR: 'Tapestry', LMND: 'Lemonade',
};

const compact = (name: string) => name.replace(/\s+/g, '').toLowerCase();
const hangul = (name: string) => /[가-힣]/.test(name);
/** 보통주가 아닌 증권(우선주·워런트·유닛·채권)의 이름에 붙는 말. */
const SECURITY = /\s*(?:\d+(?:\.\d+)?%|시리즈\s|유닛|(?:콜\s)?워런트|권리|보통주|[가-힣]*우선주|[가-힣]*채권|예탁|노트).*$/;
/** 등록 자료가 없는 종목의 영문 이름에 붙는 말: "APEX CRITICAL METALS CORP SPON ADS EACH REP 6 COM". */
const ENGLISH_SECURITY = /\s+(?:\d+(?:\.\d+)?%|SPON\b|AD[RS]\b|EACH REP|DEP SHS|UNITS?\b|ORD\b|CL(?:ASS)? [A-Z]\b|C\/WTS|NEW$).*$/i;
const LEGAL = /,?\s+(?:(?:&|and)\s+)?(?:Public Limited Company|Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|Limited|Ltd\.?|plc|p\.l\.c\.|N\.V\.|NV|S\.A\.|SA|SE|AG|A\/S|AB|ASA|SA\/NV|S\.p\.A\.|L\.P\.|LP|LLC|PBC|& Co\.?)$/i;
/** 떼어도 어느 회사인지 알 수 있는 끝말: NuScale Power → NuScale. */
const GENERIC = /[,&]?\s+(?:and |& )?(?:Group|Holdings?|Compan(?:y|ies)|Technolog(?:y|ies)|International|Systems?|Solutions|Services|Enterprises?|Industries|Brands|Networks?|Software|Semiconductors?|Therapeutics|Pharmaceuticals?|Pharma|Biosciences|Biotherapeutics|Biopharma|Bio|Sciences|Medical|Health|Healthcare|Energy|Power|Resources|Financial|Bancorp|Bancshares|Bankshares|Capital|Partners|Properties|Realty|Trust|REIT|Entertainment|Interactive|Platforms|Labs|Laboratories|Materials|Motors?|Airlines|Air Lines|Stores|Global|Worldwide|Communications|Digital|Media|Foods|Robotics|Aerospace|Aviation|Athletica|Products|Cruises|Resorts|Outdoor|Petroleum|Management|Corporation)$/i;
const strip = (name: string, tail: RegExp) => { let left = name.trim(); while (tail.test(left)) left = left.replace(tail, '').trim(); return left; };
/** 대문자로만 적힌 이름(KROGER → Kroger). 세 글자까지는 약자로 본다. */
const titleCase = (name: string) => name.replace(/[A-Z]{4,}/g, word => word[0] + word.slice(1).toLowerCase());

const pressNames = (symbol: string) => (PRESS[symbol] ?? []).map(name => ({ name: name.replace(/^~/, ''), careful: name.startsWith('~') }));

interface Row { korean: string; registered: string; bare: string; /** 끝말을 하나씩 뗀 이름들: United Airlines Holdings → United Airlines, United. */ shorter: string[]; common: boolean }
const rows = new Map<string, Row>();
/** 붙여 쓴 우리말 이름 → 그 회사의 보통주. */
const commons = new Map<string, string>();
/** 우선주·워런트·유닛·채권을 낸 회사의 보통주. 증권 이름이 더 붙은 것(스트래티지 스트래치)은 뒷말을 떼며 찾는다. 인수 목적 회사는 앞부분이 같은 다른 회사가 있어 그대로만 찾는다. */
const commonOf = (korean: string) => {
  const words = korean.split(' '), blank = /애퀴지션|인수|스팩|SPAC|ACQ|머저/.test(korean);
  for (let count = words.length; count > 0; count--) {
    const symbol = commons.get(compact(words.slice(0, count).join(' ')));
    if (symbol || blank) return symbol;
  }
};
/** 이름의 앞부분 → 그렇게 시작하는 회사들. 앞부분만 써도 한 회사인지 볼 때 쓴다. */
const starts = new Map<string, Set<string>>();
for (const stock of snapshot.stocks) {
  if (/\.K[SQ]$/.test(stock.symbol) || 'isEtp' in stock && stock.isEtp) continue;
  const stored = getStoredIndustry(stock.symbol).name;
  const registered = stored === stock.symbol || hangul(stored) ? titleCase(strip((stock.englishName ?? '').replace(ENGLISH_SECURITY, ''), LEGAL)) : stored;
  const bare = strip(strip(registered, LEGAL).replace(/\s*\([^)]*\)$/, ''), LEGAL).replace(/^The\s+/i, '');
  // 괄호 안의 말(ADR)과 주식의 종류(A·B)는 이름이 아니다.
  const description = stock.description.replace(/\s*\(.*$/, ''), korean = description.replace(SECURITY, '').replace(/\s[A-CK]$/, '').trim();
  const shorter: string[] = [];
  for (let left = bare; GENERIC.test(left);) shorter.push(left = left.replace(GENERIC, '').trim());
  const row = { korean, registered, bare, shorter, common: !SECURITY.test(description) };
  rows.set(stock.symbol, row);
  if (row.common && !commons.has(compact(korean))) commons.set(compact(korean), stock.symbol);
  const words = bare.toLowerCase().split(/\s+/);
  for (let count = 1; count <= words.length; count++) {
    const start = words.slice(0, count).join(' ');
    if (row.common) starts.set(start, (starts.get(start) ?? new Set()).add(compact(bare)));
  }
}
// 이름이 같으면 표에 있는 회사가 먼저다: '칼라일 파이낸스' 채권은 CSL(Carlisle)이 아니라 CG(Carlyle)의 것이다. 구글·폭스처럼 두 주식이 같은 이름을 쓰면 앞의 것을 따른다.
for (const symbol of Object.keys(PRESS).reverse()) for (const { name, careful } of pressNames(symbol)) if (!careful && rows.get(symbol)?.common) commons.set(compact(name), symbol);

export interface UsNewsNames {
  /** 첫 검색어(우리말 기사)와, 이 회사 기사가 없을 때 쓰는 둘째 검색어(영어 기사). */
  queries: string[];
  /** 제목 어디에 적혀 있어도 이 회사를 뜻하는 이름. */
  names: string[];
  /** 회사 이름이 올 자리에 적혔을 때만 이 회사를 뜻하는 이름. */
  careful: string[];
}

/** 지금까지 쓰던 이름: 등록 이름에서 Inc·Corp·Ltd만 뗀 것. */
const withoutInc = (name: string) => name.replace(/,?\s+(?:Inc\.?|Corporation|Corp\.?|Ltd\.?|Co\.,? Ltd\.?)$/i, '').trim();

/** 우선주·워런트·유닛·채권이면 그것을 낸 회사의 보통주. 언론 이름을 따로 정해 둔 종목(BBD)은 제 이름을 쓴다. */
export function usCommonStock(symbol: string): string | undefined {
  const row = rows.get(symbol);
  return row && !row.common && !PRESS[symbol] ? commonOf(row.korean) : undefined;
}

/** 미국 회사의 검색어와 이름. 우선주·워런트·유닛·채권은 보통주로 바꿔 부른다(usCommonStock). 종목 목록에도 표에도 없는 종목이면 없다. */
export function usNewsNames(symbol: string): UsNewsNames | undefined {
  const row = rows.get(symbol);
  // 보통주를 찾지 못한 증권은 종류만 뗀 이름으로 찾는다.
  if (row && !row.common && !PRESS[symbol]) return { queries: [`${row.korean} 주가`, `"${row.korean}"`], names: [row.korean], careful: [] };
  const press = pressNames(symbol), known = COMPANY_NEWS_ALIASES[symbol] ?? [];
  const found = new Map<string, { name: string; careful: boolean }>();
  const add = (name: string | undefined, careful = false) => {
    if (!name) return;
    const same = found.get(compact(name));
    if (!same) found.set(compact(name), { name, careful });
    // 띄어 쓴 표기로 만든 규칙이 붙여 쓴 것도 찾는다.
    else if (name.length > same.name.length) same.name = name;
  };
  for (const { name, careful } of press) add(name, careful);
  for (const name of [STOCK_KR[symbol], ...known, ...(ENGLISH_ARTICLE_NAMES[symbol] ?? [])]) add(name);
  const search = ENGLISH_SEARCH[symbol];
  add(search, ORDINARY_NAME.has(symbol) && !/\s/.test(search ?? ''));
  /** 종목 목록과 등록 이름에서 뽑은 이름. */
  const derive = (name: string | undefined, careful = false) => { if (name && !NOT_A_NAME.has(name.toLowerCase())) add(name, careful); };
  const asListed = AS_LISTED.has(symbol), wellKnown = asListed || press.length > 0 || !!STOCK_KR[symbol];
  // 덜 알려진 회사의 우리말 목록 이름은 쓰지 않는다. 언론에서는 다른 회사를 뜻할 때가 있다(RS의 릴라이언스는 인도 회사 이름이다).
  const listed = row && wellKnown && row.korean !== symbol && (asListed || compact(row.korean).length > 2) ? row.korean : undefined;
  let everyday: string | undefined;
  if (row) {
    derive(listed);
    const { bare, shorter } = row, today = withoutInc(row.registered);
    if (today !== symbol) derive(today, ORDINARY_NAME.has(symbol));
    if (ORDINARY_NAME.has(symbol)) for (const name of [row.registered.replace(/\.$/, ''), row.registered.replace(/[,.]/g, '')]) derive(name);
    // The Southern Company → Southern Company
    if (/^The\s+\S+\s/i.test(today)) derive(today.replace(/^The\s+/i, ''));
    if (compact(bare) === compact(symbol) && !TICKER_IS_ANOTHER.has(symbol)) derive(symbol, true);
    for (const name of [bare, ...shorter]) {
      if (compact(name) === compact(symbol) || NOT_SHORT.has(name.toLowerCase())) continue;
      // 덜 알려진 회사의 이름은 한 낱말로 줄이지 않는다(Jackson Financial, Washington Trust).
      if (name !== bare && (name.length < 3 || (starts.get(name.toLowerCase())?.size ?? 0) > 1 || !wellKnown && !/\s/.test(name))) continue;
      const phrase = /\s/.test(name), loose = LOOSE_ENGLISH.has(name.toLowerCase());
      if (phrase ? wellKnown && !loose : PLAIN_ENGLISH.has(symbol)) everyday = name;
      derive(name, phrase ? loose || !wellKnown && name !== bare : !PLAIN_ENGLISH.has(symbol));
    }
  }
  if (!found.size) return;
  const all = [...found.values()];
  const registered = row && withoutInc(row.registered);
  const first = press[0]?.name ?? STOCK_KR[symbol] ?? (asListed ? listed : undefined) ?? registered ?? symbol;
  // 이름이 종목 코드와 같거나 흔한 낱말이면 영어로는 Inc·Company까지 붙여 찾는다("PTC Inc.", "The Southern Company").
  const second = search ?? (REGISTERED_SEARCH.has(symbol) ? registered : undefined) ?? known.find(name => !hangul(name)) ?? ENGLISH_ARTICLE_NAMES[symbol]?.[0] ?? everyday ?? (registered === symbol || ORDINARY_NAME.has(symbol) ? row?.registered : registered) ?? first;
  return { queries: [`${first} 주가`, `"${second}"`], names: all.filter(item => !item.careful).map(item => item.name), careful: all.filter(item => item.careful).map(item => item.name) };
}

/** 널리 알려진 회사의 언론 이름. 다른 회사 기사의 주인공이 이 회사인지 볼 때 쓴다. 흔한 낱말이기도 한 이름은 넣지 않는다. */
export function usPressNames(): [string, string][] {
  const listed = [...AS_LISTED].flatMap(symbol => { const name = rows.get(symbol)?.korean; return name ? [[symbol, name] as [string, string]] : []; });
  return [...Object.keys(PRESS).flatMap(symbol => pressNames(symbol).filter(item => !item.careful).map(item => [symbol, item.name] as [string, string])), ...listed];
}
