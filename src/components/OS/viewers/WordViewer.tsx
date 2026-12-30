import {renderAsync} from "docx-preview";
import {useEffect, useRef, useState} from "react";
import type {VaultNode} from "../../../model/model.ts";
import Fallback, {Loading, useFileBytes} from "./Fallback.tsx";

function WordViewer({node}: {node: VaultNode}) {

    const {bytes, error} = useFileBytes(node);
    const host = useRef<HTMLDivElement>(null);
    const [state, setState] = useState<"loading" | "done" | "failed">("loading");

    useEffect(() => {
        if (!bytes || !host.current) return;
        let valid = true;
        const element = host.current;
        element.replaceChildren();
        setState("loading");
        renderAsync(bytes, element, undefined, {
            inWrapper: true,
            breakPages: true,
            renderHeaders: true,
            renderFooters: true,
            renderFootnotes: true,
            renderEndnotes: true,
            // Pezzi di HTML grezzo dentro un documento: qui non devono essere eseguiti.
            renderAltChunks: false,
            useBase64URL: false,
        }).then(() => {
            if (!valid) return;
            element.querySelectorAll("a").forEach(link => {
                const href = link.getAttribute("href") ?? "";
                if (/^(https?:|mailto:)/i.test(href)) {
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                } else if (!href.startsWith("#")) {
                    link.removeAttribute("href");
                }
            });
            setState("done");
        }).catch(err => {
            console.error(err);
            if (valid) setState("failed");
        });
        return () => { valid = false; };
    }, [bytes]);

    if (error) return <Fallback node={node} message={error}/>;
    if (state === "failed") return <Fallback node={node} message="Non riesco a leggere questo documento: potrebbe essere protetto da password."/>;

    return (
        <div className="viewer__scroll viewer__scroll--word">
            {state === "loading" && <Loading/>}
            <div ref={host}/>
        </div>
    );
}

export default WordViewer;
