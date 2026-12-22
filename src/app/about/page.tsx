import readingUI from '../../components/ui/ReadingUI.module.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import JoobiLockup from '@/components/brand/JoobiLockup';
import StockPicker from './StockPicker';
import AboutTelemetry from './AboutTelemetry';
import styles from './page.module.css';

const title = '주비 소개 — 내 주식을 이해하는 개인 주식비서';
const description = '내 종목의 변화, 주요 경제 발표, 어려운 투자 용어까지. 주식이 처음이어도 시장과 내 투자를 차근차근 이해하도록 주비가 함께해요.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: 'https://joobi.kr/about' },
  openGraph: {
    title,
    description,
    url: 'https://joobi.kr/about',
    type: 'website',
    locale: 'ko_KR',
    siteName: '주비',
    images: [{ url: 'https://joobi.kr/opengraph-image', width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: ['https://joobi.kr/opengraph-image'],
  },
};

const questions = [
  {
    question: '주식을 처음 시작했는데 쓸 수 있나요?',
    answer: '네. 종목 코드나 경제 용어를 미리 알 필요 없어요. 회사 이름으로 종목을 찾고, 낯선 발표는 용어의 뜻부터 차근차근 읽을 수 있어요. 먼저 샘플 화면으로 둘러봐도 좋아요.',
  },
  {
    question: '증권사 계좌를 연결해야 하나요?',
    answer: '계좌를 연결하지 않아도 돼요. 보유·관심 종목을 직접 등록해 확인하는 방식이에요. 주식을 사고파는 거래는 이용 중인 증권사에서 진행해요.',
  },
  {
    question: '모든 뉴스가 내 종목에 미치는 영향을 분석하나요?',
    answer: '현재는 주요 경제 발표의 의미와 영향이 전달되는 과정, 금리·물가·환율·실적의 배경 설명을 제공해요. 등록한 종목과 함께 살펴볼 수 있지만, 모든 뉴스의 원인이나 특정 종목의 수혜·피해를 자동으로 판정하지는 않아요.',
  },
  {
    question: '지금 가입할 수 있나요?',
    answer: '네. 초대 코드 없이 카카오 계정으로 바로 가입할 수 있고, 지금은 무료 베타라 비용이 들지 않아요. 가입할 때 성인 확인과 필수 동의를 거쳐요. 가입 전에도 주비 리포트와 샘플 화면을 둘러볼 수 있어요.',
  },
];

const benefits = [
  '고른 종목을 저장해 휴대폰과 컴퓨터에서 함께 봐요',
  '주비에게 하루 15번까지 물어볼 수 있어요',
  '아침 소식과 정한 가격에 닿았을 때 알림을 켤 수 있어요',
];

export default function AboutPage() {
  return (
    <div className={styles.page}>
      <AboutTelemetry />
      <a href="#about-main" className={styles.skipLink}>본문으로 바로가기</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand} aria-label="주비 홈">
            <JoobiLockup variant="header" />
          </Link>
          <nav aria-label="서비스 소개" className={styles.headerNav}>
            <a href="#more" className={styles.navLink}>더 둘러보기</a>
            <a href="#getting-started" className={styles.navLink}>이용 안내</a>
            <Link href="/?view=insights" className={styles.headerAction}>주비 열기 <ArrowRight size={16} aria-hidden="true" /></Link>
          </nav>
        </div>
      </header>

      <main id="about-main">
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="about-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span className={styles.brandDot} aria-hidden="true" /> 개인 주식비서, 주비</p>
            <h1 id="about-title" className={styles.title}>
              <span>내 주식이 궁금할 때,</span>
              <span>주비에게.</span>
            </h1>
            <p className={styles.heroDescription}>종목만 고르면 오늘 가격이 어땠는지,<br className={styles.desktopBreak} /> 어떤 기사가 나왔는지, 다음 실적 발표는 언제인지<br className={styles.desktopBreak} /> 쉬운 말로 챙겨 드려요.</p>
            <p className={styles.actionNote}>가입하지 않아도 지금 바로 해 볼 수 있어요.</p>
          </div>
          <StockPicker />
        </section>

        <section id="more" className={styles.trySection} aria-labelledby="more-title">
          <div className={styles.container}>
            <div className={styles.sectionHeading}>
              <p className={styles.eyebrow}>주비 안에서 더</p>
              <h2 id="more-title">가입하기 전에<br />더 둘러봐도 좋아요.</h2>
            </div>
            <div className={styles.tryGrid}>
              <article className={styles.tryCard}>
                <span className={styles.tryNumber}>01</span>
                <h3>내 주식 화면 미리 보기</h3>
                <p>보유 종목과 손익, 오늘 바뀐 점이 어떻게 보이는지 예시 종목으로 먼저 둘러봐요.</p>
                <Link href="/?sample=1" className={styles.textLink}>예시로 둘러보기 <ArrowRight size={18} aria-hidden="true" /></Link>
              </article>
              <article className={styles.tryCard}>
                <span className={styles.tryNumber}>02</span>
                <h3>어려운 발표 풀어 읽기</h3>
                <p>금리·물가 같은 발표가 무슨 뜻이고, 회사와 내 주식까지 어떻게 이어지는지 차근차근 읽어요.</p>
                <Link href="/?view=insights&guide=rates" className={styles.textLink}>금리 해설 읽어 보기 <ArrowRight size={18} aria-hidden="true" /></Link>
              </article>
              <article className={styles.tryCard}>
                <span className={styles.tryNumber}>03</span>
                <h3>주비에게 물어보기</h3>
                <p>궁금한 걸 그대로 물어보세요. 가입하기 전에도 하루 한 번 물어볼 수 있어요. 처음 물을 때 성인인지 확인해요.</p>
                <Link href="/?ask=1" className={styles.textLink}>주비에게 물어보기 <ArrowRight size={18} aria-hidden="true" /></Link>
              </article>
            </div>
          </div>
        </section>

        <section id="getting-started" className={styles.startSection} aria-labelledby="start-title">
          <div className={`${styles.container} ${styles.startInner}`}>
            <div className={styles.startCopy}>
              <p className={styles.eyebrow}>써 보고 마음에 들면</p>
              <h2 id="start-title">가입하면<br />이어서 할 수 있어요.</h2>
              <ul className={styles.featureList}>
                {benefits.map(item => <li key={item}><Check size={18} aria-hidden="true" /> {item}</li>)}
              </ul>
              <div className={styles.actions}>
                <Link href="/?signup=1" className={styles.primary}>카카오로 무료 시작하기 <ArrowRight size={19} aria-hidden="true" /></Link>
              </div>
              <p className={styles.actionNote}>무료 · 증권사 계좌 연결 없음 · 가입할 때 성인 확인과 필수 동의를 거쳐요.</p>
            </div>
            <div className={styles.faq}>
              <h3>시작 전에 궁금한 점</h3>
              {questions.map(({ question, answer }) => (
                <details key={question} className={styles.faqItem}>
                  <summary className={readingUI.disclosure}>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className={`${styles.container} ${styles.footer}`}>
        <div className={styles.footerTop}>
          <div><JoobiLockup variant="header" /><p>내 주식을 이해하는 개인 주식비서</p></div>
          <nav aria-label="서비스 안내" className={styles.footerLinks}>
            <Link href="/help">이용 도움말</Link>
            <Link href="/terms">이용약관</Link>
            <Link href="/privacy">개인정보처리방침</Link>
          </nav>
        </div>
        <p className={styles.footerNote}>주비는 투자 정보를 이해하도록 돕는 서비스예요. 정보의 기준 시점과 출처를 확인하고, 투자 판단은 신중하게 해주세요.</p>
      </footer>
    </div>
  );
}
