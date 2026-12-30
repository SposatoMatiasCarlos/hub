import {useState} from "react";
import {playSound} from "../../audio.ts";
import {useBubbleActions} from "../../data/useBubbleActions.ts";
import type {Section} from "../../model/model.ts";
import {ConfirmDialog} from "./Dialog.tsx";

const DASHBOARDS = new Set(["Finanza", "Salute", "Studio", "Tasse"]);

/** Conferma solo se c'è qualcosa da perdere di vista: una bolla vuota sparisce e basta. */
export function useDeleteBubble() {

    const {contentOf, remove} = useBubbleActions();
    const [asking, setAsking] = useState<Section | null>(null);
    const [error, setError] = useState<string | null>(null);

    const run = (section: Section) => {
        setError(null);
        playSound("remove");
        remove(section.id).catch(err => {
            console.error(err);
            setError(err instanceof Error ? err.message : "Bolla non eliminata");
        });
    };

    const request = (section: Section) => {
        if (contentOf(section.id).length > 0 || DASHBOARDS.has(section.id)) setAsking(section);
        else run(section);
    };

    const count = asking ? contentOf(asking.id).length : 0;
    const dialog = asking && (
        <ConfirmDialog
            danger
            title={`Eliminare ${asking.label}?`}
            confirm="Elimina bolla"
            onConfirm={() => run(asking)}
            onClose={() => setAsking(null)}
        >
            {count > 0 && <p>Contiene {count === 1 ? "1 elemento" : `${count} elementi`}: {count === 1 ? "finisce" : "finiscono"} nel Cestino, in Tutti i file. Se ne ripristini uno, la bolla torna.</p>}
            {DASHBOARDS.has(asking.id) && <p>I dati della dashboard restano salvati su questo computer e riappaiono se crei di nuovo una bolla chiamata “{asking.label}”.</p>}
        </ConfirmDialog>
    );

    return {request, dialog, error};
}
