'use client';
import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Modal } from './ui';

type Kind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: Kind; message: string }
export interface ConfirmOptions { title: string; message: string; confirmLabel?: string; danger?: boolean }
interface Pending extends ConfirmOptions { resolve: (ok: boolean) => void }
interface Api { toast: (k: Kind, m: string) => void; confirm: (o: ConfirmOptions) => Promise<boolean> }

const Ctx = createContext<Api | null>(null);

/** Toasts et boîte de confirmation partagés par toute l'application. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const nextId = useRef(1);

  const toast = useCallback((kind: Kind, message: string) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);
  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...o, resolve })), []);
  const answer = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'checkCircle' : 'info'} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
      <Modal
        open={!!pending}
        small
        title={pending?.title ?? ''}
        onClose={() => answer(false)}
        footer={
          <>
            <button className="btn" onClick={() => answer(false)}>Annuler</button>
            <button className={`btn ${pending?.danger ? 'danger solid' : 'primary'}`} onClick={() => answer(true)}>
              {pending?.confirmLabel ?? 'Confirmer'}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>{pending?.message}</p>
      </Modal>
    </Ctx.Provider>
  );
}

export function useToast() {
  const c = useContext(Ctx);
  return { success: (m: string) => c?.toast('success', m), error: (m: string) => c?.toast('error', m), info: (m: string) => c?.toast('info', m) };
}
export function useConfirm() {
  const c = useContext(Ctx);
  return (o: ConfirmOptions) => (c ? c.confirm(o) : Promise.resolve(window.confirm(o.message)));
}
export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : 'Erreur inconnue');
