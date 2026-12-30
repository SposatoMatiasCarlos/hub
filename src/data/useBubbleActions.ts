import {runBatch} from "../api/vault.ts";
import {useHub} from "../HubContext.ts";
import type {VaultNode} from "../model/model.ts";
import {removeSection} from "./sectionEdits.ts";

export function useBubbleActions() {

    const {nodes, setNodes, updateSettings} = useHub();

    const contentOf = (id: string): VaultNode[] => nodes.filter(node => node.section === id && node.parentId === null && !node.trashedAt && !node.attachmentOf);

    /** La bolla sparisce davvero; quello che conteneva resta recuperabile dal Cestino. */
    const remove = async (id: string): Promise<void> => {
        const content = contentOf(id);
        if (content.length > 0) {
            const result = await runBatch({op: "trash", ids: content.map(node => node.id)});
            setNodes(() => result.nodes);
        }
        updateSettings(current => removeSection(current, id));
    };

    return {contentOf, remove};
}
