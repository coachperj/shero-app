import { useEffect, type ReactNode } from 'react';
import Icon from './Icon';

// Bottom sheet on phones, centred panel on computers.
export default function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [onClose]);
  return <div className="scrim" onClick={onClose}>
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
      <div className="dialog-h"><b>{title}</b><button className="btn ghost sm icon" aria-label="Close" onClick={onClose}><Icon name="x" size={16} /></button></div>
      <div className="dialog-b">{children}</div>
      {footer && <div className="dialog-f">{footer}</div>}
    </div>
  </div>;
}
