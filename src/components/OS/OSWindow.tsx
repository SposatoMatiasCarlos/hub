import {useEffect, useRef, type ReactNode} from "react";
import {iconUrl} from "../../data/iconSet.ts";
import {useHub} from "../../HubContext.ts";
import "./OSWindow.css";

export interface WindowTabs<T extends string> {
    items: readonly T[];
    value: T;
    onChange: (tab: T) => void;
}

interface OSWindowProps<T extends string> {
    title: string;
    icon?: string;
    onClose: () => void;
    tabs?: WindowTabs<T>;
    /** Per i cruscotti, che hanno molto da mostrare: file e impostazioni ci si perderebbero dentro. */
    wide?: boolean;
    children: ReactNode;
}

/** La finestra sta davvero nello spazio 3D: è la scena a calcolarne posizione e prospettiva. */
function OSWindow<T extends string>({title, icon, onClose, tabs, wide, children}: OSWindowProps<T>) {

    const {world} = useHub();
    const element = useRef<HTMLElement>(null);

    useEffect(() => {
        world?.setWindow(element.current);
        return () => world?.setWindow(null);
    }, [world]);

    return (
        <section ref={element} className={`os-window${wide ? " os-window--wide" : ""}`} aria-label={title}>
            <header className="os-window__bar">
                <div className="os-window__title">
                    {icon && <img src={iconUrl(icon)} alt="" draggable={false}/>}
                    <h1>{title}</h1>
                </div>
                {tabs && (
                    <div className="segmented" role="tablist" aria-label={`Viste di ${title}`}>
                        {tabs.items.map(item => (
                            <button key={item} role="tab" aria-selected={tabs.value === item} onClick={() => tabs.onChange(item)}>{item}</button>
                        ))}
                    </div>
                )}
                <div className="os-window__end">
                    <button className="os-window__close" aria-label="Chiudi" title="Chiudi (Esc)" onClick={onClose}>
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                        </svg>
                    </button>
                </div>
            </header>
            <div className="os-window__body">{children}</div>
        </section>
    );
}

export default OSWindow;
