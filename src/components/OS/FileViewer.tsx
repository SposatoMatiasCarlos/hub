import {lazy, Suspense, useState} from "react";
import {fileUrl} from "../../api/vault.ts";
import type {VaultNode} from "../../model/model.ts";
import {viewerOf} from "./fileTypes.ts";
import Fallback, {Loading} from "./viewers/Fallback.tsx";
import "./viewers/Viewers.css";

// Le librerie per Office sono pesanti: si caricano solo quando apri un file di quel tipo.
const TextViewer = lazy(() => import("./viewers/TextViewer.tsx"));
const MarkdownViewer = lazy(() => import("./viewers/MarkdownViewer.tsx"));
const SheetViewer = lazy(() => import("./viewers/SheetViewer.tsx"));
const WordViewer = lazy(() => import("./viewers/WordViewer.tsx"));
const SlidesViewer = lazy(() => import("./viewers/SlidesViewer.tsx"));
const ZipViewer = lazy(() => import("./viewers/ZipViewer.tsx"));

/** Immagine a misura di finestra; un clic la mostra a grandezza vera. */
function ImageViewer({node}: {node: VaultNode}) {

    const [actual, setActual] = useState(false);
    const [failed, setFailed] = useState(false);

    if (failed) return <Fallback node={node} message="Il browser non riesce a mostrare questa immagine."/>;

    return (
        <div className={`viewer viewer--image${actual ? " viewer--actual" : ""}`} onClick={() => setActual(value => !value)}>
            <img src={fileUrl(node.id)} alt={node.name} onError={() => setFailed(true)}/>
        </div>
    );
}

function MediaViewer({node, kind}: {node: VaultNode; kind: "video" | "audio"}) {

    const [failed, setFailed] = useState(false);

    if (failed) return <Fallback node={node} message="Il browser non sa riprodurre questo formato."/>;

    return (
        <div className="viewer">
            {kind === "video"
                ? <video src={fileUrl(node.id)} controls autoPlay onError={() => setFailed(true)}/>
                : <audio src={fileUrl(node.id)} controls autoPlay onError={() => setFailed(true)}/>}
        </div>
    );
}

function FileViewer({node}: {node: VaultNode}) {

    const content = () => {
        switch (viewerOf(node)) {
            case "image": return <ImageViewer node={node}/>;
            case "pdf": return <iframe className="viewer__frame" src={fileUrl(node.id)} title={node.name}/>;
            case "video": return <MediaViewer node={node} kind="video"/>;
            case "audio": return <MediaViewer node={node} kind="audio"/>;
            case "text": return <TextViewer node={node}/>;
            case "markdown": return <MarkdownViewer node={node}/>;
            case "sheet": return <SheetViewer node={node}/>;
            case "word": return <WordViewer node={node}/>;
            case "slides": return <SlidesViewer node={node}/>;
            case "zip": return <ZipViewer node={node}/>;
            default: return <Fallback node={node} message="L'hub non ha un'anteprima per questo tipo di file: lo apre l'app giusta del tuo PC."/>;
        }
    };

    return <Suspense fallback={<Loading/>}>{content()}</Suspense>;
}

export default FileViewer;
