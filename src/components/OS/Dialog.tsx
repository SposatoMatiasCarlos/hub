import {useEffect, useRef, type ReactNode} from "react";
import {createPortal} from "react-dom";
import "./Dialog.css";

interface DialogProps {
    title: string;
    onClose: () => void;
    children: ReactNode;
    /** Pulsanti in basso, allineati a destra. */
    actions?: ReactNode;
    wide?: boolean;
    /** Per una vista intera, con grafici e tabelle affiancati. */
    xl?: boolean;
}

const stop = (event: {stopPropagation: () => void}) => event.stopPropagation();

/** Finestra di dialogo. Sta fuori dalla finestra 3D e non lascia passare eventi a ciò che ha sotto. */
function Dialog({title, onClose, children, actions, wide, xl}: DialogProps) {

    const card = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        if (!card.current?.contains(document.activeElement)) card.current?.focus();
        return () => previous?.focus?.({preventScroll: true});
    }, []);

    return createPortal(
        <div
            className="dialog"
            onPointerDown={event => {
                event.stopPropagation();
                if (event.target === event.currentTarget) onClose();
            }}
            onClick={stop}
            onDoubleClick={stop}
            onContextMenu={event => {
                event.stopPropagation();
                event.preventDefault();
            }}
            onDragOver={stop}
            onDrop={stop}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key === "Escape") onClose();
            }}
        >
            <div ref={card} className={`dialog__card${xl ? " dialog__card--xl" : wide ? " dialog__card--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
                <header className="dialog__head">
                    <h2>{title}</h2>
                    <button className="dialog__close" aria-label="Chiudi" onClick={onClose}>
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                        </svg>
                    </button>
                </header>
                <div className="dialog__body">{children}</div>
                {actions && <footer className="dialog__actions">{actions}</footer>}
            </div>
        </div>,
        document.body,
    );
}

interface ConfirmProps {
    title: string;
    children: ReactNode;
    confirm: string;
    danger?: boolean;
    onConfirm: () => void;
    onClose: () => void;
}

export function ConfirmDialog({title, children, confirm, danger, onConfirm, onClose}: ConfirmProps) {
    return (
        <Dialog
            title={title}
            onClose={onClose}
            actions={(
                <>
                    <button className="gel-button" onClick={onClose}>Annulla</button>
                    <button
                        autoFocus
                        className={`gel-button ${danger ? "gel-button--danger" : "gel-button--primary"}`}
                        onClick={() => {
                            onClose();
                            onConfirm();
                        }}
                    >
                        {confirm}
                    </button>
                </>
            )}
        >
            {children}
        </Dialog>
    );
}

export default Dialog;
