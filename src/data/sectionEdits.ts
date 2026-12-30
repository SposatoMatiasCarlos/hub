import type {Section, Settings} from "../model/model.ts";

export function updateSection(settings: Settings, id: string, change: Pick<Section, "label" | "icon">): Settings {
    return {
        ...settings,
        sections: settings.sections.map(section => section.id === id ? {...section, ...change} : section),
    };
}

/** Se esiste una bolla eliminata con lo stesso nome, torna quella: con i suoi dati e la sua dashboard. */
export function addSection(settings: Settings, label: string, icon: string): Settings {
    const wanted = label.toLocaleLowerCase("it");
    const removed = settings.removedSections.find(section => section.label.toLocaleLowerCase("it") === wanted);
    const section: Section = removed ? {...removed, label, icon} : {id: crypto.randomUUID(), label, icon, custom: true};
    return {
        ...settings,
        sections: [...settings.sections, section],
        removedSections: settings.removedSections.filter(item => item.id !== section.id),
    };
}

export function removeSection(settings: Settings, id: string): Settings {
    const section = settings.sections.find(item => item.id === id);
    if (!section) return settings;
    return {
        ...settings,
        sections: settings.sections.filter(item => item.id !== id),
        removedSections: [...settings.removedSections.filter(item => item.id !== id), section],
    };
}

/** Ripristinare un file di una bolla eliminata fa tornare anche la bolla. */
export function restoreSection(settings: Settings, id: string): Settings {
    const removed = settings.removedSections.find(item => item.id === id);
    if (!removed || settings.sections.some(item => item.id === id)) return settings;
    return {
        ...settings,
        sections: [...settings.sections, removed],
        removedSections: settings.removedSections.filter(item => item.id !== id),
    };
}

/** Scambia due bolle di posto: la prima dell'elenco è quella centrale. */
export function swapSections(settings: Settings, a: string, b: string): Settings {
    const sections = [...settings.sections];
    const first = sections.findIndex(item => item.id === a);
    const second = sections.findIndex(item => item.id === b);
    if (first < 0 || second < 0) return settings;
    [sections[first], sections[second]] = [sections[second], sections[first]];
    return {...settings, sections};
}
