import { ArrowLeft, X } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import styles from './OverlayHeader.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> & {
  /** "{제목} 닫기" — the overlay's visible title followed by 닫기. */
  label: string;
  /** 'back' for a panel that fills the screen like a page (stock detail); 'close' for dialogs and sheets. */
  icon?: 'close' | 'back';
};

/** The one close control shared by every overlay header: 44px target, 22px icon, same color and hover. */
export default function OverlayCloseButton({ label, icon = 'close', className, type = 'button', ...rest }: Props) {
  const Icon = icon === 'back' ? ArrowLeft : X;
  return <button type={type} aria-label={label} className={className ? `${styles.close} ${className}` : styles.close} {...rest}>
    <Icon size={22} strokeWidth={2} aria-hidden="true" />
  </button>;
}
