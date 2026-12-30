import {fileUrl} from "../../api/vault.ts";
import {iconUrl} from "../../data/iconSet.ts";
import type {VaultNode} from "../../model/model.ts";
import {badgeOf, viewerOf} from "./fileTypes.ts";
import ServiceIcon from "./ServiceIcon.tsx";

/** Prende il colore del tema, come le cartelle di macOS: la tinta è una maschera nel foglio di stile. */
export function FolderIcon() {
    return <span className="folder-icon"><img src={iconUrl("hub-cartella")} alt="" draggable={false}/></span>;
}

const PICTOGRAMS: Partial<Record<ReturnType<typeof viewerOf>, string>> = {
    video: "hub-video",
    audio: "hub-audio",
    zip: "hub-zip",
};

function FileIcon({node}: {node: VaultNode}) {
    if (node.kind === "folder") return <FolderIcon/>;
    if (node.kind === "link") return <ServiceIcon id={node.id} url={node.url} name={node.name}/>;
    if (node.kind === "note") return <img className="file-icon__picture" src={iconUrl("hub-nota")} alt="" draggable={false}/>;
    const viewer = viewerOf(node);
    if (viewer === "image") return <img className="file-icon__thumb" src={fileUrl(node.id)} alt="" draggable={false} loading="lazy"/>;
    const pictogram = PICTOGRAMS[viewer];
    if (pictogram) return <img className="file-icon__picture" src={iconUrl(pictogram)} alt="" draggable={false}/>;
    const badge = badgeOf(node.name);
    return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
            <image href={iconUrl("hub-documento")} width="64" height="64"/>
            <rect x="2" y="33" width="44" height="18" rx="6" fill={badge.color}/>
            <text x="24" y="46" textAnchor="middle" fontSize="11.500" fontWeight="650" fill="#fff" fontFamily="var(--body), sans-serif">{badge.text}</text>
        </svg>
    );
}

export default FileIcon;
