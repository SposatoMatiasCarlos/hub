/*
 * Il grappolo di bolle. Ogni bolla ha un posto ideale che gira lentamente con la corrente,
 * ma è un corpo vero: una molla la riporta lì, le altre la spingono via se le tocca,
 * il cursore la sposta come farebbe una mano nell'acqua. Così si possono lanciare,
 * ingrandire e aggiungere senza calcolare a mano nessuna disposizione.
 */

export const HERO_RADIUS = 3.05;
export const BUBBLE_RADIUS = 2.3;
const GAP = 0.5;
const SLOT_SPRING = 13;
const HERO_SPRING = 30;
const DAMPING = 5.2;
const CONTACT_STIFFNESS = 70;
const GRAB_SPRING = 150;
const GRAB_DAMPING = 20;

export interface ClusterItem {
    id: string;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    /** Raggio ideale, già adattato allo schermo. */
    radius: number;
    /** Più grande sotto il cursore: le vicine si spostano da sole per fargli posto. */
    grow: number;
    hero: boolean;
    angle: number;
    ringRadius: number;
    phase: number;
    depth: number;
}

function hash(text: string): number {
    let h = 7;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 9973;
    return h / 9973;
}

export class BubbleCluster {
    readonly items = new Map<string, ClusterItem>();
    spin = 0;
    spinVelocity = 0;
    autoSpeed = 0;
    private autoNow = 0;
    private stretchX = 1.2;
    private stretchY = 0.92;
    private scale = 1;
    /** 0 a riposo, 1 con una finestra aperta: il grappolo si allarga e arretra. */
    open = 0;
    /** Quanto salire mentre arretra: la camera guarda verso l'alto e da lontano tutto sembrerebbe più in basso. */
    openLift = 0;
    grabbed: string | null = null;
    /** In modifica la bolla presa passa sopra le altre, così si può indicare quella con cui scambiarla. */
    ghostGrab = false;
    private readonly grabPoint = {x: 0, y: 0};
    private readonly pointer = {x: 0, y: 0, vx: 0, vy: 0};
    extentX = 8;
    extentY = 7;
    /** Il piano delle bolle guarda la camera: tutte alla stessa distanza, tutte della stessa misura. */
    tilt = 0;

    /** Assegna i posti: la prima bolla al centro, le altre su uno o due giri. */
    setOrder(order: string[], aspect: number): void {
        const known = new Set(order);
        this.items.forEach((_, id) => {
            if (!known.has(id)) this.items.delete(id);
        });

        const narrow = Math.min(Math.max((aspect - 0.6) / 1.1, 0), 1);
        this.stretchX = 0.8 + narrow * 0.5;
        this.stretchY = 1.06;
        this.scale = (0.74 + narrow * 0.26) * (order.length > 11 ? 0.9 : 1);
        const heroRadius = HERO_RADIUS * this.scale;
        const radius = BUBBLE_RADIUS * this.scale;

        const others = order.length - 1;
        const firstRing = others <= 8 ? others : Math.min(6, Math.floor(others * 0.46));
        const secondRing = others - firstRing;
        const innerRadius = Math.max(heroRadius + radius + GAP * 1.6, firstRing * (2 * radius + GAP) / (Math.PI * 2));
        const outerRadius = Math.max(innerRadius + radius * 1.9, secondRing * (2 * radius + GAP) / (Math.PI * 2));

        order.forEach((id, index) => {
            const hero = index === 0;
            let item = this.items.get(id);
            if (!item) {
                const seed = hash(id);
                item = {
                    id,
                    x: 0,
                    y: 0,
                    z: 0,
                    vx: 0,
                    vy: 0,
                    radius,
                    grow: 1,
                    hero,
                    angle: 0,
                    ringRadius: 0,
                    phase: seed * Math.PI * 2,
                    depth: seed - 0.5,
                };
                this.items.set(id, item);
            }
            item.hero = hero;
            item.radius = hero ? heroRadius : radius;
            const position = index - 1;
            if (hero) {
                item.angle = 0;
                item.ringRadius = 0;
            } else if (position < firstRing) {
                item.angle = -Math.PI / 2 - (position / firstRing) * Math.PI * 2;
                item.ringRadius = innerRadius;
            } else {
                item.angle = -Math.PI / 2 - ((position - firstRing + 0.5) / secondRing) * Math.PI * 2;
                item.ringRadius = outerRadius;
            }
            if (item.x === 0 && item.y === 0 && !hero) {
                // Una bolla nuova nasce già al suo posto: non deve attraversare il centro.
                item.x = Math.cos(item.angle + this.spin) * item.ringRadius * this.stretchX;
                item.y = Math.sin(item.angle + this.spin) * item.ringRadius * this.stretchY;
            }
        });

        const widest = secondRing > 0 ? outerRadius : innerRadius;
        this.extentX = widest * this.stretchX + radius;
        this.extentY = widest * this.stretchY + radius;
    }

    setPointer(x: number, y: number, delta: number): void {
        if (delta > 0) {
            this.pointer.vx += ((x - this.pointer.x) / delta - this.pointer.vx) * 0.35;
            this.pointer.vy += ((y - this.pointer.y) / delta - this.pointer.vy) * 0.35;
        }
        this.pointer.x = x;
        this.pointer.y = y;
    }

    setGrab(id: string | null, x = 0, y = 0): void {
        this.grabbed = id;
        this.grabPoint.x = x;
        this.grabPoint.y = y;
    }

