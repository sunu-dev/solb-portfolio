/** Approved looks only. The assistant is always called 주비; `name` labels the look (새싹 주비, 강아지 주비).
 *  The full concept archive is kept under artifacts/. */
/** `image` is the 1254px original for next/image (which resizes it). `svgImage` is a 384px WebP for SVG <image>,
 *  which the browser downloads as is: the originals are 827KB/744KB and the header logo loaded one on every page. */
export const JOOBI_CHARACTERS = [
  { id: 'sprout', name: '새싹 주비', concept: 'F', image: '/illustrations/joobi/sprout-avatar-v1.png', svgImage: '/illustrations/joobi/sprout-rig-384.webp' },
  { id: 'dog', name: '강아지 주비', concept: 'D', image: '/illustrations/joobi/dog-avatar-v1.png', svgImage: '/illustrations/joobi/dog-384.webp' },
] as const;

export type JoobiCharacter = (typeof JOOBI_CHARACTERS)[number]['id'];
export const DEFAULT_JOOBI_CHARACTER: JoobiCharacter = 'sprout';

export function isJoobiCharacter(value: unknown): value is JoobiCharacter {
  return JOOBI_CHARACTERS.some(character => character.id === value);
}

export function getJoobiCharacter(value: JoobiCharacter) {
  return JOOBI_CHARACTERS.find(character => character.id === value) ?? JOOBI_CHARACTERS[0];
}
