import {memo, useEffect, useLayoutEffect, useRef, useState} from "react";

export type BlockKind = "h1" | "h2" | "h3" | "p" | "ul" | "ol" | "check" | "quote" | "hr";

const BLOCKS: {kind: BlockKind; label: string; hint: string; words: string}[] = [
    {kind: "p", label: "Testo", hint: "", words: "testo paragrafo"},
    {kind: "h1", label: "Titolo", hint: "#", words: "titolo heading h1"},
    {kind: "h2", label: "Titolo 2", hint: "##", words: "titolo sottotitolo h2"},
    {kind: "h3", label: "Titolo 3", hint: "###", words: "titolo h3"},
    {kind: "ul", label: "Elenco puntato", hint: "-", words: "elenco lista puntato"},
    {kind: "ol", label: "Elenco numerato", hint: "1.", words: "elenco lista numerato"},
    {kind: "check", label: "Lista di cose da fare", hint: "[]", words: "lista checklist todo fare spunta"},
    {kind: "quote", label: "Citazione", hint: ">", words: "citazione quote"},
    {kind: "hr", label: "Separatore", hint: "---", words: "separatore linea divisore"},
];

const SHORTCUTS: Record<string, BlockKind> = {
    "# ": "h1", "## ": "h2", "### ": "h3", "- ": "ul", "* ": "ul", "1. ": "ol", "[] ": "check", "[ ] ": "check", "> ": "quote", "---": "hr",
};

/** **parola** diventa grassetto appena si chiudono gli asterischi. */
function applyInlineBold(): boolean {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    if (!selection || !node || node.nodeType !== Node.TEXT_NODE) return false;
    const before = (node.textContent ?? "").slice(0, selection.anchorOffset);
    const match = /\*\*([^*]+)\*\*$/.exec(before);
    if (!match) return false;
    const range = document.createRange();
    range.setStart(node, before.length - match[0].length);
    range.setEnd(node, before.length);
    selection.removeAllRanges();
    selection.addRange(range);
    const escaped = document.createElement("span");
    escaped.textContent = match[1];
    document.execCommand("insertHTML", false, `<b>${escaped.innerHTML}</b>\u200b`);
    return true;
}

function currentBlock(editor: HTMLElement): Node | null {
    const selection = window.getSelection();
    let node = selection?.anchorNode ?? null;
    if (!node || !editor.contains(node)) return null;
    while (node && node !== editor) {
        if (node.nodeType === Node.ELEMENT_NODE && /^(DIV|P|LI|H1|H2|H3|BLOCKQUOTE)$/.test(node.nodeName)) return node;
        if (node.parentNode === editor) return node;
        node = node.parentNode;
    }
    return node;
}

/** I comandi di modifica del browser sono deprecati, ma sono gli unici che conservano l'annulla nativo. */
function applyBlock(editor: HTMLElement, kind: BlockKind): void {
    const block = currentBlock(editor);
    const selection = window.getSelection();
    if (block && selection) {
        // Toglie il prefisso digitato (per esempio "# ") e lascia il cursore sulla riga vuota.
        const range = document.createRange();
        range.selectNodeContents(block);
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand("delete");
    }
    switch (kind) {
        case "h1":
        case "h2":
        case "h3":
            document.execCommand("formatBlock", false, kind);
            break;
        case "p":
            document.execCommand("formatBlock", false, "div");
            break;
        case "quote":
            document.execCommand("formatBlock", false, "blockquote");
            break;
        case "ul":
            document.execCommand("insertUnorderedList");
            break;
        case "ol":
            document.execCommand("insertOrderedList");
            break;
        case "check": {
            document.execCommand("insertUnorderedList");
            const anchor = window.getSelection()?.anchorNode;
            const element = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as Element : anchor?.parentElement;
            element?.closest("ul")?.classList.add("checklist");
            break;
        }
        case "hr":
            document.execCommand("insertHorizontalRule");
            break;
    }
}

interface RichTextProps {
    html: string;
    editing: boolean;
    placeholder?: string;
    onDone: (html: string, height: number) => void;
    onResize: (height: number) => void;
}

