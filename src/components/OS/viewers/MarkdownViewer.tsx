import DOMPurify from "dompurify";
import {marked} from "marked";
import {useMemo} from "react";
import type {VaultNode} from "../../../model/model.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";
import {decodeText} from "./TextViewer.tsx";

/** Solo collegamenti web aperti altrove e nessuna immagine remota: aprire un file non deve contattare nessuno. */
function sanitize(html: string): string {
    const purifier = DOMPurify();
    purifier.addHook("afterSanitizeAttributes", element => {
        if (element.tagName === "A") {
            element.setAttribute("target", "_blank");
            element.setAttribute("rel", "noopener noreferrer");
        }
        if (element.tagName === "IMG" && !/^data:image\//i.test(element.getAttribute("src") ?? "")) {
            element.replaceWith(document.createTextNode(element.getAttribute("alt") ?? ""));
        }
    });
    return purifier.sanitize(html, {FORBID_TAGS: ["style", "form", "input", "button", "iframe", "object", "embed", "video", "audio", "source"]});
}

function MarkdownViewer({node}: {node: VaultNode}) {

    const {bytes, error} = useFileBytes(node);
    const html = useMemo(() => bytes && sanitize(marked.parse(decodeText(bytes), {async: false})), [bytes]);

    if (error) return <Fallback node={node} message={error}/>;
    if (html === null) return <Loading/>;

    return (
        <div className="viewer__scroll">
            <article className="viewer__prose" dangerouslySetInnerHTML={{__html: html}}/>
        </div>
    );
}

export default MarkdownViewer;
