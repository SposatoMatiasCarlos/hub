import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";

export interface MenuAction {
    label: string;
    hint?: string;
    disabled?: boolean;
    danger?: boolean;
    onSelect: () => void;
}

export type MenuEntry = MenuAction | "separator";

interface ContextMenuProps {
    x: number;
    y: number;
    entries: MenuEntry[];
    onClose: () => void;
}

const stop = (event: {stopPropagation: () => void}) => event.stopPropagation();

/** Fuori dalla finestra 3D: dentro, "fixed" conterebbe dalla finestra e non dallo schermo. */
function ContextMenu({x, y, entries, onClose}: ContextMenuProps) {

    const element = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({left: x, top: y});

    useLayoutEffect(() => {
        const box = element.current!.getBoundingClientRect();
        setPosition({
            left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
            top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
        });
        element.current!.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({preventScroll: true});
    }, [x, y]);

    useEffect(() => {
        const close = () => onClose();
        window.addEventListener("pointerdown", close);
        window.addEventListener("blur", close);
        window.addEventListener("resize", close);
        return () => {
            window.removeEventListener("pointerdown", close);
            window.removeEventListener("blur", close);
            window.removeEventListener("resize", close);
        };
    }, [onClose]);

    return createPortal(
        <div
            ref={element}
            className="context-menu"
            role="menu"
            style={position}
            onPointerDown={stop}
            onClick={stop}
            onDoubleClick={stop}
            onContextMenu={event => {
                event.preventDefault();
                event.stopPropagation();
            }}
            onKeyDown={event => {
                event.stopPropagation();
                if (event.key === "Escape") {
                    onClose();
                    return;
                }
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const buttons = [...element.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
                const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                const step = event.key === "ArrowDown" ? 1 : -1;
                buttons[(index + step + buttons.length) % buttons.length]?.focus();
            }}
        >
            {entries.map((entry, i) => entry === "separator"
                ? <hr key={`separator-${i}`}/>
                : (
                    <button
                        key={entry.label}
                        role="menuitem"
                        disabled={entry.disabled}
                        className={entry.danger ? "context-menu__danger" : undefined}
                        onClick={() => {
                            onClose();
                            entry.onSelect();
                        }}
                    >
                        <span>{entry.label}</span>
                        {entry.hint && <kbd>{entry.hint}</kbd>}
                    </button>
                ))}
        </div>,
        document.body,
    );
}

export default ContextMenu;
