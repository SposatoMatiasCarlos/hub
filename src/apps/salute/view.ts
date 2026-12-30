import type {Consistency, HealthData, Workout} from "./health.ts";
import type {HeartSeries, IntervalAnalysis} from "./heart.ts";

/** Ciò che ogni scheda di Salute riceve: gli allenamenti già filtrati e come leggerne la curva. */
export interface HealthView {
    data: HealthData;
    /** Solo il periodo e l'attività scelti, dal più vecchio. */
    workouts: Workout[];
    days: HealthData["days"];
    hrMax: number;
    today: string;
    /** Il primo e l'ultimo giorno su cui c'è qualcosa da dire. */
    first: string;
    last: string;
    span: number;
    consistency: Consistency;
    seriesOf: (workout: Workout) => HeartSeries | null;
    analysisOf: (workout: Workout) => IntervalAnalysis | null;
    open: (id: string) => void;
}
