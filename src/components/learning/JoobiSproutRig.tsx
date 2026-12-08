/** Splits the approved sprout portrait into body, two leaves and a vector face at render time.
 *  The PNG itself is never redrawn; each caller animates the parts with its own class names. */
type Part = 'body' | 'leftLeaf' | 'rightLeaf' | 'face' | 'eyes' | 'leftEye' | 'rightEye' | 'smile' | 'worry' | 'brows';
export type SproutRigClasses = Partial<Record<Part, string>>;

export const SPROUT_IMAGE = '/illustrations/joobi/sprout-avatar-v1.png';
/** SVG <image> skips Next's image optimizer, so the rig uses a 384px WebP of the same portrait (largest use is
 *  128px). The original 1254px PNG is 827KB and was downloaded on every first visit (2026-12-08). */
export const SPROUT_RIG_IMAGE = '/illustrations/joobi/sprout-rig-384.webp';

export default function JoobiSproutRig({ id, classes }: { id: string; classes: SproutRigClasses }) {
  const ref = (name: string) => `url(#${id}-${name})`;
  // Drawn in the original 1254-unit space so the clip paths and face still line up.
  const portrait = <image href={SPROUT_RIG_IMAGE} width="1254" height="1254" />;
  return <>
    <defs>
      <clipPath id={`${id}-body`}><path d="M0 480L560 480L650 460L760 465L1254 480V1254H0Z" /></clipPath>
      <clipPath id={`${id}-left`}><path d="M0 0H665L680 480H0Z" /></clipPath>
      <clipPath id={`${id}-right`}><path d="M665 0H1254V465L680 480L665 400Z" /></clipPath>
      <radialGradient id={`${id}-face`} cx="52%" cy="32%" r="75%"><stop stopColor="#f9ecda" /><stop offset=".65" stopColor="#f1e1c9" /><stop offset="1" stopColor="#deceb3" /></radialGradient>
      <linearGradient id={`${id}-eye`} x2=".6" y2="1"><stop stopColor="#645341" /><stop offset="1" stopColor="#42392d" /></linearGradient>
    </defs>
    <g className={classes.body}>
      <g className={classes.leftLeaf}><g clipPath={ref('left')}>{portrait}</g></g>
      <g className={classes.rightLeaf}><g clipPath={ref('right')}>{portrait}</g></g>
      <g clipPath={ref('body')}>{portrait}</g>
      <path d="M363 797C363 669 531 567 690 567C843 567 946 675 943 790C942 910 812 1001 650 1001C484 1001 358 936 363 797Z" fill={ref('face')} />
      <g className={classes.face} fill={ref('eye')}>
        <g className={classes.eyes}>
          <ellipse className={classes.leftEye} cx="551" cy="761" rx="28" ry="50" />
          <ellipse className={classes.rightEye} cx="781" cy="761" rx="28" ry="50" />
        </g>
        <path className={classes.smile} d="M635 824Q666 855 699 824" fill="none" stroke={ref('eye')} strokeWidth="18" strokeLinecap="round" />
        <path className={classes.worry} d="M640 842Q666 824 692 842" fill="none" stroke={ref('eye')} strokeWidth="15" strokeLinecap="round" />
        <g className={classes.brows} fill="none" stroke={ref('eye')} strokeWidth="12" strokeLinecap="round"><path d="M521 694L560 681" /><path d="M771 681L810 694" /></g>
      </g>
    </g>
  </>;
}
