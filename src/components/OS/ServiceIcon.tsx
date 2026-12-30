import {useState} from "react";

interface ServiceIconProps {
    id: string;
    url?: string;
    name: string;
}

/** Il logo del sito, conservato dall'hub; se il sito non ne ha uno, l'iniziale del nome. */
function ServiceIcon({id, url, name}: ServiceIconProps) {

    const [missing, setMissing] = useState(false);

    const host = (() => {
        try {
            return new URL(url ?? "").hostname;
        } catch {
            return "";
        }
    })();

    if (host === "calendar.google.com") {
        return (
            <svg viewBox="0 0 64 64" aria-hidden="true">
                <rect x="6" y="6" width="52" height="52" rx="9" fill="#fff"/>
                <path d="M15 6h34v9H15z" fill="#4285f4"/>
                <path d="M49 6a9 9 0 0 1 9 9h-9z" fill="#1967d2"/>
                <path d="M58 15v34h-9V15z" fill="#fbbc04"/>
                <path d="M15 49h34v9H15z" fill="#34a853"/>
                <path d="M6 49h9v9a9 9 0 0 1-9-9z" fill="#188038"/>
                <path d="M49 58v-9h9z" fill="#ea4335"/>
                <path d="M6 15a9 9 0 0 1 9-9v9zM6 15h9v34H6z" fill="#4285f4"/>
                <text x="32" y="41" textAnchor="middle" fontSize="23" fontWeight="700" fill="#4285f4" fontFamily="sans-serif">{new Date().getDate()}</text>
            </svg>
        );
    }

    if (host === "mail.google.com") {
        return (
            <svg viewBox="0 0 64 64" aria-hidden="true">
                <rect x="6" y="12" width="52" height="40" rx="6" fill="#fff"/>
                <path d="M6 18a6 6 0 0 1 6-6h2l18 14 18-14h2a6 6 0 0 1 6 6v3L32 40 6 21z" fill="#ea4335"/>
                <path d="M6 21l10 7.5V52h-4a6 6 0 0 1-6-6z" fill="#4285f4"/>
                <path d="M58 21l-10 7.5V52h4a6 6 0 0 0 6-6z" fill="#34a853"/>
                <path d="M48 12h4a6 6 0 0 1 6 6v3l-10 7.5z" fill="#fbbc04"/>
                <path d="M16 12h-4a6 6 0 0 0-6 6v3l10 7.5z" fill="#c5221f"/>
            </svg>
        );
    }

    if (!missing) {
        return (
            <span className="service-icon">
                <img src={`/api/icons/${id}`} alt="" draggable={false} onError={() => setMissing(true)}/>
            </span>
        );
    }

    return (
        <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="26" fill="var(--accent)"/>
            <ellipse cx="32" cy="18" rx="17" ry="10" fill="#fff" fillOpacity="0.4"/>
            <text x="32" y="42" textAnchor="middle" fontSize="28" fontWeight="700" fill="#fff" fontFamily="sans-serif">{name.trim().charAt(0).toUpperCase()}</text>
        </svg>
    );
}

export default ServiceIcon;
