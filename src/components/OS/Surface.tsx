import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {playSound} from "../../audio.ts";
import {useHub} from "../../HubContext.ts";
import "./Surface.css";

interface SurfaceProps {
    /** L'icona da cui nasce e in cui torna. Viene cercata al momento, perché può essere cambiata. */
    origin: () => Element | null;
    onClosed: () => void;
    title: ReactNode;
    /** Pulsanti accanto alla X. */
    actions?: ReactNode;
    children: ReactNode;
}

const OPEN_MS = 260;
const CLOSE_MS = 170;
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const stop = (event: {stopPropagation: () => void}) => event.stopPropagation();

/** Trasformazione che fa coincidere la superficie con il rettangolo dell'icona. */
function iconTransform(surface: DOMRect, icon: DOMRect): string {
    const x = icon.left - surface.left;
    const y = icon.top - surface.top;
    return `translate(${x}px, ${y}px) scale(${icon.width / surface.width}, ${icon.height / surface.height})`;
}

/** File o app aperti: si ingrandiscono dall'icona animando solo transform e opacità, per restare fluidi. */
function Surface({origin, onClosed, title, actions, children}: SurfaceProps) {

    const {world} = useHub();
    const element = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const [settled, setSettled] = useState(false);
    const closing = useRef(false);

    useLayoutEffect(() => {
        const surface = element.current!;
        const icon = origin();
        playSound("open");
        surface.focus({preventScroll: true});
        if (!icon || reducedMotion()) {
            setSettled(true);
            world?.setPaused(true);
            return;
        }
        const animation = surface.animate(
            [
                {transform: iconTransform(surface.getBoundingClientRect(), icon.getBoundingClientRect()), borderRadius: "40%", opacity: 0.4},
                {transform: "none", borderRadius: "22px", opacity: 1},
            ],
            {duration: OPEN_MS, easing: "cubic-bezier(0.2, 0.9, 0.22, 1)"},
        );
        content.current?.animate([{opacity: 0}, {opacity: 1}], {duration: OPEN_MS * 0.7, delay: OPEN_MS * 0.25, easing: "ease-out", fill: "backwards"});
        animation.onfinish = () => {
            setSettled(true);
            world?.setPaused(true);
        };
        return () => animation.cancel();
        // L'animazione d'apertura parte una volta sola, al montaggio.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true;
        playSound("close");
        world?.setPaused(false);
        setSettled(false);
        const surface = element.current!;
        const icon = origin();
        if (!icon || reducedMotion()) {
            onClosed();
            return;
        }
        const animation = surface.animate(
            [
                {transform: "none", borderRadius: "22px", opacity: 1},
                {transform: iconTransform(surface.getBoundingClientRect(), icon.getBoundingClientRect()), borderRadius: "40%", opacity: 0},
            ],
            {duration: CLOSE_MS, easing: "cubic-bezier(0.5, 0, 0.8, 0.4)", fill: "forwards"},
        );
        animation.onfinish = onClosed;
    }, [origin, onClosed, world]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            // Con un dialogo aperto sopra, Esc chiude prima quello.
            if (event.key === "Escape" && !document.querySelector(".dialog")) close();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [close]);

    useEffect(() => () => world?.setPaused(false), [world]);

    // Sta nel portale ma React fa risalire gli eventi all'esplora file: qui si fermano.
    return createPortal(
        <div
            ref={element}
            className={`surface${settled ? " surface--settled" : ""}`}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key === "Escape" && !document.querySelector(".dialog")) close();
            }}
            onPointerDown={stop}
            onClick={stop}
            onDoubleClick={stop}
            onContextMenu={stop}
            onDragStart={stop}
            onDragOver={stop}
            onDragLeave={stop}
            onDrop={stop}
        >
            <header className="surface__bar">
                <div className="surface__title">{title}</div>
                {actions && <div className="surface__actions">{actions}</div>}
                <button className="surface__close" onClick={close} aria-label="Chiudi" title="Chiudi (Esc)">
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                    </svg>
                </button>
            </header>
            <div ref={content} className="surface__content">{children}</div>
        </div>,
        document.body,
    );
}

export default Surface;
