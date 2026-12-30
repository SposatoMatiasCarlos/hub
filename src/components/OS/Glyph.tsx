export type GlyphName =
    | "home" | "grid" | "gear" | "back" | "play" | "circle" | "check" | "archive" | "folder" | "link" | "document"
    | "wallet" | "wrench" | "image" | "note" | "file" | "chevron" | "droplet" | "sound" | "bubbles" | "trash" | "plus" | "sparkle";

const STROKE = {fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round"} as const;

const PATHS: Record<GlyphName, React.ReactNode> = {
    home: <path {...STROKE} d="M3.5 10.5L10 4.5l6.5 6M5.5 9v7h3.2v-4h2.6v4h3.2V9"/>,
    grid: <path {...STROKE} d="M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11 11h5v5h-5z"/>,
    // I denti sono il tratto spezzato di un cerchio: otto pieni e otto vuoti, uguali.
    gear: (
        <>
            <circle cx="10" cy="10" r="4.9" fill="none" stroke="currentColor" strokeWidth="1.7"/>
            <circle cx="10" cy="10" r="6.7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="2.631 2.631" strokeDashoffset="1.315"/>
            <circle cx="10" cy="10" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.5"/>
        </>
    ),
    back: <path {...STROKE} strokeWidth={2} d="M16 10H4.5M9.5 4.5L4 10l5.5 5.5"/>,
    play: <path {...STROKE} d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM8.5 7.2l4 2.8-4 2.8z"/>,
    circle: <circle {...STROKE} cx="10" cy="10" r="7"/>,
    check: <path {...STROKE} d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM7 10.2l2.2 2.2L13.2 8"/>,
    archive: <path {...STROKE} d="M3.5 4.5h13v3.2h-13zM4.8 7.7V16h10.4V7.7M8 11h4"/>,
    folder: <path {...STROKE} d="M3 6a1.5 1.5 0 0 1 1.5-1.5h3.2L9.5 6.5h6A1.5 1.5 0 0 1 17 8v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z"/>,
    link: <path {...STROKE} d="M8.5 11.5a3 3 0 0 0 4.3 0l2.7-2.7a3 3 0 0 0-4.3-4.3l-1 1M11.5 8.5a3 3 0 0 0-4.3 0l-2.7 2.7a3 3 0 0 0 4.3 4.3l1-1"/>,
    document: <path {...STROKE} d="M5 3h7l3 3v11H5zM12 3v3h3M7.5 10h5M7.5 13h5"/>,
    wallet: <path {...STROKE} d="M3 6.5A1.5 1.5 0 0 1 4.5 5h10v2.5M3 6.5V15a1.5 1.5 0 0 0 1.5 1.5H17v-9H4.5A1.5 1.5 0 0 1 3 6.5zM13.5 12h.5"/>,
    wrench: <path {...STROKE} d="M16.5 5.5l-2.8 2.8-2-2 2.8-2.8a4 4 0 0 0-5.2 5.2L3.5 13.5a1.4 1.4 0 0 0 0 2l1 1a1.4 1.4 0 0 0 2 0l4.8-4.8a4 4 0 0 0 5.2-5.2z"/>,
    image: <path {...STROKE} d="M3 4.5h14v11H3zM3.5 13.5l4-3.5 3 2.5 2.5-2 3.5 3M7.5 7.5h.1"/>,
    note: <path {...STROKE} d="M4 3.5h12v13H4zM7 7.5h6M7 11h3.5"/>,
    file: <path {...STROKE} d="M5.5 3h6l3 3v11h-9zM11.5 3v3h3"/>,
    chevron: <path {...STROKE} d="M7.5 4.5L13 10l-5.5 5.5"/>,
    droplet: <path {...STROKE} d="M10 3s5.5 5.6 5.5 9.2a5.5 5.5 0 0 1-11 0C4.5 8.6 10 3 10 3z"/>,
    sound: <path {...STROKE} d="M3.5 8v4h3l4 3.5v-11l-4 3.5zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5a7 7 0 0 1 0 10"/>,
    bubbles: <path {...STROKE} d="M8 4.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM14 11a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM14.5 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/>,
    trash: <path {...STROKE} d="M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6M8.5 9v4.5M11.5 9v4.5"/>,
    plus: <path {...STROKE} strokeWidth={2} d="M10 4.5v11M4.5 10h11"/>,
    sparkle: <path {...STROKE} d="M10 3c.7 4.3 2.7 6.3 7 7-4.3.7-6.3 2.7-7 7-.7-4.3-2.7-6.3-7-7 4.3-.7 6.3-2.7 7-7z"/>,
};

function Glyph({name}: {name: GlyphName}) {
    return <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true">{PATHS[name]}</svg>;
}

export default Glyph;