    /** La bolla più vicina al punto, escluse quella presa: per scambiarle di posto. */
    neighbourAt(x: number, y: number, except: string): string | null {
        let best: string | null = null;
        let bestDistance = Infinity;
        this.items.forEach(item => {
            if (item.id === except) return;
            const distance = Math.hypot(item.x - x, item.y - y);
            if (distance < item.radius * 1.25 && distance < bestDistance) {
                best = item.id;
                bestDistance = distance;
            }
        });
        return best;
    }

    /** Gira il grappolo come una rotella: conta l'angolo descritto attorno al centro. */
    spinBy(fromX: number, fromY: number, toX: number, toY: number, delta: number): void {
        const reach = Math.max(fromX * fromX + fromY * fromY, 16);
        const turn = Math.max(Math.min((fromX * toY - fromY * toX) / reach, 0.35), -0.35);
        this.spin += turn;
        if (delta > 0) this.spinVelocity += (turn / delta - this.spinVelocity) * 0.5;
    }

    step(delta: number, time: number, options: {still: boolean; dragging: boolean; reducedMotion: boolean}): void {
        const steps = 2;
        const dt = delta / steps;
        const motion = options.reducedMotion ? 0 : 1;

        if (!options.dragging) {
            this.spinVelocity *= Math.exp(-delta * 2.6);
            this.spin += this.spinVelocity * delta * motion;
        }
        const wanted = options.still ? 0 : this.autoSpeed;
        this.autoNow += (wanted - this.autoNow) * (1 - Math.exp(-delta * 2.5));
        this.spin += this.autoNow * delta * motion;

        const list = [...this.items.values()];
        const spread = 1 + this.open * 0.42;
        const pointerSpeed = Math.hypot(this.pointer.vx, this.pointer.vy);
        this.pointer.vx *= Math.exp(-delta * 7);
        this.pointer.vy *= Math.exp(-delta * 7);

        for (let s = 0; s < steps; s++) {
            for (const item of list) {
                let ax: number;
                let ay: number;
                if (this.grabbed === item.id) {
                    ax = (this.grabPoint.x - item.x) * GRAB_SPRING - item.vx * GRAB_DAMPING;
                    ay = (this.grabPoint.y - item.y) * GRAB_SPRING - item.vy * GRAB_DAMPING;
                } else {
                    const a = item.angle + this.spin;
                    // Ognuna deriva per conto suo, come sospesa in acqua: il cerchio non si legge più come un cerchio.
                    const wander = motion * (item.hero ? 0.12 : 0.34);
                    const tx = Math.cos(a) * item.ringRadius * this.stretchX * spread + Math.sin(time * 0.31 + item.phase) * wander;
                    const ty = Math.sin(a) * item.ringRadius * this.stretchY * spread + Math.cos(time * 0.37 + item.phase * 1.7) * wander
                        + this.open * this.openLift * (item.hero ? 10 / 16 : 1);
                    const spring = item.hero ? HERO_SPRING : SLOT_SPRING;
                    ax = (tx - item.x) * spring - item.vx * DAMPING;
                    ay = (ty - item.y) * spring - item.vy * DAMPING;

                    // Il cursore che passa veloce muove l'acqua attorno a sé.
                    if (motion && pointerSpeed > 1.5 && !item.hero) {
                        const reach = Math.hypot(item.x - this.pointer.x, item.y - this.pointer.y);
                        const influence = Math.exp(-(reach * reach) / 22);
                        ax += this.pointer.vx * influence * 1.1;
                        ay += this.pointer.vy * influence * 1.1;
                    }
                }
                item.vx += ax * dt;
                item.vy += ay * dt;
            }

            // Si toccano e si spingono: la bolla centrale è più pesante delle altre.
            for (let i = 0; i < list.length; i++) {
                for (let j = i + 1; j < list.length; j++) {
                    const a = list[i];
                    const b = list[j];
                    if (this.ghostGrab && (this.grabbed === a.id || this.grabbed === b.id)) continue;
                    const dx = b.x - a.x;
                    const dy = b.y - a.y;
                    const distance = Math.hypot(dx, dy) || 0.001;
                    const contact = a.radius * a.grow + b.radius * b.grow + GAP;
                    if (distance >= contact) continue;
                    const push = (contact - distance) * CONTACT_STIFFNESS * dt;
                    const nx = dx / distance;
                    const ny = dy / distance;
                    const massA = a.hero ? 3 : 1;
                    const massB = b.hero ? 3 : 1;
                    const shareA = this.grabbed === a.id ? 0.1 : massB / (massA + massB);
                    const shareB = this.grabbed === b.id ? 0.1 : massA / (massA + massB);
                    a.vx -= nx * push * shareA;
                    a.vy -= ny * push * shareA;
                    b.vx += nx * push * shareB;
                    b.vy += ny * push * shareB;
                }
            }

            for (const item of list) {
                item.x += item.vx * dt;
                item.y += item.vy * dt;
            }
        }

        for (const item of list) {
            // Appena una differenza di profondità: abbastanza per lo scarto col movimento, non per cambiare le misure.
            const dome = item.hero ? 0.8 : item.depth * 0.8;
            item.z = dome - this.open * (item.hero ? 10 : 16) + (this.grabbed === item.id ? 1.5 : 0);
        }
    }

    /** Dal piano inclinato allo spazio della stanza. */
    worldPosition(item: ClusterItem, hubY: number, out: {x: number; y: number; z: number}): void {
        out.x = item.x;
        out.y = hubY + item.y * Math.cos(this.tilt);
        out.z = item.z - item.y * Math.sin(this.tilt);
    }
}
