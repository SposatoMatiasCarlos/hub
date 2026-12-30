import {useEffect, useState} from "react";
import {iconUrl} from "../../data/iconSet.ts";
import {useHub} from "../../HubContext.ts";
import {FILES_PAGE, HOME_PAGE, SETTINGS_SECTION, type Page} from "../../model/model.ts";
import Glyph, {type GlyphName} from "./Glyph.tsx";
import "./Rail.css";

const ITEMS: {page: Page; label: string; glyph: GlyphName}[] = [
    {page: HOME_PAGE, label: "Home", glyph: "home"},
    {page: FILES_PAGE, label: "Tutti i file", glyph: "folder"},
    {page: SETTINGS_SECTION, label: "Impostazioni", glyph: "gear"},
];

/** Quanto dura l'apertura della barra: solo dopo i nomi possono sporgere dal contenitore. */
const OPEN_MS = 430;

/** Il menu fisso a sinistra: la home è sempre a un clic e, da una finestra aperta, lo sono anche le altre bolle. */
function Rail({page, setPage}: {page: Page; setPage: (page: Page) => void}) {

    const {settings} = useHub();
    const open = page !== HOME_PAGE;
    const [settled, setSettled] = useState(false);

    useEffect(() => {
        if (!open) {
            setSettled(false);
            return;
        }
        const timer = window.setTimeout(() => setSettled(true), OPEN_MS);
        return () => window.clearTimeout(timer);
    }, [open]);

    const go = (next: Page) => {
        if (page === next) return;
        setPage(next);
    };

    const item = ({page: target, label, glyph}: typeof ITEMS[number]) => (
        <button
            key={target}
            className={page === target ? "rail__item rail__item--active" : "rail__item"}
            aria-label={label}
            aria-current={page === target ? "page" : undefined}
            onClick={() => go(target)}
        >
            <Glyph name={glyph}/>
            <span className="rail__name" aria-hidden="true">{label}</span>
        </button>
    );

    return (
        <nav className="rail" aria-label="Menu principale">
            {item(ITEMS[0])}
            <div className={`rail__sections${open ? " rail__sections--open" : ""}${settled ? " rail__sections--settled" : ""}`}>
                <div>
                    {settings.sections.filter(section => section.id !== SETTINGS_SECTION).map(section => (
                        <button
                            key={section.id}
                            className={`rail__item rail__section${page === section.id ? " rail__item--active" : ""}`}
                            aria-label={section.label}
                            aria-current={page === section.id ? "page" : undefined}
                            onClick={() => go(section.id)}
                        >
                            <img src={iconUrl(section.icon)} alt="" draggable={false}/>
                            <span className="rail__name" aria-hidden="true">{section.label}</span>
                        </button>
                    ))}
                </div>
            </div>
            {ITEMS.slice(1).map(item)}
        </nav>
    );
}

export default Rail;
