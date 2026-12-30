import {useEffect, useMemo, useState, type ReactNode} from "react";
import {getAppData} from "../../api/vault.ts";
import type {HealthData, Workout} from "../../apps/salute/health.ts";
import {sportOf} from "../../apps/salute/sports.ts";
import FileIcon from "../../components/OS/FileIcon.tsx";
import {iconUrl} from "../../data/iconSet.ts";
import {useHub} from "../../HubContext.ts";
import type {Page} from "../../model/model.ts";

function whenLabel(iso: string): string {
    const date = new Date(iso);
    const time = date.toLocaleTimeString("it-IT", {hour: "2-digit", minute: "2-digit"});
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const days = Math.floor((startOfToday.getTime() - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
    if (days <= 0) return `oggi, ${time}`;
    if (days === 1) return `ieri, ${time}`;
    return `${date.toLocaleDateString("it-IT", {day: "numeric", month: "short"})}, ${time}`;
}

interface Activity {
    id: string;
    section: string;
    name: string;
    at: string;
    icon: ReactNode;
}

/** L'allenamento più recente registrato dalla band; quelli inseriti a mano non hanno un'ora. */
function useLastWorkout(): Workout | null {
    const [workout, setWorkout] = useState<Workout | null>(null);
    useEffect(() => {
        let alive = true;
        getAppData<HealthData>("health")
            .then(data => {
                const last = (data?.workouts ?? []).filter(item => item.source === "mi-fitness").reduce<Workout | null>((best, item) => !best || item.start > best.start ? item : best, null);
                if (alive) setWorkout(last);
            })
            .catch(err => console.error(err));
        return () => {
            alive = false;
        };
    }, []);
    return workout;
}

/** Le ultime cose successe davvero, tra file e allenamenti: se non è successo niente, lo dice. */
function RecentActivity({setPage}: {setPage: (page: Page) => void}) {

    const {nodes, settings} = useHub();
    const workout = useLastWorkout();
    const recent = useMemo((): Activity[] => {
        const byId = new Map(nodes.map(node => [node.id, node]));
        // Anche ciò che sta dentro una cartella cestinata non è più "attività".
        const trashed = (id: string | null): boolean => {
            const node = id ? byId.get(id) : undefined;
            return !!node && (!!node.trashedAt || trashed(node.parentId));
        };
        const live = new Set(settings.sections.map(section => section.id));
        const files = nodes
            .filter(node => !node.trashedAt && !node.attachmentOf && live.has(node.section) && !trashed(node.parentId))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .slice(0, 4)
            .map(node => ({id: node.id, section: node.section, name: node.name, at: node.updatedAt, icon: <FileIcon node={node}/>}));
        if (!workout || !live.has("Salute")) return files;
        const sport = sportOf(workout);
        const training = {
            id: "workout",
            section: "Salute",
            name: `${sport.label}, ${Math.round(workout.minutes)} min`,
            at: new Date(workout.start * 1000).toISOString(),
            icon: <img src={iconUrl(sport.icon)} alt="" draggable={false}/>,
        };
        return [...files, training].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
    }, [nodes, settings.sections, workout]);

    return (
        <aside className="activity" aria-label="Ultime attività">
            <h2>Ultime attività</h2>
            {recent.length === 0 && <p>Ancora niente: comincia aggiungendo un file.</p>}
            <ul>
                {recent.map(item => (
                    <li key={item.id}>
                        <button onClick={() => setPage(item.section)} title={settings.sections.find(section => section.id === item.section)?.label}>
                            <span className="activity__icon">{item.icon}</span>
                            <span className="activity__text">
                                <strong>{item.name}</strong>
                                <small>{whenLabel(item.at)}</small>
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </aside>
    );
}

export default RecentActivity;
