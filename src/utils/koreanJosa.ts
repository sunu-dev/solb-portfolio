/**
 * 한국어 조사 자동 선택 유틸
 *
 * 단어 끝 글자의 받침(종성) 유무를 판단해 올바른 조사를 반환.
 * 동적으로 만들어지는 한국어 텍스트에서 "투자자이" 같은 잘못된 조사 결합 방지.
 *
 * 사용 예:
 *   `${nameKr}${iGa(nameKr)} 자주 보는` // "성장 투자자가 자주 보는"
 *   `${pattern}${eulReul(pattern)} 형성` // "골든크로스를 형성"
 */

/** 한글 음절 범위 */
const HANGUL_SYLLABLE_START = 0xac00;
const HANGUL_SYLLABLE_END = 0xd7a3;

/** 마지막 소리의 받침: 없음 · ㄹ · 그 밖의 받침 ('으로/로'는 ㄹ을 받침 없음처럼 다룬다) */
type Batchim = 'none' | 'rieul' | 'other';

/** 숫자 한 자리를 읽은 소리: 영·일·이·삼·사·오·육·칠·팔·구 */
const DIGIT_BATCHIM: readonly Batchim[] = ['other', 'rieul', 'none', 'other', 'none', 'none', 'other', 'rieul', 'rieul', 'none'];

/**
 * 숫자를 소리 내어 읽었을 때 마지막 음절의 받침.
 * 500 → 오백(ㄱ), 2000 → 이천(ㄴ), 25/50 → … 오십(ㅂ), 3.5 → 삼 점 오(없음), 10000 → 만(ㄴ).
 */
function numberBatchim(token: string): Batchim {
  const [integer, fraction] = token.replace(/,/g, '').split('.');
  if (fraction) return DIGIT_BATCHIM[Number(fraction[fraction.length - 1])];
  const digits = integer.replace(/^0+(?=\d)/, '');
  if (/^0+$/.test(digits)) return 'other'; // 영
  const zeros = digits.length - digits.replace(/0+$/, '').length;
  if (zeros === 0) return DIGIT_BATCHIM[Number(digits[digits.length - 1])];
  if (zeros <= 11) return 'other';   // 십(ㅂ)·백(ㄱ)·천(ㄴ)·만(ㄴ)·억(ㄱ)
  if (zeros <= 15) return 'none';    // 조
  return 'other';                    // 경(ㅇ)
}

/**
 * 영문으로 끝나는 말. 대문자로 끝나면 약어처럼 글자 이름으로 읽는다(L 엘, M 엠, N 엔, R 알만 받침).
 * 소문자 단어는 흔한 끝소리만 본다(-ng/-m/-n, -l, -k/-q/-ck/-p/-t). 그 밖은 받침 없음.
 */
function latinBatchim(word: string): Batchim {
  const last = word[word.length - 1];
  if (/[A-Z]/.test(last)) return last === 'L' || last === 'R' ? 'rieul' : last === 'M' || last === 'N' ? 'other' : 'none';
  if (/ng$/i.test(word) || /[mn]$/.test(word)) return 'other';
  if (/l$/.test(word)) return 'rieul';
  if (/(?:ck|[kqpt])$/.test(word)) return 'other';
  return 'none';
}

/** 읽을 때의 마지막 받침. 괄호 속 보충 설명·따옴표·문장부호는 건너뛰고 앞말을 본다. */
function finalBatchim(word: string): Batchim {
  let text = (word ?? '').trim();
  // "삼성전자(005930)", "주가[원]"처럼 뒤에 붙은 괄호는 읽는 말이 아니다.
  for (let previous = ''; previous !== text;) {
    previous = text;
    text = text.replace(/\s*[(\[（［][^()\[\]（）［］]*[)\]）］]$/, '').replace(/[\s'"“”‘’「」『』.,!?·…~]+$/, '');
  }
  if (!text) return 'none';
  if (/%p$/i.test(text) || text.endsWith('%')) return 'none'; // 퍼센트·퍼센트포인트
  const number = text.match(/\d[\d,]*(?:\.\d+)?$/);
  if (number) return numberBatchim(number[0]);
  const lastChar = text[text.length - 1];
  const code = lastChar.charCodeAt(0);
  if (code >= HANGUL_SYLLABLE_START && code <= HANGUL_SYLLABLE_END) {
    const final = (code - HANGUL_SYLLABLE_START) % 28;
    return final === 0 ? 'none' : final === 8 ? 'rieul' : 'other';
  }
  // 한글 자음 하나(ㄱ~ㅎ)로 끝나면 그 자음을 받침처럼 읽는다.
  if (code >= 0x3131 && code <= 0x314e) return lastChar === 'ㄹ' ? 'rieul' : 'other';
  const latin = text.match(/[A-Za-z]+$/);
  if (latin) return latinBatchim(latin[0]);
  return 'none';
}

/**
 * 단어의 끝소리에 받침(종성)이 있는지 판단.
 * 한글은 글자로, 숫자·영문 약어는 소리 내어 읽은 대로 판단한다("S&P 500" → 오백 → 받침 있음).
 */
export function hasJongseong(word: string): boolean {
  if (!word) return false;
  return finalBatchim(word) !== 'none';
}

/** 끝소리가 'ㄹ' 받침인지 (도구격 조사 '으로/로' 판단용) */
function hasRieulJongseong(word: string): boolean {
  if (!word) return false;
  return finalBatchim(word) === 'rieul';
}

/** 주격/보격 조사: 받침 있으면 '이', 없으면 '가' */
export function iGa(word: string): string {
  return hasJongseong(word) ? '이' : '가';
}

/** 보조사: 받침 있으면 '은', 없으면 '는' */
export function eunNeun(word: string): string {
  return hasJongseong(word) ? '은' : '는';
}

/** 목적격 조사: 받침 있으면 '을', 없으면 '를' */
export function eulReul(word: string): string {
  return hasJongseong(word) ? '을' : '를';
}

/** 접속 조사: 받침 있으면 '과', 없으면 '와' */
export function gwaWa(word: string): string {
  return hasJongseong(word) ? '과' : '와';
}

/** 도구/방향 조사: 받침 없거나 'ㄹ' 받침이면 '로', 그 외 '으로' */
export function euroRo(word: string): string {
  if (!word) return '로';
  if (!hasJongseong(word)) return '로';
  if (hasRieulJongseong(word)) return '로';
  return '으로';
}

/** 서술격 끝맺음: 받침 있으면 '이에요', 없으면 '예요' ("정답은 S&P 500이에요", "정답은 ETF예요") */
export function ieyoYeyo(word: string): string {
  return hasJongseong(word) ? '이에요' : '예요';
}

/** 한국어 단어 + 주격 조사를 한 번에 (자주 쓰는 패턴 헬퍼) */
export function withIGa(word: string): string {
  return word + iGa(word);
}

/** 한국어 단어 + 보조사 */
export function withEunNeun(word: string): string {
  return word + eunNeun(word);
}

/** 한국어 단어 + 목적격 조사 */
export function withEulReul(word: string): string {
  return word + eulReul(word);
}