interface Slash {
    x: number;
    y: number;
    query: string;
    index: number;
}

/** Testo alla Notion: scorciatoie in stile Markdown e menu "/" su ogni riga. */
const RichText = memo(function RichText({html, editing, placeholder, onDone, onResize}: RichTextProps) {

    const editor = useRef<HTMLDivElement>(null);
    const [slash, setSlash] = useState<Slash | null>(null);

    useLayoutEffect(() => {
        const element = editor.current!;
        if (!editing && element.innerHTML !== html) element.innerHTML = html;
    }, [html, editing]);

    useEffect(() => {
        if (!editing) {
            setSlash(null);
            return;
        }
        const element = editor.current!;
        if (element.innerHTML !== html) element.innerHTML = html;
        document.execCommand("defaultParagraphSeparator", false, "div");
        element.focus();
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        // Il contenuto cambia solo al termine della modifica: qui serve il valore di partenza.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editing]);

    const matches = slash
        ? BLOCKS.filter(block => block.label.toLowerCase().includes(slash.query) || block.words.includes(slash.query))
        : [];

    const chooseBlock = (kind: BlockKind) => {
        const element = editor.current!;
        applyBlock(element, kind);
        setSlash(null);
        onResize(element.offsetHeight);
    };

    return (
        <>
            <div
                ref={editor}
                className="note-rich"
                contentEditable={editing}
                suppressContentEditableWarning
                data-placeholder={placeholder}
                onInput={() => {
                    const element = editor.current!;
                    onResize(element.offsetHeight);
                    if (applyInlineBold()) return;
                    const block = currentBlock(element);
                    const text = block?.textContent?.replace(/ /g, " ") ?? "";
                    if (SHORTCUTS[text]) {
                        applyBlock(element, SHORTCUTS[text]);
                        setSlash(null);
                        onResize(element.offsetHeight);
                        return;
                    }
                    if (text.startsWith("/") && text.length <= 24) {
                        const caret = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
                        setSlash(current => ({
                            x: caret?.left ?? element.getBoundingClientRect().left,
                            y: (caret?.bottom ?? element.getBoundingClientRect().top) + 6,
                            query: text.slice(1).toLowerCase(),
                            index: current ? Math.min(current.index, 8) : 0,
                        }));
                    } else {
                        setSlash(null);
                    }
                }}
                onKeyDown={event => {
                    if (!slash || matches.length === 0) return;
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        const step = event.key === "ArrowDown" ? 1 : -1;
                        setSlash({...slash, index: (slash.index + step + matches.length) % matches.length});
                    } else if (event.key === "Enter") {
                        event.preventDefault();
                        chooseBlock(matches[Math.min(slash.index, matches.length - 1)].kind);
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        setSlash(null);
                    }
                }}
                onPaste={event => {
                    // Solo testo: la formattazione incollata porterebbe HTML estraneo dentro la nota.
                    if (!editing) return;
                    const text = event.clipboardData.getData("text/plain");
                    if (!text) return;
                    event.preventDefault();
                    event.stopPropagation();
                    document.execCommand("insertText", false, text);
                }}
                onDrop={event => event.preventDefault()}
                onBlur={event => {
                    const next = event.relatedTarget as HTMLElement | null;
                    if (next?.closest(".note-slash")) return;
                    const element = editor.current!;
                    onDone(element.innerHTML, element.offsetHeight);
                }}
            />
            {slash && matches.length > 0 && (
                <div className="note-slash" role="listbox" style={{left: slash.x, top: slash.y}}>
                    {matches.map((block, i) => (
                        <button
                            key={block.kind}
                            tabIndex={-1}
                            role="option"
                            aria-selected={i === slash.index}
                            className={i === Math.min(slash.index, matches.length - 1) ? "note-slash__active" : undefined}
                            onPointerDown={event => {
                                event.preventDefault();
                                event.stopPropagation();
                                chooseBlock(block.kind);
                            }}
                        >
                            <span>{block.label}</span>
                            <small>{block.hint}</small>
                        </button>
                    ))}
                </div>
            )}
        </>
    );
});

export default RichText;
