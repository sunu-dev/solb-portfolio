/** 검색 엔진이 읽는 구조화 정보. '<'를 바꿔 script 밖으로 새지 않게 한다(Next.js json-ld 안내). */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
