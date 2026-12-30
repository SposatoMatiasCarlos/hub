import {useEffect, useState} from "react";
import type {VaultNode} from "../../../model/model.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";
import {parsePptx, type PptxDeck, type PptxShape} from "./pptx.ts";

const percent = (part: number, whole: number) => `${(part / whole * 100).toFixed(3)}%`;

function Shape({shape, deck}: {shape: PptxShape; deck: PptxDeck}) {

    // Un punto è 12700 EMU: il testo si scala insieme alla slide, qualunque sia la sua larghezza.
    const widthPoints = deck.width / 12700;
    const fontSize = (points: number) => `calc(${points.toFixed(2)} / ${widthPoints.toFixed(2)} * 100cqw)`;
    const style = {
        left: percent(shape.x, deck.width),
        top: percent(shape.y, deck.height),
        width: percent(shape.w, deck.width),
        height: percent(shape.h, deck.height),
    };

    switch (shape.kind) {
        case "box":
            return <div className="slide__shape" style={{...style, background: shape.fill}}/>;
        case "image":
            return <img className="slide__shape" style={style} src={shape.src} alt="" draggable={false}/>;
        case "table":
            return (
                <table className="slide__shape slide__table" style={{...style, fontSize: fontSize(shape.size)}}>
                    <tbody>
                        {shape.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}
                    </tbody>
                </table>
            );
        default:
            return (
                <div className="slide__shape slide__text" style={{...style, background: shape.fill ?? undefined, justifyContent: shape.anchor}}>
                    {shape.paragraphs.map((paragraph, p) => (
                        <p
                            key={p}
                            style={{
                                textAlign: paragraph.align,
                                fontSize: fontSize(paragraph.size),
                                marginLeft: paragraph.level ? `${paragraph.level * 1.6}em` : undefined,
                                listStyleType: paragraph.bullet ? "disc" : undefined,
                            }}
                        >
                            {paragraph.bullet && <span aria-hidden="true">• </span>}
                            {paragraph.runs.map((run, r) => (
                                <span
                                    key={r}
                                    style={{
                                        fontSize: fontSize(run.size),
                                        fontWeight: run.bold ? 700 : undefined,
                                        fontStyle: run.italic ? "italic" : undefined,
                                        color: run.color,
                                    }}
                                >
                                    {run.text}
                                </span>
                            ))}
                        </p>
                    ))}
                </div>
            );
    }
}

function SlidesViewer({node}: {node: VaultNode}) {

    const {bytes, error} = useFileBytes(node);
    const [deck, setDeck] = useState<PptxDeck | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!bytes) return;
        let parsed: PptxDeck | null = null;
        try {
            parsed = parsePptx(bytes);
            setDeck(parsed);
        } catch (err) {
            console.error(err);
            setFailed(true);
        }
        return () => parsed?.urls.forEach(url => URL.revokeObjectURL(url));
    }, [bytes]);

    if (error) return <Fallback node={node} message={error}/>;
    if (failed) return <Fallback node={node} message="Non riesco a leggere questa presentazione: potrebbe essere protetta da password."/>;
    if (!deck) return <Loading/>;

    return (
        <div className="viewer__scroll viewer__scroll--slides">
            <p className="viewer__notice">Anteprima semplificata: testi, immagini e tabelle. Per animazioni e grafici apri il file con l'app del PC.</p>
            {deck.slides.map((slide, i) => (
                <section key={i} className="slide" aria-label={`Diapositiva ${i + 1}`} style={{aspectRatio: `${deck.width} / ${deck.height}`, background: slide.background ?? "#fff"}}>
                    {slide.shapes.map((shape, s) => <Shape key={s} shape={shape} deck={deck}/>)}
                    <span className="slide__number">{i + 1}</span>
                </section>
            ))}
        </div>
    );
}

export default SlidesViewer;
