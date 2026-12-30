import {useEffect} from "react";
import type {Page} from "../../model/model.ts";

/** Esc torna all'hub, ma solo se non c'è un file o un dialogo aperto da chiudere prima. */
export function useBackOnEscape(setPage: (page: Page) => void): void {
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || document.querySelector(".surface, .dialog, .context-menu")) return;
            const target = event.target as HTMLElement;
            if (target.matches("input, textarea, select") || target.isContentEditable) return;
            setPage("Home");
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [setPage]);
}
